"""Add anonymous k>=5 PeerHint table.

Revision ID: 0004_v4_peer_hints
Revises: 0003_v3_recovery_clips
Create Date: 2026-12-18 15:25:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0004_v4_peer_hints"
down_revision: str | Sequence[str] | None = "0003_v3_recovery_clips"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "peer_hints",
        sa.Column("id", sa.String(length=64), primary_key=True),
        sa.Column("institution_id", sa.String(length=64), nullable=False),
        sa.Column(
            "lecture_id",
            sa.String(length=64),
            sa.ForeignKey("lecture_sessions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("chapter_index", sa.Integer(), nullable=False),
        sa.Column("concept_id", sa.String(length=120), nullable=True),
        sa.Column("student_id", sa.String(length=64), nullable=False),
        sa.Column("hint_text", sa.String(length=220), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_peer_hints_institution_id", "peer_hints", ["institution_id"])
    op.create_index("ix_peer_hints_lecture_id", "peer_hints", ["lecture_id"])
    op.create_index("ix_peer_hints_student_id", "peer_hints", ["student_id"])


def downgrade() -> None:
    op.drop_index("ix_peer_hints_student_id", table_name="peer_hints")
    op.drop_index("ix_peer_hints_lecture_id", table_name="peer_hints")
    op.drop_index("ix_peer_hints_institution_id", table_name="peer_hints")
    op.drop_table("peer_hints")
