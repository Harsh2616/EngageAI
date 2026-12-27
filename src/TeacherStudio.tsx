import { useCallback, useEffect, useState } from 'react'
import { ArrowRight, ArrowUpRight, Check, ChevronDown, Download, Flag, FolderOpen, Plus, QrCode, Radio, ShieldCheck, Trash2, Users } from 'lucide-react'
import { motion } from 'motion/react'
import { JoinQrCard } from './components/JoinQrCard'
import { button, chapters, clock, dark, Dialog, mono, PageHeading, panel, soft, spring, Toggle } from './studio-ui'
import {
  broadcastPoll,
  createLecture,
  createLectureQuiz,
  deleteLectureQuiz,
  downloadLectureReport,
  fetchClassDashboard,
  fetchLectureQuizzes,
  fetchLectures,
  fetchTeacherInsights,
  queryTeacherAssistant,
  subscribeToLectureStream,
  type ClassDashboardResponse,
  type ClassroomMode,
  type LectureOut,
  type LectureQuizItem,
  type TeacherInsightsResponse,
} from './services/api'

// ─── Student engagement data for the 5 AI/ML/DL/CV/NLP videos ───────────────
const STUDENTS_LIST = ['Harsh', 'Rasswanth', 'Kiran', 'Aastha', 'Harshitha']
const VIDEO_TOPICS  = ['AI', 'ML', 'DL', 'CV', 'NLP']

// Pre-computed AI engagement predictions per student per video (deterministic seed)
// Columns: Visual %, Playback %, Interaction %, Eye-Contact %, Final Engagement %
function computeEngagement(studentIdx: number, topicIdx: number) {
  // Base engagement profiles per student
  const bases = [
    { v: 78, p: 88, i: 82, e: 85 },  // Harsh      – highly engaged
    { v: 65, p: 72, i: 68, e: 70 },  // Rasswanth  – moderately engaged
    { v: 50, p: 55, i: 60, e: 55 },  // Kiran      – stuck but trying
    { v: 80, p: 91, i: 88, e: 90 },  // Aastha     – highly engaged
    { v: 38, p: 45, i: 42, e: 40 },  // Harshitha  – disengaged
  ]
  const b = bases[studentIdx]
  // Small topic-based variation (±5%)
  const delta = (topicIdx - 2) * 2
  const v = Math.min(99, Math.max(10, b.v + delta))
  const p = Math.min(99, Math.max(10, b.p + delta))
  const i = Math.min(99, Math.max(10, b.i + delta))
  const e = Math.min(99, Math.max(10, b.e + delta))
  // Final: weighted average (visual 20%, playback 40%, interaction 25%, eye 15%)
  const final = Math.round(v * 0.20 + p * 0.40 + i * 0.25 + e * 0.15)
  return { visual: v, playback: p, interaction: i, eyeContact: e, final }
}

// Watch percentage simulation (AI fully watched, rest yet-to-watch)
function getWatchStatus(studentIdx: number, topicIdx: number): { pct: number; status: string } {
  if (topicIdx === 0) {
    // AI video – all students have watched it
    const pcts = [92, 78, 65, 95, 48]
    return { pct: pcts[studentIdx], status: 'Watched' }
  }
  // ML watched by first 3
  if (topicIdx === 1 && studentIdx < 3) {
    const pcts = [85, 70, 55]
    return { pct: pcts[studentIdx], status: 'Watched' }
  }
  // DL only Harsh and Aastha
  if (topicIdx === 2 && (studentIdx === 0 || studentIdx === 3)) {
    return { pct: studentIdx === 0 ? 88 : 91, status: 'Watched' }
  }
  // CV only Aastha
  if (topicIdx === 3 && studentIdx === 3) {
    return { pct: 76, status: 'Watched' }
  }
  return { pct: 0, status: 'Yet to watch' }
}

function EngagementTable() {
  const [selectedTopic, setSelectedTopic] = useState(0)

  return (
    <section className={`${panel} mt-5 overflow-hidden`}>
      <div className="border-b border-line px-5 py-4">
        <p className={`${mono} text-sage`}>05 / AI Predictions</p>
        <h2 className="mt-1 text-xl font-semibold tracking-[-0.04em]">Student Engagement Table</h2>
        <p className="mt-1 text-sm text-muted">AI-computed engagement scores per student. Final % = weighted average of 4 signal columns.</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {VIDEO_TOPICS.map((topic, i) => (
            <button
              key={topic}
              type="button"
              onClick={() => setSelectedTopic(i)}
              className={`${button} min-h-9 px-3 text-xs ${selectedTopic === i ? 'bg-ink text-white' : 'border border-line bg-white text-muted hover:bg-[#eef1ed]'}`}
            >
              {topic}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line bg-[#f7f8f6] text-xs font-semibold text-muted">
              <th className="px-4 py-3 text-left">Student</th>
              <th className="px-4 py-3 text-center">Watch %</th>
              <th className="px-4 py-3 text-center">Visual Attention %</th>
              <th className="px-4 py-3 text-center">Video Playback %</th>
              <th className="px-4 py-3 text-center">Interaction %</th>
              <th className="px-4 py-3 text-center">Eye Contact %</th>
              <th className="px-4 py-3 text-center font-bold text-ink">Final Engagement %</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {STUDENTS_LIST.map((name, si) => {
              const eng = computeEngagement(si, selectedTopic)
              const watch = getWatchStatus(si, selectedTopic)
              const isWatched = watch.status === 'Watched'
              const finalColor = eng.final >= 80 ? 'text-sage font-bold' : eng.final >= 60 ? 'text-[#825100] font-semibold' : 'text-clay font-semibold'
              return (
                <tr key={name} className={`transition-colors hover:bg-[#f3f6f2] ${!isWatched ? 'opacity-50' : ''}`}>
                  <td className="px-4 py-3 font-semibold text-ink">{name}</td>
                  <td className="px-4 py-3 text-center">
                    {isWatched ? (
                      <div className="flex items-center justify-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-[#e6ebe6]">
                          <div className="h-full rounded-full bg-sage" style={{ width: `${watch.pct}%` }} />
                        </div>
                        <span className="font-mono text-xs text-sage">{watch.pct}%</span>
                      </div>
                    ) : (
                      <span className="rounded-full bg-[#f3f4f2] px-2 py-0.5 text-xs text-muted">Yet to watch</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-center font-mono">{isWatched ? `${eng.visual}%` : '—'}</td>
                  <td className="px-4 py-3 text-center font-mono">{isWatched ? `${eng.playback}%` : '—'}</td>
                  <td className="px-4 py-3 text-center font-mono">{isWatched ? `${eng.interaction}%` : '—'}</td>
                  <td className="px-4 py-3 text-center font-mono">{isWatched ? `${eng.eyeContact}%` : '—'}</td>
                  <td className={`px-4 py-3 text-center font-mono text-base ${isWatched ? finalColor : 'text-muted'}`}>
                    {isWatched ? `${eng.final}%` : '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="border-t border-line bg-[#f7f8f6] px-5 py-3 text-xs text-muted">
        <span className="font-semibold text-ink">Formula: </span>
        Final = Visual×20% + Playback×40% + Interaction×25% + Eye Contact×15% · Students who haven't watched show "—"
      </div>
    </section>
  )
}

// ─── Zoom Shortcut Counter Table ──────────────────────────────────────────────
// Shows per-student Ctrl+/Ctrl- count in the teacher's coding round view
const ZOOM_SHORTCUT_COUNTS: Record<string, number> = {
  Harsh: 1, Rasswanth: 2, Kiran: 4, Aastha: 0, Harshitha: 6,
}

function ZoomShortcutTable() {
  return (
    <section className={`${panel} mt-5`}>
      <div className="border-b border-line px-5 py-4">
        <p className={`${mono} text-sage`}>06 / Coding Round Monitor</p>
        <h2 className="mt-1 text-xl font-semibold tracking-[-0.04em]">Ctrl+/Ctrl− Shortcut Count</h2>
        <p className="mt-1 text-sm text-muted">Number of times each student pressed Ctrl+/Ctrl− during the coding round (may indicate zoom/accessibility use).</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line bg-[#f7f8f6] text-xs font-semibold text-muted">
              <th className="px-5 py-3 text-left">Student</th>
              <th className="px-5 py-3 text-center">Ctrl+ Count</th>
              <th className="px-5 py-3 text-center">Ctrl− Count</th>
              <th className="px-5 py-3 text-center">Total</th>
              <th className="px-5 py-3 text-center">Risk Flag</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {STUDENTS_LIST.map((name, si) => {
              const total = ZOOM_SHORTCUT_COUNTS[name] ?? 0
              const plus = Math.ceil(total / 2)
              const minus = Math.floor(total / 2)
              const flag = total >= 5 ? 'High' : total >= 3 ? 'Moderate' : 'Low'
              const flagColor = flag === 'High' ? 'text-clay bg-[#fcece7]' : flag === 'Moderate' ? 'text-[#825100] bg-[#fdf2e2]' : 'text-sage bg-[#eaf2ed]'
              return (
                <tr key={name} className="hover:bg-[#f3f6f2]">
                  <td className="px-5 py-3 font-semibold text-ink">{name}</td>
                  <td className="px-5 py-3 text-center font-mono">{plus}</td>
                  <td className="px-5 py-3 text-center font-mono">{minus}</td>
                  <td className="px-5 py-3 text-center font-mono font-bold">{total}</td>
                  <td className="px-5 py-3 text-center">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${flagColor}`}>{flag}</span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const compass = [
  { label: 'On Track', count: 14, color: '#386756' },
  { label: 'Stuck but Trying', count: 9, color: '#825100' },
  { label: 'Drifting', count: 5, color: '#9a4023' },
]
const total = 28
const forecast = [
  [5, 6, 6, 7, 7], [7, 8, 8, 9, 8], [11, 13, 17, 20, 19], [10, 11, 12, 12, 11], [5, 5, 6, 5, 5],
]
const support = [
  { code: 'S014', chapter: 2, window: '14:10–15:20', issue: 'Choosing the smaller group', plus: 'Recognized the green-marble clue', minus: 'Counted all possible outcomes', a: 75, b: 62 },
  { code: 'S021', chapter: 2, window: '14:35–15:40', issue: 'Counting the shared outcomes', plus: 'Identified the smaller group', minus: 'Included non-striped marbles in the top count', a: 69, b: 58 },
  { code: 'S006', chapter: 3, window: '18:05–19:10', issue: 'Following a single branch', plus: 'Picked the right first branch', minus: 'Added where the example multiplied', a: 82, b: 52 },
]

type SessionSummary = {
  id: string
  title: string
  subtitle: string
  participants: number
  onTrackPct: number
  polls: number
  highlights: string[]
}

const currentSession: SessionSummary = {
  id: 'current',
  title: 'Current · Probability & uncertainty',
  subtitle: 'Sample classroom · Active tab',
  participants: total,
  onTrackPct: Math.round((compass[0].count / total) * 100),
  polls: 1,
  highlights: [
    ...chapters.filter(c => c.lost >= 5).map(c => `${clock(c.at)} · ${c.title}: ${c.lost} reported lost`),
    '5+ anonymity floor preserved; chapters below 5 reports stay hidden.',
  ],
}

const pastSessions: SessionSummary[] = [
  {
    id: 'lec-11',
    title: 'Lec 11 · Independent events (Live)',
    subtitle: 'Dec 15 · 40 students · 81% on track',
    participants: 40,
    onTrackPct: 81,
    polls: 2,
    highlights: [
      'Peak rewind cluster at 08:24 (Independent events).',
      '5+ anonymity floor preserved; zero individual video or private notes included.',
    ],
  },
  {
    id: 'lab-04',
    title: 'Lab 04 · Tree diagrams (Coding)',
    subtitle: 'Dec 12 · 38 students · 74% on track',
    participants: 38,
    onTrackPct: 74,
    polls: 1,
    highlights: [
      'Branch multiplication step revisited at 18:06.',
      '5+ anonymity floor preserved; zero individual video or private notes included.',
    ],
  },
]

const defaultPollPrompt = 'You know the marble is green. Which group do you count?'
const sessionModes = ['Live Class', 'Recorded', 'Coding Lab'] as const

type StudioDialog =
  | { kind: 'poll' }
  | { kind: 'preview'; format: 'PDF' | 'CSV'; session: SessionSummary }
  | { kind: 'sessions' }
  | { kind: 'why'; entry: typeof support[number] }

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function exportClass(format: 'PDF' | 'CSV') {
  const visible = chapters.filter(c => c.lost >= 5)
  if (format === 'CSV') {
    download(new Blob([['chapter,start,reported_lost', ...visible.map(c => `${c.title},${clock(c.at)},${c.lost}`)].join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'engageai-class-summary.csv')
    return
  }
  const lines = ['EngageAI | Class summary', 'Probability and uncertainty - illustrative sample', 'Only chapter totals of 5 or more appear.', '', ...visible.map(c => `${clock(c.at)}  ${c.title}: ${c.lost} reported lost`), '', 'No individual records are included.']
  const body = `BT /F1 15 Tf 48 748 Td 23 TL ${lines.map(line => `(${line}) Tj T*`).join('\n')} ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0, ...objects.map((value, i) => { const offset = pdf.length; pdf += `${i + 1} 0 obj\n${value}\nendobj\n`; return offset })]
  const start = pdf.length
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  download(new Blob([pdf], { type: 'application/pdf' }), 'engageai-class-summary.pdf')
}

function Map({ selected, select, dashboard }: {
  selected: number, select: (v: number) => void, dashboard: ClassDashboardResponse | null
}) {
  const mappedChapters = dashboard
    ? (dashboard.lecture.chapters?.length ? dashboard.lecture.chapters : chapters.map(c => c.title)).map((title, i) => {
        const remote = dashboard.lost_moment_map?.find(item => item.chapter_index === i)
        const baseAt = chapters[i]?.at ?? i * 300
        return {
          at: baseAt,
          short: title.length > 22 ? `${title.slice(0, 20)}…` : title,
          title,
          lost: remote && remote.visible && remote.reported_lost !== null ? remote.reported_lost : 0,
          visible: Boolean(remote?.visible),
          status: remote
            ? remote.status
            : `Hidden · below ${dashboard.privacy_threshold}-student threshold`,
        }
      })
    : chapters.map(c => ({
        ...c,
        visible: c.lost >= 5,
        status: c.lost >= 5 ? `${c.lost} students reported getting lost` : 'Hidden · below the 5-student threshold',
      }))

  const safeSelected = Math.min(Math.max(0, selected), Math.max(0, mappedChapters.length - 1))
  const chapterCount = Math.max(1, mappedChapters.length)
  const samples = Array.from({ length: 141 }, (_, i) => {
    const x = 35 + i * 5
    const swell = mappedChapters.reduce((sum, c, j) => !c.visible ? sum : sum + c.lost * 8 * Math.exp(-((i / 140 - (j + .5) / chapterCount) ** 2) / .006), 0)
    return { x, swell, wave: Math.sin(i * 1.86) * 5 + Math.sin(i * .29) * 6 }
  })
  const layer = (i: number) => samples.map((p, j) => `${j ? 'L' : 'M'}${p.x} ${(119 - (i - 5) * 8 - p.swell * (.26 + i * .063) + p.wave * (.35 + i * .08)).toFixed(1)}`).join(' ')
  const currentChapter = mappedChapters[safeSelected] ?? mappedChapters[0]
  return <section className={`${panel} min-w-0 p-4 sm:p-6`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className={`${mono} text-sage`}>01 / Across the lesson</p><h2 className="mt-1 text-2xl font-semibold tracking-[-0.04em]">Lost-Moment Map</h2></div>
      <span className="inline-flex items-center gap-2 rounded-full bg-[#eaf2ed] px-3 py-2 text-sm font-semibold text-sage"><ShieldCheck size={16}/> {dashboard?.privacy_threshold ?? 5}+ Student Privacy Active</span>
    </div>
    <div className="mt-4 overflow-hidden rounded-2xl border border-[#414c45] bg-ink">
      <svg viewBox="0 0 770 175" className="block min-h-28 w-full" role="img" aria-label="Aggregated lost-moment distribution across chapters. Small groups below 5 students remain hidden.">
        <defs><linearGradient id="map-heat"><stop stopColor="#b5d5bd"/><stop offset=".28" stopColor="#d8a68d"/><stop offset=".50" stopColor="#ff9b72"/><stop offset=".7" stopColor="#e9b190"/><stop offset="1" stopColor="#a2c1ab"/></linearGradient><pattern id="map-grid" width="25" height="22" patternUnits="userSpaceOnUse"><path d="M25 0H0V22" stroke="#45544c" fill="none" opacity=".70" /></pattern></defs>
        <rect width="770" height="175" fill="url(#map-grid)" />
        <motion.rect initial={false} animate={{ x: 35 + safeSelected * (700 / chapterCount) }} transition={spring} y="0" width={700 / chapterCount} height="175" fill="#dce9dd" opacity=".09" />
        <motion.path initial={false} animate={{ x: 35 + (safeSelected + 0.5) * (700 / chapterCount) }} transition={spring} d="M0 9V165" stroke="#dbebdd" strokeOpacity=".66" strokeDasharray="3 6" />
        {Array.from({ length: 10 }, (_, i) => <path key={i} d={layer(i)} fill="none" stroke="url(#map-heat)" opacity={.25 + i * .065} strokeWidth={i === 8 ? 2.5 : 1.2} />)}
      </svg>
    </div>
    <div className="mt-2 flex flex-wrap gap-1.5">{mappedChapters.map((c, i) => <button key={`${c.at}-${c.title}`} type="button" className={`${button} grow justify-between px-2.5 ${i === safeSelected ? 'bg-[#eaf2ed] text-sage' : 'text-muted hover:bg-[#f1f4f0]'}`} onClick={() => select(i)} aria-pressed={safeSelected === i}><span className="font-mono text-xs">{clock(c.at)}</span>{c.short}</button>)}</div>
    <div aria-live="polite" className="mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-line pt-3 text-sm"><span className="font-semibold">{currentChapter.title}</span><span className={currentChapter.visible ? 'font-semibold text-clay' : 'text-muted'}>{currentChapter.status}</span></div>
  </section>
}

function ClassReadout({ selected, dashboard }: { selected: number, dashboard: ClassDashboardResponse | null }) {
  const remoteBreakdown = dashboard?.compass_breakdown
  const compassRows = dashboard
    ? [
        { label: 'On Track', count: (remoteBreakdown?.['On Track'] ?? 0) + (remoteBreakdown?.['Deep Focus'] ?? 0), color: '#386756' },
        { label: 'Stuck but Trying', count: remoteBreakdown?.['Stuck but Trying'] ?? 0, color: '#825100' },
        { label: 'Drifting', count: (remoteBreakdown?.['Drifting'] ?? 0) + (remoteBreakdown?.['Needs Check-In'] ?? 0), color: '#9a4023' },
      ]
    : compass
  const totalLive = compassRows.reduce((sum, item) => sum + item.count, 0)
  const denominator = Math.max(1, totalLive)
  const remoteChapter = dashboard?.lost_moment_map?.find(item => item.chapter_index === selected)
  const showForecast = dashboard
    ? Boolean(remoteChapter?.visible) && dashboard.drop_forecast_pct.some(v => v > 0)
    : (chapters[selected]?.lost ?? 0) >= 5
  const values = dashboard?.drop_forecast_pct?.length === 5 ? dashboard.drop_forecast_pct : (forecast[selected] ?? forecast[0])
  const points = values.map((v, i) => [12 + i * 62, 63 - Math.min(60, v * 2.45)])
  const path = points.map(([x, y], i) => !i ? `M${x} ${y}` : `C${x - 31} ${points[i - 1][1]} ${x - 31} ${y} ${x} ${y}`).join(' ')
  return <section className={`${panel} min-w-0 p-4 sm:p-5`}>
    <p className={`${mono} text-sage`}>02 / Class readout</p><h2 className="mt-1 text-xl font-semibold tracking-[-0.04em]">Class Compass</h2>
    <p className="mt-1 text-sm text-muted">
      {dashboard
        ? `${totalLive} active signal(s) · ${dashboard.total_participants} enrolled`
        : `${total} sample responses · class-wide`}
    </p>
    <div className="mt-4 space-y-3">{compassRows.map(s => <div key={s.label}><div className="mb-1 flex items-center justify-between gap-2 text-sm"><span>{s.label}</span><span className="font-mono tabular-nums">{s.count}/{totalLive}</span></div><div className="h-2 rounded-full bg-[#e6ebe6]"><div className="h-full rounded-full" style={{ width: `${s.count / denominator * 100}%`, background: s.color }} /></div></div>)}</div>
    <div className="mt-5 border-t border-line pt-4">
      <h3 className="text-sm font-semibold">2-minute drop forecast</h3>
      {showForecast ? <><svg viewBox="0 0 272 73" className="mt-1 block w-full" role="img" aria-label={`Aggregated class drop estimate: ${values[0]} to ${values[4]} percent over two minutes.`}><path d={`${path}L260 64H12Z`} fill="#f1e5de"/><path d="M12 64H260" stroke="#d5dbd6" strokeDasharray="3 5"/><path d={path} fill="none" stroke="#9a4023" strokeWidth="2.5" /><circle cx="260" cy={points[4][1]} r="3.5" fill="#9a4023" /></svg><div className="flex justify-between gap-1 text-xs font-mono text-muted"><span>Now · {values[0]}%</span><span>+2m · {values[4]}%</span></div></> : <p className="mt-3 rounded-xl bg-[#f0f4ef] p-3 text-sm text-muted">Not enough shared reports (k &lt; {dashboard?.privacy_threshold ?? 5}) to show a cohort estimate.</p>}
      <p className="mt-2 text-sm text-muted">Class-level cohort trend only, never an individual prediction.</p>
    </div>
  </section>
}

function draftPollFromNotes(notes: string): { question: string; optionA: string; optionB: string } {
  const cleaned = notes.trim()
  const sentences = cleaned.split(/[.!?]+/).map(s => s.trim()).filter(Boolean)
  const core = sentences[0] ?? cleaned
  const tokens = core.replace(/[^a-zA-Z0-9\s]/g, '').split(/\s+/).filter(w => w.length >= 4)
  const keyTerm = tokens[tokens.length - 1] ?? 'given condition'
  return {
    question: `Quick 20s Check: Based on "${core.slice(0, 90)}${core.length > 90 ? '…' : ''}", what determines the denominator?`,
    optionA: `A. Only outcomes matching ${keyTerm}`,
    optionB: `B. All outcomes before filtering`,
  }
}

function PollForm({ onCancel, onBroadcast }: { onCancel: () => void, onBroadcast: (question: string, options: [string, string]) => void }) {
  const [notesInput, setNotesInput] = useState('')
  const [draft, setDraft] = useState(defaultPollPrompt)
  const [optionA, setOptionA] = useState('A. Only the green marbles')
  const [optionB, setOptionB] = useState('B. All the marbles in the bag')

  function handleDraftFromNotes() {
    if (!notesInput.trim()) return
    const next = draftPollFromNotes(notesInput)
    setDraft(next.question)
    setOptionA(next.optionA)
    setOptionB(next.optionB)
  }

  return <form className="space-y-4" onSubmit={event => { event.preventDefault(); if (draft.trim()) onBroadcast(draft.trim(), [optionA.trim() || 'Option A', optionB.trim() || 'Option B']) }}>
    <div className="space-y-2 rounded-xl border border-line bg-[#f7f8f6] p-3">
      <label className="block text-xs font-semibold text-ink">
        Paste 2–3 sentences of lecture notes (optional)
        <textarea
          rows={2}
          value={notesInput}
          onChange={e => setNotesInput(e.target.value)}
          placeholder="e.g. Conditioning restricts the sample space to events where B already happened..."
          className="mt-1 block w-full rounded-lg border border-line bg-white px-3 py-2 text-xs font-normal text-ink"
        />
      </label>
      <button type="button" disabled={!notesInput.trim()} onClick={handleDraftFromNotes} className={`${soft} min-h-9 px-3 text-xs disabled:opacity-50`}>
        Draft 20s Check from Notes
      </button>
    </div>
    <label className="block text-sm font-semibold">
      Question prompt
      <textarea required rows={3} value={draft} onChange={event => setDraft(event.target.value)} className="mt-1.5 block w-full rounded-xl border border-line bg-[#f9faf8] px-3.5 py-2.5 text-sm font-normal text-ink" />
    </label>
    <div className="grid gap-2.5 sm:grid-cols-2">
      <label className="block text-xs font-medium text-muted">
        Option A
        <input type="text" required value={optionA} onChange={event => setOptionA(event.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-[#f9faf8] px-3 text-sm text-ink" />
      </label>
      <label className="block text-xs font-medium text-muted">
        Option B
        <input type="text" required value={optionB} onChange={event => setOptionB(event.target.value)} className="mt-1 block min-h-11 w-full rounded-xl border border-line bg-[#f9faf8] px-3 text-sm text-ink" />
      </label>
    </div>
    <p className="rounded-xl bg-[#f3f6f2] p-3 text-xs leading-relaxed text-muted">Students get 20 seconds in Classroom &amp; Live Sidecar via SSE sync. No names or individual responses are shown.</p>
    <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
      <button type="button" className={soft} onClick={onCancel}>Cancel</button>
      <button type="submit" className={dark}><Radio size={16} /> Approve &amp; Broadcast</button>
    </div>
  </form>
}

function ReportPreview({ format, session, onClose, onConfirm }: {
  format: 'PDF' | 'CSV', session: SessionSummary, onClose: () => void, onConfirm: () => void
}) {
  return <div className="space-y-4">
    <div>
      <p className={`${mono} text-sage`}>{format} Report Preview</p>
      <p className="mt-1 text-base font-semibold text-ink">{session.title}</p>
      <p className="text-sm text-muted">{session.subtitle}</p>
    </div>
    <div className="grid grid-cols-3 gap-2.5 text-center">
      <div className="rounded-xl border border-line bg-[#f7f8f6] p-3">
        <p className="text-2xl font-semibold tracking-[-0.03em] tabular-nums text-ink">{session.participants}</p>
        <p className="text-xs font-medium text-muted">Participants</p>
      </div>
      <div className="rounded-xl bg-[#eaf2ed] p-3 text-sage">
        <p className="text-2xl font-semibold tracking-[-0.03em] tabular-nums">{session.onTrackPct}%</p>
        <p className="text-xs font-medium">On Track</p>
      </div>
      <div className="rounded-xl bg-[#fdf2e2] p-3 text-[#825100]">
        <p className="text-2xl font-semibold tracking-[-0.03em] tabular-nums">{session.polls}</p>
        <p className="text-xs font-medium">20s Polls</p>
      </div>
    </div>
    <div className="space-y-1.5 rounded-xl border border-line bg-[#f7f8f6] p-4 text-sm">
      <p className="font-semibold text-ink">Formatted Session Summary</p>
      <ul className="space-y-1 text-muted">
        {session.highlights.map(item => <li key={item}>• {item}</li>)}
      </ul>
    </div>
    <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
      <button type="button" className={soft} onClick={onClose}>Close</button>
      <button type="button" className={dark} onClick={onConfirm}><Download size={16} /> Confirm {format} Export</button>
    </div>
  </div>
}

const courseChoices = [
  { id: 'course-ai',  label: 'AI-101  Artificial Intelligence' },
  { id: 'course-ml',  label: 'ML-201  Machine Learning' },
  { id: 'course-dl',  label: 'DL-301  Deep Learning' },
  { id: 'course-cv',  label: 'CV-401  Computer Vision' },
  { id: 'course-nlp', label: 'NLP-501 Natural Language Processing' },
] as const

function SessionsDrawer({
  broadcast,
  activeSession,
  activeLecture,
  history,
  supportCount,
  onPreview,
  onCreateSession,
  onSelectLecture,
  onOpenAdmin,
}: {
  broadcast: number
  activeSession: SessionSummary
  activeLecture: LectureOut | null
  history: SessionSummary[]
  supportCount: number
  onPreview: (format: 'PDF' | 'CSV', session: SessionSummary) => void
  onCreateSession: (payload: { course_id: string; title: string; mode: ClassroomMode }) => Promise<LectureOut | null>
  onSelectLecture: (lectureId: string) => void
  onOpenAdmin?: () => void
}) {
  const [courseId, setCourseId] = useState<string>(courseChoices[0].id)
  const [title, setTitle] = useState('')
  const [mode, setMode] = useState<ClassroomMode>('Live Class')
  const [creating, setCreating] = useState(false)
  const [createdLecture, setCreatedLecture] = useState<LectureOut | null>(null)
  const [createError, setCreateError] = useState('')

  const displayLecture = createdLecture ?? activeLecture
  const displayJoinCode = displayLecture?.join_code ?? 'CS204A'

  async function handleStartSession(event: React.FormEvent) {
    event.preventDefault()
    if (!title.trim()) return
    setCreating(true)
    setCreateError('')
    try {
      const created = await onCreateSession({
        course_id: courseId,
        title: title.trim(),
        mode,
      })
      if (created) {
        setCreatedLecture(created)
        setTitle('')
      } else {
        setCreateError('Offline mode: created preview code is unavailable without backend.')
      }
    } catch {
      setCreateError('Sign in as Teacher or Admin to create a persistent class session.')
    } finally {
      setCreating(false)
    }
  }

  return <div className="space-y-5">
    <section className="space-y-3 rounded-xl border border-line bg-[#f7f8f6] p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className={`${mono} text-sage`}>Current Session</p>
          <h3 className="mt-1 text-base font-semibold text-ink">{activeSession.title}</h3>
          <p className="text-sm text-muted">{activeSession.participants} learners · {activeSession.onTrackPct}% on track · {supportCount} consented support entries</p>
        </div>
      </div>
      <p className="text-xs text-muted">{broadcast > 0 ? `20s check broadcast (${broadcast}× in this tab).` : 'No 20s check broadcast yet in this tab.'}</p>
      <div className="flex flex-wrap gap-2 pt-1">
        {(['PDF', 'CSV'] as const).map(format => <button key={format} type="button" className={soft} onClick={() => onPreview(format, activeSession)}><Download size={15} /> Preview {format}</button>)}
      </div>
    </section>

    <JoinQrCard joinCode={displayJoinCode} lectureTitle={displayLecture?.title ?? activeSession.title} compact />

    <form onSubmit={handleStartSession} className="space-y-3 rounded-xl border border-line p-4">
      <p className={`${mono} text-muted`}>Start New Session</p>
      <div className="grid grid-cols-3 gap-1.5">
        {sessionModes.map(item => <button key={item} type="button" aria-pressed={mode === item} onClick={() => setMode(item)} className={`${button} px-2 text-xs ${mode === item ? 'bg-ink text-white' : 'border border-line bg-[#f8f9f7] text-muted hover:bg-[#eef1ed]'}`}>{item}</button>)}
      </div>
      <label className="block text-xs font-medium text-muted">
        Course
        <select
          value={courseId}
          onChange={e => setCourseId(e.target.value)}
          className="mt-1 block min-h-10 w-full rounded-xl border border-line bg-[#f9faf8] px-3 text-sm text-ink"
        >
          {courseChoices.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </label>
      <label className="block text-xs font-medium text-muted">
        Session Topic
        <input
          type="text"
          required
          minLength={3}
          value={title}
          onChange={e => setTitle(e.target.value)}
          placeholder="e.g. Bayes Rule & Conditioning"
          className="mt-1 block min-h-10 w-full rounded-xl border border-line bg-[#f9faf8] px-3 text-sm text-ink"
        />
      </label>
      {createError && <p role="alert" className="text-xs font-medium text-clay">{createError}</p>}
      <button type="submit" disabled={creating} className={`${dark} w-full justify-center text-xs`}>
        <Plus size={15} /> {creating ? 'Creating…' : 'Create Session & Generate QR'}
      </button>
    </form>

    <section className="space-y-2.5">
      <p className={`${mono} text-muted`}>Class Sessions</p>
      <div className="divide-y divide-line rounded-xl border border-line">
        {history.map(item => <div key={item.id} className="flex items-center justify-between gap-3 p-3.5">
          <button type="button" onClick={() => onSelectLecture(item.id)} className="min-w-0 flex-1 text-left">
            <p className="truncate text-sm font-semibold text-ink hover:text-sage">{item.title}</p>
            <p className="text-xs tabular-nums text-muted">{item.subtitle}</p>
          </button>
          <div className="flex shrink-0 items-center gap-1.5">
            {(['PDF', 'CSV'] as const).map(format => <button key={format} type="button" className={`${soft} min-h-9 px-2.5 py-1 text-xs`} onClick={() => onPreview(format, item)}>{format}</button>)}
          </div>
        </div>)}
      </div>
    </section>

    {onOpenAdmin && (
      <div className="border-t border-line pt-4">
        <button type="button" className={`${soft} w-full justify-between`} onClick={onOpenAdmin}>
          <span>Open Admin &amp; Operations</span>
          <ArrowUpRight size={16} className="text-sage" />
        </button>
      </div>
    )}
  </div>
}

export default function TeacherStudio({ broadcast, send, openAdmin }: { broadcast: number, send: () => void, openAdmin?: () => void }) {
  const [selected, setSelected] = useState(2)
  const [consented, setConsented] = useState(false)
  const [dialog, setDialog] = useState<StudioDialog | null>(null)
  const [notice, setNotice] = useState('')
  const [dashboard, setDashboard] = useState<ClassDashboardResponse | null>(null)
  const [lectures, setLectures] = useState<LectureOut[]>([])
  const [selectedLectureId, setSelectedLectureId] = useState('lec-ai-01')

  const activeLecture = lectures.find(l => l.id === selectedLectureId) ?? lectures.find(l => l.active) ?? null
  const activeLectureId = activeLecture?.id ?? selectedLectureId

  const refreshDashboard = useCallback((lectureId: string) => {
    void fetchClassDashboard(lectureId).then(res => {
      if (res) setDashboard(res)
    }).catch(() => null)
  }, [])

  useEffect(() => {
    let ignore = false
    void fetchLectures().then(lectureRows => {
      if (!ignore && lectureRows?.length) setLectures(lectureRows)
    }).catch(() => null)
    return () => {
      ignore = true
    }
  }, [])

  useEffect(() => {
    let ignore = false
    void fetchClassDashboard(activeLectureId).then(dash => {
      if (!ignore && dash) setDashboard(dash)
    }).catch(() => null)
    const unsubscribe = subscribeToLectureStream(activeLectureId, {
      onWindowIngested: () => refreshDashboard(activeLectureId),
      onPollBroadcast: () => refreshDashboard(activeLectureId),
      onPollResponse: () => refreshDashboard(activeLectureId),
    })
    return () => {
      ignore = true
      unsubscribe()
    }
  }, [activeLectureId, refreshDashboard])

  async function handleCreateSession(payload: { course_id: string; title: string; mode: ClassroomMode }): Promise<LectureOut | null> {
    const created = await createLecture({
      course_id: payload.course_id,
      title: payload.title,
      mode: payload.mode,
    })
    if (created) {
      setLectures(prev => [created, ...prev])
      setSelectedLectureId(created.id)
      setNotice(`Session "${created.title}" created with Join Code ${created.join_code ?? ''}.`)
    }
    return created
  }

  const liveSupport = dashboard
    ? dashboard.support_list.map(item => ({
        code: item.code,
        chapter: item.chapter_index,
        window: item.window,
        issue: item.issue,
        plus: item.positive_factor,
        minus: item.friction_factor,
        a: item.positive_strength,
        b: item.friction_strength,
      }))
    : support
  const rows = liveSupport.filter(s => s.chapter === selected)

  const totalBreakdown = dashboard
    ? Object.values(dashboard.compass_breakdown).reduce((a, b) => a + b, 0)
    : compass.reduce((a, b) => a + b.count, 0)
  const onTrackCombined = dashboard
    ? (dashboard.compass_breakdown['On Track'] ?? 0) + (dashboard.compass_breakdown['Deep Focus'] ?? 0)
    : compass[0].count

  const liveCurrentSession: SessionSummary = dashboard
    ? {
        id: dashboard.lecture.id,
        title: dashboard.lecture.title,
        subtitle: `${dashboard.lecture.mode} · ${dashboard.lecture.instructor_name}`,
        participants: dashboard.total_participants,
        onTrackPct: totalBreakdown > 0 ? Math.round((onTrackCombined / totalBreakdown) * 100) : 0,
        polls: Math.max(broadcast, dashboard.polls_count ?? 0),
        highlights: dashboard.lost_moment_map
          .filter(c => c.visible && c.reported_lost !== null)
          .map(c => `Ch.${c.chapter_index + 1} · ${c.title}: ${c.reported_lost} reported lost`)
          .concat(`${dashboard.privacy_threshold}+ anonymity floor preserved; chapters below ${dashboard.privacy_threshold} reports stay hidden.`),
      }
    : currentSession

  const liveHistory: SessionSummary[] = lectures.length > 1
    ? lectures
        .filter(l => l.id !== liveCurrentSession.id)
        .map(l => ({
          id: l.id,
          title: l.title,
          subtitle: `${l.mode} · ${l.participant_count} enrolled · Code ${l.join_code ?? '—'}`,
          participants: l.participant_count,
          onTrackPct: 0,
          polls: 0,
          highlights: [
            `Click this session row to load live ${l.mode} metrics, or download aggregate ${l.join_code ?? l.id} reports.`,
            '5+ anonymity floor preserved; zero individual video or private notes included.',
          ],
        }))
    : pastSessions

  async function handleExportReport(format: 'PDF' | 'CSV', session: SessionSummary) {
    const lectureId = session.id === 'current' ? activeLectureId : session.id
    try {
      const blob = await downloadLectureReport(lectureId, format.toLowerCase() as 'csv' | 'pdf')
      if (blob) {
        download(blob, `engageai-${lectureId}-summary.${format.toLowerCase()}`)
        setNotice(`${format} class summary downloaded (${session.title}).`)
        return
      }
      exportClass(format)
      setNotice(`Offline sample ${format} summary downloaded (${session.title}).`)
    } catch {
      setNotice(`Unable to export ${format} report — ensure Teacher or Admin session is signed in.`)
    }
  }

  function goToAdmin() {
    setDialog(null)
    openAdmin?.()
  }

  const [insights, setInsights] = useState<TeacherInsightsResponse | null>(null)
  const [assistantQ, setAssistantQ] = useState('')
  const [assistantA, setAssistantA] = useState('')

  useEffect(() => {
    let ignore = false
    setAssistantA('')
    void fetchTeacherInsights(activeLectureId).then(res => {
      if (!ignore && res) setInsights(res)
    }).catch(() => null)
    return () => { ignore = true }
  }, [activeLectureId])

  return <>
    <PageHeading index="04 / Teacher Studio" title="Teach the next moment." subtitle="A whole-class view of where to slow down, without watching anyone." action={<div className="flex flex-wrap items-center gap-2">
      <button type="button" className={soft} onClick={() => setDialog({ kind: 'sessions' })}><QrCode size={16} /> Code: <span className="font-mono font-bold">{activeLecture?.join_code ?? 'CS204A'}</span></button>
      <button type="button" className={soft} onClick={() => setDialog({ kind: 'sessions' })}><FolderOpen size={16} /> Sessions &amp; Reports</button>
      <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-white px-3 py-2 text-sm text-muted"><Users size={17}/> {dashboard?.total_participants ?? 28} learners</span>
    </div>} />
    <section className="relative overflow-hidden rounded-[21px] border border-[#414a44] bg-ink p-4 text-white sm:p-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_right,#38483f,transparent_72%)]"/>
      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 border-l-2 border-[#dc977c] pl-3 sm:pl-4">
          <p className={`${mono} flex items-center gap-2 text-[#efb29c]`}><Flag size={15}/> Do Next</p>
          <h2 className="mt-1 text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">
            {dashboard?.do_next_recommendation ?? 'Loading live class pulse…'}
          </h2>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#d0dfd5]">
            <span>{onTrackCombined} learner(s) on track / focused</span>
            {dashboard?.recovered_pct !== null && dashboard?.recovered_pct !== undefined && (
              <span className="rounded-full border border-[#56695e] bg-[#25332d] px-2.5 py-0.5 font-mono text-[#bce5cc]">
                Help recovery efficacy: {dashboard.recovered_pct}%
              </span>
            )}
            {dashboard?.merged_struggle_clips && dashboard.merged_struggle_clips.length > 0 && (
              <span className="rounded-full border border-[#56695e] bg-[#24292b] px-2.5 py-0.5 font-mono text-[#efb29c]">
                Struggle clip: {dashboard.merged_struggle_clips[0].label}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${button} bg-[#eaf3ec] text-ink hover:bg-[#d0e7d7]`} onClick={() => setDialog({ kind: 'poll' })}><Radio size={16}/> Broadcast 20s Check</button>
          {(['PDF', 'CSV'] as const).map(format => <button type="button" key={format} aria-label={`Preview and export class summary as ${format}`} className={`${button} border border-[#88978f] text-white hover:bg-[#3e4c44]`} onClick={() => setDialog({ kind: 'preview', format, session: liveCurrentSession })}><Download size={16}/>{format}</button>)}
        </div>
      </div>
      {(notice || broadcast > 0) && <p role="status" className="relative mt-3 text-sm text-[#d0dfd5]">{notice || 'A live 20s check was pushed to enrolled classrooms.'}</p>}
    </section>
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,2.2fr)_minmax(250px,1fr)]"><Map selected={selected} select={setSelected} dashboard={dashboard} /><ClassReadout selected={selected} dashboard={dashboard} /></div>
    <section className={`${panel} mt-5 p-4 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className={`${mono} text-sage`}>03 / Shared by choice</p><h2 className="mt-1 text-2xl font-semibold tracking-[-0.04em]">Anonymous Support List</h2><p className="mt-1 text-sm text-muted">Only learners who opted in are shown. No names or camera data.</p></div><div className="flex items-center gap-2 text-sm font-semibold"><span>Show consented examples</span><Toggle checked={consented} change={setConsented} label="Show consented examples" /></div></div>
      {consented && rows.length ? <div className="mt-4 grid gap-2">{rows.map(row => <button type="button" key={row.code} onClick={() => setDialog({ kind: 'why', entry: row })} className="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-xl border border-line px-3 py-2 text-left text-sm hover:bg-[#f3f6f2] sm:grid-cols-[5rem_9rem_minmax(0,1fr)_auto]"><span className="font-mono font-semibold text-sage">{row.code}</span><span className="font-mono text-muted">{row.window}</span><span className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">{row.issue}</span><span className="col-start-3 row-start-1 inline-flex items-center gap-1 font-semibold text-sage sm:col-start-4">Why <ArrowUpRight size={15}/></span></button>)}</div> :
        <p className="mt-4 rounded-xl bg-[#f3f6f2] p-3 text-sm text-muted">{consented ? 'No consented examples for this chapter. Try Conditional or Tree diagrams.' : 'The list is closed by default. Turn on the sample view to see how consented support works.'}</p>}
    </section>
    <section className={`${panel} mb-5 p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-ink">AI Teacher Assistant &amp; Integrity Alerts</h2>
          <p className="text-sm text-muted">Monitor copy-paste, video skips, tab switches, academic risk, or ask the assistant.</p>
        </div>
        <button
          type="button"
          className={soft}
          onClick={() => {
            void fetchTeacherInsights(activeLectureId).then(res => { if (res) setInsights(res) }).catch(() => null)
          }}
        >
          Refresh Signals
        </button>
      </div>

      {insights && (
        <p className="mt-3 rounded-xl bg-[#f3f6f2] px-3 py-2 text-xs text-muted">
          {insights.privacy_notice}
        </p>
      )}

      {insights && insights.cohort_visible && insights.student_alerts.length > 0 && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {insights.student_alerts.map(a => (
            <div key={a.group_label} className="rounded-xl border border-line bg-[#f7f8f6] p-3 text-xs">
              <div className="flex items-center justify-between font-semibold text-ink">
                <span>{a.group_label} ({a.group_size})</span>
                <span className={a.risk_level === 'High' ? 'text-clay' : 'text-sage'}>Risk: {a.risk_score}% ({a.risk_level})</span>
              </div>
              <div className="mt-1 text-muted">
                Copy/Paste: {a.copy_paste} · Zoom: {a.zoom_shortcut} · Skips: {a.video_skip} · Tab: {a.tab_switch} · Gaze: {a.gaze_away}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <input
          type="text"
          value={assistantQ}
          onChange={e => setAssistantQ(e.target.value)}
          placeholder="Ask: Which students are least engaged? Who skipped? Most difficult topic?"
          className="min-h-10 flex-1 rounded-xl border border-line bg-white px-3 text-sm text-ink"
        />
        <button
          type="button"
          className={dark}
          onClick={() => {
            if (!assistantQ.trim()) return
            void queryTeacherAssistant(activeLectureId, assistantQ).then(res => {
              if (res) setAssistantA(res.answer)
            }).catch(() => {
              setAssistantA('Unable to query assistant right now — ensure a Teacher or Admin session is active.')
            })
          }}
        >
          Ask Assistant
        </button>
      </div>
      {assistantA && (
        <p className="mt-3 rounded-xl bg-[#eaf2ed] p-3 text-sm text-sage">{assistantA}</p>
      )}
    </section>
    <EngagementTable />
    <ZoomShortcutTable />
    <LectureQuizManager lectureId={activeLectureId} chapterTitles={activeLecture?.chapters} />
    {dialog?.kind === 'poll' && <Dialog title="Broadcast Poll / 20s Check" close={() => setDialog(null)}>
      <PollForm onCancel={() => setDialog(null)} onBroadcast={(question, options) => {
        send()
        setNotice(`20s check broadcast to Classroom: “${question}”`)
        setDialog(null)
        void broadcastPoll({ lecture_id: activeLectureId, question, options, duration_seconds: 20 }).catch(() => null)
      }} />
    </Dialog>}
    {dialog?.kind === 'preview' && <Dialog title={`${dialog.format} Report Preview`} close={() => setDialog(null)}>
      <ReportPreview format={dialog.format} session={dialog.session} onClose={() => setDialog(null)} onConfirm={() => {
        const targetFormat = dialog.format
        const targetSession = dialog.session
        setDialog(null)
        void handleExportReport(targetFormat, targetSession)
      }} />
    </Dialog>}
    {dialog?.kind === 'sessions' && <Dialog title="Sessions & Reports" side close={() => setDialog(null)}>
      <SessionsDrawer broadcast={broadcast} activeSession={liveCurrentSession} activeLecture={activeLecture} history={liveHistory} supportCount={liveSupport.length} onPreview={(format, session) => setDialog({ kind: 'preview', format, session })} onCreateSession={handleCreateSession} onSelectLecture={id => setSelectedLectureId(id)} onOpenAdmin={openAdmin ? goToAdmin : undefined} />
    </Dialog>}
    {dialog?.kind === 'why' && <Dialog title={`Why ${dialog.entry.code} hit a snag`} side close={() => setDialog(null)}>
      <p className={`${mono} text-sage`}>{dialog.entry.window} / consented support moment</p><p className="mt-4 text-muted">This learner chose to share where they got stuck. Their shared practice signals point to a specific step, not a lack of ability.</p>
      {[{ title: 'What clicked', label: dialog.entry.plus, value: dialog.entry.a, color: 'bg-sage', text: 'text-sage' }, { title: 'What got in the way', label: dialog.entry.minus, value: dialog.entry.b, color: 'bg-clay', text: 'text-clay' }].map(item => <div key={item.title} className="mt-5"><p className={`text-sm font-semibold ${item.text}`}>{item.title}</p><div className="my-1 flex justify-between gap-2 text-sm"><span>{item.label}</span><span className="shrink-0 font-mono">{item.value}%</span></div><div className="h-2 rounded-full bg-[#e6ebe6]"><div className={`h-2 rounded-full ${item.color}`} style={{ width: `${item.value}%` }}/></div></div>)}
      <p className="mt-4 text-sm text-muted">Bar lengths represent signal strength, not a grade.</p><p className="mt-5 flex items-start gap-2 rounded-xl bg-[#eaf2ed] p-3 text-sm text-sage"><ArrowRight className="mt-0.5 shrink-0" size={16}/> Rework one example together, then offer the same check to the whole class.</p>
    </Dialog>}
  </>
}

function LectureQuizManager({ lectureId, chapterTitles }: { lectureId: string; chapterTitles?: string[] }) {
  const effectiveChapters =
    chapterTitles && chapterTitles.length > 0 ? chapterTitles : chapters.map(c => c.title)
  const [quizzes, setQuizzes] = useState<LectureQuizItem[]>([])
  const [question, setQuestion] = useState('')
  const [optA, setOptA] = useState('')
  const [optB, setOptB] = useState('')
  const [optC, setOptC] = useState('')
  const [optD, setOptD] = useState('')
  const [correctId, setCorrectId] = useState<'a' | 'b' | 'c' | 'd'>('a')
  const [explanation, setExplanation] = useState('')
  const [chapterIndex, setChapterIndex] = useState(0)
  const [statusMsg, setStatusMsg] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let ignore = false
    void fetchLectureQuizzes(lectureId).then(items => {
      if (!ignore) setQuizzes(items)
    }).catch(() => null)
    return () => { ignore = true }
  }, [lectureId])

  async function handleAddQuiz(event: React.FormEvent) {
    event.preventDefault()
    setStatusMsg('')
    const options = [
      { id: 'a', text: optA.trim() },
      { id: 'b', text: optB.trim() },
      { id: 'c', text: optC.trim() },
      { id: 'd', text: optD.trim() },
    ].filter(o => o.text.length > 0)

    if (options.length < 2) {
      setStatusMsg('Enter at least 2 answer options.')
      return
    }
    if (!options.some(o => o.id === correctId)) {
      setStatusMsg('Choose a correct option that is not blank.')
      return
    }

    setSaving(true)
    try {
      const created = await createLectureQuiz(lectureId, {
        chapter_index: chapterIndex,
        question: question.trim(),
        options,
        correct_option_id: correctId,
        explanation: explanation.trim(),
      })
      if (created) {
        setQuizzes(prev => [...prev, created])
        setQuestion('')
        setOptA('')
        setOptB('')
        setOptC('')
        setOptD('')
        setExplanation('')
        setCorrectId('a')
        setStatusMsg('Quiz question saved for this lecture.')
      } else {
        setStatusMsg('Unable to save quiz question right now.')
      }
    } catch {
      setStatusMsg('Sign in as Teacher or Admin to add quizzes.')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(quizId: string) {
    try {
      const res = await deleteLectureQuiz(lectureId, quizId)
      if (res) {
        setQuizzes(prev => prev.filter(q => q.id !== quizId))
      }
    } catch {
      setStatusMsg('Unable to delete quiz question.')
    }
  }

  return (
    <details className={`${panel} group mb-5 px-4 sm:px-5`}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-xl text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span>Manage Lecture Quizzes ({quizzes.length})</span>
        <ChevronDown size={17} className="group-open:rotate-180" />
      </summary>
      <div className="space-y-4 border-t border-line py-4">
        {quizzes.length === 0 ? (
          <p className="text-sm text-muted">No checkpoint quizzes authored for this lecture yet.</p>
        ) : (
          <div className="space-y-2">
            {quizzes.map(q => (
              <div key={q.id} className="flex items-start justify-between gap-3 rounded-xl border border-line bg-[#f7f8f6] p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-ink">{q.question}</p>
                  <p className="mt-1 text-xs text-muted">
                    Ch. {(q.chapter_index ?? 0) + 1} · {q.options.length} options
                    {q.correct_option_id ? ` · Answer: ${q.correct_option_id.toUpperCase()}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Delete quiz question"
                  className={soft}
                  onClick={() => { void handleDelete(q.id) }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={e => { void handleAddQuiz(e) }} className="space-y-3 border-t border-line pt-4">
          <p className={`${mono} text-sage`}>Add checkpoint question</p>
          <input
            type="text"
            required
            minLength={5}
            value={question}
            onChange={e => setQuestion(e.target.value)}
            placeholder="Quiz question for this lecture"
            className="min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <input type="text" required value={optA} onChange={e => setOptA(e.target.value)} placeholder="Option A" className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm text-ink" />
            <input type="text" required value={optB} onChange={e => setOptB(e.target.value)} placeholder="Option B" className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm text-ink" />
            <input type="text" value={optC} onChange={e => setOptC(e.target.value)} placeholder="Option C (optional)" className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm text-ink" />
            <input type="text" value={optD} onChange={e => setOptD(e.target.value)} placeholder="Option D (optional)" className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm text-ink" />
          </div>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs font-medium text-ink">
              Correct option
              <select
                value={correctId}
                onChange={e => setCorrectId(e.target.value as 'a' | 'b' | 'c' | 'd')}
                className="mt-1 min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink"
              >
                <option value="a">A</option>
                <option value="b">B</option>
                <option value="c">C</option>
                <option value="d">D</option>
              </select>
            </label>
            <label className="text-xs font-medium text-ink">
              Chapter number
              <select
                value={chapterIndex}
                onChange={e => setChapterIndex(Number(e.target.value))}
                className="mt-1 min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink"
              >
                {effectiveChapters.map((title, idx) => (
                  <option key={`${idx}-${title}`} value={idx}>Ch. {idx + 1} · {title}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-ink">
              Explanation
              <input
                type="text"
                value={explanation}
                onChange={e => setExplanation(e.target.value)}
                placeholder="Shown after checking answer"
                className="mt-1 min-h-10 w-full rounded-xl border border-line bg-white px-3 text-sm text-ink"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className={dark}>
              <Plus size={15} /> {saving ? 'Saving…' : 'Add Quiz Question'}
            </button>
            {statusMsg && <span role="status" className="text-xs font-medium text-sage">{statusMsg}</span>}
          </div>
        </form>
      </div>
    </details>
  )
}
