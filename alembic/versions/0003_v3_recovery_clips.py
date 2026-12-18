"""Add closed-loop recovery and video position columns for merged struggle clips.

Revision ID: 0003_v3_recovery_clips
Revises: 0002_v2_auth_enrollment
Create Date: 2026-12-18 15:15:00
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "0003_v3_recovery_clips"
down_revision: str | Sequence[str] | None = "0002_v2_auth_enrollment"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "engagement_windows",
        sa.Column("recovered", sa.Boolean(), nullable=True),
    )
    op.add_column(
        "engagement_windows",
        sa.Column("video_position_sec", sa.Integer(), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("engagement_windows", "video_position_sec")
    op.drop_column("engagement_windows", "recovered")
