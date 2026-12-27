from collections import defaultdict, deque
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
import json
import logging
import time
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func, select

from app.api.v1 import auth_admin, classroom, engagement, evaluation, health, interactions, privacy
from app.core.config import get_settings
from app.core.database import Base, async_session_factory, engine
from app.core.security import hash_password
from app.models.domain import (
    ActivityEvent,
    ConsentPreference,
    Course,
    CourseEnrollment,
    EngagementWindow,
    LMSConfig,
    LectureQuiz,
    LectureSession,
    RecapItem,
    UserAccount,
    UserSession,
)

logger = logging.getLogger("engageai.api")

# In-memory sliding-window timestamps keyed by (client_ip, route_bucket)
_RATE_LIMIT_BUCKETS: dict[tuple[str, str], deque[float]] = defaultdict(deque)


async def seed_demo_data() -> None:
    """Populate idempotent institution-scoped demo accounts, courses, lectures, and anonymized windows."""
    settings = get_settings()
    inst = settings.institution_id

    # Student definitions: (id, email, user_name, student_id)
    STUDENTS = [
        ("usr-harsh",     "harsh@engageai.edu",     "Harsh",     "stu-harsh"),
        ("usr-rasswanth", "rasswanth@engageai.edu",  "Rasswanth", "stu-rasswanth"),
        ("usr-kiran",     "kiran@engageai.edu",      "Kiran",     "stu-kiran"),
        ("usr-aastha",    "aastha@engageai.edu",     "Aastha",    "stu-aastha"),
        ("usr-harshitha", "harshitha@engageai.edu",  "Harshitha", "stu-harshitha"),
    ]
    TEACHER = ("usr-aesha", "aesha@engageai.edu", "Aesha Sulthana", "tch-aesha")

    # AI/ML/DL/CV/NLP course + lecture definitions
    TOPICS = [
        {
            "course_id": "course-ai",
            "code": "AI-101",
            "title": "Artificial Intelligence",
            "lecture_id": "lec-ai-01",
            "lecture_title": "Introduction to Artificial Intelligence",
            "join_code": "AI101A",
            "chapters": ["What is AI?", "Search Algorithms", "Knowledge Representation", "Machine Learning Basics", "AI Ethics & Future"],
            "quiz_time_s": 90.0,
        },
        {
            "course_id": "course-ml",
            "code": "ML-201",
            "title": "Machine Learning",
            "lecture_id": "lec-ml-01",
            "lecture_title": "Supervised & Unsupervised Learning",
            "join_code": "ML201B",
            "chapters": ["Supervised Learning", "Linear Regression", "Decision Trees", "Clustering (K-Means)", "Model Evaluation"],
            "quiz_time_s": 90.0,
        },
        {
            "course_id": "course-dl",
            "code": "DL-301",
            "title": "Deep Learning",
            "lecture_id": "lec-dl-01",
            "lecture_title": "Neural Networks & Backpropagation",
            "join_code": "DL301C",
            "chapters": ["Perceptrons", "Activation Functions", "Backpropagation", "CNNs & RNNs", "Transformers"],
            "quiz_time_s": 90.0,
        },
        {
            "course_id": "course-cv",
            "code": "CV-401",
            "title": "Computer Vision",
            "lecture_id": "lec-cv-01",
            "lecture_title": "Image Processing & Object Detection",
            "join_code": "CV401D",
            "chapters": ["Image Basics", "Edge Detection", "Convolutional Filters", "Object Detection", "Semantic Segmentation"],
            "quiz_time_s": 90.0,
        },
        {
            "course_id": "course-nlp",
            "code": "NLP-501",
            "title": "Natural Language Processing",
            "lecture_id": "lec-nlp-01",
            "lecture_title": "Text Processing & Transformers",
            "join_code": "NLP501E",
            "chapters": ["Tokenization", "Word Embeddings", "RNNs for NLP", "Attention Mechanism", "BERT & GPT"],
            "quiz_time_s": 90.0,
        },
    ]

    async with async_session_factory() as db:
        existing_accounts = (
            await db.execute(select(func.count(UserAccount.id)).where(UserAccount.institution_id == inst))
        ).scalar_one()
        if existing_accounts == 0:
            demo_hash = hash_password("engageai-demo-2026")
            now = datetime.now(UTC)
            # Add students
            for uid, email, uname, sid in STUDENTS:
                db.add(UserAccount(
                    id=uid,
                    institution_id=inst,
                    email=email,
                    user_name=uname,
                    role="Student",
                    student_id=sid,
                    password_hash=demo_hash,
                    created_at=now,
                ))
            # Add teacher
            t_uid, t_email, t_name, t_sid = TEACHER
            db.add(UserAccount(
                id=t_uid,
                institution_id=inst,
                email=t_email,
                user_name=t_name,
                role="Teacher",
                student_id=t_sid,
                password_hash=demo_hash,
                created_at=now,
            ))
            # Keep legacy admin
            db.add(UserAccount(
                id="usr-neha",
                institution_id=inst,
                email="neha@engageai.edu",
                user_name="Neha Kulkarni",
                role="Admin",
                student_id="adm-neha",
                password_hash=demo_hash,
                created_at=now,
            ))
            await db.flush()

        existing_courses = (
            await db.execute(select(func.count(Course.id)).where(Course.institution_id == inst))
        ).scalar_one()
        if existing_courses > 0:
            await _seed_default_quizzes(db, inst)
            await db.commit()
            return

        now = datetime.now(UTC)
        t_uid, t_email, t_name, t_sid = TEACHER

        # Seed courses
        for topic in TOPICS:
            db.add(Course(
                id=topic["course_id"],
                institution_id=inst,
                code=topic["code"],
                title=topic["title"],
                concepts_mastered=0,
                concepts_total=5,
                instructor_name=t_name,
            ))
        await db.flush()

        # Seed lectures
        for idx, topic in enumerate(TOPICS):
            db.add(LectureSession(
                id=topic["lecture_id"],
                institution_id=inst,
                course_id=topic["course_id"],
                title=topic["lecture_title"],
                mode="Recorded",
                instructor_name=t_name,
                participant_count=5,
                join_code=topic["join_code"],
                chapters_json=json.dumps(topic["chapters"]),
                started_at=now - timedelta(days=idx),
                active=True,
            ))
        await db.flush()

        # Enroll all 5 students in ALL 5 lectures
        enr_id = 0
        consented_students: set[str] = set()
        for _, _, _, sid in STUDENTS:
            for topic in TOPICS:
                enr_id += 1
                db.add(CourseEnrollment(
                    id=f"enr-{enr_id}",
                    institution_id=inst,
                    student_id=sid,
                    course_id=topic["course_id"],
                    lecture_id=topic["lecture_id"],
                    joined_at=now - timedelta(hours=1),
                ))
            if sid not in consented_students:
                consented_students.add(sid)
                db.add(ConsentPreference(
                    student_id=sid,
                    institution_id=inst,
                    compass_playback_checks=True,
                    anonymous_class_map=True,
                    optional_camera_cues=False,
                    remember_lesson_position=True,
                    keep_practice_answers=True,
                    retention_days=30,
                    updated_at=now,
                ))

        # Seed UserSessions for the teacher and first student
        _, _, _, first_sid = STUDENTS[0]
        db.add_all([
            UserSession(
                id="sess-demo-student",
                institution_id=inst,
                user_name=STUDENTS[0][2],
                email=STUDENTS[0][1],
                role="Student",
                started_at=now - timedelta(minutes=25),
                active=True,
            ),
            UserSession(
                id="sess-demo-teacher",
                institution_id=inst,
                user_name=t_name,
                email=t_email,
                role="Teacher",
                started_at=now - timedelta(minutes=20),
                active=True,
            ),
        ])

        # Seed engagement windows for each student × each topic (AI fully seeded, rest partial)
        # Per-student engagement profiles (varies per student)
        student_profiles = [
            # (playback_score, interaction_score, visual_score, zoom_shortcut_count, eye_ratio, compass_state, research_label, drop_risk)
            (0.88, 0.82, 0.78, 1, 0.85, "Deep Focus",       "Highly Engaged",     8),   # Harsh
            (0.72, 0.68, 0.65, 2, 0.70, "On Track",          "Moderately Engaged", 22),  # Rasswanth
            (0.55, 0.60, 0.50, 4, 0.55, "Stuck but Trying",  "Moderately Engaged", 40),  # Kiran
            (0.91, 0.88, 0.80, 0, 0.90, "Deep Focus",        "Highly Engaged",     6),   # Aastha
            (0.45, 0.42, 0.38, 6, 0.40, "Drifting",          "Disengaged",         62),  # Harshitha
        ]

        win_id = 0
        for s_idx, (_, _, _, sid) in enumerate(STUDENTS):
            pb, ib, vb, zoom_cnt, eye_ratio, cstate, rlabel, drisk = student_profiles[s_idx]
            for t_idx, topic in enumerate(TOPICS):
                win_id += 1
                # Slight variation per topic
                pb_v = round(min(1.0, pb + (t_idx - 2) * 0.02), 3)
                ib_v = round(min(1.0, ib + (t_idx - 2) * 0.015), 3)
                vb_v = round(min(1.0, vb + (t_idx - 2) * 0.01), 3)
                db.add(EngagementWindow(
                    id=f"win-seed-{s_idx}-{t_idx}",
                    institution_id=inst,
                    student_id=sid,
                    lecture_id=topic["lecture_id"],
                    chapter_index=2,
                    concept_id=topic["code"].lower(),
                    mode="Recorded",
                    timestamp=now - timedelta(hours=t_idx * 2 + s_idx),
                    visual_score=vb_v,
                    playback_score=pb_v,
                    interaction_score=ib_v,
                    visual_contribution=round(vb_v * 0.3, 4),
                    playback_contribution=round(pb_v * 0.55, 4),
                    interaction_contribution=round(ib_v * 0.45, 4),
                    total_score=round((vb_v * 0.3 + pb_v * 0.55 + ib_v * 0.45) / 1.3, 4),
                    confidence=76,
                    camera_active=(vb_v > 0.4),
                    occluded_flag=False,
                    compass_state=cstate,
                    research_label=rlabel,
                    drop_risk_pct=drisk,
                    i_am_lost=(drisk > 50),
                    coding_runs=0,
                    coding_errors=0,
                    confidence_tap=3 if pb_v > 0.7 else 1,
                    evidence_quality=0.80,
                    shared_record=False,
                    consented_support=False,
                ))

                # Log zoom shortcut events for coding round simulation
                if zoom_cnt > 0:
                    for z in range(zoom_cnt):
                        db.add(ActivityEvent(
                            id=f"act-zoom-{s_idx}-{t_idx}-{z}",
                            institution_id=inst,
                            lecture_id=topic["lecture_id"],
                            student_id=sid,
                            event_type="zoom_shortcut",
                            detail=f"Ctrl+{'+'  if z % 2 == 0 else '-'} pressed during coding round",
                            topic=topic["title"],
                            created_at=now - timedelta(hours=t_idx, minutes=z * 2),
                        ))

        # Seed RecapItems for AI lecture
        db.add_all([
            RecapItem(
                id="recap-ai-1",
                institution_id=inst,
                lecture_id="lec-ai-01",
                course_id="course-ai",
                chapter_index=1,
                timestamp_label="05:00",
                title="Search Algorithms Overview",
                note="BFS finds shortest path; DFS explores depth-first. Use heuristics for A*.",
                flashcard_q="Which search is optimal for shortest path?",
                flashcard_a="BFS guarantees shortest path in unweighted graphs.",
            ),
            RecapItem(
                id="recap-ml-1",
                institution_id=inst,
                lecture_id="lec-ml-01",
                course_id="course-ml",
                chapter_index=1,
                timestamp_label="06:00",
                title="Linear Regression Basics",
                note="Minimize MSE to find the best-fit line using gradient descent.",
                flashcard_q="What does gradient descent minimize in linear regression?",
                flashcard_a="Mean Squared Error (MSE) between predictions and actual values.",
            ),
            RecapItem(
                id="recap-dl-1",
                institution_id=inst,
                lecture_id="lec-dl-01",
                course_id="course-dl",
                chapter_index=2,
                timestamp_label="08:00",
                title="Backpropagation Chain Rule",
                note="Gradients flow backward via chain rule to update weights layer by layer.",
                flashcard_q="What math rule powers backpropagation?",
                flashcard_a="The chain rule of calculus — dL/dw = dL/da × da/dw.",
            ),
            RecapItem(
                id="recap-cv-1",
                institution_id=inst,
                lecture_id="lec-cv-01",
                course_id="course-cv",
                chapter_index=2,
                timestamp_label="07:30",
                title="Convolutional Filters",
                note="A filter slides over the image computing dot products to detect features.",
                flashcard_q="What operation does a CNN filter perform?",
                flashcard_a="Element-wise multiplication + sum (dot product) at each position.",
            ),
            RecapItem(
                id="recap-nlp-1",
                institution_id=inst,
                lecture_id="lec-nlp-01",
                course_id="course-nlp",
                chapter_index=3,
                timestamp_label="10:00",
                title="Attention Mechanism",
                note="Attention computes a weighted sum of values based on query-key similarity.",
                flashcard_q="What does the attention score measure?",
                flashcard_a="Similarity between a query and each key, scaled and softmax-normalized.",
            ),
        ])

        db.add(
            LMSConfig(
                id="lms-demo-1",
                institution_id=inst,
                provider="Moodle LTI 1.3",
                endpoint_url="https://lms.institution.edu/lti",
                connected=False,
                last_synced_at=None,
            )
        )
        await _seed_default_quizzes(db, inst)
        await db.commit()


async def _seed_default_quizzes(db, inst: str) -> None:  # type: ignore[no-untyped-def]
    """Seed distinct per-lecture checkpoint quizzes for AI/ML/DL/CV/NLP if none exist yet."""
    existing_quizzes = (
        await db.execute(select(func.count(LectureQuiz.id)).where(LectureQuiz.institution_id == inst))
    ).scalar_one()
    if existing_quizzes > 0:
        return

    lecture_ids = {
        str(lid)
        for lid in (
            await db.execute(select(LectureSession.id).where(LectureSession.institution_id == inst))
        ).scalars().all()
    }
    now = datetime.now(UTC)
    # (quiz_id, lecture_id, chapter_index, question, options, correct_id, explanation, lecture_time_s)
    seed_rows = [
        # AI
        (
            "quiz-ai-1", "lec-ai-01", 1,
            "Which search algorithm is guaranteed to find the shortest path in an unweighted graph?",
            [{"id": "a", "text": "DFS"}, {"id": "b", "text": "BFS"}, {"id": "c", "text": "Greedy Best-First"}, {"id": "d", "text": "A* with inadmissible heuristic"}],
            "b", "BFS explores nodes level-by-level, ensuring the first path found is the shortest in an unweighted graph.", 90.0,
        ),
        (
            "quiz-ai-2", "lec-ai-01", 3,
            "What is the main purpose of a heuristic in A* search?",
            [{"id": "a", "text": "To guarantee completeness"}, {"id": "b", "text": "To estimate cost from current node to goal"}, {"id": "c", "text": "To increase time complexity"}, {"id": "d", "text": "To replace the actual cost function"}],
            "b", "A heuristic estimates remaining cost to the goal, guiding A* to expand more promising nodes first.", 120.0,
        ),
        # ML
        (
            "quiz-ml-1", "lec-ml-01", 1,
            "In supervised learning, what does the model use to learn?",
            [{"id": "a", "text": "Unlabeled data"}, {"id": "b", "text": "Labeled input-output pairs"}, {"id": "c", "text": "Reward signals only"}, {"id": "d", "text": "Random weight updates"}],
            "b", "Supervised learning trains on labeled examples — each input has a known correct output.", 90.0,
        ),
        (
            "quiz-ml-2", "lec-ml-01", 3,
            "What metric does a Decision Tree use to choose the best split?",
            [{"id": "a", "text": "Mean Squared Error"}, {"id": "b", "text": "Euclidean Distance"}, {"id": "c", "text": "Information Gain or Gini Impurity"}, {"id": "d", "text": "Cosine Similarity"}],
            "c", "Decision Trees select splits that maximize Information Gain (or minimize Gini Impurity).", 120.0,
        ),
        # DL
        (
            "quiz-dl-1", "lec-dl-01", 2,
            "What mathematical principle allows gradients to flow backward through layers?",
            [{"id": "a", "text": "Fourier Transform"}, {"id": "b", "text": "Chain Rule of calculus"}, {"id": "c", "text": "Law of large numbers"}, {"id": "d", "text": "Taylor expansion"}],
            "b", "Backpropagation applies the chain rule to compute d(Loss)/d(weights) through each layer.", 90.0,
        ),
        (
            "quiz-dl-2", "lec-dl-01", 4,
            "What is the key innovation of the Transformer architecture?",
            [{"id": "a", "text": "Recurrent connections"}, {"id": "b", "text": "Pooling layers"}, {"id": "c", "text": "Self-attention mechanism"}, {"id": "d", "text": "Max pooling over time"}],
            "c", "Transformers use self-attention to relate all positions in a sequence to each other in parallel.", 120.0,
        ),
        # CV
        (
            "quiz-cv-1", "lec-cv-01", 2,
            "What does a convolutional filter detect in an image?",
            [{"id": "a", "text": "Full semantic meaning"}, {"id": "b", "text": "Local spatial patterns such as edges"}, {"id": "c", "text": "Global color histograms"}, {"id": "d", "text": "Audio frequencies"}],
            "b", "Conv filters compute local dot products to detect spatial patterns like edges, textures, and shapes.", 90.0,
        ),
        (
            "quiz-cv-2", "lec-cv-01", 4,
            "What is the goal of semantic segmentation?",
            [{"id": "a", "text": "Classify the whole image into one label"}, {"id": "b", "text": "Assign a class label to every pixel"}, {"id": "c", "text": "Detect bounding boxes around objects"}, {"id": "d", "text": "Generate new images"}],
            "b", "Semantic segmentation classifies each pixel, producing a dense label map of the image.", 120.0,
        ),
        # NLP
        (
            "quiz-nlp-1", "lec-nlp-01", 1,
            "What does tokenization do in NLP preprocessing?",
            [{"id": "a", "text": "Converts text to numbers by splitting into tokens"}, {"id": "b", "text": "Removes all words from text"}, {"id": "c", "text": "Translates between languages"}, {"id": "d", "text": "Compresses text losslessly"}],
            "a", "Tokenization splits raw text into discrete units (words, subwords, or characters) for model input.", 90.0,
        ),
        (
            "quiz-nlp-2", "lec-nlp-01", 3,
            "What does the attention score in a Transformer measure?",
            [{"id": "a", "text": "Sentence length"}, {"id": "b", "text": "Similarity between a query and each key"}, {"id": "c", "text": "Gradient magnitude"}, {"id": "d", "text": "Number of tokens"}],
            "b", "Attention scores are computed as softmax(QK^T/√d_k)V, measuring query-key similarity to weight values.", 120.0,
        ),
    ]
    for qid, lid, ch_idx, question, options, correct_id, explanation, ts in seed_rows:
        if lid in lecture_ids:
            db.add(
                LectureQuiz(
                    id=qid,
                    institution_id=inst,
                    lecture_id=lid,
                    chapter_index=ch_idx,
                    question=question,
                    options_json=json.dumps(options),
                    correct_option_id=correct_id,
                    explanation=explanation,
                    lecture_time_s=ts,
                    created_by="tch-aesha",
                    created_at=now,
                )
            )


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await seed_demo_data()
    yield
    await engine.dispose()


def create_app() -> FastAPI:
    """Construct the FastAPI application with security, CORS, logging, and v1 routes."""
    settings = get_settings()
    app = FastAPI(
        title="EngageAI Backend API",
        version="1.1.0",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def security_and_logging_middleware(request: Request, call_next):  # type: ignore[no-untyped-def]
        req_id = request.headers.get("X-Request-ID") or uuid4().hex[:12]

        # 1. Payload size guard (Content-Length + buffered read check)
        if request.method in {"POST", "PUT", "PATCH"}:
            content_length = request.headers.get("content-length")
            if content_length:
                try:
                    if int(content_length) > settings.max_request_bytes:
                        return JSONResponse(
                            status_code=413,
                            content={"detail": "Request payload exceeds allowed size limit."},
                        )
                except ValueError:
                    pass
            body = await request.body()
            if len(body) > settings.max_request_bytes:
                return JSONResponse(
                    status_code=413,
                    content={"detail": "Request payload exceeds allowed size limit."},
                )

        # 2. Sliding-window per-IP rate limit on auth & telemetry ingest routes
        path = request.url.path
        bucket: str | None = None
        if path.startswith("/api/auth/"):
            bucket = "auth"
        elif path.startswith("/api/ingest/"):
            bucket = "ingest"

        if bucket is not None:
            client_ip = request.client.host if request.client else "unknown"
            now_mono = time.monotonic()
            cutoff = now_mono - 60.0
            if len(_RATE_LIMIT_BUCKETS) > 1000:
                stale_keys = [k for k, v in _RATE_LIMIT_BUCKETS.items() if not v or v[-1] < cutoff]
                for stale_key in stale_keys:
                    _RATE_LIMIT_BUCKETS.pop(stale_key, None)
            dq = _RATE_LIMIT_BUCKETS[(client_ip, bucket)]
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= settings.rate_limit_per_minute:
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded. Please wait before retrying."},
                )
            dq.append(now_mono)

        start = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        response.headers["X-Request-ID"] = req_id
        logger.info(
            json.dumps(
                {
                    "request_id": req_id,
                    "method": request.method,
                    "path": path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                }
            )
        )
        return response

    app.include_router(health.router, prefix="/api")
    app.include_router(auth_admin.router, prefix="/api")
    app.include_router(privacy.router, prefix="/api")
    app.include_router(engagement.router, prefix="/api")
    app.include_router(classroom.router, prefix="/api")
    app.include_router(evaluation.router, prefix="/api")
    app.include_router(interactions.router, prefix="/api")
    return app


app = create_app()
