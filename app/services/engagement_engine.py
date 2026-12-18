from abc import ABC, abstractmethod
from dataclasses import dataclass

from app.schemas.api import (
    BenchmarkStepOut,
    ClassroomMode,
    CompassState,
    IngestWindowRequest,
    ResearchLabel,
)

E1_E5_BENCHMARKS: list[BenchmarkStepOut] = [
    BenchmarkStepOut(step="E1 · Playback Telemetry Only", f1_score=0.68),
    BenchmarkStepOut(step="E2 · + Quick 20s Checks", f1_score=0.74),
    BenchmarkStepOut(step="E3 · + Gaze & Head Pose (Opt-In)", f1_score=0.79),
    BenchmarkStepOut(step="E4 · + Coding Lab Run/Error Cycles", f1_score=0.82),
    BenchmarkStepOut(step="E5 · Calibrated Multimodal Fusion", f1_score=0.85),
]

STORED_10S_FIELDS: list[str] = [
    "window_id",
    "timestamp",
    "visual_score",
    "playback_score",
    "interaction_score",
    "confidence",
    "occluded_flag",
]


@dataclass(frozen=True)
class EngagementEvaluation:
    """Computed 10-second multimodal engagement evaluation."""

    visual_score: float
    playback_score: float
    interaction_score: float
    visual_contribution: float
    playback_contribution: float
    interaction_contribution: float
    total_score: float
    confidence: int
    compass_state: CompassState
    research_label: ResearchLabel
    drop_risk_pct: int
    drop_risk_label: str
    zero_camera_penalty: bool


class BaseEngagementScorer(ABC):
    """Pluggable interface for 10-second multimodal engagement scoring."""

    @abstractmethod
    def score_window(self, payload: IngestWindowRequest) -> EngagementEvaluation:
        """Score a 10-second learning window."""


class DeterministicEngagementScorer(BaseEngagementScorer):
    """Deterministic scorer with missing-modality re-weighting and exact reconciliation."""

    def score_window(self, payload: IngestWindowRequest) -> EngagementEvaluation:
        camera_usable = (
            payload.mode != "Coding Lab"
            and payload.camera_active
            and not payload.occluded_flag
            and payload.visual_score is not None
        )

        playback = round(payload.playback_score, 4)
        interaction = round(payload.interaction_score, 4)

        if camera_usable and payload.visual_score is not None:
            visual = round(payload.visual_score, 4)
            visual_contrib = round(visual * 0.50, 4)
            playback_contrib = round(playback * 0.30, 4)
            interaction_contrib = round(interaction * 0.20, 4)
            confidence = 94
            zero_camera_penalty = False
        else:
            # Missing-modality masking: re-weight playback + interaction with zero score penalty
            visual = 0.0
            visual_contrib = 0.0
            playback_contrib = round(playback * 0.60, 4)
            interaction_contrib = round(interaction * 0.40, 4)
            confidence = 32 if payload.occluded_flag else 64
            zero_camera_penalty = True

        total_score = round(
            min(1.0, max(0.0, visual_contrib + playback_contrib + interaction_contrib)),
            4,
        )

        # Coding Lab consecutive error pattern shifts toward Stuck but Trying
        coding_stuck = payload.mode == "Coding Lab" and payload.coding_errors >= 2

        if payload.i_am_lost or coding_stuck or (interaction >= 0.65 and playback < 0.45):
            compass_state: CompassState = "Stuck but Trying"
        elif total_score >= 0.85:
            compass_state = "Deep Focus"
        elif total_score >= 0.65:
            compass_state = "On Track"
        elif total_score >= 0.42:
            compass_state = "Drifting"
        else:
            compass_state = "Needs Check-In"

        if total_score >= 0.72 and not payload.i_am_lost and not coding_stuck:
            research_label: ResearchLabel = "Highly Engaged"
        elif total_score >= 0.45:
            research_label = "Moderately Engaged"
        else:
            research_label = "Disengaged"

        raw_risk = int(round((1.0 - total_score) * 75)) + (12 if payload.i_am_lost else 0)
        drop_risk_pct = max(5, min(95, raw_risk))
        if drop_risk_pct <= 24:
            drop_risk_label = f"{drop_risk_pct}% · Low"
        elif drop_risk_pct <= 49:
            drop_risk_label = f"{drop_risk_pct}% · Medium"
        else:
            drop_risk_label = f"{drop_risk_pct}% · High"

        return EngagementEvaluation(
            visual_score=visual,
            playback_score=playback,
            interaction_score=interaction,
            visual_contribution=visual_contrib,
            playback_contribution=playback_contrib,
            interaction_contribution=interaction_contrib,
            total_score=total_score,
            confidence=confidence,
            compass_state=compass_state,
            research_label=research_label,
            drop_risk_pct=drop_risk_pct,
            drop_risk_label=drop_risk_label,
            zero_camera_penalty=zero_camera_penalty,
        )


def mode_to_effort_understanding(
    compass_state: CompassState,
    total_score: float,
) -> tuple[int, int]:
    """Derive 0-100 effort and understanding coordinates for Compass visualization."""
    base = int(round(total_score * 100))
    mapping: dict[CompassState, tuple[int, int]] = {
        "On Track": (max(65, base), max(72, base)),
        "Deep Focus": (max(82, base), max(84, base)),
        "Stuck but Trying": (max(75, base), min(45, max(28, base - 20))),
        "Drifting": (min(45, max(22, base - 10)), min(45, max(24, base - 12))),
        "Needs Check-In": (min(35, max(15, base)), min(35, max(15, base))),
    }
    return mapping[compass_state]


def get_engagement_scorer() -> BaseEngagementScorer:
    """Return the configured engagement scorer implementation."""
    return DeterministicEngagementScorer()
