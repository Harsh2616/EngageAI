"""Add persistent activity_events table for classroom signals.

Revision ID: 0006_v6_activity_events
Revises: 0005_v5_recap_student_scope
Create Date: 2026-12-24 17:16:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0006_v6_activity_events"
down_revision: str | Sequence[str] | None = "0005_v5_recap_student_scope"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "activity_events",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column("lecture_id", sa.String(length=64), nullable=False),
        sa.Column("student_id", sa.String(length=64), nullable=False),
        sa.Column("event_type", sa.String(length=32), nullable=False),
        sa.Column("detail", sa.String(length=280), nullable=False, server_default=""),
        sa.Column("topic", sa.String(length=120), nullable=False, server_default="General"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["lecture_id"], ["lecture_sessions.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_activity_events_institution_id", "activity_events", ["institution_id"])
    op.create_index("ix_activity_events_lecture_id", "activity_events", ["lecture_id"])
    op.create_index("ix_activity_events_student_id", "activity_events", ["student_id"])
    op.create_index("ix_activity_events_event_type", "activity_events", ["event_type"])
    op.create_index("ix_activity_events_topic", "activity_events", ["topic"])
    op.create_index("ix_activity_events_created_at", "activity_events", ["created_at"])


def downgrade() -> None:
    op.drop_index("ix_activity_events_created_at", table_name="activity_events")
    op.drop_index("ix_activity_events_topic", table_name="activity_events")
    op.drop_index("ix_activity_events_event_type", table_name="activity_events")
    op.drop_index("ix_activity_events_student_id", table_name="activity_events")
    op.drop_index("ix_activity_events_lecture_id", table_name="activity_events")
    op.drop_index("ix_activity_events_institution_id", table_name="activity_events")
    op.drop_table("activity_events")
