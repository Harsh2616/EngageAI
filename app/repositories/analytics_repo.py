import json
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.models.domain import (
    ConsentPreference,
    Course,
    EngagementWindow,
    LMSConfig,
    LectureSession,
    LivePoll,
    PollResponse,
    RecapItem,
    UserSession,
)
from app.schemas.api import (
    ChapterLostSummary,
    ClassDashboardResponse,
    ConsentUpdateRequest,
    CourseMasteryOut,
    DeleteAllResponse,
    EngagementCorrectionRequest,
    IngestWindowRequest,
    LMSConnectRequest,
    LectureCreateRequest,
    LectureOut,
    PollBroadcastRequest,
    PollOut,
    PollRespondRequest,
    RecapItemOut,
    SupportEntryOut,
)
from app.services.engagement_engine import EngagementEvaluation

CHAPTER_TITLES = [
    "One marble at a time",
    "Independent events",
    "Conditional probability",
    "Reading a tree diagram",
    "Putting it together",
]


class AnalyticsRepository:
    """Isolated async data access layer with server-side k >= 5 privacy masking."""

    def __init__(self, db: AsyncSession, institution_id: str | None = None) -> None:
        settings = get_settings()
        self.db = db
        self.institution_id = institution_id or settings.institution_id
        self.min_group_size = settings.min_privacy_group_size

    async def create_user_session(self, user_name: str, email: str, role: str) -> UserSession:
        session = UserSession(
            id=f"sess-{uuid.uuid4().hex[:10]}",
            institution_id=self.institution_id,
            user_name=user_name,
            email=email,
            role=role,
            active=True,
        )
        self.db.add(session)
        await self.db.commit()
        await self.db.refresh(session)
        return session

    async def list_user_sessions(self) -> list[UserSession]:
        stmt = (
            select(UserSession)
            .where(UserSession.institution_id == self.institution_id)
            .order_by(UserSession.started_at.desc())
        )
        return list((await self.db.scalars(stmt)).all())

    async def end_user_session(self, session_id: str) -> UserSession | None:
        stmt = select(UserSession).where(
            UserSession.id == session_id,
            UserSession.institution_id == self.institution_id,
        )
        record = await self.db.scalar(stmt)
        if record is None:
            return None
        record.active = False
        await self.db.commit()
        await self.db.refresh(record)
        return record

    async def upsert_lms_config(self, payload: LMSConnectRequest) -> LMSConfig:
        stmt = select(LMSConfig).where(LMSConfig.institution_id == self.institution_id)
        record = await self.db.scalar(stmt)
        now = datetime.now(UTC) if payload.connected else None
        if record is None:
            record = LMSConfig(
                id=f"lms-{uuid.uuid4().hex[:8]}",
                institution_id=self.institution_id,
                provider=payload.provider,
                endpoint_url=payload.endpoint_url,
                connected=payload.connected,
                last_synced_at=now,
            )
            self.db.add(record)
        else:
            record.provider = payload.provider
            record.endpoint_url = payload.endpoint_url
            record.connected = payload.connected
            record.last_synced_at = now
        await self.db.commit()
        await self.db.refresh(record)
        return record

    async def get_consent(self, student_id: str) -> ConsentPreference:
        stmt = select(ConsentPreference).where(
            ConsentPreference.student_id == student_id,
            ConsentPreference.institution_id == self.institution_id,
        )
        record = await self.db.scalar(stmt)
        if record is None:
            record = ConsentPreference(
                student_id=student_id,
                institution_id=self.institution_id,
                compass_playback_checks=False,
                anonymous_class_map=False,
                optional_camera_cues=False,
                retention_days=30,
            )
            self.db.add(record)
            await self.db.commit()
            await self.db.refresh(record)
        return record

    async def save_consent(self, payload: ConsentUpdateRequest) -> ConsentPreference:
        stmt = select(ConsentPreference).where(
            ConsentPreference.student_id == payload.student_id,
            ConsentPreference.institution_id == self.institution_id,
        )
        record = await self.db.scalar(stmt)
        if record is None:
            record = ConsentPreference(
                student_id=payload.student_id,
                institution_id=self.institution_id,
                compass_playback_checks=payload.compass_playback_checks,
                anonymous_class_map=payload.anonymous_class_map,
                optional_camera_cues=payload.optional_camera_cues,
                retention_days=payload.retention_days,
            )
            self.db.add(record)
        else:
            record.compass_playback_checks = payload.compass_playback_checks
            record.anonymous_class_map = payload.anonymous_class_map
            record.optional_camera_cues = payload.optional_camera_cues
            record.retention_days = payload.retention_days
            record.updated_at = datetime.now(UTC)
        await self.db.commit()
        await self.db.refresh(record)
        return record

    async def delete_student_data(self, student_id: str) -> DeleteAllResponse:
        win_res = await self.db.execute(
            delete(EngagementWindow).where(
                EngagementWindow.student_id == student_id,
                EngagementWindow.institution_id == self.institution_id,
            )
        )
        poll_res = await self.db.execute(
            delete(PollResponse).where(
                PollResponse.student_id == student_id,
                PollResponse.institution_id == self.institution_id,
            )
        )
        consent_res = await self.db.execute(
            delete(ConsentPreference).where(
                ConsentPreference.student_id == student_id,
                ConsentPreference.institution_id == self.institution_id,
            )
        )
        await self.db.commit()
        return DeleteAllResponse(
            student_id=student_id,
            deleted_windows=win_res.rowcount or 0,
            deleted_poll_responses=poll_res.rowcount or 0,
            deleted_consents=consent_res.rowcount or 0,
        )

    async def record_engagement_window(
        self,
        payload: IngestWindowRequest,
        evaluation: EngagementEvaluation,
    ) -> EngagementWindow:
        window = EngagementWindow(
            id=f"win-{uuid.uuid4().hex[:12]}",
            institution_id=self.institution_id,
            student_id=payload.student_id,
            lecture_id=payload.lecture_id,
            chapter_index=payload.chapter_index,
            mode=payload.mode,
            visual_score=evaluation.visual_score,
            playback_score=evaluation.playback_score,
            interaction_score=evaluation.interaction_score,
            visual_contribution=evaluation.visual_contribution,
            playback_contribution=evaluation.playback_contribution,
            interaction_contribution=evaluation.interaction_contribution,
            total_score=evaluation.total_score,
            confidence=evaluation.confidence,
            camera_active=payload.camera_active and not payload.occluded_flag,
            occluded_flag=payload.occluded_flag,
            compass_state=evaluation.compass_state,
            research_label=evaluation.research_label,
            drop_risk_pct=evaluation.drop_risk_pct,
            i_am_lost=payload.i_am_lost,
            coding_runs=payload.coding_runs,
            coding_errors=payload.coding_errors,
            consented_support=payload.consented_support,
            support_note=payload.support_note,
        )
        self.db.add(window)
        await self.db.commit()
        await self.db.refresh(window)
        return window

    async def get_latest_student_window(self, student_id: str) -> EngagementWindow | None:
        stmt = (
            select(EngagementWindow)
            .where(
                EngagementWindow.student_id == student_id,
                EngagementWindow.institution_id == self.institution_id,
            )
            .order_by(EngagementWindow.timestamp.desc())
            .limit(1)
        )
        return await self.db.scalar(stmt)

    async def apply_student_correction(
        self,
        student_id: str,
        payload: EngagementCorrectionRequest,
    ) -> EngagementWindow | None:
        latest = await self.get_latest_student_window(student_id)
        if latest is None:
            return None
        if payload.corrected_state is not None:
            latest.student_correction = payload.corrected_state
            latest.compass_state = payload.corrected_state
        if payload.share_record is not None:
            latest.shared_record = payload.share_record
        await self.db.commit()
        await self.db.refresh(latest)
        return latest

    async def list_courses_mastery(self) -> list[CourseMasteryOut]:
        stmt = select(Course).where(Course.institution_id == self.institution_id).order_by(Course.code.asc())
        courses = (await self.db.scalars(stmt)).all()
        return [
            CourseMasteryOut(
                id=c.id,
                code=c.code,
                title=c.title,
                concepts_mastered=c.concepts_mastered,
                concepts_total=c.concepts_total,
                mastery_pct=int((c.concepts_mastered / max(1, c.concepts_total)) * 100),
            )
            for c in courses
        ]

    async def list_recap_items(self) -> list[RecapItemOut]:
        stmt = (
            select(RecapItem)
            .where(RecapItem.institution_id == self.institution_id)
            .order_by(RecapItem.chapter_index.asc())
        )
        items = (await self.db.scalars(stmt)).all()
        return [RecapItemOut.model_validate(item) for item in items]

    async def list_lectures(self) -> list[LectureSession]:
        stmt = (
            select(LectureSession)
            .where(LectureSession.institution_id == self.institution_id)
            .order_by(LectureSession.started_at.desc())
        )
        return list((await self.db.scalars(stmt)).all())

    async def create_lecture(self, payload: LectureCreateRequest) -> LectureSession:
        lecture = LectureSession(
            id=f"lec-{uuid.uuid4().hex[:10]}",
            institution_id=self.institution_id,
            course_id=payload.course_id,
            title=payload.title,
            mode=payload.mode,
            instructor_name=payload.instructor_name,
            participant_count=payload.participant_count,
            active=True,
        )
        self.db.add(lecture)
        await self.db.commit()
        await self.db.refresh(lecture)
        return lecture

    async def get_lecture(self, lecture_id: str) -> LectureSession | None:
        stmt = select(LectureSession).where(
            LectureSession.id == lecture_id,
            LectureSession.institution_id == self.institution_id,
        )
        return await self.db.scalar(stmt)

    async def get_class_dashboard(self, lecture_id: str) -> ClassDashboardResponse | None:
        lecture = await self.get_lecture(lecture_id)
        if lecture is None:
            return None

        # Aggregate lost-moment counts per chapter with strict server-side k >= 5 masking
        lost_stmt = (
            select(EngagementWindow.chapter_index, func.count(EngagementWindow.id))
            .where(
                EngagementWindow.lecture_id == lecture_id,
                EngagementWindow.institution_id == self.institution_id,
                EngagementWindow.i_am_lost.is_(True),
            )
            .group_by(EngagementWindow.chapter_index)
        )
        lost_counts = dict((await self.db.execute(lost_stmt)).all())

        lost_moment_map: list[ChapterLostSummary] = []
        for idx, title in enumerate(CHAPTER_TITLES):
            raw_count = int(lost_counts.get(idx, 0))
            if raw_count >= self.min_group_size:
                lost_moment_map.append(
                    ChapterLostSummary(
                        chapter_index=idx,
                        title=title,
                        visible=True,
                        reported_lost=raw_count,
                        status=f"{raw_count} students reported getting lost",
                    )
                )
            else:
                # Server-side masking: never expose exact count below threshold k=5
                lost_moment_map.append(
                    ChapterLostSummary(
                        chapter_index=idx,
                        title=title,
                        visible=False,
                        reported_lost=None,
                        status=f"Hidden · below the {self.min_group_size}-student threshold",
                    )
                )

        # Class Compass counts across windows
        compass_stmt = (
            select(EngagementWindow.compass_state, func.count(EngagementWindow.id))
            .where(
                EngagementWindow.lecture_id == lecture_id,
                EngagementWindow.institution_id == self.institution_id,
            )
            .group_by(EngagementWindow.compass_state)
        )
        compass_rows = dict((await self.db.execute(compass_stmt)).all())
        compass_breakdown = {str(k): int(v) for k, v in compass_rows.items()}

        # Consented-only support entries (no raw names or camera frames)
        support_stmt = (
            select(EngagementWindow)
            .where(
                EngagementWindow.lecture_id == lecture_id,
                EngagementWindow.institution_id == self.institution_id,
                EngagementWindow.consented_support.is_(True),
            )
            .order_by(EngagementWindow.timestamp.desc())
            .limit(10)
        )
        support_windows = (await self.db.scalars(support_stmt)).all()
        support_list = [
            SupportEntryOut(
                code=f"S{idx + 14:03d}",
                chapter_index=w.chapter_index,
                window=w.timestamp.strftime("%H:%M"),
                issue=w.support_note or f"Requested a check-in during {CHAPTER_TITLES[w.chapter_index % len(CHAPTER_TITLES)]}",
                positive_factor="Kept working through quick checks",
                friction_factor="Paused or rewound at conditional step",
                positive_strength=int(round(w.interaction_score * 100)),
                friction_strength=max(25, w.drop_risk_pct),
            )
            for idx, w in enumerate(support_windows)
        ]

        return ClassDashboardResponse(
            lecture=LectureOut.model_validate(lecture),
            privacy_threshold=self.min_group_size,
            total_participants=lecture.participant_count,
            compass_breakdown=compass_breakdown,
            lost_moment_map=lost_moment_map,
            drop_forecast_pct=[11, 13, 17, 20, 19],
            support_list=support_list,
        )

    async def create_poll(self, payload: PollBroadcastRequest) -> LivePoll:
        # Deactivate older polls for this lecture
        existing_stmt = select(LivePoll).where(
            LivePoll.lecture_id == payload.lecture_id,
            LivePoll.institution_id == self.institution_id,
            LivePoll.active.is_(True),
        )
        for existing in (await self.db.scalars(existing_stmt)).all():
            existing.active = False

        now = datetime.now(UTC)
        poll = LivePoll(
            id=f"poll-{uuid.uuid4().hex[:10]}",
            institution_id=self.institution_id,
            lecture_id=payload.lecture_id,
            question=payload.question,
            options_json=json.dumps(payload.options),
            duration_seconds=payload.duration_seconds,
            active=True,
            created_at=now,
            expires_at=now + timedelta(seconds=payload.duration_seconds),
        )
        self.db.add(poll)
        await self.db.commit()
        await self.db.refresh(poll)
        return poll

    async def get_active_poll(self, lecture_id: str) -> PollOut | None:
        stmt = (
            select(LivePoll)
            .where(
                LivePoll.lecture_id == lecture_id,
                LivePoll.institution_id == self.institution_id,
                LivePoll.active.is_(True),
            )
            .order_by(LivePoll.created_at.desc())
            .limit(1)
        )
        poll = await self.db.scalar(stmt)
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

    async def record_poll_response(self, poll_id: str, payload: PollRespondRequest) -> PollResponse | None:
        poll_stmt = select(LivePoll).where(
            LivePoll.id == poll_id,
            LivePoll.institution_id == self.institution_id,
        )
        poll = await self.db.scalar(poll_stmt)
        if poll is None:
            return None
        response = PollResponse(
            id=f"resp-{uuid.uuid4().hex[:10]}",
            institution_id=self.institution_id,
            poll_id=poll_id,
            student_id=payload.student_id,
            choice=payload.choice,
            confidence=payload.confidence,
        )
        self.db.add(response)
        await self.db.commit()
        await self.db.refresh(response)
        return response
