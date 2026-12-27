import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowRight, ArrowUpRight, BookOpen, Captions, Check, ChevronDown, CircleHelp,
  Clock3, Flag, HelpCircle, Lightbulb, MonitorPlay, Pause, Play,
  RotateCcw, ShieldCheck, User, Video, VideoOff, WifiOff,
} from 'lucide-react'
import { CodingSandbox } from './components/CodingSandbox'
import { useOnDeviceVision } from './hooks/useOnDeviceVision'
import { useTelemetryBuffer } from './hooks/useTelemetryBuffer'
import { helpCopy, type HelpLang } from './i18n/helpCopy'
import {
  button, chapterAt, chapters, clay, clock, dark, Dialog, duration,
  mono, PageHeading, panel, soft, spring, Toggle, type Preferences,
} from './studio-ui'
import {
  evaluateTeachBack,
  fetchActivePoll, fetchLectureDetails, fetchLectureQuizzes, fetchPeerHints, getActiveStudentId, logStudentActivity, respondToPoll,
  submitLectureQuiz, submitPeerHint, subscribeToLectureStream, type LectureOut, type LectureQuizItem,
  type PeerHintListResponse, type PollOut, type QuizSubmitResponse,
} from './services/api'

const classModes = ['Recorded', 'Live Class', 'Coding Lab'] as const
type ClassMode = typeof classModes[number]
const helpOptions = ['60s Recap', 'Worked Example', 'Quick Hint', '2m Break'] as const
type Help = typeof helpOptions[number]
type Language = 'off' | 'en' | 'kn' | 'hi'
const callPlatforms = ['Google Meet', 'Zoom', 'Microsoft Teams'] as const

// AI/ML/DL/CV/NLP Video Library (YouTube embeds + durations)
const VIDEO_LIBRARY: Record<string, { title: string; youtubeId: string; durationSec: number; topic: string }> = {
  'lec-ai-01':  { title: 'Introduction to Artificial Intelligence', youtubeId: 'kWmX3pd1f10', durationSec: 480, topic: 'AI' },
  'lec-ml-01':  { title: 'Supervised & Unsupervised Learning',      youtubeId: 'ukzFI9rgwfU', durationSec: 480, topic: 'ML' },
  'lec-dl-01':  { title: 'Neural Networks & Backpropagation',       youtubeId: 'aircAruvnKk', durationSec: 480, topic: 'DL' },
  'lec-cv-01':  { title: 'Image Processing & Object Detection',     youtubeId: 'OcycT1Jwsns', durationSec: 480, topic: 'CV' },
  'lec-nlp-01': { title: 'Text Processing & Transformers',          youtubeId: 'CMrHM8a3hqw', durationSec: 480, topic: 'NLP' },
}

// Minimum watch seconds before quizzes unlock (teacher-configurable, default 20s)
const DEFAULT_MIN_WATCH_SECONDS = 20

export type LessonAnswers = { choice: number | null, confidence: number | null, teach: string, checked: boolean }
export const noAnswers: LessonAnswers = { choice: null, confidence: null, teach: '', checked: false }
const choices = ['All the marbles in the bag', 'Only the green marbles', 'Only the striped marbles']
const livePollOptions = ['Only the green marbles', 'All the marbles in the bag'] as const
const worked = 'Suppose there are 5 green marbles, and 2 are striped. If you already know the marble is green, the chance it’s striped is 2 out of 5.'
const hint = 'Ask yourself: which marbles are still possible after the new clue? Count those before doing any division.'

function LessonArt({ chapter, time }: { chapter: number, time: number }) {
  const filtered = chapter >= 2
  const dots = [[419, 90], [516, 74], [594, 137], [478, 171], [398, 218], [550, 231], [659, 226], [470, 277]]
  return <svg className="absolute inset-0 h-full w-full" viewBox="0 0 720 405" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <pattern id="lecture-grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="#adbfb4" strokeOpacity=".14" /></pattern>
      <radialGradient id="lecture-field"><stop stopColor="#374540"/><stop offset="1" stopColor="#191c1e"/></radialGradient>
      <radialGradient id="sage-marble" cx=".35" cy=".28" r=".78"><stop stopColor="#e5f1df"/><stop offset=".24" stopColor="#b0c9af"/><stop offset=".72" stopColor="#638d77"/><stop offset="1" stopColor="#35564a"/></radialGradient>
      <radialGradient id="clay-marble" cx=".35" cy=".28" r=".78"><stop stopColor="#f9d8bb"/><stop offset=".34" stopColor="#d49c7a"/><stop offset="1" stopColor="#8d4d39"/></radialGradient>
    </defs>
    <rect width="720" height="405" fill="url(#lecture-field)" /><rect width="720" height="405" fill="url(#lecture-grid)" />
    <g stroke="#a0b6a8" fill="none" strokeOpacity=".45"><circle cx="528" cy="175" r="121" strokeDasharray="2 6"/><circle cx="528" cy="175" r="155"/><circle cx="528" cy="175" r="177" strokeDasharray="1 7"/><path d="M349 175h355M528 13v337" strokeOpacity=".32"/><path d="m347 174 0 11m-5-5h10m344 0v-11m-5 5h10"/></g>
    {dots.map(([x, y], i) => {
      const green = ![2, 4, 6].includes(i), radius = [29, 31, 27, 35, 21, 31, 23, 26][i]
      return <motion.g key={i} initial={false} animate={{ opacity: filtered && !green ? .23 : 1, scale: i === Math.floor((time % 24) / 3) ? 1.045 : 1 }} style={{ transformOrigin: `${x}px ${y}px` }} transition={spring}>
        <ellipse cx={x + 6} cy={y + radius * .74} rx={radius * .8} ry={radius * .45} fill="#111a17" opacity=".52" />
        <circle cx={x} cy={y} r={radius} fill={green ? 'url(#sage-marble)' : 'url(#clay-marble)'} />
        {(i === 1 || i === 5) && <path d={`M${x - radius + 3} ${y + 7} Q${x} ${y + 19} ${x + radius - 4} ${y - 13}`} fill="none" stroke="#315547" strokeOpacity=".72" strokeWidth="4" />}
      </motion.g>
    })}
  </svg>
}

function Camera({
  on,
  change,
  onVisionUpdate,
  onGazeAway,
}: {
  on: boolean
  change: (next: boolean) => void
  onVisionUpdate?: (visualScore: number | null, occluded: boolean) => void
  onGazeAway?: () => void
}) {
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [camError, setCamError] = useState('')
  const lastGazeAwayRef = useRef(0)

  const vision = useOnDeviceVision({
    enabled: on && stream !== null,
    stream,
    videoElement: videoEl,
  })

  useEffect(() => {
    onVisionUpdate?.(vision.visualScore, vision.occludedFlag)
  }, [vision.visualScore, vision.occludedFlag, onVisionUpdate])

  useEffect(() => {
    if (!on || !onGazeAway || vision.status !== 'active' || vision.occludedFlag || vision.gazeProxy !== 'Away') {
      return
    }
    const nowMs = Date.now()
    if (nowMs - lastGazeAwayRef.current < 15_000) return
    lastGazeAwayRef.current = nowMs
    onGazeAway()
  }, [on, onGazeAway, vision.status, vision.occludedFlag, vision.gazeProxy])

  useEffect(() => {
    if (videoEl) {
      videoEl.srcObject = stream
      if (stream) void videoEl.play().catch(() => null)
    }
  }, [videoEl, stream])

  useEffect(() => {
    if (!on) {
      setStream(prev => {
        prev?.getTracks().forEach(t => t.stop())
        return null
      })
      setCamError('')
      return
    }
    let stopped = false
    const hide = () => {
      if (document.hidden) change(false)
    }
    document.addEventListener('visibilitychange', hide)

    async function start() {
      setCamError('')
      if (!navigator.mediaDevices?.getUserMedia) {
        setCamError('Camera preview unavailable in this browser.')
        return
      }
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } },
          audio: false,
        })
        if (stopped) {
          media.getTracks().forEach(t => t.stop())
          return
        }
        setStream(media)
      } catch {
        if (!stopped) setCamError('Camera permission denied or unavailable.')
      }
    }

    void start()
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', hide)
      setStream(prev => {
        prev?.getTracks().forEach(t => t.stop())
        return null
      })
    }
  }, [on, change])

  const visible = on && stream !== null && !vision.occludedFlag
  const status = camError
    ? camError
    : vision.notice
      ? vision.notice
      : vision.status === 'active'
        ? vision.occludedFlag
          ? 'Paused · face covered'
          : `On-device · ${vision.gazeProxy}`
        : on
          ? 'Starting on-device WASM…'
          : 'Camera off'

  return on ? <div className="absolute top-2 right-2 z-10 w-[min(42%,10rem)] rounded-xl border border-[#758779] bg-ink p-1.5 shadow-xl sm:top-4 sm:right-4">
    <div className={`relative aspect-[4/3] overflow-hidden rounded-md bg-[#29342e] ${visible ? 'block' : 'hidden sm:block'}`}>
      <video ref={setVideoEl} muted playsInline className={`h-full w-full -scale-x-100 object-cover ${visible ? 'opacity-100' : 'opacity-0'}`} />
      {!visible && <VideoOff size={22} className="absolute top-1/2 left-1/2 -translate-1/2 text-[#c4d4ca]" />}
    </div>
    <p role="status" className="p-1 text-xs leading-snug text-[#e3eee6]">{status}</p>
  </div> : null
}

function CheckRail({
  answers,
  setAnswers,
  broadcast,
  revision,
  activePoll,
  onRespondPoll,
  lectureId,
  chapterIndex,
  conceptId,
  onRecordAttempt,
  onRecordQuestion,
}: {
  answers: LessonAnswers
  setAnswers: (v: LessonAnswers) => void
  broadcast: number
  revision: number
  activePoll: PollOut | null
  onRespondPoll: (choice: string, confidence: number) => void
  lectureId: string
  chapterIndex: number
  conceptId: string
  onRecordAttempt: (confidence: number | null, latencyMs: number) => void
  onRecordQuestion: () => void
}) {
  const [tab, setTab] = useState(0)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const checkShownAtRef = useRef<number>(Date.now())
  const [follow, setFollow] = useState('')
  const [teachMeta, setTeachMeta] = useState<{ depthLabel: string; score: number } | null>(null)
  const [ask, setAsk] = useState('')
  const [qa, setQa] = useState<{ q: string, a: string } | null>(null)
  const [seen, setSeen] = useState(0)
  useEffect(() => {
    if (revision) setTab(0)
    checkShownAtRef.current = Date.now()
  }, [revision, activePoll?.id])
  function answer(question: string) {
    const q = question.trim()
    if (!q) return
    onRecordQuestion()
    setQa({ q, a: /tree|branch/i.test(q) ? chapters[3].en : /independ|replace|back/i.test(q) ? chapters[1].en : /why|green|strip|conditional|example|chance|probab|marble|count/i.test(q) ? worked : 'The lesson notes don’t answer that directly. Try asking about independent events, counting green marbles, or tree diagrams.' })
    setAsk('')
  }
  async function handleTeachBackSubmit(event: React.FormEvent) {
    event.preventDefault()
    const text = answers.teach.trim()
    if (!text) return
    const res = await evaluateTeachBack({
      lecture_id: lectureId,
      chapter_index: chapterIndex,
      concept_id: conceptId,
      explanation: text,
    }).catch(() => null)
    if (res) {
      setTeachMeta({ depthLabel: res.depth_label, score: res.teach_back_score })
      setFollow(res.feedback)
    } else {
      setTeachMeta(null)
      setFollow(/green|group|possible|outcome/i.test(text) ? 'You’ve named the smaller group. How would you explain why the other marbles no longer count?' : 'Try starting with the clue. Which outcomes does it leave in the bag?')
    }
  }
  return <aside className={`${panel} min-w-0 self-start p-4 sm:p-5`} id="classroom-check">
    <div role="tablist" aria-label="Learning tools" className="grid grid-cols-[1.13fr_1fr] gap-0.5 rounded-full bg-[#edf1ed] p-1">
      {['20s Micro-Check', 'Ask Anything'].map((label, i) => <button key={label} ref={node => { tabRefs.current[i] = node }} type="button" role="tab" id={`class-tab-${i}`} aria-selected={tab === i} aria-controls={`class-pane-${i}`} tabIndex={tab === i ? 0 : -1} onKeyDown={event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - i
        setTab(next); tabRefs.current[next]?.focus()
      }} onClick={() => setTab(i)} className="relative isolate min-h-11 rounded-full px-2 text-sm font-semibold text-ink">{tab === i && <motion.span layoutId="classroom-tab" transition={spring} className="absolute inset-0 -z-10 rounded-full border border-line bg-white shadow-sm" />}{label}</button>)}
    </div>
    {tab === 0 ? <section role="tabpanel" id="class-pane-0" aria-labelledby="class-tab-0">
      {broadcast > seen && <div className="mt-4 rounded-xl bg-[#eaf2ed] p-3 text-sm text-sage"><p className="font-semibold">Class check from Teacher Studio</p><p>{activePoll ? activePoll.question : 'This sample check is ready below.'}</p><button type="button" className="min-h-11 underline underline-offset-2" onClick={() => setSeen(broadcast)}>Got it</button></div>}
      <div className="mt-5 flex items-center gap-2 text-sage"><Clock3 size={16}/><span className={mono}>{activePoll ? 'Live class check' : 'A quick pause'}</span></div>
      <h2 className="mt-2 text-lg font-semibold leading-snug tracking-[-0.025em]">{activePoll ? activePoll.question : 'You know the marble is green. Which group do you count?'}</h2>
      <fieldset className="mt-3 grid gap-1.5"><legend className="sr-only">Choose an answer</legend>{(activePoll?.options?.length ? activePoll.options : choices).map((choice, i) => <label key={choice} className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm ${answers.choice === i ? 'border-sage bg-[#edf4ef] text-sage' : 'border-line hover:bg-[#f4f6f3]'}`}><input name="marble-choice" type="radio" checked={answers.choice === i} className="size-4 accent-sage" onChange={() => setAnswers({ ...answers, choice: i, checked: false })}/>{choice}</label>)}</fieldset>
      <fieldset className="mt-4"><legend className="text-sm font-semibold">How sure are you?</legend><div className="mt-2 grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map(n => <button key={n} type="button" className={`${button} px-1 font-mono ${answers.confidence !== null && n <= answers.confidence ? 'bg-sage text-white' : 'bg-[#edf1ed] text-sage hover:bg-[#e0eae1]'}`} aria-label={`Confidence ${n} of 4`} aria-pressed={answers.confidence === n} onClick={() => setAnswers({ ...answers, confidence: n })}>{n}</button>)}
      </div><div className="mt-1.5 flex justify-between text-sm text-muted"><span>Guessing</span><span>Very sure</span></div></fieldset>
      <button type="button" disabled={answers.choice === null} onClick={() => { setAnswers({ ...answers, checked: true }); if (answers.choice !== null) { const activeOptions = activePoll?.options?.length ? activePoll.options : choices; onRecordAttempt(answers.confidence, Date.now() - checkShownAtRef.current); onRespondPoll(activeOptions[answers.choice] ?? activeOptions[0], answers.confidence ?? 3) } }} className={`${dark} mt-3 w-full disabled:opacity-50`}>Check my answer <ArrowRight size={16}/></button>
      {answers.checked && <p role="status" className="mt-3 text-sm text-sage">{activePoll ? 'Response saved privately and synced to class aggregate counts.' : answers.choice === 1 ? 'That’s it. The clue narrows the group to green marbles.' : 'Try counting only the green marbles. The clue rules out the other colors.'}</p>}
      <form onSubmit={event => { void handleTeachBackSubmit(event) }} className="mt-5 border-t border-line pt-4">
        <label htmlFor="teach-back" className="text-sm font-semibold">Teach it back</label>
        <textarea id="teach-back" rows={2} maxLength={400} value={answers.teach} onChange={event => { setAnswers({ ...answers, teach: event.target.value }); setFollow(''); setTeachMeta(null) }} placeholder="In your own words, what changed?" className="mt-2 block w-full resize-y rounded-xl border border-line p-3 text-sm placeholder:text-muted" />
        <button type="submit" disabled={!answers.teach.trim()} className={`${soft} mt-2 w-full disabled:opacity-50`}>Evaluate explanation</button>
        {follow && (
          <div role="status" className="mt-3 rounded-xl bg-[#eaf2ed] p-3 text-sm text-sage">
            {teachMeta && (
              <p className="mb-1 font-mono text-xs font-semibold uppercase">
                Depth: {teachMeta.depthLabel} · {Math.round(teachMeta.score * 100)}%
              </p>
            )}
            <p>{follow}</p>
          </div>
        )}
      </form>
    </section> : <section role="tabpanel" id="class-pane-1" aria-labelledby="class-tab-1" className="pt-5">
      <div className="flex items-center gap-2 text-sage"><CircleHelp size={17}/><span className={mono}>Private lesson notes</span></div>
      <h2 className="mt-2 text-xl font-semibold tracking-[-0.035em]">No question is too small.</h2>
      <p className="mt-2 text-sm leading-relaxed text-muted">Try a question about this lesson. Answers come from the sample notes, not a live AI service.</p>
      <div className="mt-4 flex flex-wrap gap-1.5">{['Why only green?', 'How do tree diagrams work?'].map(q => <button key={q} type="button" onClick={() => answer(q)} className={soft}>{q}</button>)}</div>
      {qa && <div aria-live="polite" className="mt-4 break-words rounded-xl bg-[#eaf2ed] p-3 text-sm"><p className="font-semibold">{qa.q}</p><p className="mt-1 leading-relaxed text-sage">{qa.a}</p></div>}
      <form className="mt-4" onSubmit={event => { event.preventDefault(); answer(ask) }}>
        <label htmlFor="ask-lesson" className="text-sm font-semibold">Your question</label><textarea id="ask-lesson" value={ask} maxLength={300} rows={2} onChange={event => setAsk(event.target.value)} className="mt-2 block w-full resize-y rounded-xl border border-line p-3 text-sm" />
        <button type="submit" disabled={!ask.trim()} className={`${dark} mt-2 w-full disabled:opacity-50`}>Ask about the lesson <ArrowRight size={16}/></button>
      </form>
    </section>}
  </aside>
}

function SmartHelpNudge({
  expanded,
  onToggle,
  reason,
  snoozed,
  now,
  onSnooze,
  help,
  chooseHelp,
  chapterText,
  left,
  onResumeBreak,
  recoveryChoice,
  onAnswerRecovery,
  helpLang,
  peerHints,
  onSubmitPeerHint,
  centered = true,
}: {
  expanded: boolean
  onToggle: () => void
  reason: string
  snoozed: number
  now: number
  onSnooze: () => void
  help: Help | null
  chooseHelp: (kind: Help) => void
  chapterText: string
  left: number
  onResumeBreak: () => void
  recoveryChoice: number | null
  onAnswerRecovery: (choiceIndex: number, ok: boolean) => void
  helpLang: HelpLang
  peerHints: PeerHintListResponse | null
  onSubmitPeerHint: (text: string) => Promise<boolean>
  centered?: boolean
}) {
  const isSnoozed = now < snoozed
  const t = helpCopy[helpLang]
  const [tipInput, setTipInput] = useState('')
  const [tipMsg, setTipMsg] = useState('')

  return (
    <motion.section
      layout
      transition={spring}
      className={`relative overflow-hidden rounded-[24px] border border-[#404b44] bg-ink text-white ${centered ? 'mx-auto' : ''} ${expanded ? 'w-full p-4 sm:p-5' : 'w-fit max-w-full'}`}
      aria-label="Ambient lesson help"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="help-body"
        onClick={onToggle}
        className={`flex min-h-11 w-full flex-wrap items-center gap-2 rounded-full px-4 py-2 text-left text-sm font-semibold ${expanded ? 'px-1' : 'hover:bg-[#303b35]'}`}
      >
        <Lightbulb size={18} className="text-[#bce5cc]" />
        {expanded ? reason : isSnoozed ? t.helpSnoozed : t.helpIdle}
        <ChevronDown size={16} className={`ml-auto transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div id="help-body" initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}>
            <div className="mt-2 flex flex-wrap gap-2">
              {helpOptions.map(kind => (
                <button
                  type="button"
                  key={kind}
                  aria-pressed={help === kind}
                  onClick={() => chooseHelp(kind)}
                  className={`${button} border border-[#65776b] ${help === kind ? 'bg-[#eaf3ec] text-ink' : 'text-white hover:bg-[#303b35]'}`}
                >
                  {t.options[kind]}
                </button>
              ))}
              <button
                type="button"
                className={`${button} text-[#c9dbd0] underline underline-offset-4`}
                onClick={onSnooze}
              >
                {t.snoozeLabel}
              </button>
            </div>
            {help && (
              <div role={help === '2m Break' ? undefined : 'status'} className="mt-3 space-y-3 rounded-xl bg-[#2b3730] p-3 text-sm leading-relaxed text-[#e1eee5]">
                {help === 'Worked Example' ? t.workedExample : help === 'Quick Hint' ? t.quickHint : help === '60s Recap' ? `${chapterText} ${t.recapSuffix}` : (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono tabular-nums" aria-label="Time remaining">{clock(left)}</span>
                    <span>{left ? 'Take a breath. The lesson is paused.' : 'Ready when you are.'}</span>
                    <button type="button" className={`${button} bg-white text-ink`} onClick={onResumeBreak}>Resume lesson</button>
                  </div>
                )}

                {help !== '2m Break' && (
                  <div className="border-t border-[#425248] pt-2.5">
                    <p className="text-xs font-semibold text-[#bce5cc]">
                      {t.transferTitle}
                    </p>
                    <p className="mt-1 text-xs text-[#e1eee5]">
                      {t.transferQuestion}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {t.transferChoices.map((label, idx) => (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={recoveryChoice === idx}
                          onClick={() => onAnswerRecovery(idx, idx === 0)}
                          className={`${button} min-h-9 border px-3 py-1 text-xs ${
                            recoveryChoice === idx
                              ? idx === 0
                                ? 'border-[#bce5cc] bg-[#eaf3ec] text-ink'
                                : 'border-[#efad95] bg-[#fcece7] text-clay'
                              : 'border-[#5a6c60] text-white hover:bg-[#334139]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    {recoveryChoice !== null && (
                      <p role="status" className="mt-2 text-xs text-[#bce5cc]">
                        {recoveryChoice === 0 ? t.transferOk : t.transferRetry}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="mt-3 space-y-2 rounded-xl border border-[#3e4c45] bg-[#232b27] p-3 text-xs">
              <p className="font-semibold text-[#bce5cc]">{t.peerHintsTitle}</p>
              {peerHints?.unlocked ? (
                <>
                  {peerHints.hints.length > 0 ? (
                    <ul className="space-y-1">
                      {peerHints.hints.slice(0, 3).map(item => (
                        <li key={item.id} className="rounded-lg bg-[#2c3832] px-2.5 py-1.5 text-[#e6efe9]">
                          “{item.hint_text}”
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[#c4d5ca]">{t.peerHintsEmpty}</p>
                  )}
                  <form
                    onSubmit={async e => {
                      e.preventDefault()
                      if (!tipInput.trim()) return
                      const ok = await onSubmitPeerHint(tipInput.trim())
                      if (ok) {
                        setTipInput('')
                        setTipMsg('Anonymous tip shared.')
                      } else {
                        setTipMsg('Complete a check with confidence >= 3 before sharing.')
                      }
                    }}
                    className="flex flex-wrap gap-1.5 pt-1"
                  >
                    <input
                      type="text"
                      maxLength={180}
                      value={tipInput}
                      onChange={e => setTipInput(e.target.value)}
                      placeholder={t.peerHintPlaceholder}
                      className="min-h-9 flex-1 rounded-lg border border-[#4f5f57] bg-ink px-2.5 text-xs text-white placeholder:text-[#98aba0]"
                    />
                    <button type="submit" disabled={!tipInput.trim()} className={`${button} min-h-9 border border-[#5f7368] px-3 text-xs text-[#d9ecdf] hover:bg-[#314038] disabled:opacity-50`}>
                      {t.peerHintSubmit}
                    </button>
                  </form>
                  {tipMsg && <p className="text-[11px] text-[#bce5cc]">{tipMsg}</p>}
                </>
              ) : (
                <p className="text-[#c4d5ca]">{t.peerHintsLocked}</p>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  )
}

function ClassMapCard({ synthetic, participants = 38 }: { synthetic: boolean; participants?: number }) {
  const tiles = [
    { value: '76%', label: 'On Track', tone: 'bg-[#eaf2ed] text-sage' },
    { value: '16%', label: 'Drifting', tone: 'bg-[#fdf2e2] text-[#825100]' },
    { value: synthetic ? '—' : '8%', label: 'Stuck', tone: 'bg-[#fcece7] text-clay' },
  ]
  return (
    <section className={`${panel} space-y-3 p-5`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-[-0.02em] text-ink">5+ Class Map</h2>
        <span className="text-xs font-semibold tabular-nums text-sage">{participants} enrolled</span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {tiles.map(tile => (
          <div key={tile.label} className={`rounded-xl p-3 ${tile.tone}`}>
            <p className="text-xl font-semibold leading-7 tabular-nums">{tile.value}</p>
            <p className="text-xs font-medium">{tile.label}</p>
          </div>
        ))}
      </div>
      {synthetic && (
        <p role="status" className="flex items-center gap-2 rounded-xl bg-[#f3f6f2] px-3 py-2 text-xs text-muted">
          <ShieldCheck size={14} className="shrink-0 text-sage" />
          5+ threshold active — sample groups below five are hidden.
        </p>
      )}
    </section>
  )
}

export default function Classroom({
  broadcast,
  preferences,
  retainedTime,
  saveTime,
  retainedAnswers,
  saveAnswers,
  lost,
  openLiveLab,
  openSidecar,
  lectureId = 'lec-ai-01',
  researchMode = false,
  videoUrl,
}: {
  broadcast: number
  preferences: Preferences
  retainedTime: number | null
  saveTime: (v: number) => void
  retainedAnswers: LessonAnswers
  saveAnswers: (v: LessonAnswers) => void
  lost: (chapter: number) => void
  openLiveLab?: () => void
  openSidecar?: (id: string) => void
  lectureId?: string
  researchMode?: boolean
  videoUrl?: string
}) {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialMode = (() => {
    const q = searchParams.get('mode')
    if (q === 'Recorded' || q === 'Live Class' || q === 'Coding Lab') return q
    if (typeof window !== 'undefined') {
      const saved = window.sessionStorage.getItem('engageai_classroom_mode')
      if (saved === 'Recorded' || saved === 'Live Class' || saved === 'Coding Lab') return saved
    }
    return 'Recorded'
  })()

  const [mode, setMode] = useState<ClassMode>(initialMode)
  const [synthetic, setSynthetic] = useState(false)
  const [pip, setPip] = useState(true)
  const [covered, setCovered] = useState(false)
  const [livePollAnswer, setLivePollAnswer] = useState('')
  const [liveLostChapters, setLiveLostChapters] = useState<Record<number, number>>({})
  const [sidecarOpen, setSidecarOpen] = useState(false)
  const [platform, setPlatform] = useState<typeof callPlatforms[number]>('Google Meet')
  const [labNotice, setLabNotice] = useState('')
  const [codeRuns, setCodeRuns] = useState(0)
  const [codePassed, setCodePassed] = useState(false)
  const [codeErrorCount, setCodeErrorCount] = useState(0)
  const [recoveryChoice, setRecoveryChoice] = useState<number | null>(null)
  const [lectureMeta, setLectureMeta] = useState<LectureOut | null>(null)
  const [activePoll, setActivePoll] = useState<PollOut | null>(null)
  const [livePollPush, setLivePollPush] = useState(0)
  const [peerHints, setPeerHints] = useState<PeerHintListResponse | null>(null)
  const [visionOccluded, setVisionOccluded] = useState(false)
  const [visionScore, setVisionScore] = useState<number | null>(null)
  const htmlVideoRef = useRef<HTMLVideoElement>(null)

  // Video watch tracking
  const [watchedSeconds, setWatchedSeconds] = useState(0)
  const [minWatchSeconds] = useState(DEFAULT_MIN_WATCH_SECONDS)
  const videoDurationSec = VIDEO_LIBRARY[lectureId]?.durationSec ?? duration
  const watchPct = Math.min(100, Math.round((watchedSeconds / Math.max(1, videoDurationSec)) * 100))
  const quizUnlocked = watchedSeconds >= minWatchSeconds
  const videoMeta = VIDEO_LIBRARY[lectureId] ?? null

  const [time, setTime] = useState(retainedTime ?? 872)
  const [playing, setPlaying] = useState(false)
  const [lang, setLang] = useState<Language>('en')
  const [camera, setCamera] = useState(false)
  const [rewinds, setRewinds] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [reason, setReason] = useState('Rewound twice—want a hand?')
  const [snoozed, setSnoozed] = useState(0)
  const [help, setHelp] = useState<Help | null>(null)
  const [breakUntil, setBreakUntil] = useState(0)
  const [now, setNow] = useState(Date.now)
  const [revision, setRevision] = useState(0)
  const [answers, setAnswers] = useState(retainedAnswers)

  const lessonChapters = lectureMeta?.chapters?.length
    ? lectureMeta.chapters.map((title, idx) => ({
        at: chapters[idx]?.at ?? idx * 300,
        short: title.length > 20 ? `${title.slice(0, 18)}…` : title,
        title,
        lost: chapters[idx]?.lost ?? 0,
        en: chapters[idx]?.en ?? `${title}: review the active condition before counting outcomes.`,
        kn: chapters[idx]?.kn ?? title,
        hi: chapters[idx]?.hi ?? title,
      }))
    : chapters

  const chapter = chapterAt(time), current = lessonChapters[chapter] ?? lessonChapters[0]
  const left = Math.max(0, Math.ceil((breakUntil - now) / 1000))
  const liveSecondsLeft = livePollAnswer ? 0 : 14
  const liveQuestion = activePoll?.question ?? 'You know the marble is green. Which group do you count?'
  const liveOptions = activePoll?.options?.length ? activePoll.options : [...livePollOptions]

  const camActive = mode === 'Recorded' ? camera && !synthetic : mode === 'Live Class' && pip && !covered && !synthetic
  const telemetryEnabled =
    (mode === 'Recorded' && (playing || synthetic)) ||
    (mode === 'Live Class' && (pip || synthetic))

  const telemetry = useTelemetryBuffer({
    lectureId,
    chapterIndex: chapter,
    conceptId: current.short,
    mode,
    enabled: telemetryEnabled,
    isPlaying: playing && mode === 'Recorded',
    cameraActive: camActive,
    occludedFlag: (mode === 'Live Class' && covered) || (mode === 'Recorded' && camera && visionOccluded),
    visualScore: visionScore,
  })

  const activeHelpLang: HelpLang = lang === 'off' ? 'en' : lang
  const ht = helpCopy[activeHelpLang]

  useEffect(() => {
    let ignore = false
    void fetchPeerHints(lectureId, chapter).then(res => {
      if (!ignore && res) setPeerHints(res)
    }).catch(() => null)
    return () => { ignore = true }
  }, [lectureId, chapter])

  async function handleSubmitPeerHint(hintText: string): Promise<boolean> {
    try {
      const created = await submitPeerHint(lectureId, {
        chapter_index: chapter,
        concept_id: current.short,
        hint_text: hintText,
      })
      if (created) {
        setPeerHints(prev => prev ? { ...prev, hints: [created, ...prev.hints] } : prev)
        return true
      }
      return false
    } catch {
      return false
    }
  }

  useEffect(() => {
    if (!researchMode) {
      setSynthetic(false)
      setCovered(false)
    }
  }, [researchMode])

  useEffect(() => {
    let ignore = false
    void fetchLectureDetails(lectureId).then(meta => {
      if (!ignore && meta) setLectureMeta(meta)
    }).catch(() => null)
    void fetchActivePoll(lectureId).then(poll => {
      if (ignore || !poll) return
      setActivePoll(poll)
      if (typeof window !== 'undefined') {
        const storedAns = window.sessionStorage.getItem(`engageai_poll_answer_${lectureId}_${poll.id}`)
        if (storedAns) setLivePollAnswer(storedAns)
      }
      setLivePollPush(c => c + 1)
    }).catch(() => null)
    const unsubscribe = subscribeToLectureStream(lectureId, {
      onPoll: poll => {
        setActivePoll(poll)
        setLivePollAnswer('')
        setLivePollPush(c => c + 1)
      },
    })
    return () => {
      ignore = true
      unsubscribe()
    }
  }, [lectureId])

  useEffect(() => {
    if (!playing || mode !== 'Recorded' || videoUrl) return
    const timer = window.setInterval(() => {
      setTime(t => Math.min(duration, t + 1))
      setWatchedSeconds(w => w + 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [playing, mode, videoUrl])
  useEffect(() => {
    telemetry.setVideoPosition(time)
    if (time >= duration) setPlaying(false)
    if (preferences.remember) saveTime(time)
  }, [time, preferences.remember, saveTime, telemetry])
  useEffect(() => {
    if (!breakUntil) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [breakUntil])
  useEffect(() => {
    if (!snoozed) return
    const remainingMs = snoozed - Date.now()
    if (remainingMs <= 0) {
      setNow(Date.now())
      return
    }
    const timer = window.setTimeout(() => setNow(Date.now()), remainingMs + 50)
    return () => window.clearTimeout(timer)
  }, [snoozed])

  const lastVideoSkipRef = useRef(0)

  function maybeLogVideoSkip(fromSec: number, toSec: number) {
    if (toSec - fromSec < 5) return
    const nowMs = Date.now()
    if (nowMs - lastVideoSkipRef.current < 3_000) return
    lastVideoSkipRef.current = nowMs
    void logStudentActivity({
      student_id: getActiveStudentId(),
      lecture_id: lectureId,
      event_type: 'video_skip',
      topic: current.title,
      detail: `Skipped forward ${toSec - fromSec}s (${clock(fromSec)} → ${clock(toSec)})`,
    }).catch(() => null)
  }

  function seek(value: number, count = true) {
    const next = Math.max(0, Math.min(duration, value))
    telemetry.recordSeek(time, next)
    maybeLogVideoSkip(time, next)
    if (htmlVideoRef.current && videoUrl) {
      htmlVideoRef.current.currentTime = next
    }
    if (count && next < time) {
      const nextRewinds = rewinds + 1
      setRewinds(nextRewinds)
      if (nextRewinds >= 2 && Date.now() >= snoozed) { setReason('Rewound twice—want a hand?'); setExpanded(true); setHelp(null); setRecoveryChoice(null) }
    }
    setTime(next)
  }
  function chooseHelp(kind: Help) {
    setHelp(kind); setPlaying(false); setRecoveryChoice(null)
    telemetry.recordHelp(kind === 'Quick Hint')
    if (kind === '2m Break') { const stamp = Date.now(); setNow(stamp); setBreakUntil(stamp + 120000) }
  }
  function handleAnswerRecovery(choiceIndex: number, ok: boolean) {
    setRecoveryChoice(choiceIndex)
    telemetry.recordRecovery(ok)
    void telemetry.flushWindow({
      recovered: ok,
      help_requests: 1,
      hints_used: help === 'Quick Hint' ? 1 : 0,
      video_position_sec: time,
    })
  }
  function jumpToCheck() {
    setRevision(v => v + 1)
    requestAnimationFrame(() => { const target = document.getElementById('class-tab-0'); target?.scrollIntoView({ block: 'nearest' }); target?.focus({ preventScroll: true }) })
  }
  function handleTapLost(targetChapter: number) {
    lost(targetChapter)
    setPlaying(false)
    setLiveLostChapters(prev => ({ ...prev, [targetChapter]: (prev[targetChapter] ?? 0) + 1 }))
    setReason('Let’s find the way back.')
    setHelp(null)
    setRecoveryChoice(null)
    setExpanded(true)
    void telemetry.flushWindow({
      chapter_index: targetChapter,
      concept_id: chapters[targetChapter]?.short,
      i_am_lost: true,
      video_position_sec: time,
      consented_support: true,
      support_note: `Requested help at ${chapters[targetChapter]?.short ?? 'lesson step'}`,
    })
  }
  function handleRespondPoll(choice: string, confidence: number) {
    if (activePoll && typeof window !== 'undefined') {
      window.sessionStorage.setItem(`engageai_poll_answer_${lectureId}_${activePoll.id}`, choice)
    }
    if (!activePoll) return
    void respondToPoll(activePoll.id, {
      student_id: getActiveStudentId(),
      choice,
      confidence,
    }).catch(() => null)
  }
  function openLabView() {
    if (openLiveLab) { openLiveLab(); return }
    const liveLabBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('header nav button')).find(item => item.textContent?.trim() === 'Live Lab')
    if (liveLabBtn) { liveLabBtn.click(); return }
    setLabNotice('Live Camera & Focus Lab is available from the Live Lab view.')
  }
  function switchMode(next: ClassMode) {
    setMode(next)
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem('engageai_classroom_mode', next)
    }
    setSearchParams(prev => {
      const copy = new URLSearchParams(prev)
      copy.set('mode', next)
      return copy
    }, { replace: true })
    if (next === 'Coding Lab') {
      setReason('Run tests in the sandbox — help is ready if an error repeats.')
    } else if (next === 'Recorded') {
      setReason('Rewound twice—want a hand?')
    }
  }

  return <>
    <PageHeading
      index="03 / Unified Classroom"
      title="The classroom."
      subtitle={`${lectureMeta?.title ?? 'Probability & uncertainty'} · ${lectureMeta?.join_code ? `Join code ${lectureMeta.join_code}` : 'Illustrated sample lesson'}`}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Classroom mode" className="flex flex-wrap gap-1 rounded-full border border-line bg-white p-1">
            {classModes.map(item => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={mode === item}
                onClick={() => switchMode(item)}
                className={`min-h-11 rounded-full px-3.5 text-sm font-semibold transition-colors ${mode === item ? 'bg-ink text-white' : 'text-muted hover:bg-[#eef1ed]'}`}
              >
                {item}
              </button>
            ))}
          </div>
          {researchMode && (
            <button
              type="button"
              aria-pressed={synthetic}
              onClick={() => { setSynthetic(v => !v); setLabNotice('') }}
              className={`${button} border ${synthetic ? 'border-sage bg-[#eaf2ed] text-sage' : 'border-line bg-white text-ink hover:bg-[#eef2ee]'}`}
            >
              <MonitorPlay size={16} />
              {synthetic ? 'Exit Synthetic Demo' : 'Switch to Synthetic Demo'}
            </button>
          )}
          {telemetry.bufferedCount > 0 && (
            <button
              type="button"
              onClick={() => void telemetry.flushOfflineQueue()}
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#e3c794] bg-[#fdf2e2] px-3 py-2 text-xs font-semibold text-[#825100] hover:bg-[#fae8cc]"
            >
              <WifiOff size={14} /> {telemetry.bufferedCount} window{telemetry.bufferedCount === 1 ? '' : 's'} buffered locally
            </button>
          )}
          <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-[#d8e6da] bg-[#edf4ee] px-3 py-2 text-sm font-medium text-sage">
            <ShieldCheck size={16}/> Private study
          </span>
        </div>
      }
    />

    {synthetic && (
      <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#cfe0d3] bg-[#eaf2ed] px-4 py-3 text-sm text-sage">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center rounded-full bg-sage px-2.5 py-0.5 font-mono text-xs font-semibold tracking-[0.08em] text-white">
            SYNTHETIC DEMO
          </span>
          <span>Simulated playback &amp; check signals active — no webcam required. Groups below 5 are hidden.</span>
        </div>
        <button type="button" onClick={openLabView} className={`${soft} min-h-10 border-[#bfd5c4] bg-white text-xs text-sage`}>
          Open Live Camera &amp; Focus Lab <ArrowUpRight size={15} />
        </button>
      </div>
    )}
    {labNotice && <p role="status" className="mb-4 text-sm text-muted">{labNotice}</p>}

    {mode === 'Recorded' && (
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2.15fr)_minmax(305px,1fr)]">
        <div className="min-w-0 space-y-3">
          <section className="overflow-hidden rounded-[23px] border border-[#353d3b] bg-ink p-2 text-white shadow-[0_18px_38px_-25px_#191c1e85] sm:p-3" aria-label="Lecture player">
            <div className="relative isolate aspect-video overflow-hidden rounded-[15px] border border-[#46524c]">
              {videoMeta ? (
                <iframe
                  key={lectureId}
                  src={`https://www.youtube.com/embed/${videoMeta.youtubeId}?rel=0&modestbranding=1&enablejsapi=1`}
                  title={videoMeta.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full"
                  onLoad={() => setPlaying(true)}
                />
              ) : videoUrl ? (
                <video
                  ref={htmlVideoRef}
                  src={videoUrl}
                  playsInline
                  onPlay={() => { setPlaying(true); setWatchedSeconds(w => w) }}
                  onPause={() => { setPlaying(false); telemetry.recordPause() }}
                  onSeeked={event => {
                    const nextSec = Math.round(event.currentTarget.currentTime)
                    telemetry.recordSeek(time, nextSec)
                    maybeLogVideoSkip(time, nextSec)
                    setTime(nextSec)
                  }}
                  onRateChange={() => telemetry.flushWindow()}
                  onTimeUpdate={event => {
                    const cur = Math.round(event.currentTarget.currentTime)
                    setTime(cur)
                    setWatchedSeconds(w => Math.max(w, cur))
                  }}
                  className="h-full w-full object-cover"
                />
              ) : (
                <LessonArt chapter={chapter} time={time} />
              )}
              <div className="absolute inset-0 bg-[linear-gradient(90deg,#191c1e_0%,#191c1ee8_23%,transparent_69%),linear-gradient(0deg,#191c1e_0%,transparent_41%)]" />
              <div className="absolute top-[15%] left-[6%] max-w-[49%]">
                <p className={`${mono} text-[#c3d8c9]`}>Ch. {String(chapter + 1).padStart(2, '0')}</p>
                <AnimatePresence mode="wait" initial={false}><motion.h2 key={current.title} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring} className="mt-1.5 text-[clamp(1.15rem,4.1vw,3.45rem)] font-semibold leading-[0.98] tracking-[-0.06em] sm:mt-3">{current.title}</motion.h2></AnimatePresence>
                <p className="mt-4 hidden text-sm font-medium text-[#c4d5ca] sm:block">A closer look at chance.</p>
              </div>
              <Camera
                on={camera}
                change={setCamera}
                onVisionUpdate={(score, occ) => { setVisionScore(score); setVisionOccluded(occ) }}
                onGazeAway={() => {
                  void logStudentActivity({
                    student_id: getActiveStudentId(),
                    lecture_id: lectureId,
                    event_type: 'gaze_away',
                    topic: current.title,
                    detail: 'On-device gaze proxy detected looking away',
                  }).catch(() => null)
                }}
              />
              {lang !== 'off' && <p aria-live="polite" lang={lang} className={`absolute right-3 bottom-2 left-3 mx-auto w-fit max-w-[calc(100%_-_1.5rem)] rounded-lg bg-[#191c1e] px-2.5 py-1.5 text-center text-sm font-medium leading-snug text-white sm:bottom-4 sm:px-4 sm:py-2 ${lang === 'kn' ? 'font-kannada' : lang === 'hi' ? 'font-hindi' : ''}`}>{current[lang]}</p>}
            </div>
            <div className="px-2 pt-2 sm:px-3">
              {/* Watch percentage bar */}
              <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[#c3d8c9]">
                <span className="font-mono font-semibold">{watchPct}% watched</span>
                {!quizUnlocked && (
                  <span className="rounded-full bg-[#2c3832] px-2.5 py-0.5 text-[11px] font-semibold text-[#efb29c]">
                    Watch {minWatchSeconds - watchedSeconds}s more to unlock quizzes
                  </span>
                )}
                {quizUnlocked && (
                  <span className="rounded-full bg-[#1e3028] px-2.5 py-0.5 text-[11px] font-semibold text-[#bce5cc]">
                    ✓ Quizzes unlocked
                  </span>
                )}
              </div>
              <div className="mb-2 h-1.5 overflow-hidden rounded-full bg-[#2b3730]">
                <div
                  className="h-full rounded-full bg-[#bce5cc] transition-all duration-500"
                  style={{ width: `${watchPct}%` }}
                />
              </div>
              <div className="relative flex h-11 items-center">
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 h-1 rounded-full bg-[#55615c]"><div className="h-full rounded-full bg-[#bce5cc]" style={{ width: `${time / duration * 100}%` }} />{chapters.slice(1).map(c => <i key={c.at} className="absolute top-1/2 h-3 w-[3px] -translate-y-1/2 rounded-full bg-[#e6ebe8] ring-2 ring-ink" style={{ left: `${c.at / duration * 100}%` }} />)}</div>
                <input type="range" min={0} max={duration} step={1} value={time} onChange={event => seek(Number(event.target.value), false)} aria-label="Lesson timeline" aria-valuetext={clock(time)} className="relative h-11 w-full appearance-none rounded-lg bg-transparent text-[#cde9d6] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#cde9d6] [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#cde9d6]" />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label={playing ? 'Pause lecture' : 'Play lecture'}
                    onClick={() => {
                      if (videoUrl && htmlVideoRef.current) {
                        if (htmlVideoRef.current.paused) void htmlVideoRef.current.play()
                        else htmlVideoRef.current.pause()
                        return
                      }
                      if (playing) telemetry.recordPause()
                      if (time >= duration) setTime(0)
                      setPlaying(v => !v)
                    }}
                    className="grid size-11 place-items-center rounded-full bg-[#eaf3ec] text-ink hover:bg-[#d0e7d7]"
                  >
                    {playing ? <Pause size={18} fill="currentColor"/> : <Play size={17} fill="currentColor"/>}
                  </button>
                  <button type="button" title="Rewind 10 seconds" aria-label="Rewind 10 seconds" onClick={() => seek(time - 10)} className="grid size-11 place-items-center rounded-xl hover:bg-[#303b35]"><RotateCcw size={19}/></button>
                  <span className="font-mono text-xs tabular-nums text-[#d1ddd5] sm:text-sm">{clock(time)} / {clock(duration)}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="flex min-h-11 items-center gap-1.5 rounded-xl border border-[#59665d] px-2 text-sm text-[#e4ede7]"><Captions size={17}/><select aria-label="Caption language" value={lang} onChange={event => setLang(event.target.value as Language)} className="min-h-11 rounded bg-ink text-white"><option value="en">EN</option><option value="kn">KN</option><option value="hi">HI</option><option value="off">Off</option></select></label>
                  <button type="button" title="Self-study camera" aria-label="Self-study camera" aria-pressed={camera} className={`grid size-11 place-items-center rounded-xl border ${camera ? 'border-[#bce5cc] text-[#bce5cc]' : 'border-[#59665d] text-white'} hover:bg-[#303b35]`} onClick={() => setCamera(v => !v)}>{camera ? <Video size={18}/> : <VideoOff size={18}/>}</button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-[#404944] pt-2 pb-1">
                <button type="button" className={`${clay} grow rounded-full sm:grow-0 sm:px-5`} onClick={() => handleTapLost(chapter)}><Flag size={16}/> {ht.imLost}</button>
                <button type="button" className={`${button} grow rounded-full border border-[#59665d] text-[#e4ede7] hover:bg-[#303b35] sm:hidden`} onClick={jumpToCheck}><Clock3 size={16}/> 20s Check</button>
                <div className="hidden min-h-11 items-center gap-2 px-2 text-sm text-[#c3d8c9] sm:flex"><BookOpen size={15}/> {current.short}</div>
              </div>
            </div>
          </section>
          <SmartHelpNudge
            expanded={expanded}
            onToggle={() => { setExpanded(v => !v); if (!expanded && Date.now() < snoozed) setReason('Help is still here if you want it.') }}
            reason={reason}
            snoozed={snoozed}
            now={now}
            onSnooze={() => { const stamp = Date.now(); setNow(stamp); setSnoozed(stamp + 120000); setRewinds(0); setExpanded(false) }}
            help={help}
            chooseHelp={chooseHelp}
            chapterText={current[activeHelpLang]}
            left={left}
            onResumeBreak={() => { setBreakUntil(0); setHelp(null); if (time >= duration) setTime(0); setPlaying(true) }}
            recoveryChoice={recoveryChoice}
            onAnswerRecovery={handleAnswerRecovery}
            helpLang={activeHelpLang}
            peerHints={peerHints}
            onSubmitPeerHint={handleSubmitPeerHint}
          />
          <section aria-label="Lecture chapters" className={`${panel} flex flex-wrap gap-1 p-2`}>
            {lessonChapters.map((c, i) => <button type="button" key={`${c.at}-${c.short}`} aria-pressed={i === chapter} className={`${button} grow justify-start gap-1.5 px-2 ${i === chapter ? 'bg-[#eaf2ed] text-sage' : 'text-muted hover:bg-[#f1f4f0]'}`} onClick={() => seek(c.at)}><span className="font-mono text-xs tabular-nums">{clock(c.at)}</span>{c.short}</button>)}
          </section>
        </div>
        <CheckRail
          broadcast={broadcast + livePollPush}
          revision={revision}
          answers={answers}
          setAnswers={v => { setAnswers(v); if (preferences.answers) saveAnswers(v) }}
          activePoll={activePoll}
          onRespondPoll={handleRespondPoll}
          lectureId={lectureId}
          chapterIndex={chapter}
          conceptId={current.short}
          onRecordAttempt={telemetry.recordAttempt}
          onRecordQuestion={telemetry.recordQuestion}
        />
      </div>
    )}

    {mode === 'Live Class' && (
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2.05fr)_minmax(305px,1fr)]">
        <section className="rounded-[23px] border border-[#353d3b] bg-ink p-4 text-white shadow-[0_18px_38px_-25px_#191c1e85] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-mono text-xs font-semibold ${synthetic ? 'border border-[#506357] bg-[#25332d] text-[#d9ecdf]' : 'bg-clay text-white'}`}>
                <span className={`size-1.5 rounded-full ${synthetic ? 'bg-[#a9dfbb]' : 'bg-white'}`} />
                {synthetic ? 'SYNTHETIC DEMO' : 'LIVE'}
              </span>
              <span className="text-xs font-medium tabular-nums text-[#c4d5ca]">{lectureMeta?.participant_count ?? 42} enrolled</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openSidecar ? openSidecar(lectureId) : setSidecarOpen(true)}
                className={`${button} min-h-10 rounded-full border border-[#49554f] bg-[#252b2b] px-3.5 text-xs text-white hover:bg-[#333c3a]`}
              >
                Meet / Zoom / Teams Sidecar
              </button>
              {researchMode && (
                <button
                  type="button"
                  aria-pressed={covered}
                  disabled={!pip}
                  onClick={() => setCovered(v => !v)}
                  className={`${button} min-h-10 rounded-full border border-[#49554f] bg-[#252b2b] px-3.5 text-xs text-[#d0dfd5] hover:bg-[#333c3a] disabled:opacity-50`}
                >
                  {covered ? 'Restore Clear Signal' : 'Test Face Covered'}
                </button>
              )}
            </div>
          </div>

          <div className="mt-4 space-y-5 rounded-[18px] border border-[#3e4844] bg-[#24292b] p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className={`${mono} text-[#bac9c0]`}>Instructor Stream</p>
                <h2 className="mt-1 text-2xl font-semibold tracking-[-0.035em]">{lectureMeta?.title ?? 'Conditional probability · Green marbles'}</h2>
                <p className="mt-2 font-mono text-sm text-[#d9ecdf]">{current.title}</p>
              </div>
              {pip && (
                <div className={`w-44 rounded-xl border bg-ink p-2.5 ${covered ? 'border-[#d6a24e]' : 'border-sage'}`}>
                  <div className="flex items-center justify-between gap-1 text-xs">
                    <span className="font-semibold text-white">You (PiP)</span>
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${covered ? 'bg-[#fdf2e2] text-[#825100]' : 'bg-[#eaf2ed] text-sage'}`}>
                      {covered ? 'Face Covered' : 'Clear'}
                    </span>
                  </div>
                  <div className="my-2 grid h-12 place-items-center rounded-lg border border-[#3b4341] bg-[#24292b] text-[#bac9c0]">
                    {covered ? <VideoOff size={20} /> : <User size={20} />}
                  </div>
                  <p className="text-[11px] text-[#bac9c0]">
                    {covered ? 'Paused — face covered' : 'Camera consent: Demo'}
                  </p>
                </div>
              )}
            </div>

            <section className="rounded-2xl border border-line bg-white p-4 text-ink">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className={`${mono} text-[#825100]`}>
                    Live 20s Check · {livePollAnswer ? 'Answered' : `${liveSecondsLeft}s left`}
                    {(broadcast > 0 || activePoll !== null) && ' · Teacher push'}
                  </p>
                  <p className="mt-1 text-base font-semibold text-ink">
                    {liveQuestion}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {liveOptions.map((option, i) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={livePollAnswer === option}
                      disabled={!!livePollAnswer}
                      onClick={() => {
                        setLivePollAnswer(option)
                        handleRespondPoll(option, 4)
                      }}
                      className={`${i === 0 ? dark : soft} min-h-10 text-xs disabled:opacity-60`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>
              {livePollAnswer && (
                <p role="status" className="mt-3 text-sm font-medium text-sage">
                  Response recorded in this tab: {livePollAnswer}.
                </p>
              )}
            </section>
          </div>
        </section>

        <div className="space-y-5">
          <section className={`${panel} space-y-4 p-5`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold tracking-[-0.02em] text-ink">Call Sidecar</h2>
                <p className="text-xs text-muted">Compact companion for Meet / Zoom / Teams</p>
              </div>
              <span className="inline-flex items-center rounded-full bg-[#eaf2ed] px-2.5 py-0.5 text-xs font-semibold text-sage">
                Synced
              </span>
            </div>

            <button
              type="button"
              onClick={() => handleTapLost(chapter)}
              className={`${button} w-full bg-[#fcece7] text-clay hover:bg-[#f7ddd4]`}
            >
              {(liveLostChapters[chapter] ?? 0) > 0
                ? <><Check size={16} /> Help tap sent ({liveLostChapters[chapter]}) — tap again if still stuck</>
                : <><HelpCircle size={16} /> I’m Lost (Anonymous Tap)</>}
            </button>

            <div className="flex items-center justify-between border-t border-line pt-3 text-sm text-ink">
              <span>Optional webcam PiP</span>
              <Toggle checked={pip} change={setPip} label="Optional webcam PiP" />
            </div>

            <div className="flex flex-wrap gap-2">
              {openSidecar ? (
                <button type="button" onClick={() => openSidecar(lectureId)} className={`${soft} flex-1 text-xs`}>
                  Open Live Sidecar <ArrowUpRight size={14} />
                </button>
              ) : (
                <button type="button" onClick={() => setSidecarOpen(true)} className={`${soft} flex-1 text-xs`}>
                  Preview Call Sidecar
                </button>
              )}
              {synthetic && researchMode && (
                <button type="button" onClick={openLabView} className={`${soft} flex-1 text-xs text-sage`}>
                  Live Lab <ArrowUpRight size={14} />
                </button>
              )}
            </div>
          </section>

          <ClassMapCard synthetic={synthetic} participants={lectureMeta?.participant_count} />
        </div>
      </div>
    )}

    {mode === 'Coding Lab' && (
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <CodingSandbox
          synthetic={synthetic}
          runs={codeRuns}
          passed={codePassed}
          errorCount={codeErrorCount}
          onRunResult={({ allPassed, errorCount }) => {
            const nextRuns = codeRuns + 1
            setCodeRuns(nextRuns)
            setCodePassed(allPassed)
            setCodeErrorCount(errorCount)
            telemetry.recordCodingRun(errorCount)
            if (!allPassed && nextRuns >= 2 && Date.now() >= snoozed) {
              setReason('Test mismatch in sandbox — want a quick hint?')
              setExpanded(true)
            }
            void telemetry.flushWindow({
              mode: 'Coding Lab',
              chapter_index: 2,
              concept_id: 'conditional-prob-sandbox',
              coding_runs: nextRuns,
              coding_errors: errorCount,
              attempts: 1,
            })
          }}
        />

        <div className="space-y-5">
          <section className={`${panel} space-y-3 p-5`}>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold tracking-[-0.02em] text-ink">Run / Error / Fix Cycle</h2>
              <span className="inline-flex items-center rounded-full bg-[#fdf2e2] px-2.5 py-0.5 text-xs font-semibold text-[#825100]">
                {codePassed ? 'Resolved' : codeRuns === 0 ? 'Ready' : 'Testing'}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-muted">
              {codePassed
                ? 'All 3 unit tests passed without using any camera. Your coding lab streak is steady.'
                : codeRuns === 0
                  ? 'Edit conditionalProb() so it uses greenTotal as the denominator, then click Run Code.'
                  : `${codeErrorCount} test failure(s) recorded across ${codeRuns} run(s) without any camera.`}
            </p>
            <div className="rounded-xl bg-[#eaf2ed] p-3.5 text-sm text-sage">
              <p className="font-semibold">Camera-free tracking</p>
              <p className="mt-0.5">Only sandbox test runs and fix checks are recorded; camera stays off.</p>
            </div>
          </section>

          <SmartHelpNudge
            centered={false}
            expanded={expanded}
            onToggle={() => { setExpanded(v => !v); if (!expanded && Date.now() < snoozed) setReason('Help is still here if you want it.') }}
            reason={reason}
            snoozed={snoozed}
            now={now}
            onSnooze={() => { const stamp = Date.now(); setNow(stamp); setSnoozed(stamp + 120000); setExpanded(false) }}
            help={help}
            chooseHelp={chooseHelp}
            chapterText={chapters[2][activeHelpLang]}
            left={left}
            onResumeBreak={() => { setBreakUntil(0); setHelp(null) }}
            recoveryChoice={recoveryChoice}
            onAnswerRecovery={handleAnswerRecovery}
            helpLang={activeHelpLang}
            peerHints={peerHints}
            onSubmitPeerHint={handleSubmitPeerHint}
          />

          <ClassMapCard synthetic={synthetic} participants={lectureMeta?.participant_count} />
        </div>
      </div>
    )}

    {sidecarOpen && (
      <Dialog title="Meet / Zoom / Teams Sidecar" close={() => setSidecarOpen(false)}>
        <div className="space-y-4">
          <div role="tablist" aria-label="Call platform preview" className="flex flex-wrap gap-1 rounded-full border border-line bg-[#f7f8f6] p-1">
            {callPlatforms.map(item => (
              <button
                key={item}
                type="button"
                role="tab"
                aria-selected={platform === item}
                onClick={() => setPlatform(item)}
                className={`min-h-10 flex-1 rounded-full px-3 text-xs font-semibold transition-colors ${platform === item ? 'bg-ink text-white' : 'text-muted hover:bg-white'}`}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="rounded-2xl border border-line bg-[#f7f8f6] p-4 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">{platform} · Compact Sidecar</span>
              <span className="rounded-full bg-[#eaf2ed] px-2.5 py-0.5 text-xs font-semibold text-sage">Synced</span>
            </div>
            <p className="text-sm leading-relaxed text-muted">
              This sidebar previews the 20s check and anonymous help controls alongside {platform}. No call audio or video is captured or recorded.
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleTapLost(chapter)}
            className={`${button} w-full bg-[#fcece7] text-clay hover:bg-[#f7ddd4]`}
          >
            {(liveLostChapters[chapter] ?? 0) > 0
              ? <><Check size={16} /> Help tap sent ({liveLostChapters[chapter]}) — tap again if still stuck</>
              : <><HelpCircle size={16} /> I’m Lost (Anonymous Tap)</>}
          </button>

          <div className="flex justify-end border-t border-line pt-3">
            <button type="button" className={soft} onClick={() => setSidecarOpen(false)}>Close</button>
          </div>
        </div>
      </Dialog>
    )}

    <details className={`${panel} group mt-5 px-4 sm:px-5`}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-xl text-sm font-semibold [&::-webkit-details-marker]:hidden">Interactive Checkpoint Quizzes <ChevronDown size={17} className="group-open:rotate-180"/></summary>
      <div className="border-t border-line py-4">
        {!quizUnlocked ? (
          <div className="rounded-xl bg-[#fdf2e2] px-4 py-3 text-sm text-[#825100]">
            <p className="font-semibold">🔒 Quizzes locked</p>
            <p className="mt-1">Watch at least <strong>{minWatchSeconds} seconds</strong> of the video to unlock quizzes. This ensures you've seen enough content before answering. ({watchedSeconds}s watched so far)</p>
          </div>
        ) : (
          <LectureQuizPanel lectureId={lectureId} />
        )}
      </div>
    </details>

    <details className={`${panel} group mt-5 px-4 sm:px-5`}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-xl text-sm font-semibold [&::-webkit-details-marker]:hidden">Technical Details <ChevronDown size={17} className="group-open:rotate-180"/></summary>
      <p className="border-t border-line py-4 text-sm leading-relaxed text-muted">This illustrated lesson and its caption tracks run in this tab. Rewind nudges count only while this page is open. Camera preview is optional, asks for no microphone access, and never records or uploads video. Preview pauses if your face isn’t visible or the browser can’t check for a face. Nothing from this player appears in the Teacher Studio.</p>
    </details>
  </>
}

function LectureQuizPanel({ lectureId }: { lectureId: string }) {
  const [quizzes, setQuizzes] = useState<LectureQuizItem[]>([])
  const [selected, setSelected] = useState<Record<string, string>>({})
  const [results, setResults] = useState<Record<string, QuizSubmitResponse>>({})
  const [quizError, setQuizError] = useState('')

  useEffect(() => {
    let ignore = false
    setQuizError('')
    void fetchLectureQuizzes(lectureId).then(items => {
      if (!ignore) setQuizzes(items)
    }).catch(() => null)
    const onIntegrity = (e: Event) => {
      const custom = e as CustomEvent<{ type: 'copy_paste' | 'zoom_shortcut'; detail: string }>
      if (custom.detail) {
        void logStudentActivity({
          student_id: getActiveStudentId(),
          lecture_id: lectureId,
          event_type: custom.detail.type,
          detail: custom.detail.detail,
        }).catch(() => null)
      }
    }
    // Detect Ctrl+/Ctrl- zoom shortcuts
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '-' || e.key === '=' || e.key === '_')) {
        const direction = (e.key === '+' || e.key === '=') ? 'Ctrl+' : 'Ctrl-'
        void logStudentActivity({
          student_id: getActiveStudentId(),
          lecture_id: lectureId,
          event_type: 'zoom_shortcut',
          detail: `${direction} pressed during lecture`,
          topic: 'Coding Round',
        }).catch(() => null)
      }
    }
    const onVisibility = () => {
      if (document.hidden) {
        void logStudentActivity({
          student_id: getActiveStudentId(),
          lecture_id: lectureId,
          event_type: 'tab_switch',
          detail: 'Switched away from classroom tab',
        }).catch(() => null)
      }
    }
    window.addEventListener('engageai-integrity', onIntegrity)
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      ignore = true
      window.removeEventListener('engageai-integrity', onIntegrity)
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [lectureId])

  if (quizzes.length === 0) {
    return <p className="text-sm text-muted">No checkpoint quizzes available for this lecture.</p>
  }

  return (
    <div className="space-y-4">
      {quizError && <p role="alert" className="rounded-xl bg-[#f6eae5] px-3 py-2 text-xs font-medium text-clay">{quizError}</p>}
      {quizzes.map(q => {
        const res = results[q.id]
        return (
          <div key={q.id} className="rounded-xl border border-line bg-[#f7f8f6] p-4 space-y-3">
            <div className="text-sm font-semibold text-ink">{q.question}</div>
            <div className="space-y-2">
              {q.options.map(opt => (
                <label key={opt.id} className="flex cursor-pointer items-center gap-2.5 text-sm text-ink">
                  <input
                    type="radio"
                    name={`quiz-${q.id}`}
                    checked={selected[q.id] === opt.id}
                    onChange={() => setSelected(prev => ({ ...prev, [q.id]: opt.id }))}
                  />
                  <span>{opt.text}</span>
                </label>
              ))}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                className={soft}
                disabled={!selected[q.id]}
                onClick={() => {
                  const choice = selected[q.id]
                  if (!choice) return
                  setQuizError('')
                  void submitLectureQuiz({
                    student_id: getActiveStudentId(),
                    lecture_id: lectureId,
                    quiz_id: q.id,
                    selected_option_id: choice,
                  }).then(r => {
                    if (r) setResults(prev => ({ ...prev, [q.id]: r }))
                  }).catch(() => {
                    setQuizError('Sign in to check and save quiz answers.')
                  })
                }}
              >
                Check Answer
              </button>
              {res && (
                <span className={`text-xs font-semibold ${res.is_correct ? 'text-sage' : 'text-clay'}`}>
                  {res.is_correct ? 'Correct!' : 'Not quite —'} {res.explanation}
                </span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
