from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.core.config import Settings, get_settings
import app.core.database as db_module
import app.main as main_module
from app.schemas.api import ChapterLostSummary, ClassDashboardResponse
from app.services.analytics_dsa import (
    k_least_engaged,
    longest_sustained,
    max_drop,
    merge_intervals,
    moving_average,
    window_max,
)
from app.services.realtime import InMemoryEventPublisher
from app.services.reports import _build_pdf_bytes, sanitize_csv_cell


@pytest.fixture
async def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[AsyncClient]:
    """Provide an isolated async HTTPX client backed by a fresh WAL SQLite DB."""
    get_settings.cache_clear()
    main_module._RATE_LIMIT_BUCKETS.clear()

    db_file = tmp_path / "test_engageai.db"
    test_url = f"sqlite+aiosqlite:///{db_file.as_posix()}"

    test_engine = db_module.create_async_engine_for_url(test_url)
    test_session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    monkeypatch.setattr(db_module, "engine", test_engine)
    monkeypatch.setattr(db_module, "async_session_factory", test_session_factory)
    monkeypatch.setattr(main_module, "engine", test_engine)
    monkeypatch.setattr(main_module, "async_session_factory", test_session_factory)

    async with test_engine.begin() as conn:
        await conn.run_sync(db_module.Base.metadata.create_all)
        journal_mode = (await conn.execute(text("PRAGMA journal_mode"))).scalar_one()
        assert str(journal_mode).lower() == "wal"

    await main_module.seed_demo_data()

    app = main_module.create_app()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as async_client:
        yield async_client

    await test_engine.dispose()
    get_settings.cache_clear()


async def _demo_headers(client: AsyncClient, email: str) -> tuple[dict[str, str], dict]:
    res = await client.post("/api/auth/login", json={"email": email, "is_demo": True})
    assert res.status_code == 200
    body = res.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body


async def _register_student(
    client: AsyncClient,
    *,
    email: str,
    student_id: str,
    user_name: str = "Test Student",
    password: str = "securepass123",
    compass_playback_checks: bool = False,
) -> tuple[dict[str, str], dict]:
    res = await client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": password,
            "user_name": user_name,
            "role": "Student",
            "student_id": student_id,
            "compass_playback_checks": compass_playback_checks,
        },
    )
    assert res.status_code == 201
    body = res.json()
    return {"Authorization": f"Bearer {body['access_token']}"}, body


async def test_health_endpoint(client: AsyncClient) -> None:
    response = await client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["min_privacy_group_size"] == 5
    titles = {item["title"] for item in data["components"]}
    assert titles == {"Server", "Database", "Live Sync", "Security"}


async def test_ingest_window_exact_reconciliation(client: AsyncClient) -> None:
    headers, _ = await _register_student(client, email="recon@uni.edu", student_id="stu-recon")
    payload = {
        "student_id": "stu-recon",
        "lecture_id": "lec-cs204-12",
        "chapter_index": 2,
        "concept_id": "bayes-denominator",
        "mode": "Live Class",
        "visual_score": 0.8333,
        "playback_score": 0.7777,
        "interaction_score": 0.6667,
        "camera_active": True,
        "occluded_flag": False,
        "confidence_tap": 3,
        "attempts": 2,
        "hints_used": 1,
        "teach_back_score": 0.84,
    }
    response = await client.post("/api/ingest/window", json=payload, headers=headers)
    assert response.status_code == 201
    data = response.json()

    reconciled = round(
        data["visual_contribution"] + data["playback_contribution"] + data["interaction_contribution"],
        4,
    )
    assert data["total_score"] == reconciled
    assert data["confidence"] == 94
    assert data["zero_camera_penalty"] is False
    assert data["concept_id"] == "bayes-denominator"
    assert data["confidence_tap"] == 3
    assert data["teach_back_score"] == 0.84
    assert data["evidence_quality"] > 0.9


async def test_missing_camera_drops_confidence_with_zero_score_penalty(client: AsyncClient) -> None:
    h_on, _ = await _register_student(client, email="on@uni.edu", student_id="stu-cam-on")
    h_off, _ = await _register_student(client, email="off@uni.edu", student_id="stu-cam-off")
    h_occ, _ = await _register_student(client, email="occ@uni.edu", student_id="stu-occluded")

    common = {
        "lecture_id": "lec-cs204-12",
        "chapter_index": 1,
        "mode": "Recorded",
        "playback_score": 0.85,
        "interaction_score": 0.80,
    }

    cam_on = await client.post(
        "/api/ingest/window",
        headers=h_on,
        json={
            **common,
            "student_id": "stu-cam-on",
            "visual_score": 0.82,
            "camera_active": True,
            "occluded_flag": False,
        },
    )
    cam_off = await client.post(
        "/api/ingest/window",
        headers=h_off,
        json={
            **common,
            "student_id": "stu-cam-off",
            "visual_score": None,
            "camera_active": False,
            "occluded_flag": False,
        },
    )
    cam_occluded = await client.post(
        "/api/ingest/window",
        headers=h_occ,
        json={
            **common,
            "student_id": "stu-occluded",
            "visual_score": 0.15,
            "camera_active": True,
            "occluded_flag": True,
        },
    )

    assert cam_on.status_code == 201
    assert cam_off.status_code == 201
    assert cam_occluded.status_code == 201

    on_data = cam_on.json()
    off_data = cam_off.json()
    occ_data = cam_occluded.json()

    assert off_data["zero_camera_penalty"] is True
    assert off_data["visual_contribution"] == 0.0
    assert off_data["total_score"] >= on_data["total_score"]
    assert off_data["confidence"] < on_data["confidence"]
    assert occ_data["confidence"] < off_data["confidence"]
    assert occ_data["total_score"] == off_data["total_score"]


async def test_server_side_k5_hiding_rule_on_class_dashboard(client: AsyncClient) -> None:
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")
    response = await client.get("/api/dashboard/class/lec-cs204-12", headers=teacher_headers)
    assert response.status_code == 200
    data = response.json()
    assert data["privacy_threshold"] == 5
    assert len(data["drop_forecast_pct"]) == 5

    chapters = {item["chapter_index"]: item for item in data["lost_moment_map"]}
    assert chapters[2]["visible"] is True
    assert chapters[2]["reported_lost"] == 6

    assert chapters[3]["visible"] is False
    assert chapters[3]["reported_lost"] is None
    assert "5-student threshold" in chapters[3]["status"]


async def test_distinct_student_k5_prevents_single_student_spam(client: AsyncClient) -> None:
    student_headers, _ = await _register_student(client, email="spammer@uni.edu", student_id="stu-spammer")
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")

    for _ in range(8):
        res = await client.post(
            "/api/ingest/window",
            headers=student_headers,
            json={
                "student_id": "stu-spammer",
                "lecture_id": "lec-cs204-12",
                "chapter_index": 4,
                "mode": "Live Class",
                "playback_score": 0.45,
                "interaction_score": 0.40,
                "i_am_lost": True,
            },
        )
        assert res.status_code == 201

    dash = await client.get("/api/dashboard/class/lec-cs204-12", headers=teacher_headers)
    assert dash.status_code == 200
    chapters = {item["chapter_index"]: item for item in dash.json()["lost_moment_map"]}
    assert chapters[4]["total_windows"] == 8
    assert chapters[4]["visible"] is False
    assert chapters[4]["reported_lost"] is None


async def test_live_poll_broadcast_and_response(client: AsyncClient) -> None:
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")
    student_headers, _ = await _demo_headers(client, "aarav@engageai.edu")

    broadcast = await client.post(
        "/api/polls/broadcast",
        headers=teacher_headers,
        json={
            "lecture_id": "lec-cs204-12",
            "question": "You know the marble is green. Which group do you count?",
            "options": ["Only the green marbles", "All the marbles in the bag"],
            "duration_seconds": 20,
        },
    )
    assert broadcast.status_code == 201
    poll = broadcast.json()
    assert poll["active"] is True

    active = await client.get(
        "/api/polls/active", params={"lecture_id": "lec-cs204-12"}, headers=student_headers
    )
    assert active.status_code == 200
    assert active.json()["id"] == poll["id"]

    respond = await client.post(
        f"/api/polls/{poll['id']}/respond",
        headers=student_headers,
        json={"student_id": "stu-aarav", "choice": "Only the green marbles", "confidence": 4},
    )
    assert respond.status_code == 201
    assert respond.json()["recorded"] is True


async def test_report_exports_pdf_and_csv_headers(client: AsyncClient) -> None:
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")

    csv_res = await client.get(
        "/api/reports/lec-cs204-12/export", params={"format": "csv"}, headers=teacher_headers
    )
    assert csv_res.status_code == 200
    assert csv_res.headers["content-type"].startswith("text/csv")
    assert "attachment;" in csv_res.headers["content-disposition"]
    assert "Conditional probability" in csv_res.text
    assert ",6," in csv_res.text
    assert "Reading a tree diagram" not in csv_res.text

    pdf_res = await client.get(
        "/api/reports/lec-cs204-12/export", params={"format": "pdf"}, headers=teacher_headers
    )
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert "attachment;" in pdf_res.headers["content-disposition"]
    assert pdf_res.content.startswith(b"%PDF-")


async def test_rbac_enforces_roles_and_ownership(client: AsyncClient) -> None:
    assert (await client.get("/api/dashboard/class/lec-cs204-12")).status_code == 401
    assert (await client.get("/api/admin/sessions")).status_code == 401
    assert (await client.get("/api/engagement/stu-aarav")).status_code == 401

    student_headers, _ = await _demo_headers(client, "aarav@engageai.edu")
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")
    admin_headers, _ = await _demo_headers(client, "neha@engageai.edu")

    # Student cannot access Teacher or Admin routes or other students' data
    assert (await client.get("/api/dashboard/class/lec-cs204-12", headers=student_headers)).status_code == 403
    assert (await client.get("/api/admin/sessions", headers=student_headers)).status_code == 403
    assert (await client.get("/api/reports/lec-cs204-12/export", headers=student_headers)).status_code == 403
    assert (await client.get("/api/engagement/stu-other", headers=student_headers)).status_code == 403
    assert (await client.get("/api/consent/stu-other", headers=student_headers)).status_code == 403

    # Teacher cannot view Admin sessions or individual Student Companion overview
    assert (await client.get("/api/admin/sessions", headers=teacher_headers)).status_code == 403
    assert (await client.get("/api/engagement/stu-aarav", headers=teacher_headers)).status_code == 403

    # Admin succeeds on admin sessions
    assert (await client.get("/api/admin/sessions", headers=admin_headers)).status_code == 200


async def test_register_login_and_demo_mode_flag(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    _, _ = await _register_student(
        client,
        email="newuser@uni.edu",
        student_id="stu-newuser",
        password="myStrongPassword9",
    )

    # Duplicate email -> 409 Conflict
    dup = await client.post(
        "/api/auth/register",
        json={
            "email": "newuser@uni.edu",
            "password": "myStrongPassword9",
            "user_name": "Dup User",
            "role": "Student",
        },
    )
    assert dup.status_code == 409

    # Wrong password -> 401
    bad_login = await client.post(
        "/api/auth/login",
        json={"email": "newuser@uni.edu", "password": "wrongpassword"},
    )
    assert bad_login.status_code == 401

    # Valid password -> 200
    ok_login = await client.post(
        "/api/auth/login",
        json={"email": "newuser@uni.edu", "password": "myStrongPassword9"},
    )
    assert ok_login.status_code == 200
    assert ok_login.json()["student_id"] == "stu-newuser"

    # Demo role mismatch blocked (cannot elevate Student persona to Admin)
    escalation = await client.post(
        "/api/auth/login",
        json={"email": "aarav@engageai.edu", "is_demo": True, "role": "Admin"},
    )
    assert escalation.status_code == 403

    # Disable demo mode -> 403 on is_demo=True
    monkeypatch.setenv("DEMO_MODE", "false")
    get_settings.cache_clear()
    disabled = await client.post(
        "/api/auth/login",
        json={"email": "aarav@engageai.edu", "is_demo": True},
    )
    assert disabled.status_code == 403


async def test_lecture_creation_and_join_code_enrollment(client: AsyncClient) -> None:
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")
    student_headers, _ = await _register_student(client, email="joiner@uni.edu", student_id="stu-joiner")

    detail = await client.get("/api/lectures/lec-cs301-04", headers=student_headers)
    assert detail.status_code == 200
    assert detail.json()["join_code"] == "CS301B"
    assert len(detail.json()["chapters"]) == 4

    created = await client.post(
        "/api/lectures",
        headers=teacher_headers,
        json={
            "course_id": "course-cs204",
            "title": "Markov Chains Intro",
            "mode": "Live Class",
            "chapters": ["Transition matrix", "Steady state"],
        },
    )
    assert created.status_code == 201
    lec = created.json()
    assert len(lec["join_code"]) == 6
    assert lec["chapters"] == ["Transition matrix", "Steady state"]

    first_join = await client.post(
        "/api/lectures/join",
        headers=student_headers,
        json={"join_code": lec["join_code"].lower()},
    )
    assert first_join.status_code == 200
    assert first_join.json()["enrolled"] is True
    assert first_join.json()["lecture"]["id"] == lec["id"]

    second_join = await client.post(
        "/api/lectures/join",
        headers=student_headers,
        json={"join_code": lec["join_code"]},
    )
    assert second_join.status_code == 200
    assert second_join.json()["enrolled"] is False

    bad_join = await client.post(
        "/api/lectures/join",
        headers=student_headers,
        json={"join_code": "NOPE99"},
    )
    assert bad_join.status_code == 404


async def test_empty_student_engagement_honest_state(client: AsyncClient) -> None:
    headers, _ = await _register_student(client, email="fresh@uni.edu", student_id="stu-fresh")
    res = await client.get("/api/engagement/stu-fresh", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["has_data"] is False
    assert data["continuous_score"] is None
    assert data["confidence"] == 0
    assert data["drop_risk_pct"] is None
    assert data["compass_state"] is None


async def test_per_course_engagement_switching(client: AsyncClient) -> None:
    headers, _ = await _demo_headers(client, "aarav@engageai.edu")
    cs204 = (await client.get("/api/engagement/stu-aarav", params={"lecture_id": "lec-cs204-12"}, headers=headers)).json()
    cs301 = (await client.get("/api/engagement/stu-aarav", params={"lecture_id": "lec-cs301-04"}, headers=headers)).json()
    assert cs204["compass_state"] == "On Track"
    assert cs301["compass_state"] == "Stuck but Trying"
    assert cs204["continuous_score"] != cs301["continuous_score"]
    course_map = {c["code"]: c["default_lecture_id"] for c in cs204["courses"]}
    assert course_map["CS-204"] == "lec-cs204-12"
    assert course_map["CS-301"] == "lec-cs301-04"
    assert course_map["MA-108"] == "lec-ma108-09"


async def test_auth_consent_and_delete_all_cascade(client: AsyncClient) -> None:
    student_headers, _ = await _register_student(
        client,
        email="cascade.tester@university.edu",
        student_id="stu-cascade",
        compass_playback_checks=True,
    )
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")

    # PrivacyStudio flags stay isolated from LoginStudio flags
    save_priv = await client.post(
        "/api/consent",
        headers=student_headers,
        json={
            "student_id": "stu-cascade",
            "remember_lesson_position": True,
            "keep_practice_answers": True,
            "retention_days": 14,
        },
    )
    assert save_priv.status_code == 200
    assert save_priv.json()["compass_playback_checks"] is True
    assert save_priv.json()["remember_lesson_position"] is True
    assert save_priv.json()["keep_practice_answers"] is True

    await client.post(
        "/api/ingest/window",
        headers=student_headers,
        json={
            "student_id": "stu-cascade",
            "lecture_id": "lec-cs204-12",
            "chapter_index": 1,
            "mode": "Coding Lab",
            "playback_score": 0.65,
            "interaction_score": 0.70,
            "coding_runs": 3,
            "coding_errors": 2,
        },
    )

    poll = (
        await client.post(
            "/api/polls/broadcast",
            headers=teacher_headers,
            json={
                "lecture_id": "lec-cs204-12",
                "question": "Check denominator?",
                "options": ["5", "8"],
                "duration_seconds": 20,
            },
        )
    ).json()
    await client.post(
        f"/api/polls/{poll['id']}/respond",
        headers=student_headers,
        json={"student_id": "stu-cascade", "choice": "5", "confidence": 4},
    )

    correct_res = await client.post(
        "/api/engagement/stu-cascade/correct",
        headers=student_headers,
        json={"corrected_state": "On Track", "share_record": True},
    )
    assert correct_res.status_code == 200
    assert correct_res.json()["shared_record"] is True

    delete_res = await client.delete("/api/privacy/delete-all/stu-cascade", headers=student_headers)
    assert delete_res.status_code == 200
    deleted = delete_res.json()
    assert deleted["deleted_windows"] == 1
    assert deleted["deleted_poll_responses"] == 1
    assert deleted["deleted_consents"] == 1

    # Side-effect-free GET consent returns unticked defaults after cascade delete
    consent_after = await client.get("/api/consent/stu-cascade", headers=student_headers)
    assert consent_after.status_code == 200
    assert consent_after.json()["compass_playback_checks"] is False
    assert consent_after.json()["remember_lesson_position"] is False

    correct_after = await client.post(
        "/api/engagement/stu-cascade/correct",
        headers=student_headers,
        json={"corrected_state": "Drifting"},
    )
    assert correct_after.status_code == 404


def test_csv_formula_sanitization_and_pdf_pagination() -> None:
    assert sanitize_csv_cell("=CMD|'/C calc'!A0") == "'=CMD|'/C calc'!A0"
    assert sanitize_csv_cell("+1+1") == "'+1+1"
    assert sanitize_csv_cell("-danger") == "'-danger"
    assert sanitize_csv_cell("@SUM(A1)") == "'@SUM(A1)"
    assert sanitize_csv_cell("Normal topic") == "Normal topic"

    many_chapters = [
        ChapterLostSummary(
            chapter_index=idx,
            title=f"Chapter Concept {idx + 1}",
            total_windows=20,
            reported_lost=6 if idx % 2 == 0 else None,
            visible=(idx % 2 == 0),
            status="6 students marked lost" if idx % 2 == 0 else "Hidden below 5-student threshold",
        )
        for idx in range(36)
    ]
    from app.schemas.api import LectureOut
    from datetime import UTC, datetime
    dashboard = ClassDashboardResponse(
        lecture=LectureOut(
            id="lec-pdf-test",
            institution_id="inst-demo-01",
            course_id="course-cs204",
            title="Multi-Page Pagination Verification",
            mode="Live Class",
            instructor_name="Dr. Kavita Rao",
            participant_count=42,
            join_code="PDFTST",
            chapters=[],
            started_at=datetime.now(UTC),
            active=True,
        ),
        lecture_id="lec-pdf-test",
        lecture_title="Multi-Page Pagination Verification",
        course_code="CS-999",
        total_participants=42,
        participant_count=42,
        privacy_threshold=5,
        compass_breakdown={"On Track": 30, "Stuck but Trying": 12},
        do_next_recommendation="Review page breaks safely.",
        lost_moment_map=many_chapters,
        drop_forecast_pct=[10, 12, 14, 15, 16],
        support_list=[],
    )
    pdf_bytes = _build_pdf_bytes(dashboard)
    assert pdf_bytes.startswith(b"%PDF-")
    assert len(pdf_bytes) > 1500


def test_production_jwt_secret_guard() -> None:
    with pytest.raises(ValueError, match="JWT_SECRET"):
        Settings(environment="production")
    prod = Settings(environment="production", jwt_secret="ultra-secure-random-production-key-32b")
    assert prod.environment == "production"


def test_dsa_utilities() -> None:
    assert moving_average([0.4, 0.8, 0.6, 1.0], window_size=2) == [0.4, 0.6, 0.7, 0.8]
    assert longest_sustained([0.5, 0.75, 0.82, 0.71, 0.4, 0.9], threshold=0.7) == 3
    assert k_least_engaged([("c1", 0.8), ("c2", 0.35), ("c3", 0.55), ("c4", 0.42)], k=2) == [
        ("c2", 0.35),
        ("c4", 0.42),
    ]
    assert max_drop([0.9, 0.75, 0.4, 0.85, 0.6]) == 0.5
    assert window_max([0.3, 0.9, 0.5, 0.7, 0.2], window_size=3) == [0.3, 0.9, 0.9, 0.9, 0.7]
    assert merge_intervals([(5, 7), (1, 3), (3, 4), (10, 12)], allow_adjacent=False) == [
        (1, 4),
        (5, 7),
        (10, 12),
    ]
    assert merge_intervals([(5, 7), (1, 3), (3, 4), (10, 12)], allow_adjacent=True) == [
        (1, 7),
        (10, 12),
    ]


async def test_realtime_bounded_queue_eviction() -> None:
    publisher = InMemoryEventPublisher(max_queue_size=2)
    gen = publisher.subscribe("lecture:bounded")
    # Prime subscription generator so queue registers
    import asyncio

    sub_task = asyncio.create_task(gen.__anext__())
    await asyncio.sleep(0)
    assert publisher.subscriber_count() == 1

    # Cancel consumer without draining, then flood 3 events to overflow max_queue_size=2
    sub_task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await sub_task

    # Manually register slow queue to test put_nowait eviction directly
    slow_q: asyncio.Queue = asyncio.Queue(maxsize=2)
    publisher._topics.setdefault("lecture:evict", set()).add(slow_q)
    await publisher.publish("lecture:evict", "tick", {"n": 1})
    await publisher.publish("lecture:evict", "tick", {"n": 2})
    await publisher.publish("lecture:evict", "tick", {"n": 3})
    assert "lecture:evict" not in publisher._topics


async def test_dsa_wired_smoothing_longest_sustained_and_merged_clips(client: AsyncClient) -> None:
    headers, _ = await _register_student(client, email="dsa@uni.edu", student_id="stu-dsa")
    windows = [
        {"chapter_index": 0, "playback_score": 0.90, "interaction_score": 0.85, "video_position_sec": 120, "i_am_lost": False},
        {"chapter_index": 1, "playback_score": 0.86, "interaction_score": 0.82, "video_position_sec": 490, "i_am_lost": False},
        {"chapter_index": 4, "playback_score": 0.35, "interaction_score": 0.40, "video_position_sec": 840, "i_am_lost": True},
        {"chapter_index": 4, "playback_score": 0.42, "interaction_score": 0.45, "video_position_sec": 855, "i_am_lost": True},
        {"chapter_index": 2, "playback_score": 0.84, "interaction_score": 0.82, "video_position_sec": 920, "i_am_lost": False},
        {"chapter_index": 2, "playback_score": 0.85, "interaction_score": 0.84, "video_position_sec": 930, "i_am_lost": False},
        {"chapter_index": 3, "playback_score": 0.88, "interaction_score": 0.86, "video_position_sec": 1120, "i_am_lost": False},
    ]
    for w in windows:
        res = await client.post(
            "/api/ingest/window",
            headers=headers,
            json={"student_id": "stu-dsa", "lecture_id": "lec-cs204-12", "mode": "Recorded", **w},
        )
        assert res.status_code == 201

    overview = (await client.get("/api/engagement/stu-dsa", headers=headers)).json()
    assert overview["has_data"] is True
    assert overview["session_receipt"]["longest_sustained_windows"] == 3
    # Adjacent 840 (+/-15) and 855 (+/-15) merge into one [825, 870] revisit clip
    assert len(overview["revisit_clips"]) == 1
    assert overview["revisit_clips"][0]["start_sec"] == 825
    assert overview["revisit_clips"][0]["end_sec"] == 870
    # Dynamic RecapItem was upserted for chapter 4 struggle
    assert any(item["chapter_index"] == 4 for item in overview["recap_pack"])
    assert len(overview["concept_journey"]) == 5


async def test_closed_loop_recovery_and_teach_back_rubric(client: AsyncClient) -> None:
    student_headers, _ = await _register_student(client, email="tb@uni.edu", student_id="stu-tb")
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")

    for rec in (True, False):
        res = await client.post(
            "/api/ingest/window",
            headers=student_headers,
            json={
                "student_id": "stu-tb",
                "lecture_id": "lec-cs204-12",
                "chapter_index": 2,
                "mode": "Recorded",
                "playback_score": 0.72,
                "interaction_score": 0.78,
                "help_requests": 1,
                "recovered": rec,
                "video_position_sec": 860,
            },
        )
        assert res.status_code == 201

    dash = (await client.get("/api/dashboard/class/lec-cs204-12", headers=teacher_headers)).json()
    assert dash["recovered_pct"] == 50
    assert len(dash["merged_struggle_clips"]) >= 1
    assert "sliding peak" in dash["do_next_recommendation"]

    tb = await client.post(
        "/api/teach-back/evaluate",
        headers=student_headers,
        json={
            "lecture_id": "lec-cs204-12",
            "chapter_index": 2,
            "concept_id": "Conditional probability",
            "explanation": "Only the green marbles count in the denominator because knowing it is green shrinks the possible outcomes.",
        },
    )
    assert tb.status_code == 200
    tb_data = tb.json()
    assert tb_data["depth_level"] == 3
    assert tb_data["depth_label"] == "conceptual"
    assert tb_data["teach_back_score"] >= 0.80

    overview = (await client.get("/api/engagement/stu-tb", headers=student_headers)).json()
    assert overview["session_receipt"]["teach_back_depth"] == "conceptual"


async def test_ml_calibrated_scorer_zero_camera_penalty_and_reconciliation(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ENGAGEMENT_SCORER", "ml_calibrated")
    get_settings.cache_clear()

    h_on, _ = await _register_student(client, email="mlon@uni.edu", student_id="stu-ml-on")
    h_off, _ = await _register_student(client, email="mloff@uni.edu", student_id="stu-ml-off")

    common = {
        "lecture_id": "lec-cs204-12",
        "chapter_index": 2,
        "mode": "Live Class",
        "playback_score": 0.85,
        "interaction_score": 0.80,
    }
    cam_on = (
        await client.post(
            "/api/ingest/window",
            headers=h_on,
            json={**common, "student_id": "stu-ml-on", "visual_score": 0.82, "camera_active": True},
        )
    ).json()
    cam_off = (
        await client.post(
            "/api/ingest/window",
            headers=h_off,
            json={**common, "student_id": "stu-ml-off", "visual_score": None, "camera_active": False},
        )
    ).json()

    assert round(cam_on["visual_contribution"] + cam_on["playback_contribution"] + cam_on["interaction_contribution"], 4) == cam_on["total_score"]
    assert round(cam_off["visual_contribution"] + cam_off["playback_contribution"] + cam_off["interaction_contribution"], 4) == cam_off["total_score"]
    assert cam_off["visual_contribution"] == 0.0
    assert cam_off["total_score"] >= cam_on["total_score"]
    assert cam_off["confidence"] < cam_on["confidence"]


async def test_peer_hints_require_k5_and_strip_pii(client: AsyncClient) -> None:
    student_headers, _ = await _demo_headers(client, "aarav@engageai.edu")
    low_conf_headers, _ = await _register_student(client, email="lowc@uni.edu", student_id="stu-lowc")

    # Seeded chapter 3 has 3 lost students (< 5) -> locked
    locked_get = await client.get(
        "/api/lectures/lec-cs204-12/peer-hints",
        params={"chapter_index": 3},
        headers=student_headers,
    )
    assert locked_get.status_code == 200
    assert locked_get.json()["unlocked"] is False
    assert locked_get.json()["hints"] == []

    locked_post = await client.post(
        "/api/lectures/lec-cs204-12/peer-hints",
        headers=student_headers,
        json={"chapter_index": 3, "hint_text": "Check the first branch probability."},
    )
    assert locked_post.status_code == 403

    # Chapter 2 has 6 lost students (>= 5) -> unlocked; requires confidence >= 3 for students
    no_check = await client.post(
        "/api/lectures/lec-cs204-12/peer-hints",
        headers=low_conf_headers,
        json={"chapter_index": 2, "hint_text": "Look at green marbles first."},
    )
    assert no_check.status_code == 403

    # stu-aarav has seeded window confidence_tap=3 -> allowed; PII sanitized
    posted = await client.post(
        "/api/lectures/lec-cs204-12/peer-hints",
        headers=student_headers,
        json={
            "chapter_index": 2,
            "concept_id": "Conditional",
            "hint_text": "Email me@test.com or ask @friend: only count green marbles in denominator.",
        },
    )
    assert posted.status_code == 201
    hint_data = posted.json()
    assert "me@test.com" not in hint_data["hint_text"]
    assert "@friend" not in hint_data["hint_text"]
    assert "student_id" not in hint_data

    unlocked_get = await client.get(
        "/api/lectures/lec-cs204-12/peer-hints",
        params={"chapter_index": 2},
        headers=low_conf_headers,
    )
    assert unlocked_get.status_code == 200
    assert unlocked_get.json()["unlocked"] is True
    assert len(unlocked_get.json()["hints"]) == 1


async def test_session_revocation_and_logout_invalidate_jwt(client: AsyncClient) -> None:
    admin_headers, _ = await _demo_headers(client, "neha@engageai.edu")
    student_headers, student_login = await _demo_headers(client, "aarav@engageai.edu")

    # Token works before revocation
    assert (await client.get("/api/engagement/stu-aarav", headers=student_headers)).status_code == 200

    # Admin signs out that session -> token immediately rejected with 401
    del_res = await client.delete(
        f"/api/admin/sessions/{student_login['session_id']}", headers=admin_headers
    )
    assert del_res.status_code == 200
    assert del_res.json()["active"] is False
    assert (await client.get("/api/engagement/stu-aarav", headers=student_headers)).status_code == 401

    # Fresh login -> self logout invalidates token immediately
    fresh_headers, _ = await _demo_headers(client, "aarav@engageai.edu")
    logout_res = await client.post("/api/auth/logout", headers=fresh_headers)
    assert logout_res.status_code == 200
    assert logout_res.json()["logged_out"] is True
    assert (await client.get("/api/engagement/stu-aarav", headers=fresh_headers)).status_code == 401


async def test_signup_blocks_privilege_escalation_and_student_id_hijack(client: AsyncClient) -> None:
    admin_signup = await client.post(
        "/api/auth/register",
        json={
            "email": "attacker@uni.edu",
            "password": "password123",
            "user_name": "Attacker",
            "role": "Admin",
        },
    )
    assert admin_signup.status_code == 403

    hijack = await client.post(
        "/api/auth/register",
        json={
            "email": "hijack@uni.edu",
            "password": "password123",
            "user_name": "Hijacker",
            "role": "Student",
            "student_id": "stu-aarav",
        },
    )
    assert hijack.status_code == 409


async def test_admin_lms_fairness_and_latest_student_compass(client: AsyncClient) -> None:
    admin_headers, _ = await _demo_headers(client, "neha@engageai.edu")
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")
    student_headers, _ = await _register_student(client, email="mover@uni.edu", student_id="stu-mover")

    lms_res = await client.post(
        "/api/admin/lms/connect",
        headers=admin_headers,
        json={"provider": "Canvas (LTI 1.3)", "endpoint_url": "https://canvas.uni.edu/lti", "connected": True},
    )
    assert lms_res.status_code == 200

    lms_get = await client.get("/api/admin/lms", headers=admin_headers)
    assert lms_get.status_code == 200
    assert lms_get.json()["provider"] == "Canvas (LTI 1.3)"
    assert lms_get.json()["connected"] is True

    fairness = await client.get("/api/admin/fairness", headers=admin_headers)
    assert fairness.status_code == 200
    assert fairness.json()["camera_off_windows"] >= 1
    assert fairness.json()["zero_penalty_compliance_pct"] == 100

    # Student transitions from Drifting -> Deep Focus in a newly created lecture
    lec = (
        await client.post(
            "/api/lectures",
            headers=teacher_headers,
            json={"course_id": "course-cs301", "title": "Graphs", "mode": "Live Class"},
        )
    ).json()

    await client.post(
        "/api/ingest/window",
        headers=student_headers,
        json={
            "student_id": "stu-mover",
            "lecture_id": lec["id"],
            "chapter_index": 0,
            "mode": "Live Class",
            "playback_score": 0.45,
            "interaction_score": 0.50,
            "i_am_lost": False,
        },
    )
    await client.post(
        "/api/ingest/window",
        headers=student_headers,
        json={
            "student_id": "stu-mover",
            "lecture_id": lec["id"],
            "chapter_index": 1,
            "mode": "Live Class",
            "playback_score": 0.92,
            "interaction_score": 0.90,
            "i_am_lost": False,
        },
    )
    dash = (await client.get(f"/api/dashboard/class/{lec['id']}", headers=teacher_headers)).json()
    assert dash["compass_breakdown"] == {"Deep Focus": 1}


def test_neon_postgres_url_normalization() -> None:
    normalized, args = db_module.normalize_async_database_url(
        "postgres://user:pass@ep-cool.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require"
    )
    assert normalized == "postgresql+asyncpg://user:pass@ep-cool.us-east-2.aws.neon.tech/neondb"
    assert args == {"ssl": True}


async def test_teacher_registration_requires_invite_code(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    # Unset TEACHER_SIGNUP_CODE -> self-signup blocked even with random code
    monkeypatch.delenv("TEACHER_SIGNUP_CODE", raising=False)
    get_settings.cache_clear()
    blocked = await client.post(
        "/api/auth/register",
        json={
            "email": "prof1@uni.edu",
            "password": "securePassword1",
            "user_name": "Prof One",
            "role": "Teacher",
            "invite_code": "guess-123",
        },
    )
    assert blocked.status_code == 403

    # Configured code -> wrong code rejected, matching code allowed
    monkeypatch.setenv("TEACHER_SIGNUP_CODE", "FACULTY-2026")
    get_settings.cache_clear()
    wrong = await client.post(
        "/api/auth/register",
        json={
            "email": "prof2@uni.edu",
            "password": "securePassword1",
            "user_name": "Prof Two",
            "role": "Teacher",
            "invite_code": "WRONG-CODE",
        },
    )
    assert wrong.status_code == 403

    ok = await client.post(
        "/api/auth/register",
        json={
            "email": "prof2@uni.edu",
            "password": "securePassword1",
            "user_name": "Prof Two",
            "role": "Teacher",
            "invite_code": "FACULTY-2026",
        },
    )
    assert ok.status_code == 201
    assert ok.json()["role"] == "Teacher"


async def test_activity_events_persisted_rbac_and_k_anonymized(client: AsyncClient) -> None:
    # Unauthenticated activity write rejected
    unauth = await client.post(
        "/api/interactions/activity",
        json={
            "student_id": "stu-aarav",
            "lecture_id": "lec-cs204-12",
            "event_type": "video_skip",
        },
    )
    assert unauth.status_code == 401

    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")

    # 4 distinct students -> below k=5 privacy threshold
    student_tokens: list[tuple[str, dict[str, str]]] = []
    for idx in range(5):
        sid = f"stu-act-{idx}"
        hdrs, _ = await _register_student(
            client,
            email=f"act{idx}@uni.edu",
            student_id=sid,
        )
        student_tokens.append((sid, hdrs))

    # Student cannot spoof another student's ID
    spoof = await client.post(
        "/api/interactions/activity",
        headers=student_tokens[0][1],
        json={
            "student_id": student_tokens[1][0],
            "lecture_id": "lec-cs204-12",
            "event_type": "video_skip",
        },
    )
    assert spoof.status_code == 403

    # Student cannot read teacher insights or query assistant
    assert (
        await client.get("/api/interactions/teacher-insights/lec-cs204-12", headers=student_tokens[0][1])
    ).status_code == 403
    assert (
        await client.post(
            "/api/interactions/assistant",
            headers=student_tokens[0][1],
            json={"lecture_id": "lec-cs204-12", "question": "risk"},
        )
    ).status_code == 403

    # Log 4 distinct students -> hidden under k >= 5 rule
    for idx in range(4):
        sid, hdrs = student_tokens[idx]
        res = await client.post(
            "/api/interactions/activity",
            headers=hdrs,
            json={
                "student_id": sid,
                "lecture_id": "lec-cs204-12",
                "event_type": "video_skip" if idx % 2 == 0 else "gaze_away",
                "topic": "Conditional probability",
            },
        )
        assert res.status_code == 201

    hidden = (
        await client.get("/api/interactions/teacher-insights/lec-cs204-12", headers=teacher_headers)
    ).json()
    assert hidden["cohort_visible"] is False
    assert hidden["distinct_students"] == 4
    assert hidden["student_alerts"] == []
    assert hidden["total_video_skips"] is None
    assert hidden["total_gaze_away"] is None

    # 5th student -> cohort becomes visible, NO raw student IDs exposed anywhere
    fifth_id, fifth_hdrs = student_tokens[4]
    res5 = await client.post(
        "/api/interactions/activity",
        headers=fifth_hdrs,
        json={
            "student_id": fifth_id,
            "lecture_id": "lec-cs204-12",
            "event_type": "gaze_away",
            "topic": "Conditional probability",
        },
    )
    assert res5.status_code == 201

    visible_resp = await client.get(
        "/api/interactions/teacher-insights/lec-cs204-12", headers=teacher_headers
    )
    assert visible_resp.status_code == 200
    raw_text = visible_resp.text
    for sid, _ in student_tokens:
        assert sid not in raw_text

    visible = visible_resp.json()
    assert visible["cohort_visible"] is True
    assert visible["distinct_students"] == 5
    assert visible["total_video_skips"] == 2
    assert visible["total_gaze_away"] == 3
    assert visible["student_alerts"][0]["group_size"] == 5

    # Assistant also never names individual students
    assist = (
        await client.post(
            "/api/interactions/assistant",
            headers=teacher_headers,
            json={"lecture_id": "lec-cs204-12", "question": "Which students need attention / risk?"},
        )
    ).json()
    for sid, _ in student_tokens:
        assert sid not in assist["answer"]

    # Cascade delete removes student's activity events -> drops back below 5
    del_res = await client.delete(f"/api/privacy/delete-all/{fifth_id}", headers=fifth_hdrs)
    assert del_res.status_code == 200
    after_del = (
        await client.get("/api/interactions/teacher-insights/lec-cs204-12", headers=teacher_headers)
    ).json()
    assert after_del["cohort_visible"] is False
    assert after_del["distinct_students"] == 4


async def test_per_lecture_quizzes_and_data_grounded_assistant(client: AsyncClient) -> None:
    teacher_headers, _ = await _demo_headers(client, "kavita@engageai.edu")
    student_headers, _ = await _demo_headers(client, "aarav@engageai.edu")

    # Different lectures return distinct database-seeded quizzes
    cs204_student = (
        await client.get("/api/interactions/quizzes/lec-cs204-12", headers=student_headers)
    ).json()
    cs301_student = (
        await client.get("/api/interactions/quizzes/lec-cs301-04", headers=student_headers)
    ).json()
    assert len(cs204_student) >= 1
    assert len(cs301_student) >= 1
    assert cs204_student[0]["id"] != cs301_student[0]["id"]
    # Answer key is hidden from students on GET
    assert cs204_student[0]["correct_option_id"] is None
    assert cs204_student[0]["explanation"] is None

    # Teacher sees answer key
    cs204_teacher = (
        await client.get("/api/interactions/quizzes/lec-cs204-12", headers=teacher_headers)
    ).json()
    assert cs204_teacher[0]["correct_option_id"] == "b"

    # Student cannot author or delete quizzes
    forbidden = await client.post(
        "/api/interactions/quizzes/lec-cs301-04",
        headers=student_headers,
        json={
            "question": "Student tried to add quiz?",
            "options": [{"id": "a", "text": "Yes"}, {"id": "b", "text": "No"}],
            "correct_option_id": "b",
        },
    )
    assert forbidden.status_code == 403

    # Teacher authors a custom quiz on lec-cs301-04
    created_resp = await client.post(
        "/api/interactions/quizzes/lec-cs301-04",
        headers=teacher_headers,
        json={
            "chapter_index": 2,
            "question": "What is the time complexity of bottom-up Fibonacci DP?",
            "options": [
                {"id": "a", "text": "O(n)"},
                {"id": "b", "text": "O(2^n)"},
            ],
            "correct_option_id": "a",
            "explanation": "Each state 0..n is computed once in O(1).",
        },
    )
    assert created_resp.status_code == 201
    created = created_resp.json()

    # Unauthenticated submission rejected
    assert (
        await client.post(
            "/api/interactions/submit_quiz",
            json={
                "student_id": "stu-aarav",
                "lecture_id": "lec-cs301-04",
                "quiz_id": created["id"],
                "selected_option_id": "a",
            },
        )
    ).status_code == 401

    # 4 students submit -> quiz accuracy stays hidden (< 5 threshold)
    students: list[tuple[str, dict[str, str]]] = []
    for idx in range(5):
        sid = f"stu-qz-{idx}"
        hdrs, _ = await _register_student(client, email=f"qz{idx}@uni.edu", student_id=sid)
        students.append((sid, hdrs))

    for idx in range(4):
        sid, hdrs = students[idx]
        sub = await client.post(
            "/api/interactions/submit_quiz",
            headers=hdrs,
            json={
                "student_id": sid,
                "lecture_id": "lec-cs301-04",
                "quiz_id": created["id"],
                "selected_option_id": "a" if idx < 2 else "b",
            },
        )
        assert sub.status_code == 200
        assert sub.json()["is_correct"] is (idx < 2)

    q_hidden = (
        await client.post(
            "/api/interactions/assistant",
            headers=teacher_headers,
            json={"lecture_id": "lec-cs301-04", "question": "What is quiz accuracy?"},
        )
    ).json()
    assert "4/5" in q_hidden["answer"]

    # 5th student submits -> accuracy becomes visible (2/5 = 40%)
    sub5 = await client.post(
        "/api/interactions/submit_quiz",
        headers=students[4][1],
        json={
            "student_id": students[4][0],
            "lecture_id": "lec-cs301-04",
            "quiz_id": created["id"],
            "selected_option_id": "b",
        },
    )
    assert sub5.status_code == 200
    assert sub5.json()["is_correct"] is False

    q_visible = (
        await client.post(
            "/api/interactions/assistant",
            headers=teacher_headers,
            json={"lecture_id": "lec-cs301-04", "question": "What is quiz accuracy?"},
        )
    ).json()
    assert "40%" in q_visible["answer"]

    # Assistant "difficult topic" is grounded in real DB data per lecture (no hardcoded text)
    cs204_topic = (
        await client.post(
            "/api/interactions/assistant",
            headers=teacher_headers,
            json={"lecture_id": "lec-cs204-12", "question": "What is the most difficult topic?"},
        )
    ).json()
    assert "Conditional probability" in cs204_topic["answer"]
    assert "6 distinct students" in cs204_topic["answer"]

    cs301_topic = (
        await client.post(
            "/api/interactions/assistant",
            headers=teacher_headers,
            json={"lecture_id": "lec-cs301-04", "question": "What is the most difficult topic?"},
        )
    ).json()
    assert "Conditional probability" not in cs301_topic["answer"]
    assert "Fibonacci DP" in cs301_topic["answer"]
    assert "40%" in cs301_topic["answer"]

    # Teacher deletes custom quiz
    del_quiz = await client.delete(
        f"/api/interactions/quizzes/lec-cs301-04/{created['id']}",
        headers=teacher_headers,
    )
    assert del_quiz.status_code == 200
    after_ids = {
        q["id"]
        for q in (
            await client.get("/api/interactions/quizzes/lec-cs301-04", headers=teacher_headers)
        ).json()
    }
    assert created["id"] not in after_ids


async def test_evaluation_endpoints_label_synthetic_data(client: AsyncClient) -> None:
    summary = (await client.get("/api/evaluation/benchmark_summary")).json()
    assert summary["is_synthetic"] is True
    assert "synthetic" in summary["disclaimer"].lower()

    run = (
        await client.post("/api/evaluation/run_model_evaluation?algorithm=random_forest")
    ).json()
    assert run["is_synthetic"] is True
    assert run["data_source"] == "synthetic_generated"
    assert "not real daisee" in run["disclaimer"].lower()






