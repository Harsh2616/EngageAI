"""Model evaluation and academic benchmark endpoints."""

from typing import Any
from fastapi import APIRouter
from app.services.ml_evaluation import BENCHMARK_SUMMARY, run_offline_evaluation

router = APIRouter(prefix="/evaluation", tags=["evaluation"])


@router.get("/benchmark_summary")
def get_benchmark_summary() -> dict[str, Any]:
    """Return documented benchmark datasets (DAiSEE & OULAD) and ethical limitations."""
    return BENCHMARK_SUMMARY


@router.post("/run_model_evaluation")
def run_model_evaluation(algorithm: str = "random_forest") -> dict[str, Any]:
    """Execute an offline validation run on aligned multimodal engagement vectors."""
    return run_offline_evaluation(algorithm=algorithm)
