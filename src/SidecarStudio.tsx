import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flag,
  HelpCircle,
  Lightbulb,
  MessageSquareText,
  Radio,
  RotateCcw,
  Users,
} from 'lucide-react'
import { helpCopy, type HelpLang } from './i18n/helpCopy'
import {
  evaluateTeachBack,
  fetchActivePoll,
  fetchLectureDetails,
  fetchPeerHints,
  getActiveStudentId,
  ingestWindow,
  respondToPoll,
  submitPeerHint,
  subscribeToLectureStream,
  type LectureOut,
  type PeerHintListResponse,
  type PollOut,
} from './services/api'
import { button, chapters as defaultChapters, clay, dark, mono, panel, soft } from './studio-ui'

const confidenceLevels = [
  { level: 1, label: '1 · Guessing' },
  { level: 2, label: '2 · Shaky' },
  { level: 3, label: '3 · Mostly sure' },
  { level: 4, label: '4 · Very sure' },
] as const

function scoreTeachBackText(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean)
  if (words.length >= 16) return 0.92
  if (words.length >= 8) return 0.8
  if (words.length >= 4) return 0.65
  return 0.45
}

export default function SidecarStudio() {
  const { lectureId = 'lec-cs204-12' } = useParams<{ lectureId: string }>()
  const navigate = useNavigate()

  const [lecture, setLecture] = useState<LectureOut | null>(null)
  const [chapterIndex, setChapterIndex] = useState(2)
  const [connected, setConnected] = useState(false)

  // Per-concept re-armable lost state (never permanently locked across the session)
  const [lostByChapter, setLostByChapter] = useState<Record<number, number>>({})
  const [lostAck, setLostAck] = useState('')

  // Live poll + confidence tap
  const [activePoll, setActivePoll] = useState<PollOut | null>(null)
  const [pollChoice, setPollChoice] = useState('')
  const [confidenceTap, setConfidenceTap] = useState<number>(3)
  const [pollFeedback, setPollFeedback] = useState('')

  // Adaptive help, multilingual UI & Peer Hints
  const [helpLang, setHelpLang] = useState<HelpLang>('en')
  const [selectedHelp, setSelectedHelp] = useState<string | null>(null)
  const [hintsUsed, setHintsUsed] = useState(0)
  const [helpRequests, setHelpRequests] = useState(0)
  const [peerHintsData, setPeerHintsData] = useState<PeerHintListResponse | null>(null)
  const [peerHintDraft, setPeerHintDraft] = useState('')
  const [peerHintStatus, setPeerHintStatus] = useState('')
  const [teachBack, setTeachBack] = useState('')
  const [teachBackStatus, setTeachBackStatus] = useState('')
  const t = helpCopy[helpLang]

  // Chromium Document Picture-in-Picture container
  const [pipContainer, setPipContainer] = useState<HTMLElement | null>(null)
  const [pipWindowRef, setPipWindowRef] = useState<Window | null>(null)
  const [pipMessage, setPipMessage] = useState('')

  const chapterTitles = lecture?.chapters?.length
    ? lecture.chapters
    : defaultChapters.map(c => c.title)
  const safeIndex = Math.min(Math.max(0, chapterIndex), Math.max(0, chapterTitles.length - 1))
  const currentConcept = chapterTitles[safeIndex] ?? 'Conditional probability'
  const lostCountHere = lostByChapter[safeIndex] ?? 0

  // Subscribe once per lectureId so concept navigation never drops the live SSE stream
  useEffect(() => {
    let ignore = false
    void fetchLectureDetails(lectureId).then(res => {
      if (!ignore && res) setLecture(res)
    }).catch(() => null)
    void fetchActivePoll(lectureId).then(poll => {
      if (!ignore && poll) setActivePoll(poll)
    }).catch(() => null)

    const unsubscribe = subscribeToLectureStream(lectureId, {
      onConnected: () => setConnected(true),
      onPoll: poll => {
        setActivePoll(poll)
        setPollChoice('')
        setPollFeedback('')
      },
    })
    return () => {
      ignore = true
      unsubscribe()
    }
  }, [lectureId])

  useEffect(() => {
    let ignore = false
    void fetchPeerHints(lectureId, safeIndex).then(res => {
      if (!ignore && res) setPeerHintsData(res)
    }).catch(() => null)
    return () => { ignore = true }
  }, [lectureId, safeIndex])

  useEffect(() => {
    return () => {
      if (pipWindowRef && !pipWindowRef.closed) {
        pipWindowRef.close()
      }
    }
  }, [pipWindowRef])

  const emitLostTap = useCallback(() => {
    const nextCount = (lostByChapter[safeIndex] ?? 0) + 1
    setLostByChapter(prev => ({ ...prev, [safeIndex]: nextCount }))
    setLostAck(`Marked on "${currentConcept}". You can tap again if you are still stuck, or choose quick help below.`)
    void ingestWindow({
      student_id: getActiveStudentId(),
      lecture_id: lectureId,
      chapter_index: safeIndex,
      concept_id: currentConcept,
      mode: 'Live Class',
      visual_score: null,
      playback_score: 0.45,
      interaction_score: 0.72,
      camera_active: false,
      occluded_flag: false,
      i_am_lost: true,
      confidence_tap: confidenceTap,
      help_requests: helpRequests + 1,
      hints_used: hintsUsed,
      consented_support: true,
      support_note: `Needs help on ${currentConcept} (tap #${nextCount})`,
    }).catch(() => null)
  }, [lostByChapter, safeIndex, currentConcept, lectureId, confidenceTap, helpRequests, hintsUsed])

  function handleClearLostHere() {
    setLostByChapter(prev => ({ ...prev, [safeIndex]: 0 }))
    setLostAck('')
    void ingestWindow({
      student_id: getActiveStudentId(),
      lecture_id: lectureId,
      chapter_index: safeIndex,
      concept_id: currentConcept,
      mode: 'Live Class',
      visual_score: null,
      playback_score: 0.84,
      interaction_score: 0.86,
      camera_active: false,
      occluded_flag: false,
      i_am_lost: false,
      confidence_tap: confidenceTap,
      recovered: true,
    }).catch(() => null)
  }

  function handlePollSubmit(choice: string) {
    setPollChoice(choice)
    setPollFeedback(`Saved "${choice}" (${confidenceLevels.find(c => c.level === confidenceTap)?.label ?? `Confidence ${confidenceTap}`}).`)
    if (activePoll) {
      void respondToPoll(activePoll.id, {
        student_id: getActiveStudentId(),
        choice,
        confidence: confidenceTap,
      }).catch(() => null)
    }
    void ingestWindow({
      student_id: getActiveStudentId(),
      lecture_id: lectureId,
      chapter_index: safeIndex,
      concept_id: currentConcept,
      mode: 'Live Class',
      visual_score: null,
      playback_score: 0.85,
      interaction_score: confidenceTap >= 3 ? 0.92 : 0.76,
      camera_active: false,
      occluded_flag: false,
      confidence_tap: confidenceTap,
      attempts: 1,
      hints_used: hintsUsed,
      help_requests: helpRequests,
    }).catch(() => null)
  }

  function handlePickHelp(title: string) {
    const nextHelp = helpRequests + 1
    const nextHints = title === 'Quick Hint' ? hintsUsed + 1 : hintsUsed
    setSelectedHelp(prev => (prev === title ? null : title))
    setHelpRequests(nextHelp)
    setHintsUsed(nextHints)
    void ingestWindow({
      student_id: getActiveStudentId(),
      lecture_id: lectureId,
      chapter_index: safeIndex,
      concept_id: currentConcept,
      mode: 'Live Class',
      visual_score: null,
      playback_score: 0.78,
      interaction_score: 0.82,
      camera_active: false,
      occluded_flag: false,
      confidence_tap: confidenceTap,
      help_requests: nextHelp,
      hints_used: nextHints,
    }).catch(() => null)
  }

  async function handleTeachBackSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!teachBack.trim()) return
    const evaluated = await evaluateTeachBack({
      lecture_id: lectureId,
      chapter_index: safeIndex,
      concept_id: currentConcept,
      explanation: teachBack.trim(),
    }).catch(() => null)

    if (evaluated) {
      setTeachBackStatus(
        `Depth: ${evaluated.depth_label} (${Math.round(evaluated.teach_back_score * 100)}%) — ${evaluated.feedback}`,
      )
      return
    }

    const tbScore = scoreTeachBackText(teachBack)
    setTeachBackStatus(`Saved to your private Companion (clarity ${Math.round(tbScore * 100)}%). Teachers never see your text.`)
    void ingestWindow({
      student_id: getActiveStudentId(),
      lecture_id: lectureId,
      chapter_index: safeIndex,
      concept_id: currentConcept,
      mode: 'Live Class',
      visual_score: null,
      playback_score: 0.86,
      interaction_score: 0.90,
      camera_active: false,
      occluded_flag: false,
      confidence_tap: confidenceTap,
      teach_back_score: tbScore,
      questions_asked: 1,
    }).catch(() => null)
  }

  async function handlePopOutFloatingSidecar() {
    setPipMessage('')
    if (window.documentPictureInPicture) {
      try {
        const pipWin = await window.documentPictureInPicture.requestWindow({
          width: 390,
          height: 640,
        })
        // Mirror active Tailwind/font stylesheets into the Document PiP window
        Array.from(document.querySelectorAll('link[rel="stylesheet"], style')).forEach(node => {
          pipWin.document.head.appendChild(node.cloneNode(true))
        })
        pipWin.document.body.className = 'bg-ivory text-ink antialiased p-3'
        const rootDiv = pipWin.document.createElement('div')
        pipWin.document.body.appendChild(rootDiv)
        pipWin.addEventListener('pagehide', () => {
          setPipContainer(null)
          setPipWindowRef(null)
        })
        setPipWindowRef(pipWin)
        setPipContainer(rootDiv)
        return
      } catch {
        setPipMessage('Floating PiP blocked or unavailable; opening compact popup window instead.')
      }
    }

    const popup = window.open(
      `${window.location.origin}/sidecar/${encodeURIComponent(lectureId)}`,
      'engageai-live-sidecar',
      'width=390,height=660,resizable=yes',
    )
    if (!popup) {
      setPipMessage('Popup blocked by browser. Keep this narrow split-screen tab beside Zoom, Meet, or Teams.')
    }
  }

  const question = activePoll?.question ?? (
    lectureId === 'lec-cs204-12'
      ? 'You know the marble is green. Which group goes in the denominator?'
      : `Quick check on "${currentConcept}": Which step comes first when isolating the active rule?`
  )
  const options = activePoll?.options?.length
    ? activePoll.options
    : lectureId === 'lec-cs204-12'
      ? ['Only the green marbles', 'All the marbles in the bag']
      : ['Restrict to the active condition/base case first', 'Apply the formula across all unfiltered inputs']

  const sidecarBody = (
    <div className="mx-auto w-full max-w-[420px] space-y-3.5">
      {/* Compact Header Card */}
      <section className="rounded-[20px] border border-[#353d3b] bg-ink p-4 text-white shadow-[0_14px_30px_-20px_#191c1e80]">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#25332d] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#bce5cc]">
            <Radio size={12} /> {connected ? 'Live Sync' : 'Sidecar Ready'}
          </span>
          <div className="flex items-center gap-1.5">
            {(['en', 'kn', 'hi'] as const).map(code => (
              <button
                key={code}
                type="button"
                aria-pressed={helpLang === code}
                onClick={() => setHelpLang(code)}
                className={`rounded-md px-2 py-0.5 font-mono text-[11px] uppercase ${
                  helpLang === code ? 'bg-[#bce5cc] font-bold text-ink' : 'bg-[#252b2b] text-[#c4d5ca] hover:bg-[#333c3a]'
                }`}
              >
                {code}
              </button>
            ))}
            <span className="font-mono text-xs text-[#c4d5ca]">
              {lecture?.join_code ?? 'CS204A'}
            </span>
          </div>
        </div>

        <h1 className="mt-2.5 text-lg font-semibold leading-snug tracking-[-0.03em]">
          {lecture?.title ?? 'Conditional Probability & Bayes Intuition'}
        </h1>

        <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#3e4844] bg-[#24292b] px-2.5 py-2">
          <button
            type="button"
            aria-label="Previous concept"
            disabled={safeIndex === 0}
            onClick={() => { setChapterIndex(i => Math.max(0, i - 1)); setLostAck('') }}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-[#e2ece5] hover:bg-[#333c3a] disabled:opacity-40"
          >
            <ChevronLeft size={17} />
          </button>
          <div className="min-w-0 text-center">
            <p className={`${mono} text-[10px] text-[#bac9c0]`}>
              Concept {safeIndex + 1} of {chapterTitles.length}
            </p>
            <p className="truncate text-sm font-semibold text-white">{currentConcept}</p>
          </div>
          <button
            type="button"
            aria-label="Next concept"
            disabled={safeIndex >= chapterTitles.length - 1}
            onClick={() => { setChapterIndex(i => Math.min(chapterTitles.length - 1, i + 1)); setLostAck('') }}
            className="grid size-9 shrink-0 place-items-center rounded-lg text-[#e2ece5] hover:bg-[#333c3a] disabled:opacity-40"
          >
            <ChevronRight size={17} />
          </button>
        </div>

        {/* Re-armable I'm Lost Button */}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={emitLostTap}
            className={`${clay} min-h-11 flex-1 rounded-full`}
          >
            <HelpCircle size={16} />
            {lostCountHere > 0 ? `${t.stillStuck} (${lostCountHere})` : t.imLost}
          </button>
          {lostCountHere > 0 && (
            <button
              type="button"
              onClick={handleClearLostHere}
              className={`${button} min-h-11 rounded-full border border-[#5b6961] bg-[#24292b] px-3 text-xs text-[#d0dfd5] hover:bg-[#333c3a]`}
            >
              <Check size={14} /> {t.gotItNow}
            </button>
          )}
        </div>

        {lostAck && (
          <p role="status" className="mt-2.5 rounded-xl bg-[#2c3331] px-3 py-2 text-xs leading-relaxed text-[#f2cfc2]">
            {lostAck}
          </p>
        )}
      </section>

      {/* Live 20s Micro-Check + Confidence 1-4 */}
      <section className={`${panel} space-y-3 p-4`}>
        <div className="flex items-center justify-between gap-2">
          <p className={`${mono} text-[#825100]`}>Live 20s Micro-Check</p>
          <span className="font-mono text-[11px] text-muted">
            {activePoll ? 'Teacher Push' : 'Concept Check'}
          </span>
        </div>

        <p className="text-sm font-semibold leading-snug text-ink">{question}</p>

        <div>
          <p className="mb-1.5 text-xs font-medium text-muted">How sure are you? (1–4)</p>
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            {confidenceLevels.map(item => (
              <button
                key={item.level}
                type="button"
                aria-pressed={confidenceTap === item.level}
                onClick={() => setConfidenceTap(item.level)}
                className={`min-h-9 rounded-lg border px-2 py-1 text-xs font-medium transition-colors ${
                  confidenceTap === item.level
                    ? 'border-sage bg-[#eaf2ed] font-semibold text-sage'
                    : 'border-line bg-[#f8f9f7] text-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-1.5">
          {options.map(opt => (
            <button
              key={opt}
              type="button"
              aria-pressed={pollChoice === opt}
              onClick={() => handlePollSubmit(opt)}
              className={`${button} w-full justify-between border text-left text-xs ${
                pollChoice === opt
                  ? 'border-ink bg-ink text-white'
                  : 'border-line bg-white text-ink hover:bg-[#f2f5f1]'
              }`}
            >
              <span>{opt}</span>
              {pollChoice === opt && <Check size={15} />}
            </button>
          ))}
        </div>

        {pollFeedback && (
          <p role="status" className="rounded-xl bg-[#eaf2ed] px-3 py-2 text-xs font-medium text-sage">
            {pollFeedback}
          </p>
        )}
      </section>

      {/* 1-Tap Adaptive Help + k>=5 Peer Hints */}
      <section className={`${panel} space-y-2.5 p-4`}>
        <p className={`${mono} text-sage`}>Need Help Right Now?</p>
        <div className="grid grid-cols-3 gap-1.5">
          {([
            { id: '60s Recap', label: t.options['60s Recap'] },
            { id: 'Worked Example', label: t.options['Worked Example'] },
            { id: 'Quick Hint', label: t.options['Quick Hint'] },
          ] as const).map(card => (
            <button
              key={card.id}
              type="button"
              aria-pressed={selectedHelp === card.id}
              onClick={() => handlePickHelp(card.id)}
              className={`${button} min-h-10 border px-2 text-xs ${
                selectedHelp === card.id
                  ? 'border-sage bg-[#eaf2ed] text-sage'
                  : 'border-line bg-[#f8f9f7] text-ink hover:bg-[#eef1ed]'
              }`}
            >
              {card.id === 'Quick Hint' ? <Lightbulb size={13} /> : <BookOpen size={13} />}
              {card.label}
            </button>
          ))}
        </div>
        {selectedHelp && (
          <p role="status" className="rounded-xl bg-[#f3f6f2] p-3 text-xs leading-relaxed text-ink">
            {selectedHelp === '60s Recap'
              ? `${currentConcept}: ${t.recapSuffix}`
              : selectedHelp === 'Worked Example'
                ? t.workedExample
                : t.quickHint}
          </p>
        )}

        <div className="space-y-2 border-t border-line pt-2.5">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-sage">
            <Users size={13} /> {t.peerHintsTitle}
          </p>
          {peerHintsData?.unlocked ? (
            <>
              {peerHintsData.hints.length > 0 ? (
                <ul className="space-y-1.5">
                  {peerHintsData.hints.slice(0, 3).map(h => (
                    <li key={h.id} className="rounded-xl bg-[#eaf2ed] px-3 py-2 text-xs text-ink">
                      “{h.hint_text}”
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-muted">{t.peerHintsEmpty}</p>
              )}
              {confidenceTap >= 3 && (
                <form
                  onSubmit={async event => {
                    event.preventDefault()
                    if (!peerHintDraft.trim()) return
                    try {
                      const created = await submitPeerHint(lectureId, {
                        chapter_index: safeIndex,
                        concept_id: currentConcept,
                        hint_text: peerHintDraft.trim(),
                      })
                      if (created) {
                        setPeerHintsData(prev =>
                          prev ? { ...prev, hints: [created, ...prev.hints] } : prev,
                        )
                        setPeerHintDraft('')
                        setPeerHintStatus('Anonymous tip shared.')
                      }
                    } catch {
                      setPeerHintStatus('Complete a check with confidence >= 3 to post.')
                    }
                  }}
                  className="flex gap-1.5 pt-1"
                >
                  <input
                    type="text"
                    maxLength={180}
                    value={peerHintDraft}
                    onChange={e => setPeerHintDraft(e.target.value)}
                    placeholder={t.peerHintPlaceholder}
                    className="min-h-9 flex-1 rounded-lg border border-line bg-[#f9faf8] px-2.5 text-xs text-ink"
                  />
                  <button type="submit" disabled={!peerHintDraft.trim()} className={`${soft} min-h-9 px-2.5 text-xs disabled:opacity-50`}>
                    {t.peerHintSubmit}
                  </button>
                </form>
              )}
              {peerHintStatus && <p role="status" className="text-[11px] text-sage">{peerHintStatus}</p>}
            </>
          ) : (
            <p className="text-xs text-muted">{t.peerHintsLocked}</p>
          )}
        </div>
      </section>

      {/* 2-Line Private Teach-Back */}
      <form onSubmit={handleTeachBackSubmit} className={`${panel} space-y-2.5 p-4`}>
        <label className="block text-xs font-semibold text-ink">
          <span className="flex items-center gap-1.5 text-sage">
            <MessageSquareText size={14} /> Quick Teach-Back (2 lines, private to you)
          </span>
          <textarea
            rows={2}
            value={teachBack}
            onChange={event => setTeachBack(event.target.value)}
            placeholder={`Explain "${currentConcept}" in your own words…`}
            className="mt-1.5 block w-full rounded-xl border border-line bg-[#f9faf8] px-3 py-2 text-xs text-ink placeholder:text-muted"
          />
        </label>
        <div className="flex items-center justify-between gap-2">
          <button type="submit" disabled={!teachBack.trim()} className={`${dark} min-h-9 px-3.5 text-xs disabled:opacity-50`}>
            Save Teach-Back
          </button>
          {teachBack && (
            <button
              type="button"
              onClick={() => { setTeachBack(''); setTeachBackStatus('') }}
              className={`${soft} min-h-9 px-2.5 text-xs`}
            >
              <RotateCcw size={13} /> Clear
            </button>
          )}
        </div>
        {teachBackStatus && (
          <p role="status" className="text-xs font-medium text-sage">{teachBackStatus}</p>
        )}
      </form>
    </div>
  )

  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate(`/classroom/${encodeURIComponent(lectureId)}`)}
          className={`${soft} min-h-10 px-3 text-xs`}
        >
          <ArrowLeft size={14} /> Full Classroom
        </button>

        {!pipContainer && (
          <button
            type="button"
            onClick={() => void handlePopOutFloatingSidecar()}
            className={`${dark} min-h-10 px-3.5 text-xs`}
          >
            <ExternalLink size={14} /> Pop Out Floating Sidecar
          </button>
        )}
      </div>

      {pipMessage && (
        <p role="status" className="rounded-xl border border-line bg-white px-3.5 py-2.5 text-xs text-muted">
          {pipMessage}
        </p>
      )}

      {pipContainer ? (
        <section className={`${panel} space-y-3 p-6 text-center`}>
          <Flag size={22} className="mx-auto text-sage" />
          <h2 className="text-lg font-semibold text-ink">Floating Sidecar is open</h2>
          <p className="text-sm text-muted">
            Your Sidecar is floating in its own compact window above Zoom, Google Meet, or Microsoft Teams.
          </p>
          <button
            type="button"
            onClick={() => {
              pipWindowRef?.close()
              setPipContainer(null)
              setPipWindowRef(null)
            }}
            className={soft}
          >
            Return Sidecar to this tab
          </button>
        </section>
      ) : (
        sidecarBody
      )}

      {pipContainer && createPortal(sidecarBody, pipContainer)}
    </div>
  )
}
