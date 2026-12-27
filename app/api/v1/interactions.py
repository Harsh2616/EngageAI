"""Database-backed per-lecture quizzes and privacy-safe data-grounded teacher insights."""

from datetime import UTC, datetime
import json
from typing import Any, Literal
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import TokenPayload, get_current_user, get_optional_user, require_role
from app.models.domain import (
    ActivityEvent,
    EngagementWindow,
    LectureQuiz,
    LectureSession,
    LivePoll,
    PollResponse,
    QuizAttempt,
)
from app.repositories.analytics_repo import parse_chapters_json

router = APIRouter(prefix="/interactions", tags=["interactions"])

ActivityEventType = Literal[
    "copy_paste",
    "zoom_shortcut",
    "video_skip",
    "tab_switch",
    "gaze_away",
]

# Heuristic signal weights per learner for cohort risk indexing (0-100 scale).
# Used solely for anonymized instructional pacing indicators — never for grading.
_RISK_WEIGHTS: dict[str, float] = {
    "copy_paste": 12.0,
    "zoom_shortcut": 4.0,
    "video_skip": 10.0,
    "tab_switch": 8.0,
    "gaze_away": 6.0,
}


class QuizOption(BaseModel):
    id: str = Field(min_length=1, max_length=16)
    text: str = Field(min_length=1, max_length=300)


class QuizItem(BaseModel):
    id: str
    lecture_id: str
    chapter_index: int = 0
    question: str
    options: list[QuizOption]
    correct_option_id: str | None = None
    explanation: str | None = None
    lecture_time_s: float = 30.0


class QuizCreateRequest(BaseModel):
    chapter_index: int = Field(default=0, ge=0, le=50)
    question: str = Field(min_length=5, max_length=500)
    options: list[QuizOption] = Field(min_length=2, max_length=6)
    correct_option_id: str = Field(min_length=1, max_length=16)
    explanation: str = Field(default="", max_length=600)
    lecture_time_s: float = Field(default=30.0, ge=0.0, le=86400.0)


class QuizSubmission(BaseModel):
    student_id: str = Field(min_length=1, max_length=64)
    lecture_id: str = Field(min_length=1, max_length=64)
    quiz_id: str = Field(min_length=1, max_length=64)
    selected_option_id: str = Field(min_length=1, max_length=16)
    response_time_s: float = Field(default=0.0, ge=0.0, le=3600.0)


class ActivityEventIn(BaseModel):
    student_id: str = Field(min_length=1, max_length=64)
    lecture_id: str = Field(min_length=1, max_length=64)
    event_type: ActivityEventType
    detail: str = Field(default="", max_length=280)
    topic: str = Field(default="General", min_length=1, max_length=120)


class AssistantQueryIn(BaseModel):
    lecture_id: str = Field(min_length=1, max_length=64)
    question: str = Field(min_length=1, max_length=500)


def _quiz_to_item(row: LectureQuiz, *, include_answer: bool) -> QuizItem:
    raw_options = json.loads(row.options_json) if row.options_json else []
    options = [QuizOption(**opt) for opt in raw_options]
    return QuizItem(
        id=row.id,
        lecture_id=row.lecture_id,
        chapter_index=row.chapter_index,
        question=row.question,
        options=options,
        correct_option_id=row.correct_option_id if include_answer else None,
        explanation=row.explanation if include_answer else None,
        lecture_time_s=row.lecture_time_s,
    )


@router.get("/quizzes/{lecture_id}", response_model=list[QuizItem])
async def get_lecture_quizzes(
    lecture_id: str,
    user: TokenPayload | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[QuizItem]:
    """Return database-backed checkpoint quizzes for the requested lecture."""
    settings = get_settings()
    inst_id = user.institution_id if user is not None else settings.institution_id
    include_answer = user is not None and user.role in {"Teacher", "Admin"}

    rows = (
        await db.execute(
            select(LectureQuiz)
            .where(
                LectureQuiz.institution_id == inst_id,
                LectureQuiz.lecture_id == lecture_id,
            )
            .order_by(LectureQuiz.lecture_time_s.asc(), LectureQuiz.created_at.asc())
        )
    ).scalars().all()
    return [_quiz_to_item(row, include_answer=include_answer) for row in rows]


@router.post("/quizzes/{lecture_id}", response_model=QuizItem, status_code=status.HTTP_201_CREATED)
async def create_lecture_quiz(
    lecture_id: str,
    payload: QuizCreateRequest,
    user: TokenPayload = Depends(require_role("Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> QuizItem:
    """Create a lecture-specific checkpoint quiz question (Teacher/Admin only)."""
    lecture = (
        await db.execute(
            select(LectureSession.id).where(
                LectureSession.institution_id == user.institution_id,
                LectureSession.id == lecture_id,
            )
        )
    ).scalar_one_or_none()
    if lecture is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lecture session not found.",
        )

    option_ids = [opt.id.strip() for opt in payload.options]
    if len(set(option_ids)) != len(option_ids):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Quiz option IDs must be unique.",
        )
    if payload.correct_option_id.strip() not in option_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="correct_option_id must match one of the provided option IDs.",
        )

    quiz = LectureQuiz(
        id=f"quiz-{uuid4().hex[:10]}",
        institution_id=user.institution_id,
        lecture_id=lecture_id,
        chapter_index=payload.chapter_index,
        question=payload.question.strip(),
        options_json=json.dumps([{"id": opt.id.strip(), "text": opt.text.strip()} for opt in payload.options]),
        correct_option_id=payload.correct_option_id.strip(),
        explanation=payload.explanation.strip(),
        lecture_time_s=payload.lecture_time_s,
        created_by=user.student_id,
        created_at=datetime.now(UTC),
    )
    db.add(quiz)
    await db.commit()
    await db.refresh(quiz)
    return _quiz_to_item(quiz, include_answer=True)


@router.delete("/quizzes/{lecture_id}/{quiz_id}")
async def delete_lecture_quiz(
    lecture_id: str,
    quiz_id: str,
    user: TokenPayload = Depends(require_role("Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Delete a lecture checkpoint quiz question (Teacher/Admin only)."""
    quiz = (
        await db.execute(
            select(LectureQuiz).where(
                LectureQuiz.institution_id == user.institution_id,
                LectureQuiz.lecture_id == lecture_id,
                LectureQuiz.id == quiz_id,
            )
        )
    ).scalar_one_or_none()
    if quiz is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz question not found.")

    await db.delete(quiz)
    await db.commit()
    return {"status": "deleted", "quiz_id": quiz_id, "lecture_id": lecture_id}


@router.post("/submit_quiz")
async def submit_quiz_answer(
    payload: QuizSubmission,
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Evaluate and persist a student's quiz submission with instant feedback."""
    if user.role != "Admin" and payload.student_id != user.student_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only submit quiz answers for your own session.",
        )

    quiz = (
        await db.execute(
            select(LectureQuiz).where(
                LectureQuiz.institution_id == user.institution_id,
                LectureQuiz.lecture_id == payload.lecture_id,
                LectureQuiz.id == payload.quiz_id,
            )
        )
    ).scalar_one_or_none()
    if quiz is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Quiz question not found.")

    is_correct = payload.selected_option_id.strip() == quiz.correct_option_id
    attempt = QuizAttempt(
        id=f"qa-{uuid4().hex[:12]}",
        institution_id=user.institution_id,
        lecture_id=payload.lecture_id,
        quiz_id=quiz.id,
        student_id=user.student_id if user.role != "Admin" else payload.student_id,
        selected_option_id=payload.selected_option_id.strip(),
        is_correct=is_correct,
        response_time_s=payload.response_time_s,
        created_at=datetime.now(UTC),
    )
    db.add(attempt)
    await db.commit()

    return {
        "status": "success",
        "quiz_id": quiz.id,
        "lecture_id": payload.lecture_id,
        "is_correct": is_correct,
        "correct_option_id": quiz.correct_option_id,
        "explanation": quiz.explanation,
    }


def _compute_cohort_risk(events_by_type: dict[str, int], learner_count: int) -> tuple[int, str]:
    """Compute a normalized heuristic cohort risk indicator (0-99) per learner."""
    if learner_count <= 0:
        return 0, "Low"
    weighted = sum(events_by_type.get(etype, 0) * weight for etype, weight in _RISK_WEIGHTS.items())
    per_learner = weighted / learner_count
    score = int(min(99, round(per_learner)))
    level = "High" if score >= 60 else ("Moderate" if score >= 35 else "Low")
    return score, level


@router.post("/activity", status_code=status.HTTP_201_CREATED)
async def log_student_activity(
    payload: ActivityEventIn,
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Persist integrity, video skip, tab switch, or gaze-away signals in the database."""
    if user.role != "Admin" and payload.student_id != user.student_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You can only record activity signals for your own session.",
        )

    lecture = (
        await db.execute(
            select(LectureSession.id).where(
                LectureSession.institution_id == user.institution_id,
                LectureSession.id == payload.lecture_id,
            )
        )
    ).scalar_one_or_none()
    if lecture is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Lecture session not found.",
        )

    event = ActivityEvent(
        id=f"act-{uuid4().hex[:12]}",
        institution_id=user.institution_id,
        lecture_id=payload.lecture_id,
        student_id=user.student_id if user.role != "Admin" else payload.student_id,
        event_type=payload.event_type,
        detail=payload.detail.strip(),
        topic=payload.topic.strip() or "General",
        created_at=datetime.now(UTC),
    )
    db.add(event)
    await db.commit()

    total_events = (
        await db.execute(
            select(func.count(ActivityEvent.id)).where(
                ActivityEvent.institution_id == user.institution_id,
                ActivityEvent.lecture_id == payload.lecture_id,
            )
        )
    ).scalar_one()

    return {"status": "recorded", "event_id": event.id, "total_events": int(total_events)}


async def _build_privacy_safe_insights(
    db: AsyncSession,
    institution_id: str,
    lecture_id: str,
) -> dict[str, Any]:
    """Aggregate activity alerts at the k-anonymous cohort/topic level (no student IDs)."""
    settings = get_settings()
    threshold = settings.min_privacy_group_size

    rows = (
        await db.execute(
            select(
                ActivityEvent.student_id,
                ActivityEvent.event_type,
                ActivityEvent.topic,
            ).where(
                ActivityEvent.institution_id == institution_id,
                ActivityEvent.lecture_id == lecture_id,
            )
        )
    ).all()

    distinct_students = {str(sid) for sid, _, _ in rows}
    learner_count = len(distinct_students)

    if learner_count < threshold:
        return {
            "lecture_id": lecture_id,
            "privacy_threshold": threshold,
            "distinct_students": learner_count,
            "cohort_visible": False,
            "privacy_notice": (
                f"Individual and small-group alerts are hidden until at least {threshold} distinct "
                f"students have recorded signals ({learner_count}/{threshold}). No student IDs are exposed."
            ),
            "student_alerts": [],
            "total_integrity_flags": None,
            "total_video_skips": None,
            "total_gaze_away": None,
            "total_tab_switches": None,
        }

    by_topic_students: dict[str, set[str]] = {}
    by_topic_counts: dict[str, dict[str, int]] = {}
    overall_counts: dict[str, int] = {
        "copy_paste": 0,
        "zoom_shortcut": 0,
        "video_skip": 0,
        "tab_switch": 0,
        "gaze_away": 0,
    }

    for sid, etype, topic in rows:
        sid_str = str(sid)
        topic_name = str(topic or "General").strip() or "General"
        etype_str = str(etype)
        if etype_str in overall_counts:
            overall_counts[etype_str] += 1
        by_topic_students.setdefault(topic_name, set()).add(sid_str)
        counts = by_topic_counts.setdefault(
            topic_name,
            {
                "copy_paste": 0,
                "zoom_shortcut": 0,
                "video_skip": 0,
                "tab_switch": 0,
                "gaze_away": 0,
            },
        )
        if etype_str in counts:
            counts[etype_str] += 1

    alerts: list[dict[str, Any]] = []
    for topic_name in sorted(by_topic_students):
        group_size = len(by_topic_students[topic_name])
        if group_size < threshold:
            continue
        counts = by_topic_counts[topic_name]
        risk_score, risk_level = _compute_cohort_risk(counts, group_size)
        alerts.append(
            {
                "group_label": f"Cohort · {topic_name}",
                "topic": topic_name,
                "group_size": group_size,
                "copy_paste": counts["copy_paste"],
                "zoom_shortcut": counts["zoom_shortcut"],
                "video_skip": counts["video_skip"],
                "tab_switch": counts["tab_switch"],
                "gaze_away": counts["gaze_away"],
                "risk_score": risk_score,
                "risk_level": risk_level,
            }
        )

    if not alerts:
        risk_score, risk_level = _compute_cohort_risk(overall_counts, learner_count)
        alerts.append(
            {
                "group_label": f"Class cohort ({learner_count} learners)",
                "topic": "All topics",
                "group_size": learner_count,
                "copy_paste": overall_counts["copy_paste"],
                "zoom_shortcut": overall_counts["zoom_shortcut"],
                "video_skip": overall_counts["video_skip"],
                "tab_switch": overall_counts["tab_switch"],
                "gaze_away": overall_counts["gaze_away"],
                "risk_score": risk_score,
                "risk_level": risk_level,
            }
        )

    return {
        "lecture_id": lecture_id,
        "privacy_threshold": threshold,
        "distinct_students": learner_count,
        "cohort_visible": True,
        "privacy_notice": (
            f"Showing anonymized cohort summaries only (minimum {threshold} distinct learners per group). "
            "Risk scores are heuristic pacing indicators, not grades."
        ),
        "student_alerts": alerts,
        "total_integrity_flags": overall_counts["copy_paste"] + overall_counts["zoom_shortcut"],
        "total_video_skips": overall_counts["video_skip"],
        "total_gaze_away": overall_counts["gaze_away"],
        "total_tab_switches": overall_counts["tab_switch"],
    }


async def _gather_lecture_analytics(
    db: AsyncSession,
    institution_id: str,
    lecture_id: str,
) -> dict[str, Any]:
    """Query live chapter struggle, quiz accuracy, and poll stats strictly obeying k >= threshold."""
    settings = get_settings()
    threshold = settings.min_privacy_group_size

    lecture = (
        await db.execute(
            select(LectureSession).where(
                LectureSession.institution_id == institution_id,
                LectureSession.id == lecture_id,
            )
        )
    ).scalar_one_or_none()
    chapters = parse_chapters_json(lecture.chapters_json if lecture else None)
    lecture_title = lecture.title if lecture else lecture_id

    win_rows = (
        await db.execute(
            select(
                EngagementWindow.chapter_index,
                EngagementWindow.student_id,
                EngagementWindow.i_am_lost,
                EngagementWindow.total_score,
            ).where(
                EngagementWindow.institution_id == institution_id,
                EngagementWindow.lecture_id == lecture_id,
            )
        )
    ).all()

    chapter_lost: dict[int, set[str]] = {}
    chapter_scores: dict[int, list[float]] = {}
    for ch_idx, sid, is_lost, score in win_rows:
        idx = int(ch_idx)
        chapter_scores.setdefault(idx, []).append(float(score))
        if is_lost:
            chapter_lost.setdefault(idx, set()).add(str(sid))

    visible_struggle_chapters: list[dict[str, Any]] = []
    for idx, lost_students in sorted(chapter_lost.items()):
        if len(lost_students) >= threshold:
            title = chapters[idx] if 0 <= idx < len(chapters) else f"Chapter {idx + 1}"
            scores = chapter_scores.get(idx, [])
            avg_pct = int(round((sum(scores) / len(scores)) * 100)) if scores else 0
            visible_struggle_chapters.append(
                {
                    "chapter_index": idx,
                    "title": title,
                    "lost_students": len(lost_students),
                    "avg_score_pct": avg_pct,
                }
            )
    visible_struggle_chapters.sort(key=lambda c: (-c["lost_students"], c["avg_score_pct"]))

    # Quiz accuracy analytics (strictly k-anonymous)
    quiz_rows = (
        await db.execute(
            select(LectureQuiz.id, LectureQuiz.question, LectureQuiz.chapter_index).where(
                LectureQuiz.institution_id == institution_id,
                LectureQuiz.lecture_id == lecture_id,
            )
        )
    ).all()
    quiz_meta = {str(qid): (str(q), int(ch)) for qid, q, ch in quiz_rows}

    attempt_rows = (
        await db.execute(
            select(
                QuizAttempt.quiz_id,
                QuizAttempt.student_id,
                QuizAttempt.is_correct,
            ).where(
                QuizAttempt.institution_id == institution_id,
                QuizAttempt.lecture_id == lecture_id,
            )
        )
    ).all()
    attempt_students = {str(sid) for _, sid, _ in attempt_rows}
    quiz_stats: list[dict[str, Any]] = []
    if len(attempt_students) >= threshold:
        by_quiz: dict[str, list[tuple[str, bool]]] = {}
        for qid, sid, ok in attempt_rows:
            by_quiz.setdefault(str(qid), []).append((str(sid), bool(ok)))
        for qid, entries in by_quiz.items():
            uniq = {s for s, _ in entries}
            if len(uniq) < threshold:
                continue
            correct_count = sum(1 for _, ok in entries if ok)
            acc = int(round((correct_count / len(entries)) * 100))
            q_text, ch_idx = quiz_meta.get(qid, (qid, 0))
            quiz_stats.append(
                {
                    "quiz_id": qid,
                    "question": q_text,
                    "chapter_index": ch_idx,
                    "distinct_students": len(uniq),
                    "attempts": len(entries),
                    "accuracy_pct": acc,
                }
            )
        quiz_stats.sort(key=lambda s: s["accuracy_pct"])

    poll_count = int(
        (
            await db.execute(
                select(func.count(LivePoll.id)).where(
                    LivePoll.institution_id == institution_id,
                    LivePoll.lecture_id == lecture_id,
                )
            )
        ).scalar_one()
    )
    poll_responses = int(
        (
            await db.execute(
                select(func.count(PollResponse.id))
                .join(LivePoll, PollResponse.poll_id == LivePoll.id)
                .where(
                    LivePoll.institution_id == institution_id,
                    LivePoll.lecture_id == lecture_id,
                )
            )
        ).scalar_one()
    )

    return {
        "lecture_title": lecture_title,
        "privacy_threshold": threshold,
        "struggle_chapters": visible_struggle_chapters,
        "quiz_count": len(quiz_rows),
        "quiz_distinct_students": len(attempt_students),
        "quiz_stats": quiz_stats,
        "poll_count": poll_count,
        "poll_responses": poll_responses,
    }


@router.get("/teacher-insights/{lecture_id}")
async def get_teacher_insights(
    lecture_id: str,
    user: TokenPayload = Depends(require_role("Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Return k-anonymous aggregated cohort alerts and risk indicators (Teacher/Admin only)."""
    return await _build_privacy_safe_insights(db, user.institution_id, lecture_id)


@router.post("/assistant")
async def query_teacher_assistant(
    payload: AssistantQueryIn,
    user: TokenPayload = Depends(require_role("Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Privacy-safe AI Teacher Assistant grounded strictly in live DB analytics for this lecture."""
    q = payload.question.lower()
    insights = await _build_privacy_safe_insights(db, user.institution_id, payload.lecture_id)
    analytics = await _gather_lecture_analytics(db, user.institution_id, payload.lecture_id)
    threshold = analytics["privacy_threshold"]

    if "topic" in q or "difficult" in q or "struggl" in q or "chapter" in q:
        hard_chapters = analytics["struggle_chapters"]
        low_quizzes = analytics["quiz_stats"]
        parts: list[str] = []
        if hard_chapters:
            top = hard_chapters[0]
            parts.append(
                f"In “{analytics['lecture_title']}”, the most challenging chapter meeting the "
                f"{threshold}+ privacy rule is Chapter {top['chapter_index'] + 1} ({top['title']}): "
                f"{top['lost_students']} distinct students tapped “I’m Lost” "
                f"(average engagement score {top['avg_score_pct']}%)."
            )
        if low_quizzes:
            qtop = low_quizzes[0]
            parts.append(
                f"Lowest-scoring checkpoint quiz ({qtop['distinct_students']} learners): "
                f"“{qtop['question']}” at {qtop['accuracy_pct']}% accuracy."
            )
        if not parts:
            parts.append(
                f"No chapter or quiz in “{analytics['lecture_title']}” has reached the {threshold}+ "
                "distinct-student struggle threshold yet."
            )
        answer = " ".join(parts)
    elif "quiz" in q or "accuracy" in q or "score" in q:
        if analytics["quiz_stats"]:
            lines = ", ".join(
                f"“{s['question'][:60]}” ({s['accuracy_pct']}% across {s['distinct_students']} learners)"
                for s in analytics["quiz_stats"][:3]
            )
            answer = f"Checkpoint quiz accuracy for “{analytics['lecture_title']}”: {lines}."
        else:
            answer = (
                f"“{analytics['lecture_title']}” has {analytics['quiz_count']} quiz question(s). "
                f"Per-quiz accuracy stays hidden until at least {threshold} distinct students submit "
                f"({analytics['quiz_distinct_students']}/{threshold})."
            )
    elif "poll" in q or "check" in q:
        answer = (
            f"“{analytics['lecture_title']}” has {analytics['poll_count']} live poll(s) "
            f"with {analytics['poll_responses']} recorded response(s)."
        )
    elif "least engaged" in q or "attention" in q or "risk" in q:
        if not insights["cohort_visible"]:
            answer = insights["privacy_notice"]
        else:
            top = sorted(insights["student_alerts"], key=lambda x: x["risk_score"], reverse=True)[:3]
            summary = ", ".join(
                f"{a['group_label']} ({a['group_size']} learners, pacing risk {a['risk_score']}%)"
                for a in top
            )
            answer = (
                f"Anonymized cohorts needing a pacing check (never individual names, min {threshold} learners): {summary}."
            )
    elif "skip" in q or "forward" in q:
        if not insights["cohort_visible"]:
            answer = insights["privacy_notice"]
        else:
            answer = (
                f"Total video skips across {insights['distinct_students']} learners: "
                f"{insights['total_video_skips']} (individual student names are hidden under the {threshold}+ privacy rule)."
            )
    elif "gaze" in q or "camera" in q:
        if not insights["cohort_visible"]:
            answer = insights["privacy_notice"]
        else:
            answer = (
                f"Optional on-device gaze-away events across {insights['distinct_students']} learners: "
                f"{insights['total_gaze_away']} (zero video frames are ever transmitted)."
            )
    elif "copy" in q or "paste" in q or "integrity" in q:
        if not insights["cohort_visible"]:
            answer = insights["privacy_notice"]
        else:
            answer = (
                f"Detected {insights['total_integrity_flags']} coding lab copy-paste or zoom shortcut events "
                f"across {insights['distinct_students']} learners."
            )
    else:
        parts = [f"Live summary for “{analytics['lecture_title']}”:"]
        if analytics["struggle_chapters"]:
            top = analytics["struggle_chapters"][0]
            parts.append(
                f"top struggle chapter is Ch. {top['chapter_index'] + 1} ({top['title']}, {top['lost_students']} learners lost);"
            )
        else:
            parts.append(f"no chapter has crossed {threshold}+ lost learners yet;")
        parts.append(
            f"{analytics['quiz_count']} checkpoint quiz(zes), {analytics['poll_count']} poll(s) "
            f"({analytics['poll_responses']} responses)."
        )
        if insights["cohort_visible"]:
            parts.append(
                f"Activity signals ({insights['distinct_students']} learners): "
                f"{insights['total_video_skips']} video skips, "
                f"{insights['total_gaze_away']} gaze-away events, "
                f"{insights['total_tab_switches']} tab switches, "
                f"{insights['total_integrity_flags']} coding lab flags."
            )
        else:
            parts.append(
                f"Activity cohort signals hidden ({insights['distinct_students']}/{threshold} distinct learners)."
            )
        answer = " ".join(parts)

    return {"lecture_id": payload.lecture_id, "question": payload.question, "answer": answer}
