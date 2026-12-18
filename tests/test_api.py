from collections.abc import AsyncIterator
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import app.core.database as db_module
import app.main as main_module


@pytest.fixture
async def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[AsyncClient]:
    """Provide an isolated async HTTPX client backed by a fresh WAL SQLite DB."""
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


async def test_health_endpoint(client: AsyncClient) -> None:
    response = await client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["min_privacy_group_size"] == 5
    titles = {item["title"] for item in data["components"]}
    assert titles == {"Server", "Database", "Live Sync", "Security"}


async def test_ingest_window_exact_reconciliation(client: AsyncClient) -> None:
    payload = {
        "student_id": "stu-recon",
        "lecture_id": "lec-cs204-12",
        "chapter_index": 2,
        "mode": "Live Class",
        "visual_score": 0.8333,
        "playback_score": 0.7777,
        "interaction_score": 0.6667,
        "camera_active": True,
        "occluded_flag": False,
    }
    response = await client.post("/api/ingest/window", json=payload)
    assert response.status_code == 201
    data = response.json()

    reconciled = round(
        data["visual_contribution"] + data["playback_contribution"] + data["interaction_contribution"],
        4,
    )
    assert data["total_score"] == reconciled
    assert data["confidence"] == 94
    assert data["zero_camera_penalty"] is False


async def test_missing_camera_drops_confidence_with_zero_score_penalty(client: AsyncClient) -> None:
    common = {
        "lecture_id": "lec-cs204-12",
        "chapter_index": 1,
        "mode": "Recorded",
        "playback_score": 0.85,
        "interaction_score": 0.80,
    }

    cam_on = await client.post(
        "/api/ingest/window",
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

    # Re-weighted playback + interaction achieves >= camera-on baseline with zero penalty
    assert off_data["zero_camera_penalty"] is True
    assert off_data["visual_contribution"] == 0.0
    assert off_data["total_score"] >= on_data["total_score"]
    assert off_data["confidence"] < on_data["confidence"]
    assert occ_data["confidence"] < off_data["confidence"]
    assert occ_data["total_score"] == off_data["total_score"]


async def test_server_side_k5_hiding_rule_on_class_dashboard(client: AsyncClient) -> None:
    response = await client.get("/api/dashboard/class/lec-cs204-12")
    assert response.status_code == 200
    data = response.json()
    assert data["privacy_threshold"] == 5

    chapters = {item["chapter_index"]: item for item in data["lost_moment_map"]}
    # Seeded chapter 2 has 6 lost reports -> visible
    assert chapters[2]["visible"] is True
    assert chapters[2]["reported_lost"] == 6

    # Seeded chapter 3 has 3 lost reports (< 5) -> masked server-side
    assert chapters[3]["visible"] is False
    assert chapters[3]["reported_lost"] is None
    assert "5-student threshold" in chapters[3]["status"]


async def test_live_poll_broadcast_and_response(client: AsyncClient) -> None:
    broadcast = await client.post(
        "/api/polls/broadcast",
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

    active = await client.get("/api/polls/active", params={"lecture_id": "lec-cs204-12"})
    assert active.status_code == 200
    assert active.json()["id"] == poll["id"]

    respond = await client.post(
        f"/api/polls/{poll['id']}/respond",
        json={"student_id": "stu-aarav", "choice": "Only the green marbles", "confidence": 4},
    )
    assert respond.status_code == 201
    assert respond.json()["recorded"] is True


async def test_report_exports_pdf_and_csv_headers(client: AsyncClient) -> None:
    csv_res = await client.get("/api/reports/lec-cs204-12/export", params={"format": "csv"})
    assert csv_res.status_code == 200
    assert csv_res.headers["content-type"].startswith("text/csv")
    assert "attachment;" in csv_res.headers["content-disposition"]
    assert "Conditional probability,6" in csv_res.text
    assert "Reading a tree diagram" not in csv_res.text  # masked (<5)

    pdf_res = await client.get("/api/reports/lec-cs204-12/export", params={"format": "pdf"})
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert "attachment;" in pdf_res.headers["content-disposition"]
    assert pdf_res.content.startswith(b"%PDF-")


async def test_auth_consent_and_delete_all_cascade(client: AsyncClient) -> None:
    login_res = await client.post(
        "/api/auth/login",
        json={
            "email": "cascade.tester@university.edu",
            "role": "Student",
            "student_id": "stu-cascade",
            "compass_playback_checks": True,
            "anonymous_class_map": False,
            "optional_camera_cues": False,
        },
    )
    assert login_res.status_code == 200
    assert login_res.json()["access_token"]

    await client.post(
        "/api/ingest/window",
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
        json={"student_id": "stu-cascade", "choice": "5", "confidence": 4},
    )

    correct_res = await client.post(
        "/api/engagement/stu-cascade/correct",
        json={"corrected_state": "On Track", "share_record": True},
    )
    assert correct_res.status_code == 200
    assert correct_res.json()["shared_record"] is True

    delete_res = await client.delete("/api/privacy/delete-all/stu-cascade")
    assert delete_res.status_code == 200
    deleted = delete_res.json()
    assert deleted["deleted_windows"] == 1
    assert deleted["deleted_poll_responses"] == 1
    assert deleted["deleted_consents"] == 1

    # Consent resets to unticked defaults and prior correction has no window left
    consent_after = await client.get("/api/consent/stu-cascade")
    assert consent_after.status_code == 200
    assert consent_after.json()["compass_playback_checks"] is False

    correct_after = await client.post(
        "/api/engagement/stu-cascade/correct",
        json={"corrected_state": "Drifting"},
    )
    assert correct_after.status_code == 404
