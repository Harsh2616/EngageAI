"""Add per-lecture quizzes and persisted quiz attempts tables.

Revision ID: 0007_v7_lecture_quizzes
Revises: 0006_v6_activity_events
Create Date: 2026-12-24 17:24:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0007_v7_lecture_quizzes"
down_revision: str | Sequence[str] | None = "0006_v6_activity_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "lecture_quizzes",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("lecture_id", sa.String(length=64), nullable=False),
        sa.Column("chapter_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("options_json", sa.Text(), nullable=False),
        sa.Column("correct_option_id", sa.String(length=16), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False, server_default=""),
        sa.Column("lecture_time_s", sa.Float(), nullable=False, server_default="30.0"),
        sa.Column("created_by", sa.String(length=64), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["lecture_id"], ["lecture_sessions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_lecture_quizzes_institution_id", "lecture_quizzes", ["institution_id"])
    op.create_index("ix_lecture_quizzes_lecture_id", "lecture_quizzes", ["lecture_id"])
    op.create_index("ix_lecture_quizzes_created_at", "lecture_quizzes", ["created_at"])

    op.create_table(
        "quiz_attempts",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("lecture_id", sa.String(length=64), nullable=False),
        sa.Column("quiz_id", sa.String(length=64), nullable=False),
        sa.Column("student_id", sa.String(length=64), nullable=False),
        sa.Column("selected_option_id", sa.String(length=16), nullable=False),
        sa.Column("is_correct", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("response_time_s", sa.Float(), nullable=False, server_default="0.0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["lecture_id"], ["lecture_sessions.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["quiz_id"], ["lecture_quizzes.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_quiz_attempts_institution_id", "quiz_attempts", ["institution_id"])
    op.create_index("ix_quiz_attempts_lecture_id", "quiz_attempts", ["lecture_id"])
    op.create_index("ix_quiz_attempts_quiz_id", "quiz_attempts", ["quiz_id"])
    op.create_index("ix_quiz_attempts_student_id", "quiz_attempts", ["student_id"])
    op.create_index("ix_quiz_attempts_created_at", "quiz_attempts", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_quiz_attempts_created_at", table_name="quiz_attempts")
    op.drop_index("ix_quiz_attempts_student_id", table_name="quiz_attempts")
    op.drop_index("ix_quiz_attempts_quiz_id", table_name="quiz_attempts")
    op.drop_index("ix_quiz_attempts_lecture_id", table_name="quiz_attempts")
    op.drop_index("ix_quiz_attempts_institution_id", table_name="quiz_attempts")
    op.drop_table("quiz_attempts")

    op.drop_index("ix_lecture_quizzes_created_at", table_name="lecture_quizzes")
    op.drop_index("ix_lecture_quizzes_lecture_id", table_name="lecture_quizzes")
    op.drop_index("ix_lecture_quizzes_institution_id", table_name="lecture_quizzes")
    op.drop_table("lecture_quizzes")
