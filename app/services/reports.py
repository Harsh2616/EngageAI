import asyncio
import csv
import io

from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app.schemas.api import ClassDashboardResponse


def _build_csv_bytes(dashboard: ClassDashboardResponse) -> bytes:
    """Build an aggregate-only CSV export with no individual student data."""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["lecture_id", "lecture_title", "chapter_index", "chapter_title", "reported_lost", "status"])
    for chapter in dashboard.lost_moment_map:
        if chapter.visible and chapter.reported_lost is not None:
            writer.writerow(
                [
                    dashboard.lecture.id,
                    dashboard.lecture.title,
                    chapter.chapter_index,
                    chapter.title,
                    chapter.reported_lost,
                    chapter.status,
                ]
            )
    return buffer.getvalue().encode("utf-8")


def _build_pdf_bytes(dashboard: ClassDashboardResponse) -> bytes:
    """Build an aggregate-only ReportLab PDF summary off the event loop."""
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=letter)
    pdf.setTitle(f"EngageAI Class Summary - {dashboard.lecture.title}")

    y = 744
    pdf.setFont("Helvetica-Bold", 16)
    pdf.drawString(54, y, "EngageAI | Class Summary Report")
    y -= 24

    pdf.setFont("Helvetica", 11)
    pdf.drawString(54, y, f"Lecture: {dashboard.lecture.title} ({dashboard.lecture.mode})")
    y -= 18
    pdf.drawString(
        54,
        y,
        f"Participants: {dashboard.total_participants} | Privacy floor: {dashboard.privacy_threshold}+ students",
    )
    y -= 28

    pdf.setFont("Helvetica-Bold", 12)
    pdf.drawString(54, y, "Class Compass Breakdown")
    y -= 18
    pdf.setFont("Helvetica", 11)
    for state, count in dashboard.compass_breakdown.items():
        pdf.drawString(66, y, f"- {state}: {count}")
        y -= 16

    y -= 12
    pdf.setFont("Helvetica-Bold", 12)
    pdf.drawString(54, y, f"Lost-Moment Map ({dashboard.privacy_threshold}+ Threshold Enforced)")
    y -= 18
    pdf.setFont("Helvetica", 11)
    for chapter in dashboard.lost_moment_map:
        line = (
            f"Ch.{chapter.chapter_index + 1} {chapter.title}: "
            f"{chapter.reported_lost} reported lost"
            if chapter.visible and chapter.reported_lost is not None
            else f"Ch.{chapter.chapter_index + 1} {chapter.title}: {chapter.status}"
        )
        pdf.drawString(66, y, line)
        y -= 16

    y -= 18
    pdf.setFont("Helvetica-Oblique", 10)
    pdf.drawString(54, y, "Privacy Notice: No individual student names, video frames, or private notes are included.")
    pdf.showPage()
    pdf.save()
    return buffer.getvalue()


async def export_dashboard_csv(dashboard: ClassDashboardResponse) -> bytes:
    """Render aggregate CSV report without blocking the asyncio loop."""
    return await asyncio.to_thread(_build_csv_bytes, dashboard)


async def export_dashboard_pdf(dashboard: ClassDashboardResponse) -> bytes:
    """Render aggregate PDF report without blocking the asyncio loop."""
    return await asyncio.to_thread(_build_pdf_bytes, dashboard)
