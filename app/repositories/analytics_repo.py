from datetime import UTC, datetime, timedelta
import json
import re
import secrets
from uuid import uuid4

from sqlalchemy import case, delete, func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.domain import (
    ActivityEvent,
    ConsentPreference,
    Course,
    CourseEnrollment,
    EngagementWindow,
    LMSConfig,
    LectureQuiz,
    LectureSession,
    LivePoll,
    PeerHint,
    PollResponse,
    QuizAttempt,
    RecapItem,
    UserAccount,
    UserSession,
)
from app.schemas.api import (
    AdminFairnessResponse,
    ChapterLostSummary,
    ClassDashboardResponse,
    CompassState,
    ConceptJourneyPointOut,
    ConsentUpdateRequest,
    CourseMasteryOut,
    DeleteAllResponse,
    EngagementCorrectionRequest,
    EngagementOverviewResponse,
    FairnessGroupOut,
    IngestWindowRequest,
    LectureCreateRequest,
    LectureOut,
    PeerHintCreateRequest,
    PeerHintListResponse,
    PeerHintOut,
    PollBroadcastRequest,
    PollOut,
    PollRespondRequest,
    RecapItemOut,
    RevisitClipOut,
    SessionReceiptOut,
    SupportEntryOut,
)
from app.services.analytics_dsa import (
    k_least_engaged,
    longest_sustained,
    max_drop,
    merge_intervals,
    moving_average,
    window_max,
)
from app.services.engagement_engine import (
    E1_E5_BENCHMARKS,
    STORED_10S_FIELDS,
    get_engagement_scorer,
    map_score_to_labels,
    mode_to_effort_understanding,
)

DEFAULT_CHAPTER_TITLES: dict[int, str] = {
    0: "Setup & intuition",
    1: "Worked marble setup",
    2: "Conditional probability",
    3: "Reading a tree diagram",
    4: "Quick recap & practice",
}


def parse_chapters_json(raw: str | None) -> list[str]:
    """Decode custom chapters JSON stored on a LectureSession."""
    if not raw:
        return [DEFAULT_CHAPTER_TITLES[idx] for idx in sorted(DEFAULT_CHAPTER_TITLES)]
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list) and all(isinstance(item, str) for item in parsed) and parsed:
            return parsed
    except Exception:
        pass
    return [DEFAULT_CHAPTER_TITLES[idx] for idx in sorted(DEFAULT_CHAPTER_TITLES)]


def lecture_to_out(lecture: LectureSession) -> LectureOut:
    """Convert LectureSession ORM model to LectureOut with parsed chapter titles."""
    return LectureOut(
        id=lecture.id,
        institution_id=lecture.institution_id,
        course_id=lecture.course_id,
        title=lecture.title,
        mode=lecture.mode,
        instructor_name=lecture.instructor_name,
        participant_count=lecture.participant_count,
        join_code=lecture.join_code,
        chapters=parse_chapters_json(lecture.chapters_json),
        started_at=lecture.started_at,
        active=lecture.active,
    )


def _generate_join_code() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "".join(secrets.choice(alphabet) for _ in range(6))


class AnalyticsRepository:
    """Isolated async SQLAlchemy repository enforcing institution scope and k >= 5."""

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def get_user_by_email(self, institution_id: str, email: str) -> UserAccount | None:
        stmt = select(UserAccount).where(
            UserAccount.institution_id == institution_id,
            func.lower(UserAccount.email) == email.strip().lower(),
        )
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def get_user_by_student_id(self, institution_id: str, student_id: str) -> UserAccount | None:
        stmt = select(UserAccount).where(
            UserAccount.institution_id == institution_id,
            UserAccount.student_id == student_id.strip(),
        )
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def create_user_account(
        self,
        *,
        institution_id: str,
        email: str,
        user_name: str,
        role: str,
        student_id: str,
        password_hash: str,
    ) -> UserAccount:
        account = UserAccount(
            id=f"usr-{uuid4().hex[:10]}",
            institution_id=institution_id,
            email=email.strip().lower(),
            user_name=user_name.strip(),
            role=role,
            student_id=student_id,
            password_hash=password_hash,
            created_at=datetime.now(UTC),
        )
        self.db.add(account)
        await self.db.commit()
        await self.db.refresh(account)
        return account

    async def create_user_session(
        self,
        *,
        institution_id: str,
        user_name: str,
        email: str,
        role: str,
    ) -> UserSession:
        session = UserSession(
            id=f"sess-{uuid4().hex[:10]}",
            institution_id=institution_id,
            user_name=user_name,
            email=email.strip().lower(),
            role=role,
            started_at=datetime.now(UTC),
            active=True,
        )
        self.db.add(session)
        await self.db.commit()
        await self.db.refresh(session)
        return session

    async def list_user_sessions(self, institution_id: str) -> list[UserSession]:
        stmt = (
            select(UserSession)
            .where(UserSession.institution_id == institution_id)
            .order_by(UserSession.started_at.desc())
        )
        return list((await self.db.execute(stmt)).scalars().all())

    async def end_user_session(self, institution_id: str, session_id: str) -> UserSession | None:
        stmt = select(UserSession).where(
            UserSession.institution_id == institution_id,
            UserSession.id == session_id,
        )
        session = (await self.db.execute(stmt)).scalar_one_or_none()
        if session is None:
            return None
        session.active = False
        await self.db.commit()
        await self.db.refresh(session)
        return session

    async def get_lms_config(self, institution_id: str) -> LMSConfig | None:
        stmt = select(LMSConfig).where(LMSConfig.institution_id == institution_id)
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def get_admin_fairness(self, institution_id: str) -> AdminFairnessResponse:
        stmt = select(
            EngagementWindow.camera_active,
            EngagementWindow.occluded_flag,
            EngagementWindow.total_score,
        ).where(EngagementWindow.institution_id == institution_id)
        rows = (await self.db.execute(stmt)).all()

        cam_off_scores = [float(score) for cam, occ, score in rows if (not cam) or occ]
        cam_on_scores = [float(score) for cam, occ, score in rows if cam and not occ]

        def _cohort_group(label: str, scores: list[float]) -> FairnessGroupOut:
            if not scores:
                return FairnessGroupOut(title=label, value=0, total="0 / 0", windows=0)
            supported = sum(1 for s in scores if s >= 0.50)
            pct = int(round((supported / len(scores)) * 100))
            return FairnessGroupOut(
                title=label,
                value=pct,
                total=f"{supported} / {len(scores)}",
                windows=len(scores),
            )

        return AdminFairnessResponse(
            camera_off_windows=len(cam_off_scores),
            camera_on_windows=len(cam_on_scores),
            zero_penalty_compliance_pct=100,
            groups=[
                _cohort_group("Camera off", cam_off_scores),
                _cohort_group("Camera on", cam_on_scores),
            ],
        )

    async def upsert_lms_config(
        self,
        *,
        institution_id: str,
        provider: str,
        endpoint_url: str,
        connected: bool,
    ) -> LMSConfig:
        stmt = select(LMSConfig).where(LMSConfig.institution_id == institution_id)
        config = (await self.db.execute(stmt)).scalar_one_or_none()
        now = datetime.now(UTC)
        if config is None:
            config = LMSConfig(
                id=f"lms-{uuid4().hex[:8]}",
                institution_id=institution_id,
                provider=provider,
                endpoint_url=endpoint_url,
                connected=connected,
                last_synced_at=now if connected else None,
            )
            self.db.add(config)
        else:
            config.provider = provider
            config.endpoint_url = endpoint_url
            config.connected = connected
            config.last_synced_at = now if connected else config.last_synced_at
        await self.db.commit()
        await self.db.refresh(config)
        return config

    async def get_consent(self, institution_id: str, student_id: str) -> ConsentPreference:
        """Side-effect-free GET: returns default unticked preferences without writing to DB."""
        stmt = select(ConsentPreference).where(
            ConsentPreference.institution_id == institution_id,
            ConsentPreference.student_id == student_id,
        )
        record = (await self.db.execute(stmt)).scalar_one_or_none()
        if record is not None:
            return record
        return ConsentPreference(
            student_id=student_id,
            institution_id=institution_id,
            compass_playback_checks=False,
            anonymous_class_map=False,
            optional_camera_cues=False,
            remember_lesson_position=False,
            keep_practice_answers=False,
            retention_days=30,
            updated_at=datetime.now(UTC),
        )

    async def save_consent(self, institution_id: str, req: ConsentUpdateRequest) -> ConsentPreference:
        stmt = select(ConsentPreference).where(
            ConsentPreference.institution_id == institution_id,
            ConsentPreference.student_id == req.student_id,
        )
        record = (await self.db.execute(stmt)).scalar_one_or_none()
        now = datetime.now(UTC)
        if record is None:
            record = ConsentPreference(
                student_id=req.student_id,
                institution_id=institution_id,
                compass_playback_checks=bool(req.compass_playback_checks)
                if req.compass_playback_checks is not None
                else False,
                anonymous_class_map=bool(req.anonymous_class_map)
                if req.anonymous_class_map is not None
                else False,
                optional_camera_cues=bool(req.optional_camera_cues)
                if req.optional_camera_cues is not None
                else False,
                remember_lesson_position=bool(req.remember_lesson_position)
                if req.remember_lesson_position is not None
                else False,
                keep_practice_answers=bool(req.keep_practice_answers)
                if req.keep_practice_answers is not None
                else False,
                retention_days=req.retention_days if req.retention_days is not None else 30,
                updated_at=now,
            )
            self.db.add(record)
        else:
            if req.compass_playback_checks is not None:
                record.compass_playback_checks = req.compass_playback_checks
            if req.anonymous_class_map is not None:
                record.anonymous_class_map = req.anonymous_class_map
            if req.optional_camera_cues is not None:
                record.optional_camera_cues = req.optional_camera_cues
            if req.remember_lesson_position is not None:
                record.remember_lesson_position = req.remember_lesson_position
            if req.keep_practice_answers is not None:
                record.keep_practice_answers = req.keep_practice_answers
            if req.retention_days is not None:
                record.retention_days = req.retention_days
            record.updated_at = now
        await self.db.commit()
        await self.db.refresh(record)
        return record

    async def delete_student_data(self, institution_id: str, student_id: str) -> DeleteAllResponse:
        windows_res = await self.db.execute(
            delete(EngagementWindow).where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.student_id == student_id,
            )
        )
        polls_res = await self.db.execute(
            delete(PollResponse).where(
                PollResponse.institution_id == institution_id,
                PollResponse.student_id == student_id,
            )
        )
        consents_res = await self.db.execute(
            delete(ConsentPreference).where(
                ConsentPreference.institution_id == institution_id,
                ConsentPreference.student_id == student_id,
            )
        )
        enrollments_res = await self.db.execute(
            delete(CourseEnrollment).where(
                CourseEnrollment.institution_id == institution_id,
                CourseEnrollment.student_id == student_id,
            )
        )
        await self.db.execute(
            delete(PeerHint).where(
                PeerHint.institution_id == institution_id,
                PeerHint.student_id == student_id,
            )
        )
        await self.db.execute(
            delete(RecapItem).where(
                RecapItem.institution_id == institution_id,
                RecapItem.student_id == student_id,
            )
        )
        await self.db.execute(
            delete(ActivityEvent).where(
                ActivityEvent.institution_id == institution_id,
                ActivityEvent.student_id == student_id,
            )
        )
        await self.db.execute(
            delete(QuizAttempt).where(
                QuizAttempt.institution_id == institution_id,
                QuizAttempt.student_id == student_id,
            )
        )
        await self.db.commit()
        return DeleteAllResponse(
            student_id=student_id,
            deleted_windows=int(windows_res.rowcount or 0),
            deleted_poll_responses=int(polls_res.rowcount or 0),
            deleted_consents=int(consents_res.rowcount or 0),
            deleted_enrollments=int(enrollments_res.rowcount or 0),
        )

    async def record_engagement_window(
        self, institution_id: str, req: IngestWindowRequest
    ) -> EngagementWindow:
        scorer = get_engagement_scorer()
        scored = scorer.score(req)
        window = EngagementWindow(
            id=f"win-{uuid4().hex[:12]}",
            institution_id=institution_id,
            student_id=req.student_id,
            lecture_id=req.lecture_id,
            chapter_index=req.chapter_index,
            concept_id=req.concept_id,
            mode=req.mode,
            timestamp=datetime.now(UTC),
            visual_score=scored.visual_score,
            playback_score=scored.playback_score,
            interaction_score=scored.interaction_score,
            visual_contribution=scored.visual_contribution,
            playback_contribution=scored.playback_contribution,
            interaction_contribution=scored.interaction_contribution,
            total_score=scored.total_score,
            confidence=scored.confidence,
            camera_active=req.camera_active,
            occluded_flag=req.occluded_flag,
            compass_state=scored.compass_state,
            research_label=scored.research_label,
            drop_risk_pct=scored.drop_risk_pct,
            i_am_lost=req.i_am_lost,
            coding_runs=req.coding_runs,
            coding_errors=req.coding_errors,
            confidence_tap=req.confidence_tap,
            attempts=req.attempts,
            hints_used=req.hints_used,
            help_requests=req.help_requests,
            questions_asked=req.questions_asked,
            teach_back_score=req.teach_back_score,
            depth_level=req.depth_level,
            evidence_quality=scored.evidence_quality,
            recovered=req.recovered,
            video_position_sec=req.video_position_sec,
            shared_record=False,
            student_correction=None,
            consented_support=req.consented_support,
            support_note=req.support_note,
        )
        self.db.add(window)

        # Dynamically upsert a student-scoped RecapItem when a student struggles in a chapter
        if req.i_am_lost or scored.total_score < 0.55:
            existing_recap = (
                await self.db.execute(
                    select(RecapItem.id).where(
                        RecapItem.institution_id == institution_id,
                        RecapItem.student_id == req.student_id,
                        RecapItem.lecture_id == req.lecture_id,
                        RecapItem.chapter_index == req.chapter_index,
                    )
                )
            ).scalar_one_or_none()
            if existing_recap is None:
                lecture = await self.get_lecture(institution_id, req.lecture_id)
                if lecture is not None:
                    chapter_titles = parse_chapters_json(lecture.chapters_json)
                    ch_title = (
                        chapter_titles[req.chapter_index]
                        if 0 <= req.chapter_index < len(chapter_titles)
                        else req.concept_id or f"Concept {req.chapter_index + 1}"
                    )
                    pos_sec = req.video_position_sec if req.video_position_sec is not None else req.chapter_index * 300
                    ts_label = f"{pos_sec // 60:02d}:{pos_sec % 60:02d}"
                    self.db.add(
                        RecapItem(
                            id=f"recap-{uuid4().hex[:8]}",
                            institution_id=institution_id,
                            student_id=req.student_id,
                            lecture_id=req.lecture_id,
                            course_id=lecture.course_id,
                            chapter_index=req.chapter_index,
                            timestamp_label=ts_label,
                            title=ch_title,
                            note=f"Revisit '{ch_title}' from {lecture.title}: pause at {ts_label} and verify the key step with a quick check.",
                            flashcard_q=f"In '{ch_title}', what core rule or constraint drives the next step?",
                            flashcard_a=f"Identify the active boundary/condition in '{ch_title}' before applying the formula or transition.",
                        )
                    )

        await self.db.commit()
        await self.db.refresh(window)
        return window

    async def save_teach_back_evaluation(
        self,
        *,
        institution_id: str,
        student_id: str,
        lecture_id: str,
        chapter_index: int,
        concept_id: str | None,
        teach_back_score: float,
        depth_level: int,
    ) -> EngagementWindow:
        latest = await self.get_latest_student_window(institution_id, student_id, lecture_id=lecture_id)
        if latest is not None and latest.chapter_index == chapter_index:
            latest.teach_back_score = teach_back_score
            latest.depth_level = depth_level
            if concept_id:
                latest.concept_id = concept_id
            await self.db.commit()
            await self.db.refresh(latest)
            return latest

        req = IngestWindowRequest(
            student_id=student_id,
            lecture_id=lecture_id,
            chapter_index=chapter_index,
            concept_id=concept_id,
            mode="Recorded",
            visual_score=None,
            playback_score=0.80,
            interaction_score=max(0.65, teach_back_score),
            camera_active=False,
            occluded_flag=False,
            teach_back_score=teach_back_score,
            depth_level=depth_level,
            questions_asked=1,
        )
        return await self.record_engagement_window(institution_id, req)

    async def get_latest_student_window(
        self, institution_id: str, student_id: str, lecture_id: str | None = None
    ) -> EngagementWindow | None:
        stmt = select(EngagementWindow).where(
            EngagementWindow.institution_id == institution_id,
            EngagementWindow.student_id == student_id,
        )
        if lecture_id is not None:
            stmt = stmt.where(EngagementWindow.lecture_id == lecture_id)
        stmt = stmt.order_by(EngagementWindow.timestamp.desc()).limit(1)
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def get_student_overview(
        self, institution_id: str, student_id: str, lecture_id: str
    ) -> EngagementOverviewResponse:
        courses = await self.list_courses_mastery(institution_id, student_id=student_id)
        recap_items = await self.list_recap_items(
            institution_id, lecture_id=lecture_id, student_id=student_id
        )

        windows_stmt = (
            select(EngagementWindow)
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.student_id == student_id,
                EngagementWindow.lecture_id == lecture_id,
            )
            .order_by(EngagementWindow.timestamp.asc())
            .limit(40)
        )
        chronological_windows = list((await self.db.execute(windows_stmt)).scalars().all())
        lecture = await self.get_lecture(institution_id, lecture_id)
        chapter_titles = parse_chapters_json(lecture.chapters_json if lecture else None)

        if not chronological_windows:
            return EngagementOverviewResponse(
                student_id=student_id,
                lecture_id=lecture_id,
                has_data=False,
                compass_state=None,
                research_label=None,
                continuous_score=None,
                confidence=0,
                drop_risk_pct=None,
                drop_risk_label=None,
                zero_camera_penalty=True,
                shared_record=False,
                stored_10s_fields=STORED_10S_FIELDS,
                courses=courses,
                recap_pack=recap_items,
                revisit_clips=[],
                concept_journey=[],
                e1_e5_ladder=E1_E5_BENCHMARKS,
                benchmark_note="Calibrated on DAiSEE & OULAD reference splits; awaiting first live 10s window.",
                session_receipt=SessionReceiptOut(
                    collected="No 10s learning windows have been recorded yet for this account.",
                    inferred="Nothing inferred yet. Start a lesson check or coding practice to generate your Compass.",
                    visibility="Only you can see this companion.",
                    longest_sustained_windows=0,
                    teach_back_depth=None,
                ),
                last_updated=None,
            )

        latest = chronological_windows[-1]
        raw_scores = [float(w.total_score) for w in chronological_windows]
        smoothed = moving_average(raw_scores, window_size=3)[-1]
        sustained_streak = longest_sustained(raw_scores, threshold=0.70)
        sharp_drop = max_drop(raw_scores)

        derived_compass, derived_research, base_drop_risk = map_score_to_labels(
            smoothed,
            i_am_lost=latest.i_am_lost,
            mode=latest.mode,
            coding_errors=latest.coding_errors,
            coding_runs=latest.coding_runs,
            confidence_tap=latest.confidence_tap,
        )
        effective_compass: CompassState = (
            latest.student_correction  # type: ignore[assignment]
            if latest.student_correction
            else derived_compass
        )
        effective_drop_risk = min(98, base_drop_risk + int(round(sharp_drop * 15)))
        risk_band = "High" if effective_drop_risk >= 50 else "Moderate" if effective_drop_risk >= 25 else "Low"

        # Merge struggle/rewind intervals into clean Moments to Revisit clips
        tagged_intervals: list[tuple[int, int, int]] = []
        for win in chronological_windows:
            if win.i_am_lost or win.total_score < 0.62:
                center = (
                    win.video_position_sec
                    if win.video_position_sec is not None
                    else (win.chapter_index * 300) + 15
                )
                start_sec = max(0, center - 15)
                end_sec = center + 15
                tagged_intervals.append((start_sec, end_sec, win.chapter_index))

        merged_raw = merge_intervals([(s, e) for s, e, _ in tagged_intervals], allow_adjacent=True)
        revisit_clips = []
        for start_sec, end_sec in merged_raw:
            matched_ch = next(
                (ch for s, e, ch in tagged_intervals if s >= start_sec and e <= end_sec),
                start_sec // 300,
            )
            revisit_clips.append(
                RevisitClipOut(
                    start_sec=start_sec,
                    end_sec=end_sec,
                    chapter_index=matched_ch,
                    label=f"{start_sec // 60:02d}:{start_sec % 60:02d}–{end_sec // 60:02d}:{end_sec % 60:02d}",
                )
            )

        # Build Concept Journey from per-chapter real student windows (supports arbitrary chapter counts)
        by_chapter: dict[int, list[EngagementWindow]] = {}
        for win in chronological_windows:
            by_chapter.setdefault(win.chapter_index, []).append(win)

        concept_journey: list[ConceptJourneyPointOut] = []
        for idx, ch_title in enumerate(chapter_titles):
            ch_windows = by_chapter.get(idx, [])
            sec_stamp = idx * 300 + 130
            time_label = f"{sec_stamp // 60:02d}:{sec_stamp % 60:02d}"
            if ch_windows:
                last_w = ch_windows[-1]
                ch_compass = (
                    last_w.student_correction or last_w.compass_state
                )
                effort, understanding = mode_to_effort_understanding(ch_compass)  # type: ignore[arg-type]
                note = (
                    f"{len(ch_windows)} window(s) recorded · average score {round(sum(w.total_score for w in ch_windows) / len(ch_windows) * 100)}%."
                )
            else:
                ch_compass = None
                effort, understanding = None, None
                note = f"No windows captured yet for {ch_title}."

            concept_journey.append(
                ConceptJourneyPointOut(
                    chapter_index=idx,
                    time_label=time_label,
                    title=ch_title,
                    effort=effort,
                    understanding=understanding,
                    compass_state=ch_compass,  # type: ignore[arg-type]
                    note=note,
                )
            )

        depth_map = {1: "surface", 2: "procedural", 3: "conceptual"}
        latest_depth_val = next(
            (w.depth_level for w in reversed(chronological_windows) if w.depth_level in depth_map),
            0,
        )
        teach_back_depth = depth_map.get(latest_depth_val)

        return EngagementOverviewResponse(
            student_id=student_id,
            lecture_id=latest.lecture_id,
            has_data=True,
            compass_state=effective_compass,
            research_label=derived_research,
            continuous_score=round(smoothed, 4),
            confidence=latest.confidence,
            drop_risk_pct=effective_drop_risk,
            drop_risk_label=f"{risk_band} ({effective_drop_risk}%)",
            zero_camera_penalty=(not latest.camera_active) or latest.occluded_flag,
            shared_record=latest.shared_record,
            stored_10s_fields=STORED_10S_FIELDS,
            courses=courses,
            recap_pack=recap_items,
            revisit_clips=revisit_clips,
            concept_journey=concept_journey,
            e1_e5_ladder=E1_E5_BENCHMARKS,
            benchmark_note="Calibrated on DAiSEE & OULAD reference splits; live demo uses camera-free or on-device cues.",
            session_receipt=SessionReceiptOut(
                collected="10-second playback checkpoints, check confidence, and interaction counts (zero raw video).",
                inferred=f"Smoothed state: {effective_compass} (confidence {latest.confidence}%). Longest steady streak: {sustained_streak} window(s).",
                visibility="Shared with advisor preview" if latest.shared_record else "Private to your student account",
                longest_sustained_windows=sustained_streak,
                teach_back_depth=teach_back_depth,
            ),
            last_updated=latest.timestamp,
        )

    async def apply_student_correction(
        self,
        institution_id: str,
        student_id: str,
        req: EngagementCorrectionRequest,
    ) -> EngagementWindow | None:
        window = await self.get_latest_student_window(
            institution_id, student_id, lecture_id=req.lecture_id
        )
        if window is None:
            return None
        if req.corrected_state is not None:
            window.student_correction = req.corrected_state
            window.compass_state = req.corrected_state
        if req.share_record is not None:
            window.shared_record = req.share_record
        await self.db.commit()
        await self.db.refresh(window)
        return window

    async def list_courses_mastery(
        self, institution_id: str, student_id: str | None = None
    ) -> list[CourseMasteryOut]:
        stmt = select(Course).where(Course.institution_id == institution_id).order_by(Course.code)
        courses = list((await self.db.execute(stmt)).scalars().all())
        lec_stmt = (
            select(LectureSession)
            .where(LectureSession.institution_id == institution_id)
            .order_by(LectureSession.started_at.desc())
        )
        lectures = list((await self.db.execute(lec_stmt)).scalars().all())
        default_by_course: dict[str, str] = {}
        lecture_to_course: dict[str, str] = {}
        for lec in lectures:
            lecture_to_course[lec.id] = lec.course_id
            if lec.course_id not in default_by_course:
                default_by_course[lec.course_id] = lec.id

        mastered_chapters_by_course: dict[str, set[tuple[str, int]]] = {}
        has_any_student_windows = False
        if student_id:
            win_stmt = select(
                EngagementWindow.lecture_id,
                EngagementWindow.chapter_index,
                EngagementWindow.total_score,
                EngagementWindow.recovered,
                EngagementWindow.teach_back_score,
            ).where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.student_id == student_id,
            )
            win_rows = (await self.db.execute(win_stmt)).all()
            has_any_student_windows = len(win_rows) > 0
            for lec_id, ch_idx, score, recovered, tb_score in win_rows:
                c_id = lecture_to_course.get(lec_id)
                if not c_id:
                    continue
                if score >= 0.65 or recovered is True or (tb_score is not None and tb_score >= 0.65):
                    mastered_chapters_by_course.setdefault(c_id, set()).add((lec_id, ch_idx))

        result: list[CourseMasteryOut] = []
        for course in courses:
            live_mastered = len(mastered_chapters_by_course.get(course.id, set()))
            # For freshly registered accounts with windows only in live sessions, reflect real progress;
            # retain seeded baseline concepts for demo student or pre-activity catalog preview.
            if student_id and student_id != "stu-aarav" and has_any_student_windows:
                mastered_count = min(course.concepts_total, live_mastered)
            else:
                mastered_count = min(
                    course.concepts_total,
                    max(course.concepts_mastered, live_mastered)
                    if student_id == "stu-aarav"
                    else (live_mastered if has_any_student_windows else 0),
                )
            result.append(
                CourseMasteryOut(
                    course_id=course.id,
                    code=course.code,
                    title=course.title,
                    concepts_mastered=mastered_count,
                    concepts_total=course.concepts_total,
                    instructor_name=course.instructor_name,
                    mastery_pct=int(round((mastered_count / max(1, course.concepts_total)) * 100)),
                    default_lecture_id=default_by_course.get(course.id),
                )
            )
        return result

    async def list_recap_items(
        self,
        institution_id: str,
        lecture_id: str | None = None,
        student_id: str | None = None,
    ) -> list[RecapItemOut]:
        stmt = select(RecapItem).where(RecapItem.institution_id == institution_id)
        if lecture_id is not None:
            stmt = stmt.where(RecapItem.lecture_id == lecture_id)
        if student_id is not None:
            stmt = stmt.where(
                or_(RecapItem.student_id.is_(None), RecapItem.student_id == student_id)
            )
        else:
            stmt = stmt.where(RecapItem.student_id.is_(None))
        stmt = stmt.order_by(RecapItem.chapter_index.asc())
        items = list((await self.db.execute(stmt)).scalars().all())
        return [RecapItemOut.model_validate(item) for item in items]

    async def list_lectures(self, institution_id: str) -> list[LectureOut]:
        stmt = (
            select(LectureSession)
            .where(LectureSession.institution_id == institution_id)
            .order_by(LectureSession.started_at.desc())
        )
        lectures = list((await self.db.execute(stmt)).scalars().all())
        return [lecture_to_out(item) for item in lectures]

    async def get_lecture(self, institution_id: str, lecture_id: str) -> LectureSession | None:
        stmt = select(LectureSession).where(
            LectureSession.institution_id == institution_id,
            LectureSession.id == lecture_id,
        )
        return (await self.db.execute(stmt)).scalar_one_or_none()

    async def create_lecture(self, institution_id: str, req: LectureCreateRequest) -> LectureOut:
        join_code = _generate_join_code()
        # Avoid unlikely join_code collisions
        for _ in range(5):
            exists = (
                await self.db.execute(
                    select(LectureSession.id).where(LectureSession.join_code == join_code)
                )
            ).scalar_one_or_none()
            if exists is None:
                break
            join_code = _generate_join_code()

        chapters = req.chapters or [DEFAULT_CHAPTER_TITLES[idx] for idx in sorted(DEFAULT_CHAPTER_TITLES)]
        lecture = LectureSession(
            id=f"lec-{uuid4().hex[:8]}",
            institution_id=institution_id,
            course_id=req.course_id,
            title=req.title,
            mode=req.mode,
            instructor_name=req.instructor_name,
            participant_count=req.participant_count,
            join_code=join_code,
            chapters_json=json.dumps(chapters),
            started_at=datetime.now(UTC),
            active=True,
        )
        self.db.add(lecture)
        await self.db.commit()
        await self.db.refresh(lecture)
        return lecture_to_out(lecture)

    async def join_lecture_by_code(
        self, institution_id: str, student_id: str, join_code: str
    ) -> tuple[bool, LectureOut] | None:
        normalized = join_code.strip().upper()
        stmt = select(LectureSession).where(
            LectureSession.institution_id == institution_id,
            func.upper(LectureSession.join_code) == normalized,
        )
        lecture = (await self.db.execute(stmt)).scalar_one_or_none()
        if lecture is None:
            return None

        existing = (
            await self.db.execute(
                select(CourseEnrollment).where(
                    CourseEnrollment.institution_id == institution_id,
                    CourseEnrollment.student_id == student_id,
                    CourseEnrollment.lecture_id == lecture.id,
                )
            )
        ).scalar_one_or_none()

        newly_enrolled = False
        if existing is None:
            enrollment = CourseEnrollment(
                id=f"enr-{uuid4().hex[:10]}",
                institution_id=institution_id,
                student_id=student_id,
                course_id=lecture.course_id,
                lecture_id=lecture.id,
                joined_at=datetime.now(UTC),
            )
            self.db.add(enrollment)
            lecture.participant_count = max(1, lecture.participant_count + 1)
            newly_enrolled = True
            try:
                await self.db.commit()
                await self.db.refresh(lecture)
            except IntegrityError:
                # Concurrent duplicate join request (e.g. React StrictMode double-effect)
                await self.db.rollback()
                newly_enrolled = False
                lecture = (await self.db.execute(stmt)).scalar_one()

        return newly_enrolled, lecture_to_out(lecture)

    async def get_class_dashboard(
        self, institution_id: str, lecture_id: str
    ) -> ClassDashboardResponse | None:
        settings = get_settings()
        min_k = max(5, settings.min_privacy_group_size)

        lecture = await self.get_lecture(institution_id, lecture_id)
        if lecture is None:
            return None

        course = (
            await self.db.execute(
                select(Course).where(
                    Course.institution_id == institution_id,
                    Course.id == lecture.course_id,
                )
            )
        ).scalar_one_or_none()

        chapter_titles = parse_chapters_json(lecture.chapters_json)

        # Distinct student count per chapter prevents single-student spam from bypassing k >= 5
        lost_stmt = (
            select(
                EngagementWindow.chapter_index,
                func.count(EngagementWindow.id).label("total_windows"),
                func.count(
                    func.distinct(
                        case(
                            (EngagementWindow.i_am_lost.is_(True), EngagementWindow.student_id),
                            else_=None,
                        )
                    )
                ).label("distinct_lost_students"),
            )
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.lecture_id == lecture_id,
            )
            .group_by(EngagementWindow.chapter_index)
            .order_by(EngagementWindow.chapter_index.asc())
        )
        rows = (await self.db.execute(lost_stmt)).all()

        lost_map: list[ChapterLostSummary] = []
        hottest_topic: str | None = None
        hottest_count = 0

        for chapter_idx, total_windows, distinct_lost in rows:
            title = (
                chapter_titles[chapter_idx]
                if 0 <= chapter_idx < len(chapter_titles)
                else f"Topic {chapter_idx + 1}"
            )
            visible = int(distinct_lost or 0) >= min_k
            if visible and int(distinct_lost or 0) > hottest_count:
                hottest_count = int(distinct_lost or 0)
                hottest_topic = title

            lost_map.append(
                ChapterLostSummary(
                    chapter_index=chapter_idx,
                    title=title,
                    total_windows=int(total_windows or 0),
                    reported_lost=int(distinct_lost or 0) if visible else None,
                    visible=visible,
                    status=(
                        f"{distinct_lost} students marked lost"
                        if visible
                        else f"Hidden below {min_k}-student threshold"
                    ),
                )
            )

        # Compute latest Compass state per distinct student so a learner is never double-counted
        latest_states_stmt = (
            select(EngagementWindow.student_id, EngagementWindow.compass_state)
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.lecture_id == lecture_id,
            )
            .order_by(EngagementWindow.timestamp.asc())
        )
        latest_by_student: dict[str, str] = {}
        for s_id, state in (await self.db.execute(latest_states_stmt)).all():
            latest_by_student[s_id] = state
        compass_dist: dict[str, int] = {}
        for state in latest_by_student.values():
            compass_dist[state] = compass_dist.get(state, 0) + 1

        # Dynamic 5-step drop risk forecast derived from real window trends & DSA max_drop
        risk_stmt = (
            select(EngagementWindow.drop_risk_pct, EngagementWindow.total_score)
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.lecture_id == lecture_id,
            )
            .order_by(EngagementWindow.timestamp.asc())
            .limit(40)
        )
        risk_rows = (await self.db.execute(risk_stmt)).all()
        if not risk_rows:
            drop_forecast_pct = [0, 0, 0, 0, 0]
        else:
            raw_risks = [float(r[0]) for r in risk_rows]
            raw_scores = [float(r[1]) for r in risk_rows]
            smoothed_risks = moving_average(raw_risks, window_size=3)
            sharp_drop_bonus = int(round(max_drop(raw_scores) * 18))
            tail = smoothed_risks[-5:]
            while len(tail) < 5:
                tail.insert(0, tail[0])
            drop_forecast_pct = [
                max(0, min(100, int(round(val + (idx * 0.5) + sharp_drop_bonus * 0.25))))
                for idx, val in enumerate(tail)
            ]

        support_stmt = (
            select(EngagementWindow)
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.lecture_id == lecture_id,
                EngagementWindow.consented_support.is_(True),
                EngagementWindow.support_note.is_not(None),
            )
            .order_by(EngagementWindow.timestamp.desc())
            .limit(24)
        )
        raw_support_windows = list((await self.db.execute(support_stmt)).scalars().all())
        win_by_id = {w.id: w for w in raw_support_windows}
        least_pairs = k_least_engaged([(w.id, w.total_score) for w in raw_support_windows], k=6)
        support_windows = [win_by_id[wid] for wid, _ in least_pairs if wid in win_by_id]

        def _support_factors(win: EngagementWindow) -> tuple[str, str]:
            positive = (
                "Rebounded with sandbox test pass"
                if win.recovered is True
                else f"Self-checked confidence ({win.confidence_tap}/4)"
                if win.confidence_tap is not None
                else "Steady playback engagement"
                if win.playback_score >= 0.7
                else "Active concept check attempts"
            )
            friction = (
                f"{win.coding_errors} coding test error(s) before fix"
                if win.coding_errors > 0
                else "Marked lost during concept explanation"
                if win.i_am_lost
                else "Multiple rewinds / pause spikes"
            )
            return positive, friction

        support_list = []
        for idx, win in enumerate(support_windows):
            pos_factor, fric_factor = _support_factors(win)
            support_list.append(
                SupportEntryOut(
                    code=f"L{idx + 1:02d}",
                    chapter_index=win.chapter_index,
                    window=f"Min {(win.chapter_index * 4) + 2}:00",
                    issue=win.support_note or "Requested help check-in",
                    positive_factor=pos_factor,
                    friction_factor=fric_factor,
                    positive_strength=max(35, min(95, int(round(win.interaction_score * 100)))),
                    friction_strength=max(20, min(90, int(round((1.0 - win.playback_score) * 100)))),
                )
            )

        # Window-max over visible struggle counts + merge_intervals for privacy-safe struggle clips
        visible_chapters = [ch for ch in lost_map if ch.visible and ch.reported_lost is not None]
        lost_series = [float(ch.reported_lost or 0) for ch in visible_chapters]
        peak_window = window_max(lost_series, window_size=2)[-1] if lost_series else 0.0

        visible_chapter_set = {ch.chapter_index for ch in visible_chapters}
        tagged_cohort: list[tuple[int, int, int]] = []
        if visible_chapter_set:
            lost_win_stmt = (
                select(EngagementWindow.chapter_index, EngagementWindow.video_position_sec)
                .where(
                    EngagementWindow.institution_id == institution_id,
                    EngagementWindow.lecture_id == lecture_id,
                    EngagementWindow.i_am_lost.is_(True),
                    EngagementWindow.chapter_index.in_(visible_chapter_set),
                )
            )
            for ch_idx, vpos in (await self.db.execute(lost_win_stmt)).all():
                center = vpos if vpos is not None else (ch_idx * 300) + 20
                start_s = max(0, center - 15)
                tagged_cohort.append((start_s, center + 15, ch_idx))
        merged_struggle_clips = []
        for s, e in merge_intervals([(a, b) for a, b, _ in tagged_cohort], allow_adjacent=True):
            ch_match = next((ch for a, b, ch in tagged_cohort if a >= s and b <= e), s // 300)
            merged_struggle_clips.append(
                RevisitClipOut(
                    start_sec=s,
                    end_sec=e,
                    chapter_index=ch_match,
                    label=f"{s // 60:02d}:{s % 60:02d}–{e // 60:02d}:{e % 60:02d}",
                )
            )

        recovery_stmt = (
            select(EngagementWindow.recovered)
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.lecture_id == lecture_id,
                EngagementWindow.recovered.is_not(None),
            )
        )
        recovery_flags = list((await self.db.execute(recovery_stmt)).scalars().all())
        recovered_pct = (
            int(round((sum(1 for flag in recovery_flags if flag) / len(recovery_flags)) * 100))
            if recovery_flags
            else None
        )

        polls_count = int(
            (
                await self.db.execute(
                    select(func.count(LivePoll.id)).where(
                        LivePoll.institution_id == institution_id,
                        LivePoll.lecture_id == lecture_id,
                    )
                )
            ).scalar_one()
            or 0
        )

        recommendation = (
            f"Pause for a 60s worked example on '{hottest_topic}' ({hottest_count} distinct students flagged lost; sliding peak {int(round(peak_window))})."
            if hottest_topic
            else "Class signal is steady — run a 20s concept check before moving to the next chapter."
        )

        return ClassDashboardResponse(
            lecture=lecture_to_out(lecture),
            lecture_id=lecture.id,
            lecture_title=lecture.title,
            course_code=course.code if course else "COURSE",
            total_participants=lecture.participant_count,
            participant_count=lecture.participant_count,
            privacy_threshold=min_k,
            compass_breakdown=compass_dist,
            do_next_recommendation=recommendation,
            lost_moment_map=lost_map,
            drop_forecast_pct=drop_forecast_pct,
            polls_count=polls_count,
            recovered_pct=recovered_pct,
            merged_struggle_clips=merged_struggle_clips,
            support_list=support_list,
        )

    async def create_poll(self, institution_id: str, req: PollBroadcastRequest) -> PollOut:
        await self.db.execute(
            update(LivePoll)
            .where(
                LivePoll.institution_id == institution_id,
                LivePoll.lecture_id == req.lecture_id,
                LivePoll.active.is_(True),
            )
            .values(active=False)
        )
        now = datetime.now(UTC)
        poll = LivePoll(
            id=f"poll-{uuid4().hex[:8]}",
            institution_id=institution_id,
            lecture_id=req.lecture_id,
            question=req.question,
            options_json=json.dumps(req.options),
            duration_seconds=req.duration_seconds,
            active=True,
            created_at=now,
            expires_at=now + timedelta(seconds=req.duration_seconds),
        )
        self.db.add(poll)
        await self.db.commit()
        await self.db.refresh(poll)
        return PollOut(
            id=poll.id,
            lecture_id=poll.lecture_id,
            question=poll.question,
            options=req.options,
            duration_seconds=poll.duration_seconds,
            active=poll.active,
            created_at=poll.created_at,
            expires_at=poll.expires_at,
        )

    async def get_active_poll(self, institution_id: str, lecture_id: str) -> PollOut | None:
        stmt = (
            select(LivePoll)
            .where(
                LivePoll.institution_id == institution_id,
                LivePoll.lecture_id == lecture_id,
                LivePoll.active.is_(True),
            )
            .order_by(LivePoll.created_at.desc())
            .limit(1)
        )
        poll = (await self.db.execute(stmt)).scalar_one_or_none()
        if poll is None:
            return None
        expires_at = (
            poll.expires_at.replace(tzinfo=UTC)
            if poll.expires_at.tzinfo is None
            else poll.expires_at
        )
        if expires_at <= datetime.now(UTC):
            poll.active = False
            await self.db.commit()
            return None
        return PollOut(
            id=poll.id,
            lecture_id=poll.lecture_id,
            question=poll.question,
            options=json.loads(poll.options_json),
            duration_seconds=poll.duration_seconds,
            active=poll.active,
            created_at=poll.created_at,
            expires_at=poll.expires_at,
        )

    async def record_poll_response(
        self, institution_id: str, poll_id: str, req: PollRespondRequest
    ) -> tuple[LivePoll, PollResponse] | None:
        poll = (
            await self.db.execute(
                select(LivePoll).where(
                    LivePoll.institution_id == institution_id,
                    LivePoll.id == poll_id,
                )
            )
        ).scalar_one_or_none()
        if poll is None:
            return None

        existing_resp = (
            await self.db.execute(
                select(PollResponse).where(
                    PollResponse.institution_id == institution_id,
                    PollResponse.poll_id == poll_id,
                    PollResponse.student_id == req.student_id,
                )
            )
        ).scalar_one_or_none()

        if existing_resp is not None:
            existing_resp.choice = req.choice
            existing_resp.confidence = req.confidence
            existing_resp.created_at = datetime.now(UTC)
            resp = existing_resp
        else:
            resp = PollResponse(
                id=f"presp-{uuid4().hex[:10]}",
                institution_id=institution_id,
                poll_id=poll_id,
                student_id=req.student_id,
                choice=req.choice,
                confidence=req.confidence,
                created_at=datetime.now(UTC),
            )
            self.db.add(resp)
        await self.db.commit()
        await self.db.refresh(resp)
        return poll, resp

    async def count_distinct_lost_students(
        self, institution_id: str, lecture_id: str, chapter_index: int
    ) -> int:
        stmt = select(func.count(func.distinct(EngagementWindow.student_id))).where(
            EngagementWindow.institution_id == institution_id,
            EngagementWindow.lecture_id == lecture_id,
            EngagementWindow.chapter_index == chapter_index,
            EngagementWindow.i_am_lost.is_(True),
        )
        return int((await self.db.execute(stmt)).scalar_one() or 0)

    async def student_has_confident_check(
        self, institution_id: str, lecture_id: str, student_id: str
    ) -> bool:
        win_stmt = (
            select(EngagementWindow.id)
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.lecture_id == lecture_id,
                EngagementWindow.student_id == student_id,
                EngagementWindow.confidence_tap >= 3,
                EngagementWindow.i_am_lost.is_(False),
            )
            .limit(1)
        )
        if (await self.db.execute(win_stmt)).scalar_one_or_none() is not None:
            return True

        poll_stmt = (
            select(PollResponse.id)
            .join(LivePoll, LivePoll.id == PollResponse.poll_id)
            .where(
                PollResponse.institution_id == institution_id,
                LivePoll.lecture_id == lecture_id,
                PollResponse.student_id == student_id,
                PollResponse.confidence >= 3,
            )
            .limit(1)
        )
        return (await self.db.execute(poll_stmt)).scalar_one_or_none() is not None

    async def list_peer_hints(
        self, institution_id: str, lecture_id: str, chapter_index: int
    ) -> PeerHintListResponse:
        min_k = max(5, get_settings().min_privacy_group_size)
        distinct_lost = await self.count_distinct_lost_students(
            institution_id, lecture_id, chapter_index
        )
        if distinct_lost < min_k:
            return PeerHintListResponse(
                lecture_id=lecture_id,
                chapter_index=chapter_index,
                unlocked=False,
                distinct_lost_students=0,
                min_privacy_group_size=min_k,
                hints=[],
            )

        stmt = (
            select(PeerHint)
            .where(
                PeerHint.institution_id == institution_id,
                PeerHint.lecture_id == lecture_id,
                PeerHint.chapter_index == chapter_index,
            )
            .order_by(PeerHint.created_at.desc())
            .limit(8)
        )
        rows = list((await self.db.execute(stmt)).scalars().all())
        return PeerHintListResponse(
            lecture_id=lecture_id,
            chapter_index=chapter_index,
            unlocked=True,
            distinct_lost_students=distinct_lost,
            min_privacy_group_size=min_k,
            hints=[
                PeerHintOut(
                    id=item.id,
                    lecture_id=item.lecture_id,
                    chapter_index=item.chapter_index,
                    concept_id=item.concept_id,
                    hint_text=item.hint_text,
                    created_at=item.created_at,
                )
                for item in rows
            ],
        )

    async def create_peer_hint(
        self,
        *,
        institution_id: str,
        lecture_id: str,
        student_id: str,
        req: PeerHintCreateRequest,
    ) -> PeerHintOut:
        # Strip emails/mentions/URLs/phone digits to enforce zero PII in peer hints
        sanitized = re.sub(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", "[redacted]", req.hint_text)
        sanitized = re.sub(r"https?://\S+", "[link]", sanitized)
        sanitized = re.sub(r"@[A-Za-z0-9_]+", "[peer]", sanitized)
        sanitized = re.sub(r"(?:\+?\d[\d\s-]{7,}\d)", "[redacted]", sanitized).strip()

        hint = PeerHint(
            id=f"phint-{uuid4().hex[:8]}",
            institution_id=institution_id,
            lecture_id=lecture_id,
            chapter_index=req.chapter_index,
            concept_id=req.concept_id,
            student_id=student_id,
            hint_text=sanitized[:200],
            created_at=datetime.now(UTC),
        )
        self.db.add(hint)
        await self.db.commit()
        await self.db.refresh(hint)
        return PeerHintOut(
            id=hint.id,
            lecture_id=hint.lecture_id,
            chapter_index=hint.chapter_index,
            concept_id=hint.concept_id,
            hint_text=hint.hint_text,
            created_at=hint.created_at,
        )
