"""initial schema

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-18 12:50:00.000000
"""
from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "user_sessions",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("user_name", sa.String(length=120), nullable=False),
        sa.Column("email", sa.String(length=180), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_user_sessions_institution_id", "user_sessions", ["institution_id"])

    op.create_table(
        "consent_preferences",
        sa.Column("student_id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("compass_playback_checks", sa.Boolean(), nullable=False),
        sa.Column("anonymous_class_map", sa.Boolean(), nullable=False),
        sa.Column("optional_camera_cues", sa.Boolean(), nullable=False),
        sa.Column("retention_days", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_consent_preferences_institution_id", "consent_preferences", ["institution_id"])

    op.create_table(
        "courses",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("code", sa.String(length=32), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("concepts_mastered", sa.Integer(), nullable=False),
        sa.Column("concepts_total", sa.Integer(), nullable=False),
        sa.Column("instructor_name", sa.String(length=120), nullable=False),
    )
    op.create_index("ix_courses_institution_id", "courses", ["institution_id"])

    op.create_table(
        "lecture_sessions",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("course_id", sa.String(length=64), sa.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(length=200), nullable=False),
        sa.Column("mode", sa.String(length=32), nullable=False),
        sa.Column("instructor_name", sa.String(length=120), nullable=False),
        sa.Column("participant_count", sa.Integer(), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
    )
    op.create_index("ix_lecture_sessions_institution_id", "lecture_sessions", ["institution_id"])
    op.create_index("ix_lecture_sessions_course_id", "lecture_sessions", ["course_id"])

    op.create_table(
        "engagement_windows",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("student_id", sa.String(length=64), nullable=False),
        sa.Column("lecture_id", sa.String(length=64), sa.ForeignKey("lecture_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("chapter_index", sa.Integer(), nullable=False),
        sa.Column("mode", sa.String(length=32), nullable=False),
        sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("visual_score", sa.Float(), nullable=False),
        sa.Column("playback_score", sa.Float(), nullable=False),
        sa.Column("interaction_score", sa.Float(), nullable=False),
        sa.Column("visual_contribution", sa.Float(), nullable=False),
        sa.Column("playback_contribution", sa.Float(), nullable=False),
        sa.Column("interaction_contribution", sa.Float(), nullable=False),
        sa.Column("total_score", sa.Float(), nullable=False),
        sa.Column("confidence", sa.Integer(), nullable=False),
        sa.Column("camera_active", sa.Boolean(), nullable=False),
        sa.Column("occluded_flag", sa.Boolean(), nullable=False),
        sa.Column("compass_state", sa.String(length=48), nullable=False),
        sa.Column("research_label", sa.String(length=48), nullable=False),
        sa.Column("drop_risk_pct", sa.Integer(), nullable=False),
        sa.Column("i_am_lost", sa.Boolean(), nullable=False),
        sa.Column("coding_runs", sa.Integer(), nullable=False),
        sa.Column("coding_errors", sa.Integer(), nullable=False),
        sa.Column("shared_record", sa.Boolean(), nullable=False),
        sa.Column("student_correction", sa.String(length=64), nullable=True),
        sa.Column("consented_support", sa.Boolean(), nullable=False),
        sa.Column("support_note", sa.Text(), nullable=True),
    )
    op.create_index("ix_engagement_windows_institution_id", "engagement_windows", ["institution_id"])
    op.create_index("ix_engagement_windows_student_id", "engagement_windows", ["student_id"])
    op.create_index("ix_engagement_windows_lecture_id", "engagement_windows", ["lecture_id"])
    op.create_index("ix_engagement_windows_timestamp", "engagement_windows", ["timestamp"])

    op.create_table(
        "live_polls",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("lecture_id", sa.String(length=64), sa.ForeignKey("lecture_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("options_json", sa.Text(), nullable=False),
        sa.Column("duration_seconds", sa.Integer(), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_live_polls_institution_id", "live_polls", ["institution_id"])
    op.create_index("ix_live_polls_lecture_id", "live_polls", ["lecture_id"])

    op.create_table(
        "poll_responses",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("poll_id", sa.String(length=64), sa.ForeignKey("live_polls.id", ondelete="CASCADE"), nullable=False),
        sa.Column("student_id", sa.String(length=64), nullable=False),
        sa.Column("choice", sa.String(length=160), nullable=False),
        sa.Column("confidence", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_poll_responses_institution_id", "poll_responses", ["institution_id"])
    op.create_index("ix_poll_responses_poll_id", "poll_responses", ["poll_id"])
    op.create_index("ix_poll_responses_student_id", "poll_responses", ["student_id"])

    op.create_table(
        "recap_items",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("lecture_id", sa.String(length=64), sa.ForeignKey("lecture_sessions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("course_id", sa.String(length=64), sa.ForeignKey("courses.id", ondelete="CASCADE"), nullable=False),
        sa.Column("chapter_index", sa.Integer(), nullable=False),
        sa.Column("timestamp_label", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column("flashcard_q", sa.Text(), nullable=False),
        sa.Column("flashcard_a", sa.Text(), nullable=False),
    )
    op.create_index("ix_recap_items_institution_id", "recap_items", ["institution_id"])

    op.create_table(
        "lms_configs",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False, unique=True),
        sa.Column("provider", sa.String(length=64), nullable=False),
        sa.Column("endpoint_url", sa.String(length=255), nullable=False),
        sa.Column("connected", sa.Boolean(), nullable=False),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_lms_configs_institution_id", "lms_configs", ["institution_id"])


def downgrade() -> None:
    op.drop_table("lms_configs")
    op.drop_table("recap_items")
    op.drop_table("poll_responses")
    op.drop_table("live_polls")
    op.drop_table("engagement_windows")
    op.drop_table("lecture_sessions")
    op.drop_table("courses")
    op.drop_table("consent_preferences")
    op.drop_table("user_sessions")
