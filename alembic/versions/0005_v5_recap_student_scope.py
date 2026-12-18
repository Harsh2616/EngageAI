"""Add optional student_id owner scoping on RecapItem.

Revision ID: 0005_v5_recap_student_scope
Revises: 0004_v4_peer_hints
Create Date: 2026-12-18 15:40:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0005_v5_recap_student_scope"
down_revision: str | Sequence[str] | None = "0004_v4_peer_hints"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "recap_items",
        sa.Column("student_id", sa.String(length=64), nullable=True),
    )
    op.create_index("ix_recap_items_student_id", "recap_items", ["student_id"])


def downgrade() -> None:
    op.drop_index("ix_recap_items_student_id", table_name="recap_items")
    op.drop_column("recap_items", "student_id")
