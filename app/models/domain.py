from datetime import UTC, datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def _utcnow() -> datetime:
    return datetime.now(UTC)


class UserAccount(Base):
    """Registered or seeded account with hashed credentials and RBAC role."""

    __tablename__ = "user_accounts"
    __table_args__ = (
        UniqueConstraint("institution_id", "email", name="uq_user_accounts_inst_email"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    email: Mapped[str] = mapped_column(String(180), index=True)
    user_name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(32))
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class UserSession(Base):
    """Active or historical user sign-in session managed by Admin."""

    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    user_name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(180))
    role: Mapped[str] = mapped_column(String(32))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class ConsentPreference(Base):
    """Unticked-by-default DPDP Act 2023 consent and retention settings."""

    __tablename__ = "consent_preferences"

    student_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    compass_playback_checks: Mapped[bool] = mapped_column(Boolean, default=False)
    anonymous_class_map: Mapped[bool] = mapped_column(Boolean, default=False)
    optional_camera_cues: Mapped[bool] = mapped_column(Boolean, default=False)
    remember_lesson_position: Mapped[bool] = mapped_column(Boolean, default=False)
    keep_practice_answers: Mapped[bool] = mapped_column(Boolean, default=False)
    retention_days: Mapped[int] = mapped_column(Integer, default=30)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class Course(Base):
    """Institution-scoped course catalog entry."""

    __tablename__ = "courses"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    code: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(160))
    concepts_mastered: Mapped[int] = mapped_column(Integer, default=0)
    concepts_total: Mapped[int] = mapped_column(Integer, default=1)
    instructor_name: Mapped[str] = mapped_column(String(120))


class LectureSession(Base):
    """Live or recorded lecture session with join code and chapter outline."""

    __tablename__ = "lecture_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    course_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("courses.id", ondelete="CASCADE"), index=True
    )
    title: Mapped[str] = mapped_column(String(200))
    mode: Mapped[str] = mapped_column(String(32), default="Recorded")
    instructor_name: Mapped[str] = mapped_column(String(120))
    participant_count: Mapped[int] = mapped_column(Integer, default=1)
    join_code: Mapped[str | None] = mapped_column(String(12), unique=True, index=True, nullable=True)
    chapters_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class CourseEnrollment(Base):
    """Student enrollment into a Teacher-created lecture session via join code."""

    __tablename__ = "course_enrollments"
    __table_args__ = (
        UniqueConstraint(
            "institution_id",
            "student_id",
            "lecture_id",
            name="uq_course_enrollments_student_lecture",
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    course_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("courses.id", ondelete="CASCADE"), index=True
    )
    lecture_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True
    )
    joined_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class EngagementWindow(Base):
    """engageai_multimodal_v2 10-second telemetry window (zero raw video frames)."""

    __tablename__ = "engagement_windows"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True
    )
    chapter_index: Mapped[int] = mapped_column(Integer)
    concept_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    mode: Mapped[str] = mapped_column(String(32))
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)

    visual_score: Mapped[float] = mapped_column(Float)
    playback_score: Mapped[float] = mapped_column(Float)
    interaction_score: Mapped[float] = mapped_column(Float)

    visual_contribution: Mapped[float] = mapped_column(Float)
    playback_contribution: Mapped[float] = mapped_column(Float)
    interaction_contribution: Mapped[float] = mapped_column(Float)
    total_score: Mapped[float] = mapped_column(Float)
    confidence: Mapped[int] = mapped_column(Integer)

    camera_active: Mapped[bool] = mapped_column(Boolean, default=False)
    occluded_flag: Mapped[bool] = mapped_column(Boolean, default=False)

    compass_state: Mapped[str] = mapped_column(String(48))
    research_label: Mapped[str] = mapped_column(String(48))
    drop_risk_pct: Mapped[int] = mapped_column(Integer)

    i_am_lost: Mapped[bool] = mapped_column(Boolean, default=False)
    coding_runs: Mapped[int] = mapped_column(Integer, default=0)
    coding_errors: Mapped[int] = mapped_column(Integer, default=0)

    confidence_tap: Mapped[int | None] = mapped_column(Integer, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    hints_used: Mapped[int] = mapped_column(Integer, default=0)
    help_requests: Mapped[int] = mapped_column(Integer, default=0)
    questions_asked: Mapped[int] = mapped_column(Integer, default=0)
    teach_back_score: Mapped[float | None] = mapped_column(Float, nullable=True)
    depth_level: Mapped[int] = mapped_column(Integer, default=0)
    evidence_quality: Mapped[float] = mapped_column(Float, default=0.7)
    recovered: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    video_position_sec: Mapped[int | None] = mapped_column(Integer, nullable=True)

    shared_record: Mapped[bool] = mapped_column(Boolean, default=False)
    student_correction: Mapped[str | None] = mapped_column(String(64), nullable=True)
    consented_support: Mapped[bool] = mapped_column(Boolean, default=False)
    support_note: Mapped[str | None] = mapped_column(Text, nullable=True)


class LivePoll(Base):
    """20-second Teacher check broadcast over SSE."""

    __tablename__ = "live_polls"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True
    )
    question: Mapped[str] = mapped_column(Text)
    options_json: Mapped[str] = mapped_column(Text)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=20)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PollResponse(Base):
    """Student answer and certainty rating for a live check."""

    __tablename__ = "poll_responses"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    poll_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("live_polls.id", ondelete="CASCADE"), index=True
    )
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    choice: Mapped[str] = mapped_column(String(160))
    confidence: Mapped[int] = mapped_column(Integer, default=3)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class RecapItem(Base):
    """Student companion recap card and flashcard tied to a lecture moment."""

    __tablename__ = "recap_items"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    student_id: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    lecture_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_sessions.id", ondelete="CASCADE")
    )
    course_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("courses.id", ondelete="CASCADE")
    )
    chapter_index: Mapped[int] = mapped_column(Integer)
    timestamp_label: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(160))
    note: Mapped[str] = mapped_column(Text)
    flashcard_q: Mapped[str] = mapped_column(Text)
    flashcard_a: Mapped[str] = mapped_column(Text)


class LMSConfig(Base):
    """LTI 1.3 Moodle/Canvas integration configuration."""

    __tablename__ = "lms_configs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    provider: Mapped[str] = mapped_column(String(64), default="Moodle LTI 1.3")
    endpoint_url: Mapped[str] = mapped_column(String(255))
    connected: Mapped[bool] = mapped_column(Boolean, default=False)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PeerHint(Base):
    """Anonymous peer tip unlocked only when >= 5 distinct students struggle on a concept."""

    __tablename__ = "peer_hints"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True
    )
    chapter_index: Mapped[int] = mapped_column(Integer)
    concept_id: Mapped[str | None] = mapped_column(String(120), nullable=True)
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    hint_text: Mapped[str] = mapped_column(String(220))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)


class ActivityEvent(Base):
    """Persisted classroom activity / integrity signal (never stores raw video)."""

    __tablename__ = "activity_events"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True
    )
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    event_type: Mapped[str] = mapped_column(String(32), index=True)
    detail: Mapped[str] = mapped_column(String(280), default="")
    topic: Mapped[str] = mapped_column(String(120), default="General", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)


class LectureQuiz(Base):
    """Teacher-authored checkpoint quiz scoped to a specific lecture."""

    __tablename__ = "lecture_quizzes"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True
    )
    chapter_index: Mapped[int] = mapped_column(Integer, default=0)
    question: Mapped[str] = mapped_column(Text)
    options_json: Mapped[str] = mapped_column(Text)
    correct_option_id: Mapped[str] = mapped_column(String(16))
    explanation: Mapped[str] = mapped_column(Text, default="")
    lecture_time_s: Mapped[float] = mapped_column(Float, default=30.0)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)


class QuizAttempt(Base):
    """Persisted student answer to a lecture checkpoint quiz (for real analytics)."""

    __tablename__ = "quiz_attempts"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True
    )
    quiz_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("lecture_quizzes.id", ondelete="CASCADE"), index=True
    )
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    selected_option_id: Mapped[str] = mapped_column(String(16))
    is_correct: Mapped[bool] = mapped_column(Boolean, default=False)
    response_time_s: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, index=True)
