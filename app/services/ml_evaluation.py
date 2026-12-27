"""Offline multimodal engagement model evaluation adapted from Aastha's ML fusion module."""

from typing import Any
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

FEATURE_NAMES = [
    "face_presence_ratio",
    "head_yaw_deg",
    "head_pitch_deg",
    "attention_proxy",
    "pause_count",
    "rewind_count",
    "seek_count",
    "completion_pct",
    "tab_focused",
    "quiz_accuracy",
    "response_latency_norm",
    "chat_activity",
]

BENCHMARK_SUMMARY: dict[str, Any] = {
    "is_synthetic": True,
    "data_source": "reference_metadata_only",
    "disclaimer": (
        "Dataset statistics below are published reference metadata for DAiSEE and OULAD. "
        "Offline evaluation runs in this app use generated synthetic vectors — do NOT quote "
        "those scores as real DAiSEE or OULAD accuracy."
    ),
    "datasets": [
        {
            "name": "DAiSEE (Dataset for AI in Secondary and Higher Education)",
            "institution": "IIT Guwahati / ACM Multimedia",
            "samples": 9068,
            "subjects": 112,
            "target_labels": ["Boredom", "Engagement", "Confusion", "Frustration"],
            "engagement_scale": "4-point ordinal (0: Very Low, 1: Low, 2: High, 3: Very High)",
            "modality": "Visual face video (30 fps)",
            "preprocessing": "Face ROI cropping, 10-second temporal pooling, landmark head-pose normalization",
            "notes": "India's first multi-label student video dataset recorded in real classroom and remote learning settings.",
        },
        {
            "name": "OULAD (Open University Learning Analytics Dataset)",
            "institution": "The Open University, UK",
            "samples": 32593,
            "target_labels": ["Distinction", "Pass", "Fail", "Withdrawn"],
            "modality": "LMS interaction clicks, assessment submission latency, forum participation",
            "preprocessing": "Sum of VLE clicks per 10-second/daily window, assessment score normalization",
            "notes": "Gold standard for learner interaction and early drop-out prediction.",
        },
    ],
    "ethical_limitations": [
        "Facial expressions and head pose are observable signals, NOT infallible proof of cognitive comprehension.",
        "Cross-dataset alignment introduces covariate shift between synthetic and real-world student environments.",
        "Evaluation must enforce subject-independent train/test splits to prevent identity leakage.",
        "Scores must be interpreted as decision-support heuristics, never as automated academic penalties.",
    ],
}


def run_offline_evaluation(algorithm: str = "random_forest") -> dict[str, Any]:
    """Run offline validation on synthetic multimodal engagement vectors aligned with DAiSEE & OULAD."""
    rng = np.random.default_rng(42)

    n0, n1, n2 = 80, 180, 140
    x0 = np.column_stack([
        rng.uniform(0.1, 0.5, n0),
        rng.uniform(15, 40, n0),
        rng.uniform(10, 30, n0),
        rng.uniform(0.1, 0.4, n0),
        rng.poisson(3.0, n0),
        rng.poisson(2.5, n0),
        rng.poisson(2.0, n0),
        rng.uniform(10, 45, n0),
        rng.binomial(1, 0.35, n0),
        rng.uniform(0.2, 0.5, n0),
        rng.uniform(0.2, 0.5, n0),
        rng.poisson(0.2, n0),
    ])
    x1 = np.column_stack([
        rng.uniform(0.6, 0.9, n1),
        rng.uniform(4, 18, n1),
        rng.uniform(3, 15, n1),
        rng.uniform(0.5, 0.75, n1),
        rng.poisson(1.0, n1),
        rng.poisson(0.8, n1),
        rng.poisson(0.5, n1),
        rng.uniform(50, 85, n1),
        rng.binomial(1, 0.85, n1),
        rng.uniform(0.6, 0.8, n1),
        rng.uniform(0.5, 0.75, n1),
        rng.poisson(1.2, n1),
    ])
    x2 = np.column_stack([
        rng.uniform(0.85, 1.0, n2),
        rng.uniform(0, 8, n2),
        rng.uniform(0, 7, n2),
        rng.uniform(0.8, 1.0, n2),
        rng.poisson(0.2, n2),
        rng.poisson(0.2, n2),
        rng.poisson(0.1, n2),
        rng.uniform(80, 100, n2),
        rng.binomial(1, 0.98, n2),
        rng.uniform(0.8, 1.0, n2),
        rng.uniform(0.75, 1.0, n2),
        rng.poisson(2.5, n2),
    ])

    X = np.vstack([x0, x1, x2])
    y = np.concatenate([np.zeros(n0, dtype=int), np.ones(n1, dtype=int), np.full(n2, 2, dtype=int)])

    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.25, random_state=42, stratify=y)
    scaler = StandardScaler()
    X_train_s = scaler.fit_transform(X_train)
    X_test_s = scaler.transform(X_test)

    if algorithm == "logistic_regression":
        model = LogisticRegression(max_iter=500, random_state=42)
    else:
        algorithm = "random_forest"
        model = RandomForestClassifier(n_estimators=100, random_state=42)

    model.fit(X_train_s, y_train)
    y_pred = model.predict(X_test_s)

    importances: dict[str, float] = {}
    if hasattr(model, "feature_importances_"):
        importances = {name: round(float(val), 4) for name, val in zip(FEATURE_NAMES, model.feature_importances_)}
    elif hasattr(model, "coef_"):
        mean_coef = np.mean(np.abs(model.coef_), axis=0)
        total = float(np.sum(mean_coef)) or 1.0
        importances = {name: round(float(val / total), 4) for name, val in zip(FEATURE_NAMES, mean_coef)}

    return {
        "algorithm": algorithm,
        "is_synthetic": True,
        "data_source": "synthetic_generated",
        "disclaimer": (
            "Synthetic demo metrics only: trained and tested on 400 randomly generated vectors, "
            "NOT real DAiSEE or OULAD datasets. Do not report as real-world model accuracy."
        ),
        "train_samples": int(len(X_train)),
        "test_samples": int(len(X_test)),
        "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
        "macro_f1": round(float(f1_score(y_test, y_pred, average="macro")), 4),
        "confusion_matrix": confusion_matrix(y_test, y_pred).tolist(),
        "labels": ["Low", "Nominal", "High"],
        "feature_importances": importances,
    }
