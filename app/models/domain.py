from datetime import UTC, datetime

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


def utcnow() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(UTC)


class UserSession(Base):
    """Demo/institutional active session record (no raw video or notes)."""

    __tablename__ = "user_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    user_name: Mapped[str] = mapped_column(String(120))
    email: Mapped[str] = mapped_column(String(180))
    role: Mapped[str] = mapped_column(String(32))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class ConsentPreference(Base):
    """First-run privacy consent flags and retention window per student."""

    __tablename__ = "consent_preferences"

    student_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    compass_playback_checks: Mapped[bool] = mapped_column(Boolean, default=False)
    anonymous_class_map: Mapped[bool] = mapped_column(Boolean, default=False)
    optional_camera_cues: Mapped[bool] = mapped_column(Boolean, default=False)
    retention_days: Mapped[int] = mapped_column(Integer, default=30)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


class Course(Base):
    """Cross-course mastery metadata for Student Companion."""

    __tablename__ = "courses"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    code: Mapped[str] = mapped_column(String(32))
    title: Mapped[str] = mapped_column(String(160))
    concepts_mastered: Mapped[int] = mapped_column(Integer, default=0)
    concepts_total: Mapped[int] = mapped_column(Integer, default=1)
    instructor_name: Mapped[str] = mapped_column(String(120))


class LectureSession(Base):
    """Recorded, Live Class, or Coding Lab lecture session."""

    __tablename__ = "lecture_sessions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    course_id: Mapped[str] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    mode: Mapped[str] = mapped_column(String(32))
    instructor_name: Mapped[str] = mapped_column(String(120))
    participant_count: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class EngagementWindow(Base):
    """10-second multimodal engagement window (never stores raw webcam frames or audio)."""

    __tablename__ = "engagement_windows"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True)
    chapter_index: Mapped[int] = mapped_column(Integer, default=0)
    mode: Mapped[str] = mapped_column(String(32), default="Recorded")
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    visual_score: Mapped[float] = mapped_column(Float, default=0.0)
    playback_score: Mapped[float] = mapped_column(Float, default=0.0)
    interaction_score: Mapped[float] = mapped_column(Float, default=0.0)

    visual_contribution: Mapped[float] = mapped_column(Float, default=0.0)
    playback_contribution: Mapped[float] = mapped_column(Float, default=0.0)
    interaction_contribution: Mapped[float] = mapped_column(Float, default=0.0)
    total_score: Mapped[float] = mapped_column(Float, default=0.0)
    confidence: Mapped[int] = mapped_column(Integer, default=0)

    camera_active: Mapped[bool] = mapped_column(Boolean, default=False)
    occluded_flag: Mapped[bool] = mapped_column(Boolean, default=False)
    compass_state: Mapped[str] = mapped_column(String(48))
    research_label: Mapped[str] = mapped_column(String(48))
    drop_risk_pct: Mapped[int] = mapped_column(Integer, default=0)

    i_am_lost: Mapped[bool] = mapped_column(Boolean, default=False)
    coding_runs: Mapped[int] = mapped_column(Integer, default=0)
    coding_errors: Mapped[int] = mapped_column(Integer, default=0)
    shared_record: Mapped[bool] = mapped_column(Boolean, default=False)
    student_correction: Mapped[str | None] = mapped_column(String(64), nullable=True)
    consented_support: Mapped[bool] = mapped_column(Boolean, default=False)
    support_note: Mapped[str | None] = mapped_column(Text, nullable=True)


class LivePoll(Base):
    """20-second live micro-check poll broadcast by a teacher."""

    __tablename__ = "live_polls"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True)
    question: Mapped[str] = mapped_column(Text)
    options_json: Mapped[str] = mapped_column(Text)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=20)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class PollResponse(Base):
    """Student response to a 20-second micro-check poll."""

    __tablename__ = "poll_responses"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    poll_id: Mapped[str] = mapped_column(ForeignKey("live_polls.id", ondelete="CASCADE"), index=True)
    student_id: Mapped[str] = mapped_column(String(64), index=True)
    choice: Mapped[str] = mapped_column(String(160))
    confidence: Mapped[int] = mapped_column(Integer, default=3)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class RecapItem(Base):
    """Plain-English Recap Pack timestamp and flashcard item."""

    __tablename__ = "recap_items"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), index=True)
    lecture_id: Mapped[str] = mapped_column(ForeignKey("lecture_sessions.id", ondelete="CASCADE"), index=True)
    course_id: Mapped[str] = mapped_column(ForeignKey("courses.id", ondelete="CASCADE"), index=True)
    chapter_index: Mapped[int] = mapped_column(Integer, default=0)
    timestamp_label: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(160))
    note: Mapped[str] = mapped_column(Text)
    flashcard_q: Mapped[str] = mapped_column(Text)
    flashcard_a: Mapped[str] = mapped_column(Text)


class LMSConfig(Base):
    """Institution LTI 1.3 LMS configuration preview."""

    __tablename__ = "lms_configs"

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    institution_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    provider: Mapped[str] = mapped_column(String(64), default="Moodle (LTI 1.3)")
    endpoint_url: Mapped[str] = mapped_column(String(255), default="https://lms.university.edu/lti")
    connected: Mapped[bool] = mapped_column(Boolean, default=False)
    last_synced_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
