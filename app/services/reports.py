import asyncio
import csv
from datetime import UTC, datetime
import io

from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app.schemas.api import ClassDashboardResponse

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_csv_cell(value: object) -> str:
    """Escape formula-like prefixes to neutralize spreadsheet CSV injection."""
    text = str(value)
    if text.startswith(_FORMULA_PREFIXES):
        return f"'{text}"
    return text


def _build_csv_bytes(dashboard: ClassDashboardResponse) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["EngageAI Aggregate Class Report (Privacy-Safe)"])
    writer.writerow(["Lecture", sanitize_csv_cell(dashboard.lecture_title)])
    writer.writerow(["Course", sanitize_csv_cell(dashboard.course_code)])
    writer.writerow(["Participants", str(dashboard.participant_count)])
    writer.writerow(["Privacy Threshold", f">= {dashboard.privacy_threshold} distinct students"])
    writer.writerow(["Recommended Action", sanitize_csv_cell(dashboard.do_next_recommendation)])
    writer.writerow([])
    writer.writerow(["Chapter Index", "Topic", "Total Windows", "Reported Lost", "Status"])

    for chapter in dashboard.lost_moment_map:
        if not chapter.visible or chapter.reported_lost is None:
            continue
        writer.writerow(
            [
                str(chapter.chapter_index),
                sanitize_csv_cell(chapter.title),
                str(chapter.total_windows),
                str(chapter.reported_lost),
                sanitize_csv_cell(chapter.status),
            ]
        )

    return buf.getvalue().encode("utf-8")


def _draw_pdf_header(pdf: canvas.Canvas, dashboard: ClassDashboardResponse, width: float, height: float) -> float:
    y = height - 54
    pdf.setFont("Helvetica-Bold", 15)
    pdf.drawString(48, y, "EngageAI Aggregate Class Report")
    y -= 20
    pdf.setFont("Helvetica", 10)
    pdf.drawString(
        48,
        y,
        f"Lecture: {dashboard.lecture_title[:78]} ({dashboard.course_code}) · Threshold >= {dashboard.privacy_threshold}",
    )
    y -= 16
    pdf.drawString(
        48,
        y,
        f"Generated: {datetime.now(UTC).strftime('%Y-%m-%d %H:%M UTC')} · Participants: {dashboard.participant_count}",
    )
    y -= 22
    pdf.setFont("Helvetica-Bold", 10)
    pdf.drawString(48, y, "Recommended Next Step:")
    y -= 14
    pdf.setFont("Helvetica", 10)
    pdf.drawString(48, y, dashboard.do_next_recommendation[:95])
    return y - 24


def _build_pdf_bytes(dashboard: ClassDashboardResponse) -> bytes:
    buf = io.BytesIO()
    pdf = canvas.Canvas(buf, pagesize=letter)
    width, height = letter
    y = _draw_pdf_header(pdf, dashboard, width, height)

    pdf.setFont("Helvetica-Bold", 11)
    pdf.drawString(48, y, "Lost-Moment Map (Privacy-Protected)")
    y -= 18

    pdf.setFont("Helvetica", 10)
    visible_chapters = [ch for ch in dashboard.lost_moment_map if ch.visible and ch.reported_lost is not None]
    if not visible_chapters:
        pdf.drawString(
            54,
            y,
            f"All chapter slices masked below {dashboard.privacy_threshold}-student privacy threshold.",
        )
        y -= 16

    for chapter in visible_chapters:
        if y < 72:
            pdf.showPage()
            y = _draw_pdf_header(pdf, dashboard, width, height)
            pdf.setFont("Helvetica-Bold", 11)
            pdf.drawString(48, y, "Lost-Moment Map (Continued)")
            y -= 18
            pdf.setFont("Helvetica", 10)

        line = (
            f"Ch {chapter.chapter_index + 1}: {chapter.title[:42]} — "
            f"{chapter.reported_lost} lost ({chapter.status[:40]})"
        )
        pdf.drawString(54, y, line)
        y -= 16

    if dashboard.compass_breakdown:
        if y < 96:
            pdf.showPage()
            y = _draw_pdf_header(pdf, dashboard, width, height)
        y -= 10
        pdf.setFont("Helvetica-Bold", 11)
        pdf.drawString(48, y, "Class Compass Distribution (Counts Only)")
        y -= 16
        pdf.setFont("Helvetica", 10)
        for state, count in dashboard.compass_breakdown.items():
            if y < 64:
                pdf.showPage()
                y = _draw_pdf_header(pdf, dashboard, width, height)
                pdf.setFont("Helvetica", 10)
            pdf.drawString(54, y, f"{state}: {count} student(s)")
            y -= 15

    pdf.save()
    return buf.getvalue()


async def export_dashboard_csv(dashboard: ClassDashboardResponse) -> bytes:
    """Generate aggregate CSV off the event loop."""
    return await asyncio.to_thread(_build_csv_bytes, dashboard)


async def export_dashboard_pdf(dashboard: ClassDashboardResponse) -> bytes:
    """Generate aggregate multi-page PDF off the event loop."""
    return await asyncio.to_thread(_build_pdf_bytes, dashboard)
