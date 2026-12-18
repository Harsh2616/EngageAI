from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

RoleType = Literal["Student", "Teacher", "Admin"]
ClassroomMode = Literal["Recorded", "Live Class", "Coding Lab"]
CompassState = Literal["On Track", "Deep Focus", "Stuck but Trying", "Drifting", "Needs Check-In"]
ResearchLabel = Literal["Highly Engaged", "Moderately Engaged", "Disengaged"]
ExportFormat = Literal["csv", "pdf"]


class HealthComponent(BaseModel):
    """Individual service health indicator."""

    title: str
    status: str
    healthy: bool = True


class HealthResponse(BaseModel):
    """Response for GET /api/health."""

    status: str
    components: list[HealthComponent]
    active_sse_subscribers: int
    min_privacy_group_size: int


class LoginRequest(BaseModel):
    """Demo login request with optional first-run consent flags."""

    email: str = Field(min_length=3, max_length=180)
    role: RoleType = "Student"
    user_name: str | None = Field(default=None, max_length=120)
    student_id: str | None = Field(default=None, max_length=64)
    compass_playback_checks: bool = False
    anonymous_class_map: bool = False
    optional_camera_cues: bool = False


class LoginResponse(BaseModel):
    """Stateless JWT response and created session info."""

    access_token: str
    token_type: str = "bearer"
    session_id: str
    role: RoleType
    user_name: str
    student_id: str
    institution_id: str


class UserSessionOut(BaseModel):
    """Admin user session row."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    institution_id: str
    user_name: str
    email: str
    role: str
    started_at: datetime
    active: bool


class LMSConnectRequest(BaseModel):
    """LTI 1.3 LMS connection payload."""

    provider: str = Field(min_length=2, max_length=64)
    endpoint_url: str = Field(min_length=8, max_length=255)
    connected: bool = True


class LMSConfigOut(BaseModel):
    """Persisted LMS connection configuration."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    institution_id: str
    provider: str
    endpoint_url: str
    connected: bool
    last_synced_at: datetime | None


class ConsentUpdateRequest(BaseModel):
    """Consent preference update payload."""

    student_id: str = Field(min_length=1, max_length=64)
    compass_playback_checks: bool = False
    anonymous_class_map: bool = False
    optional_camera_cues: bool = False
    retention_days: int = Field(default=30, ge=1, le=365)


class ConsentOut(BaseModel):
    """Stored consent preferences."""

    model_config = ConfigDict(from_attributes=True)

    student_id: str
    institution_id: str
    compass_playback_checks: bool
    anonymous_class_map: bool
    optional_camera_cues: bool
    retention_days: int
    updated_at: datetime


class DeleteAllResponse(BaseModel):
    """Cascade deletion summary for a student."""

    student_id: str
    deleted_windows: int
    deleted_poll_responses: int
    deleted_consents: int
    status: str = "deleted"


class IngestWindowRequest(BaseModel):
    """10-second multimodal engagement window ingestion payload (never raw frames)."""

    student_id: str = Field(min_length=1, max_length=64)
    lecture_id: str = Field(default="lec-cs204-12", min_length=1, max_length=64)
    chapter_index: int = Field(default=2, ge=0, le=20)
    mode: ClassroomMode = "Recorded"
    visual_score: float | None = Field(default=None, ge=0.0, le=1.0)
    playback_score: float = Field(ge=0.0, le=1.0)
    interaction_score: float = Field(ge=0.0, le=1.0)
    camera_active: bool = False
    occluded_flag: bool = False
    i_am_lost: bool = False
    coding_runs: int = Field(default=0, ge=0, le=500)
    coding_errors: int = Field(default=0, ge=0, le=500)
    consented_support: bool = False
    support_note: str | None = Field(default=None, max_length=300)


class IngestWindowResponse(BaseModel):
    """Evaluated 10-second window with reconciled contributions."""

    window_id: str
    student_id: str
    lecture_id: str
    mode: ClassroomMode
    timestamp: datetime
    visual_score: float = Field(ge=0.0, le=1.0)
    playback_score: float = Field(ge=0.0, le=1.0)
    interaction_score: float = Field(ge=0.0, le=1.0)
    visual_contribution: float = Field(ge=0.0, le=1.0)
    playback_contribution: float = Field(ge=0.0, le=1.0)
    interaction_contribution: float = Field(ge=0.0, le=1.0)
    total_score: float = Field(ge=0.0, le=1.0)
    confidence: int = Field(ge=0, le=100)
    camera_active: bool
    occluded_flag: bool
    compass_state: CompassState
    research_label: ResearchLabel
    drop_risk_pct: int = Field(ge=0, le=100)
    drop_risk_label: str
    zero_camera_penalty: bool


class CourseMasteryOut(BaseModel):
    """Cross-course mastery progress item."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    code: str
    title: str
    concepts_mastered: int
    concepts_total: int
    mastery_pct: int


class RecapItemOut(BaseModel):
    """Recap Pack clip and flashcard item."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    chapter_index: int
    timestamp_label: str
    title: str
    note: str
    flashcard_q: str
    flashcard_a: str


class BenchmarkStepOut(BaseModel):
    """E1-E5 experiment ladder step."""

    step: str
    f1_score: float


class EngagementOverviewResponse(BaseModel):
    """Student Companion & 3-Class Research View payload."""

    student_id: str
    compass_state: CompassState
    effort: int = Field(ge=0, le=100)
    understanding: int = Field(ge=0, le=100)
    research_label: ResearchLabel
    continuous_score: float = Field(ge=0.0, le=1.0)
    drop_risk_pct: int = Field(ge=0, le=100)
    drop_risk_label: str
    confidence: int = Field(ge=0, le=100)
    shared_record: bool
    courses: list[CourseMasteryOut]
    recap_pack: list[RecapItemOut]
    session_receipt: dict[str, str]
    e1_e5_ladder: list[BenchmarkStepOut]
    benchmark_note: str
    stored_10s_fields: list[str]


class EngagementCorrectionRequest(BaseModel):
    """'That's wrong' correction and 'Share my record' toggle."""

    corrected_state: CompassState | None = None
    share_record: bool | None = None


class EngagementCorrectionResponse(BaseModel):
    """Updated correction & sharing confirmation."""

    student_id: str
    compass_state: CompassState
    shared_record: bool
    preview_notice: str


class LectureOut(BaseModel):
    """Lecture session summary."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    course_id: str
    title: str
    mode: str
    instructor_name: str
    participant_count: int
    started_at: datetime
    active: bool


class LectureCreateRequest(BaseModel):
    """Create a new lecture session."""

    course_id: str = Field(default="course-cs204", min_length=1, max_length=64)
    title: str = Field(min_length=2, max_length=200)
    mode: ClassroomMode = "Live Class"
    instructor_name: str = Field(default="Dr. Kavita Rao", min_length=2, max_length=120)
    participant_count: int = Field(default=28, ge=0, le=5000)


class ChapterLostSummary(BaseModel):
    """Server-side k >= 5 masked chapter aggregation."""

    chapter_index: int
    title: str
    visible: bool
    reported_lost: int | None
    status: str


class SupportEntryOut(BaseModel):
    """Consented anonymous support entry for Teacher Studio."""

    code: str
    chapter_index: int
    window: str
    issue: str
    positive_factor: str
    friction_factor: str
    positive_strength: int = Field(ge=0, le=100)
    friction_strength: int = Field(ge=0, le=100)


class ClassDashboardResponse(BaseModel):
    """Teacher Studio aggregated class dashboard payload."""

    lecture: LectureOut
    privacy_threshold: int
    total_participants: int
    compass_breakdown: dict[str, int]
    lost_moment_map: list[ChapterLostSummary]
    drop_forecast_pct: list[int]
    support_list: list[SupportEntryOut]


class PollBroadcastRequest(BaseModel):
    """Teacher 20s poll broadcast payload."""

    lecture_id: str = Field(default="lec-cs204-12", min_length=1, max_length=64)
    question: str = Field(min_length=3, max_length=300)
    options: list[str] = Field(min_length=2, max_length=5)
    duration_seconds: int = Field(default=20, ge=5, le=120)


class PollOut(BaseModel):
    """Active live poll payload."""

    id: str
    lecture_id: str
    question: str
    options: list[str]
    duration_seconds: int
    active: bool
    created_at: datetime
    expires_at: datetime


class PollRespondRequest(BaseModel):
    """Student 20s poll response."""

    student_id: str = Field(min_length=1, max_length=64)
    choice: str = Field(min_length=1, max_length=160)
    confidence: int = Field(default=3, ge=1, le=4)


class PollRespondResponse(BaseModel):
    """Poll response confirmation."""

    poll_id: str
    student_id: str
    choice: str
    confidence: int
    recorded: bool = True
