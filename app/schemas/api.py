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
    demo_mode: bool = True
    components: list[HealthComponent]
    active_sse_subscribers: int
    min_privacy_group_size: int


class RegisterRequest(BaseModel):
    """Account registration payload with explicit unticked-by-default consent flags."""

    email: str = Field(min_length=3, max_length=180)
    password: str = Field(min_length=6, max_length=128)
    user_name: str = Field(min_length=2, max_length=120)
    role: RoleType = "Student"
    student_id: str | None = Field(default=None, max_length=64)
    invite_code: str | None = Field(default=None, max_length=64)
    compass_playback_checks: bool = False
    anonymous_class_map: bool = False
    optional_camera_cues: bool = False


class LoginRequest(BaseModel):
    """Credential-verified login or explicit DEMO_MODE 1-click evaluator sign-in."""

    email: str = Field(min_length=3, max_length=180)
    password: str = Field(default="", max_length=128)
    is_demo: bool = False
    role: RoleType | None = None
    user_name: str | None = Field(default=None, max_length=120)
    student_id: str | None = Field(default=None, max_length=64)
    compass_playback_checks: bool | None = None
    anonymous_class_map: bool | None = None
    optional_camera_cues: bool | None = None


class LoginResponse(BaseModel):
    """Stateless JWT response and created session info."""

    access_token: str
    token_type: str = "bearer"
    session_id: str
    role: RoleType
    user_name: str
    student_id: str
    email: str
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


class FairnessGroupOut(BaseModel):
    """Camera-choice parity breakdown computed from live database windows."""

    title: str
    value: int = Field(ge=0, le=100)
    total: str
    windows: int


class AdminFairnessResponse(BaseModel):
    """Institutional parity metrics comparing camera-off and camera-on support."""

    camera_off_windows: int
    camera_on_windows: int
    zero_penalty_compliance_pct: int = Field(ge=0, le=100)
    groups: list[FairnessGroupOut]


class ConsentUpdateRequest(BaseModel):
    """Partial or full consent preference update payload."""

    student_id: str = Field(min_length=1, max_length=64)
    compass_playback_checks: bool | None = None
    anonymous_class_map: bool | None = None
    optional_camera_cues: bool | None = None
    remember_lesson_position: bool | None = None
    keep_practice_answers: bool | None = None
    retention_days: int | None = Field(default=None, ge=1, le=365)


class ConsentOut(BaseModel):
    """Stored consent preferences."""

    model_config = ConfigDict(from_attributes=True)

    student_id: str
    institution_id: str
    compass_playback_checks: bool
    anonymous_class_map: bool
    optional_camera_cues: bool
    remember_lesson_position: bool
    keep_practice_answers: bool
    retention_days: int
    updated_at: datetime


class DeleteAllResponse(BaseModel):
    """Cascade deletion summary for a student."""

    student_id: str
    deleted_windows: int
    deleted_poll_responses: int
    deleted_consents: int
    deleted_enrollments: int = 0
    status: str = "deleted"


class IngestWindowRequest(BaseModel):
    """engageai_multimodal_v2 10-second telemetry window payload (never raw video frames)."""

    student_id: str = Field(min_length=1, max_length=64)
    lecture_id: str = Field(min_length=1, max_length=64)
    chapter_index: int = Field(ge=0, le=50)
    concept_id: str | None = Field(default=None, max_length=120)
    mode: ClassroomMode = "Recorded"

    visual_score: float | None = Field(default=None, ge=0.0, le=1.0)
    playback_score: float = Field(ge=0.0, le=1.0)
    interaction_score: float = Field(ge=0.0, le=1.0)

    camera_active: bool = False
    occluded_flag: bool = False
    i_am_lost: bool = False
    coding_runs: int = Field(default=0, ge=0, le=500)
    coding_errors: int = Field(default=0, ge=0, le=500)

    confidence_tap: int | None = Field(default=None, ge=1, le=4)
    attempts: int = Field(default=0, ge=0, le=500)
    hints_used: int = Field(default=0, ge=0, le=100)
    help_requests: int = Field(default=0, ge=0, le=100)
    questions_asked: int = Field(default=0, ge=0, le=100)
    teach_back_score: float | None = Field(default=None, ge=0.0, le=1.0)
    depth_level: int = Field(default=0, ge=0, le=5)
    recovered: bool | None = None
    video_position_sec: int | None = Field(default=None, ge=0, le=86400)

    consented_support: bool = False
    support_note: str | None = Field(default=None, max_length=280)


class IngestWindowResponse(BaseModel):
    """Scored 10-second window with exact additive breakdown reconciliation."""

    window_id: str
    student_id: str
    lecture_id: str
    chapter_index: int
    concept_id: str | None = None
    mode: ClassroomMode

    visual_contribution: float = Field(ge=0.0, le=1.0)
    playback_contribution: float = Field(ge=0.0, le=1.0)
    interaction_contribution: float = Field(ge=0.0, le=1.0)
    total_score: float = Field(ge=0.0, le=1.0)
    confidence: int = Field(ge=0, le=100)
    evidence_quality: float = Field(ge=0.0, le=1.0)
    zero_camera_penalty: bool

    confidence_tap: int | None = None
    teach_back_score: float | None = None
    recovered: bool | None = None
    video_position_sec: int | None = None

    compass_state: CompassState
    research_label: ResearchLabel
    drop_risk_pct: int = Field(ge=0, le=100)
    timestamp: datetime


class CourseMasteryOut(BaseModel):
    """Cross-course mastery card summary."""

    course_id: str
    code: str
    title: str
    concepts_mastered: int
    concepts_total: int
    instructor_name: str
    mastery_pct: int = Field(ge=0, le=100)
    default_lecture_id: str | None = None


class RecapItemOut(BaseModel):
    """Recap pack entry generated for missed/lost moments."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    lecture_id: str
    course_id: str
    chapter_index: int
    timestamp_label: str
    title: str
    note: str
    flashcard_q: str
    flashcard_a: str


class BenchmarkStepOut(BaseModel):
    """E1-E5 evaluation ladder metadata."""

    step: str
    f1_score: float = Field(ge=0.0, le=1.0)
    stage: str
    title: str
    summary: str
    metric: str


class ConceptJourneyPointOut(BaseModel):
    """Per-chapter Concept Journey curve coordinate derived from real windows."""

    chapter_index: int
    time_label: str
    title: str
    effort: int | None = Field(default=None, ge=0, le=100)
    understanding: int | None = Field(default=None, ge=0, le=100)
    compass_state: CompassState | None = None
    note: str


class RevisitClipOut(BaseModel):
    """Merged [start_sec, end_sec] struggle/rewind clip interval."""

    start_sec: int
    end_sec: int
    label: str
    chapter_index: int


class SessionReceiptOut(BaseModel):
    """Plain-English session transparency receipt for Student Companion."""

    collected: str
    inferred: str
    visibility: str
    longest_sustained_windows: int = 0
    teach_back_depth: str | None = None


class EngagementOverviewResponse(BaseModel):
    """Hydration payload for Student Companion & 3-Class Research View."""

    student_id: str
    lecture_id: str
    has_data: bool = True
    compass_state: CompassState | None = None
    research_label: ResearchLabel | None = None
    continuous_score: float | None = Field(default=None, ge=0.0, le=1.0)
    confidence: int = Field(default=0, ge=0, le=100)
    drop_risk_pct: int | None = Field(default=None, ge=0, le=100)
    drop_risk_label: str | None = None
    zero_camera_penalty: bool = True
    shared_record: bool = False
    stored_10s_fields: list[str]
    courses: list[CourseMasteryOut]
    recap_pack: list[RecapItemOut]
    revisit_clips: list[RevisitClipOut] = Field(default_factory=list)
    concept_journey: list[ConceptJourneyPointOut] = Field(default_factory=list)
    e1_e5_ladder: list[BenchmarkStepOut]
    benchmark_note: str
    session_receipt: SessionReceiptOut
    last_updated: datetime | None = None


class TeachBackEvaluateRequest(BaseModel):
    """Rubric-graded 2-line student Teach-Back evaluation request."""

    lecture_id: str = Field(default="lec-cs204-12", max_length=64)
    chapter_index: int = Field(default=2, ge=0, le=50)
    concept_id: str | None = Field(default=None, max_length=120)
    explanation: str = Field(min_length=3, max_length=600)


class TeachBackEvaluateResponse(BaseModel):
    """Rubric evaluation result persisted to EngagementWindow."""

    teach_back_score: float = Field(ge=0.0, le=1.0)
    depth_level: int = Field(ge=1, le=3)
    depth_label: Literal["surface", "procedural", "conceptual"]
    matched_keywords: list[str]
    feedback: str


class EngagementCorrectionRequest(BaseModel):
    """Student correction ("That's wrong") or Share Record toggle."""

    corrected_state: CompassState | None = None
    share_record: bool | None = None
    lecture_id: str | None = Field(default=None, max_length=64)


class EngagementCorrectionResponse(BaseModel):
    """Updated correction & sharing confirmation."""

    student_id: str
    compass_state: CompassState
    shared_record: bool
    updated_at: datetime


class LectureOut(BaseModel):
    """Course lecture session summary."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    institution_id: str
    course_id: str
    title: str
    mode: str
    instructor_name: str
    participant_count: int
    join_code: str | None = None
    chapters: list[str] = Field(default_factory=list)
    started_at: datetime
    active: bool


class LectureCreateRequest(BaseModel):
    """Create a new lecture session for Teacher Studio."""

    course_id: str = Field(default="course-cs204", max_length=64)
    title: str = Field(min_length=3, max_length=200)
    mode: ClassroomMode = "Live Class"
    instructor_name: str = Field(default="Dr. Kavita Rao", max_length=120)
    participant_count: int = Field(default=1, ge=1, le=1000)
    chapters: list[str] = Field(default_factory=list, max_length=20)


class JoinLectureRequest(BaseModel):
    """Student join-code enrollment request."""

    join_code: str = Field(min_length=4, max_length=12)


class JoinLectureResponse(BaseModel):
    """Enrollment confirmation with joined lecture metadata."""

    enrolled: bool
    lecture: LectureOut


class ChapterLostSummary(BaseModel):
    """Server-side k >= 5 threshold-masked chapter summary."""

    chapter_index: int
    title: str
    total_windows: int
    reported_lost: int | None
    visible: bool
    status: str


class SupportEntryOut(BaseModel):
    """Opt-in anonymous support entry shown only when student consents."""

    code: str
    chapter_index: int
    window: str
    issue: str
    positive_factor: str
    friction_factor: str
    positive_strength: int = Field(ge=0, le=100)
    friction_strength: int = Field(ge=0, le=100)


class ClassDashboardResponse(BaseModel):
    """Teacher Studio aggregated class view enforcing privacy_threshold >= 5."""

    lecture: LectureOut
    lecture_id: str
    lecture_title: str
    course_code: str
    total_participants: int
    participant_count: int
    privacy_threshold: int = Field(default=5, ge=5)
    compass_breakdown: dict[str, int]
    do_next_recommendation: str
    lost_moment_map: list[ChapterLostSummary]
    drop_forecast_pct: list[int]
    polls_count: int = 0
    recovered_pct: int | None = None
    merged_struggle_clips: list[RevisitClipOut] = Field(default_factory=list)
    support_list: list[SupportEntryOut]


class PollBroadcastRequest(BaseModel):
    """Teacher poll broadcast payload."""

    lecture_id: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=3, max_length=300)
    options: list[str] = Field(min_length=2, max_length=6)
    duration_seconds: int = Field(default=20, ge=5, le=300)


class PollOut(BaseModel):
    """Live poll representation."""

    id: str
    lecture_id: str
    question: str
    options: list[str]
    duration_seconds: int
    active: bool
    created_at: datetime
    expires_at: datetime


class PollRespondRequest(BaseModel):
    """Student response to a live poll."""

    student_id: str = Field(min_length=1, max_length=64)
    choice: str = Field(min_length=1, max_length=160)
    confidence: int = Field(default=3, ge=1, le=4)


class PollRespondResponse(BaseModel):
    """Confirmation of a recorded poll response."""

    poll_id: str
    student_id: str
    choice: str
    confidence: int
    recorded: bool = True


class PeerHintCreateRequest(BaseModel):
    """Anonymous 1-sentence peer tip submitted by a confident student."""

    chapter_index: int = Field(default=2, ge=0, le=50)
    concept_id: str | None = Field(default=None, max_length=120)
    hint_text: str = Field(min_length=6, max_length=200)


class PeerHintOut(BaseModel):
    """Sanitized peer tip (never exposes student_id)."""

    id: str
    lecture_id: str
    chapter_index: int
    concept_id: str | None = None
    hint_text: str
    created_at: datetime


class PeerHintListResponse(BaseModel):
    """Peer hints gated by distinct-student k >= 5 threshold."""

    lecture_id: str
    chapter_index: int
    unlocked: bool
    distinct_lost_students: int
    min_privacy_group_size: int = Field(default=5, ge=5)
    hints: list[PeerHintOut]
