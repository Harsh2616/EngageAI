"""Add UserAccount, CourseEnrollment, join codes, distinct consent columns, and v2 telemetry fields.

Revision ID: 0002_v2_auth_enrollment
Revises: 0001_initial_schema
Create Date: 2026-12-18 13:45:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0002_v2_auth_enrollment"
down_revision: str | Sequence[str] | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "user_accounts",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("email", sa.String(length=180), nullable=False),
        sa.Column("user_name", sa.String(length=120), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column("student_id", sa.String(length=64), nullable=False),
        sa.Column("password_hash", sa.String(length=255), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("institution_id", "email", name="uq_user_accounts_inst_email"),
    )
    op.create_index("ix_user_accounts_institution_id", "user_accounts", ["institution_id"])
    op.create_index("ix_user_accounts_email", "user_accounts", ["email"])
    op.create_index("ix_user_accounts_student_id", "user_accounts", ["student_id"])

    op.create_table(
        "course_enrollments",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("student_id", sa.String(length=64), nullable=False),
        sa.Column(
            "course_id",
            sa.String(length=64),
            sa.ForeignKey("courses.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "lecture_id",
            sa.String(length=64),
            sa.ForeignKey("lecture_sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint(
            "institution_id",
            "student_id",
            "lecture_id",
            name="uq_course_enrollments_student_lecture",
        ),
    )
    op.create_index("ix_course_enrollments_institution_id", "course_enrollments", ["institution_id"])
    op.create_index("ix_course_enrollments_student_id", "course_enrollments", ["student_id"])
    op.create_index("ix_course_enrollments_course_id", "course_enrollments", ["course_id"])
    op.create_index("ix_course_enrollments_lecture_id", "course_enrollments", ["lecture_id"])

    op.add_column(
        "consent_preferences",
        sa.Column(
            "remember_lesson_position",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )
    op.add_column(
        "consent_preferences",
        sa.Column(
            "keep_practice_answers",
            sa.Boolean(),
            nullable=False,
            server_default=sa.false(),
        ),
    )

    op.add_column(
        "lecture_sessions",
        sa.Column("join_code", sa.String(length=12), nullable=True),
    )
    op.add_column(
        "lecture_sessions",
        sa.Column("chapters_json", sa.Text(), nullable=True),
    )
    op.create_index(
        "ix_lecture_sessions_join_code",
        "lecture_sessions",
        ["join_code"],
        unique=True,
    )

    op.add_column(
        "engagement_windows",
        sa.Column("concept_id", sa.String(length=120), nullable=True),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("confidence_tap", sa.Integer(), nullable=True),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("hints_used", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("help_requests", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("questions_asked", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("teach_back_score", sa.Float(), nullable=True),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("depth_level", sa.Integer(), nullable=False, server_default="0"),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("evidence_quality", sa.Float(), nullable=False, server_default="0.7"),
    )


def downgrade() -> None:
    op.drop_column("engagement_windows", "evidence_quality")
    op.drop_column("engagement_windows", "depth_level")
    op.drop_column("engagement_windows", "teach_back_score")
    op.drop_column("engagement_windows", "questions_asked")
    op.drop_column("engagement_windows", "help_requests")
    op.drop_column("engagement_windows", "hints_used")
    op.drop_column("engagement_windows", "attempts")
    op.drop_column("engagement_windows", "confidence_tap")
    op.drop_column("engagement_windows", "concept_id")

    op.drop_index("ix_lecture_sessions_join_code", table_name="lecture_sessions")
    op.drop_column("lecture_sessions", "chapters_json")
    op.drop_column("lecture_sessions", "join_code")

    op.drop_column("consent_preferences", "keep_practice_answers")
    op.drop_column("consent_preferences", "remember_lesson_position")

    op.drop_index("ix_course_enrollments_lecture_id", table_name="course_enrollments")
    op.drop_index("ix_course_enrollments_course_id", table_name="course_enrollments")
    op.drop_index("ix_course_enrollments_student_id", table_name="course_enrollments")
    op.drop_index("ix_course_enrollments_institution_id", table_name="course_enrollments")
    op.drop_table("course_enrollments")

    op.drop_index("ix_user_accounts_student_id", table_name="user_accounts")
    op.drop_index("ix_user_accounts_email", table_name="user_accounts")
    op.drop_index("ix_user_accounts_institution_id", table_name="user_accounts")
    op.drop_table("user_accounts")
