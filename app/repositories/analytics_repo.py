from datetime import UTC, datetime, timedelta
import json
import secrets
from uuid import uuid4

from sqlalchemy import case, delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.domain import (
    ConsentPreference,
    Course,
    CourseEnrollment,
    EngagementWindow,
    LMSConfig,
    LectureSession,
    LivePoll,
    PollResponse,
    RecapItem,
    UserAccount,
    UserSession,
)
from app.schemas.api import (
    ChapterLostSummary,
    ClassDashboardResponse,
    CompassState,
    ConsentUpdateRequest,
    CourseMasteryOut,
    DeleteAllResponse,
    EngagementCorrectionRequest,
    EngagementOverviewResponse,
    IngestWindowRequest,
    LectureCreateRequest,
    LectureOut,
    PollBroadcastRequest,
    PollOut,
    PollRespondRequest,
    RecapItemOut,
    SessionReceiptOut,
    SupportEntryOut,
)
from app.services.analytics_dsa import max_drop, moving_average
from app.services.engagement_engine import (
    E1_E5_BENCHMARKS,
    STORED_10S_FIELDS,
    get_engagement_scorer,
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
            shared_record=False,
            student_correction=None,
            consented_support=req.consented_support,
            support_note=req.support_note,
        )
        self.db.add(window)
        await self.db.commit()
        await self.db.refresh(window)
        return window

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
        courses = await self.list_courses_mastery(institution_id)
        recap_items = await self.list_recap_items(institution_id, lecture_id=lecture_id)

        windows_stmt = (
            select(EngagementWindow)
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.student_id == student_id,
                EngagementWindow.lecture_id == lecture_id,
            )
            .order_by(EngagementWindow.timestamp.desc())
            .limit(12)
        )
        recent_windows = list((await self.db.execute(windows_stmt)).scalars().all())
        if not recent_windows:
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
                e1_e5_ladder=E1_E5_BENCHMARKS,
                benchmark_note="Calibrated on DAiSEE & OULAD reference splits; awaiting first live 10s window.",
                session_receipt=SessionReceiptOut(
                    collected="No 10s learning windows have been recorded yet for this account.",
                    inferred="Nothing inferred yet. Start a lesson check or coding practice to generate your Compass.",
                    visibility="Only you can see this companion.",
                ),
                last_updated=None,
            )

        latest = recent_windows[0]
        chronological_scores = [w.total_score for w in reversed(recent_windows)]
        smoothed = moving_average(chronological_scores, window_size=3)[-1]
        effective_compass: CompassState = (
            latest.student_correction  # type: ignore[assignment]
            if latest.student_correction
            else latest.compass_state
        )
        risk_band = "High" if latest.drop_risk_pct >= 50 else "Moderate" if latest.drop_risk_pct >= 25 else "Low"

        return EngagementOverviewResponse(
            student_id=student_id,
            lecture_id=latest.lecture_id,
            has_data=True,
            compass_state=effective_compass,
            research_label=latest.research_label,  # type: ignore[arg-type]
            continuous_score=round(smoothed, 4),
            confidence=latest.confidence,
            drop_risk_pct=latest.drop_risk_pct,
            drop_risk_label=f"{risk_band} ({latest.drop_risk_pct}%)",
            zero_camera_penalty=(not latest.camera_active) or latest.occluded_flag,
            shared_record=latest.shared_record,
            stored_10s_fields=STORED_10S_FIELDS,
            courses=courses,
            recap_pack=recap_items,
            e1_e5_ladder=E1_E5_BENCHMARKS,
            benchmark_note="Calibrated on DAiSEE & OULAD reference splits; live demo uses camera-free or on-device cues.",
            session_receipt=SessionReceiptOut(
                collected="10-second playback checkpoints, check confidence, and interaction counts (zero raw video).",
                inferred=f"Current state: {effective_compass} (confidence {latest.confidence}%). Not a grade.",
                visibility="Shared with advisor preview" if latest.shared_record else "Private to your student account",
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

    async def list_courses_mastery(self, institution_id: str) -> list[CourseMasteryOut]:
        stmt = select(Course).where(Course.institution_id == institution_id).order_by(Course.code)
        courses = list((await self.db.execute(stmt)).scalars().all())
        lec_stmt = (
            select(LectureSession)
            .where(LectureSession.institution_id == institution_id)
            .order_by(LectureSession.started_at.desc())
        )
        lectures = list((await self.db.execute(lec_stmt)).scalars().all())
        default_by_course: dict[str, str] = {}
        for lec in lectures:
            if lec.course_id not in default_by_course:
                default_by_course[lec.course_id] = lec.id

        return [
            CourseMasteryOut(
                course_id=course.id,
                code=course.code,
                title=course.title,
                concepts_mastered=course.concepts_mastered,
                concepts_total=course.concepts_total,
                instructor_name=course.instructor_name,
                mastery_pct=int(
                    round((course.concepts_mastered / max(1, course.concepts_total)) * 100)
                ),
                default_lecture_id=default_by_course.get(course.id),
            )
            for course in courses
        ]

    async def list_recap_items(
        self, institution_id: str, lecture_id: str | None = None
    ) -> list[RecapItemOut]:
        stmt = select(RecapItem).where(RecapItem.institution_id == institution_id)
        if lecture_id is not None:
            stmt = stmt.where(RecapItem.lecture_id == lecture_id)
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
            await self.db.commit()
            await self.db.refresh(lecture)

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

        compass_stmt = (
            select(
                EngagementWindow.compass_state,
                func.count(func.distinct(EngagementWindow.student_id)),
            )
            .where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.lecture_id == lecture_id,
            )
            .group_by(EngagementWindow.compass_state)
        )
        compass_dist: dict[str, int] = {
            state: int(cnt) for state, cnt in (await self.db.execute(compass_stmt)).all()
        }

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
            .limit(6)
        )
        support_windows = list((await self.db.execute(support_stmt)).scalars().all())
        support_list = [
            SupportEntryOut(
                code=f"L{idx + 1:02d}",
                chapter_index=win.chapter_index,
                window=f"Min {(win.chapter_index * 4) + 2}:00",
                issue=win.support_note or "Requested help check-in",
                positive_factor="Playback & check completion",
                friction_factor="Concept transition pace",
                positive_strength=max(35, min(95, int(round(win.interaction_score * 100)))),
                friction_strength=max(20, min(90, int(round((1.0 - win.playback_score) * 100)))),
            )
            for idx, win in enumerate(support_windows)
        ]

        recommendation = (
            f"Pause for a 60s worked example on '{hottest_topic}' ({hottest_count} distinct students flagged lost)."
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
            support_list=support_list,
        )

    async def create_poll(self, institution_id: str, req: PollBroadcastRequest) -> PollOut:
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
    ) -> PollResponse | None:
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
        return resp
