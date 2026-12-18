import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRight, BookOpen, Captions, Check, ChevronDown, CircleHelp, Clock3, Flag, Lightbulb, Pause, Play, RotateCcw, ShieldCheck, Video, VideoOff } from 'lucide-react'
import { button, chapterAt, chapters, clay, clock, dark, duration, mono, PageHeading, panel, soft, spring, type Preferences } from './studio-ui'

const helpOptions = ['60s Recap', 'Worked Example', 'Quick Hint', '2m Break'] as const
type Help = typeof helpOptions[number]
type Language = 'off' | 'en' | 'kn' | 'hi'
export type LessonAnswers = { choice: number | null, confidence: number | null, teach: string, checked: boolean }
export const noAnswers: LessonAnswers = { choice: null, confidence: null, teach: '', checked: false }
const choices = ['All the marbles in the bag', 'Only the green marbles', 'Only the striped marbles']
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

type FaceReader = new (options: { maxDetectedFaces: number, fastMode: boolean }) => { detect: (video: HTMLVideoElement) => Promise<unknown[]> }
function Camera({ on, change }: { on: boolean, change: (next: boolean) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState('Camera off')
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (!on) { setVisible(false); return }
    let stopped = false, busy = false, stream: MediaStream | undefined, timer: number | undefined
    const stop = () => { stopped = true; window.clearInterval(timer); stream?.getTracks().forEach(track => track.stop()); if (video.current) video.current.srcObject = null }
    const hide = () => { if (document.hidden) { stop(); change(false) } }
    document.addEventListener('visibilitychange', hide)
    async function start() {
      setVisible(false)
      const Detector = (window as Window & { FaceDetector?: FaceReader }).FaceDetector
      if (!Detector || !navigator.mediaDevices?.getUserMedia) { setStatus('Camera paused · face check unavailable in this browser'); return }
      setStatus('Waiting for camera permission…')
      try {
        const reader = new Detector({ maxDetectedFaces: 1, fastMode: true })
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 320 }, height: { ideal: 240 } }, audio: false })
        if (stopped || !video.current) { stop(); return }
        video.current.srcObject = stream
        await video.current.play()
        if (stopped) return
        setStatus('Checking for a visible face…')
        timer = window.setInterval(async () => {
          if (stopped || busy || !video.current || video.current.readyState < 2) return
          busy = true
          try {
            const face = (await reader.detect(video.current)).length > 0
            if (!stopped) { setVisible(face); setStatus(face ? 'Camera on · preview only' : 'Preview paused · face not visible') }
          } catch {
            if (!stopped) { setVisible(false); setStatus('Camera paused · face check unavailable'); stop() }
          } finally { busy = false }
        }, 450)
      } catch { if (!stopped) { setStatus('Camera unavailable · permission or device issue'); stop() } }
    }
    void start()
    return () => { stop(); document.removeEventListener('visibilitychange', hide) }
  }, [on, change])
  return on ? <div className="absolute top-2 right-2 z-10 w-[min(42%,10rem)] rounded-xl border border-[#758779] bg-ink p-1.5 shadow-xl sm:top-4 sm:right-4">
    <div className={`relative aspect-[4/3] overflow-hidden rounded-md bg-[#29342e] ${visible ? 'block' : 'hidden sm:block'}`}>
      <video ref={video} muted playsInline className={`h-full w-full -scale-x-100 object-cover ${visible ? 'opacity-100' : 'opacity-0'}`} />
      {!visible && <VideoOff size={22} className="absolute top-1/2 left-1/2 -translate-1/2 text-[#c4d4ca]" />}
    </div>
    <p role="status" className="p-1 text-xs leading-snug text-[#e3eee6]">{status}</p>
  </div> : null
}

function CheckRail({ answers, setAnswers, broadcast, revision }: {
  answers: LessonAnswers, setAnswers: (v: LessonAnswers) => void, broadcast: number, revision: number
}) {
  const [tab, setTab] = useState(0)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [follow, setFollow] = useState('')
  const [ask, setAsk] = useState('')
  const [qa, setQa] = useState<{ q: string, a: string } | null>(null)
  const [seen, setSeen] = useState(0)
  useEffect(() => { if (revision) setTab(0) }, [revision])
  function answer(question: string) {
    const q = question.trim()
    if (!q) return
    setQa({ q, a: /tree|branch/i.test(q) ? chapters[3].en : /independ|replace|back/i.test(q) ? chapters[1].en : /why|green|strip|conditional|example|chance|probab|marble|count/i.test(q) ? worked : 'The lesson notes don’t answer that directly. Try asking about independent events, counting green marbles, or tree diagrams.' })
    setAsk('')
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
      {broadcast > seen && <div className="mt-4 rounded-xl bg-[#eaf2ed] p-3 text-sm text-sage"><p className="font-semibold">Class check from Teacher Studio</p><p>This sample check is ready below.</p><button type="button" className="min-h-11 underline underline-offset-2" onClick={() => setSeen(broadcast)}>Got it</button></div>}
      <div className="mt-5 flex items-center gap-2 text-sage"><Clock3 size={16}/><span className={mono}>A quick pause</span></div>
      <h2 className="mt-2 text-lg font-semibold leading-snug tracking-[-0.025em]">You know the marble is green. Which group do you count?</h2>
      <fieldset className="mt-3 grid gap-1.5"><legend className="sr-only">Choose an answer</legend>{choices.map((choice, i) => <label key={choice} className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-sm ${answers.choice === i ? 'border-sage bg-[#edf4ef] text-sage' : 'border-line hover:bg-[#f4f6f3]'}`}><input name="marble-choice" type="radio" checked={answers.choice === i} className="size-4 accent-sage" onChange={() => setAnswers({ ...answers, choice: i, checked: false })}/>{choice}</label>)}</fieldset>
      <fieldset className="mt-4"><legend className="text-sm font-semibold">How sure are you?</legend><div className="mt-2 grid grid-cols-4 gap-1.5">
        {[1, 2, 3, 4].map(n => <button key={n} type="button" className={`${button} px-1 font-mono ${answers.confidence !== null && n <= answers.confidence ? 'bg-sage text-white' : 'bg-[#edf1ed] text-sage hover:bg-[#e0eae1]'}`} aria-label={`Confidence ${n} of 4`} aria-pressed={answers.confidence === n} onClick={() => setAnswers({ ...answers, confidence: n })}>{n}</button>)}
      </div><div className="mt-1.5 flex justify-between text-sm text-muted"><span>Guessing</span><span>Very sure</span></div></fieldset>
      <button type="button" disabled={answers.choice === null} onClick={() => setAnswers({ ...answers, checked: true })} className={`${dark} mt-3 w-full disabled:opacity-50`}>Check my answer <ArrowRight size={16}/></button>
      {answers.checked && <p role="status" className="mt-3 text-sm text-sage">{answers.choice === 1 ? 'That’s it. The clue narrows the group to green marbles.' : 'Try counting only the green marbles. The clue rules out the other colors.'}</p>}
      <form onSubmit={event => {
        event.preventDefault()
        if (answers.teach.trim()) setFollow(/green|group|possible|outcome/i.test(answers.teach) ? 'You’ve named the smaller group. How would you explain why the other marbles no longer count?' : 'Try starting with the clue. Which outcomes does it leave in the bag?')
      }} className="mt-5 border-t border-line pt-4">
        <label htmlFor="teach-back" className="text-sm font-semibold">Teach it back</label>
        <textarea id="teach-back" rows={2} maxLength={400} value={answers.teach} onChange={event => { setAnswers({ ...answers, teach: event.target.value }); setFollow('') }} placeholder="In your own words, what changed?" className="mt-2 block w-full resize-y rounded-xl border border-line p-3 text-sm placeholder:text-muted" />
        <button type="submit" disabled={!answers.teach.trim()} className={`${soft} mt-2 w-full disabled:opacity-50`}>Get a follow-up</button>
        {follow && <p role="status" className="mt-3 rounded-xl bg-[#eaf2ed] p-3 text-sm text-sage">{follow}</p>}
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

export default function Classroom({ broadcast, preferences, retainedTime, saveTime, retainedAnswers, saveAnswers, lost }: {
  broadcast: number, preferences: Preferences, retainedTime: number | null, saveTime: (v: number) => void, retainedAnswers: LessonAnswers, saveAnswers: (v: LessonAnswers) => void, lost: (chapter: number) => void
}) {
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
  const chapter = chapterAt(time), current = chapters[chapter]
  const left = Math.max(0, Math.ceil((breakUntil - now) / 1000))
  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => setTime(t => Math.min(duration, t + 1)), 1000)
    return () => window.clearInterval(timer)
  }, [playing])
  useEffect(() => {
    if (time >= duration) setPlaying(false)
    if (preferences.remember) saveTime(time)
  }, [time, preferences.remember, saveTime])
  useEffect(() => {
    if (!breakUntil) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [breakUntil])
  function seek(value: number, count = true) {
    const next = Math.max(0, Math.min(duration, value))
    if (count && next < time) {
      const nextRewinds = rewinds + 1
      setRewinds(nextRewinds)
      if (nextRewinds >= 2 && Date.now() >= snoozed) { setReason('Rewound twice—want a hand?'); setExpanded(true); setHelp(null) }
    }
    setTime(next)
  }
  function chooseHelp(kind: Help) {
    setHelp(kind); setPlaying(false)
    if (kind === '2m Break') { const stamp = Date.now(); setNow(stamp); setBreakUntil(stamp + 120000) }
  }
  function jumpToCheck() {
    setRevision(v => v + 1)
    requestAnimationFrame(() => { const target = document.getElementById('class-tab-0'); target?.scrollIntoView({ block: 'nearest' }); target?.focus({ preventScroll: true }) })
  }
  return <>
    <PageHeading index="03 / Unified Classroom" title="The classroom." subtitle="Probability & uncertainty · Illustrated sample lesson" action={<span className="inline-flex items-center gap-2 rounded-full border border-[#d8e6da] bg-[#edf4ee] px-3 py-2 text-sm font-medium text-sage"><ShieldCheck size={16}/> Private study</span>} />
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,2.15fr)_minmax(305px,1fr)]">
      <div className="min-w-0 space-y-3">
        <section className="overflow-hidden rounded-[23px] border border-[#353d3b] bg-ink p-2 text-white shadow-[0_18px_38px_-25px_#191c1e85] sm:p-3" aria-label="Lecture player">
          <div className="relative isolate aspect-video overflow-hidden rounded-[15px] border border-[#46524c]">
            <LessonArt chapter={chapter} time={time} />
            <div className="absolute inset-0 bg-[linear-gradient(90deg,#191c1e_0%,#191c1ee8_23%,transparent_69%),linear-gradient(0deg,#191c1e_0%,transparent_41%)]" />
            <div className="absolute top-[15%] left-[6%] max-w-[49%]">
              <p className={`${mono} text-[#c3d8c9]`}>Ch. {String(chapter + 1).padStart(2, '0')}</p>
              <AnimatePresence mode="wait" initial={false}><motion.h2 key={current.title} initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring} className="mt-1.5 text-[clamp(1.15rem,4.1vw,3.45rem)] font-semibold leading-[0.98] tracking-[-0.06em] sm:mt-3">{current.title}</motion.h2></AnimatePresence>
              <p className="mt-4 hidden text-sm font-medium text-[#c4d5ca] sm:block">A closer look at chance.</p>
            </div>
            <Camera on={camera} change={setCamera} />
            {lang !== 'off' && <p aria-live="polite" lang={lang} className={`absolute right-3 bottom-2 left-3 mx-auto w-fit max-w-[calc(100%_-_1.5rem)] rounded-lg bg-[#191c1e] px-2.5 py-1.5 text-center text-sm font-medium leading-snug text-white sm:bottom-4 sm:px-4 sm:py-2 ${lang === 'kn' ? 'font-kannada' : lang === 'hi' ? 'font-hindi' : ''}`}>{current[lang]}</p>}
          </div>
          <div className="px-2 pt-2 sm:px-3">
            <div className="relative flex h-11 items-center">
              <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 h-1 rounded-full bg-[#55615c]"><div className="h-full rounded-full bg-[#bce5cc]" style={{ width: `${time / duration * 100}%` }} />{chapters.slice(1).map(c => <i key={c.at} className="absolute top-1/2 h-3 w-[3px] -translate-y-1/2 rounded-full bg-[#e6ebe8] ring-2 ring-ink" style={{ left: `${c.at / duration * 100}%` }} />)}</div>
              <input type="range" min={0} max={duration} step={1} value={time} onChange={event => seek(Number(event.target.value), false)} aria-label="Lesson timeline" aria-valuetext={clock(time)} className="relative h-11 w-full appearance-none rounded-lg bg-transparent text-[#cde9d6] [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#cde9d6] [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#cde9d6]" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-2">
              <div className="flex items-center gap-1">
                <button type="button" aria-label={playing ? 'Pause lecture' : 'Play lecture'} onClick={() => { if (time >= duration) setTime(0); setPlaying(v => !v) }} className="grid size-11 place-items-center rounded-full bg-[#eaf3ec] text-ink hover:bg-[#d0e7d7]">{playing ? <Pause size={18} fill="currentColor"/> : <Play size={17} fill="currentColor"/>}</button>
                <button type="button" title="Rewind 10 seconds" aria-label="Rewind 10 seconds" onClick={() => seek(time - 10)} className="grid size-11 place-items-center rounded-xl hover:bg-[#303b35]"><RotateCcw size={19}/></button>
                <span className="font-mono text-xs tabular-nums text-[#d1ddd5] sm:text-sm">{clock(time)} / {clock(duration)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="flex min-h-11 items-center gap-1.5 rounded-xl border border-[#59665d] px-2 text-sm text-[#e4ede7]"><Captions size={17}/><select aria-label="Caption language" value={lang} onChange={event => setLang(event.target.value as Language)} className="min-h-11 rounded bg-ink text-white"><option value="en">EN</option><option value="kn">KN</option><option value="hi">HI</option><option value="off">Off</option></select></label>
                <button type="button" title="Self-study camera" aria-label="Self-study camera" aria-pressed={camera} className={`grid size-11 place-items-center rounded-xl border ${camera ? 'border-[#bce5cc] text-[#bce5cc]' : 'border-[#59665d] text-white'} hover:bg-[#303b35]`} onClick={() => setCamera(v => !v)}>{camera ? <Video size={18}/> : <VideoOff size={18}/>}</button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-[#404944] pt-2 pb-1">
              <button type="button" className={`${clay} grow rounded-full sm:grow-0 sm:px-5`} onClick={() => { lost(chapter); setPlaying(false); setReason('Let’s find the way back.'); setHelp(null); setExpanded(true) }}><Flag size={16}/> I’m Lost</button>
              <button type="button" className={`${button} grow rounded-full border border-[#59665d] text-[#e4ede7] hover:bg-[#303b35] sm:hidden`} onClick={jumpToCheck}><Clock3 size={16}/> 20s Check</button>
              <div className="hidden min-h-11 items-center gap-2 px-2 text-sm text-[#c3d8c9] sm:flex"><BookOpen size={15}/> {current.short}</div>
            </div>
          </div>
        </section>
        <motion.section layout transition={spring} className={`relative mx-auto overflow-hidden rounded-[24px] border border-[#404b44] bg-ink text-white ${expanded ? 'w-full p-4 sm:p-5' : 'w-fit max-w-full'}`} aria-label="Ambient lesson help">
          <button type="button" aria-expanded={expanded} aria-controls="help-body" onClick={() => { setExpanded(v => !v); if (!expanded && Date.now() < snoozed) setReason('Help is still here if you want it.') }} className={`flex min-h-11 w-full flex-wrap items-center gap-2 rounded-full px-4 py-2 text-left text-sm font-semibold ${expanded ? 'px-1' : 'hover:bg-[#303b35]'}`}><Lightbulb size={18} className="text-[#bce5cc]"/>{expanded ? reason : Date.now() < snoozed ? 'Help snoozed' : 'Help is here when you need it'}<ChevronDown size={16} className={`ml-auto transition-transform ${expanded ? 'rotate-180' : ''}`}/></button>
          <AnimatePresence initial={false}>{expanded && <motion.div id="help-body" initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring}>
            <div className="mt-2 flex flex-wrap gap-2">{helpOptions.map(kind => <button type="button" key={kind} aria-pressed={help === kind} onClick={() => chooseHelp(kind)} className={`${button} border border-[#65776b] ${help === kind ? 'bg-[#eaf3ec] text-ink' : 'text-white hover:bg-[#303b35]'}`}>{kind}</button>)}<button type="button" className={`${button} text-[#c9dbd0] underline underline-offset-4`} onClick={() => { setSnoozed(Date.now() + 120000); setRewinds(0); setExpanded(false) }}>Snooze</button></div>
            {help && <div role={help === '2m Break' ? undefined : 'status'} className="mt-3 rounded-xl bg-[#2b3730] p-3 text-sm leading-relaxed text-[#e1eee5]">{help === 'Worked Example' ? worked : help === 'Quick Hint' ? hint : help === '60s Recap' ? `${current.en} Before counting, say what you know, cross out outcomes that don’t fit, and count only the outcomes still possible.` : <div className="flex flex-wrap items-center gap-3"><span className="font-mono tabular-nums" aria-label="Time remaining">{clock(left)}</span><span>{left ? 'Take a breath. The lesson is paused.' : 'Ready when you are.'}</span><button type="button" className={`${button} bg-white text-ink`} onClick={() => { setBreakUntil(0); setHelp(null); if (time >= duration) setTime(0); setPlaying(true) }}>Resume lesson</button></div>}</div>}
          </motion.div>}</AnimatePresence>
        </motion.section>
        <section aria-label="Lecture chapters" className={`${panel} flex flex-wrap gap-1 p-2`}>
          {chapters.map((c, i) => <button type="button" key={c.at} aria-pressed={i === chapter} className={`${button} grow justify-start gap-1.5 px-2 ${i === chapter ? 'bg-[#eaf2ed] text-sage' : 'text-muted hover:bg-[#f1f4f0]'}`} onClick={() => seek(c.at)}><span className="font-mono text-xs tabular-nums">{clock(c.at)}</span>{c.short}</button>)}
        </section>
      </div>
      <CheckRail broadcast={broadcast} revision={revision} answers={answers} setAnswers={v => { setAnswers(v); if (preferences.answers) saveAnswers(v) }} />
    </div>
    <details className={`${panel} group mt-5 px-4 sm:px-5`}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-xl text-sm font-semibold [&::-webkit-details-marker]:hidden">Technical Details <ChevronDown size={17} className="group-open:rotate-180"/></summary>
      <p className="border-t border-line py-4 text-sm leading-relaxed text-muted">This illustrated lesson and its caption tracks run in this tab. Rewind nudges count only while this page is open. Camera preview is optional, asks for no microphone access, and never records or uploads video. Preview pauses if your face isn’t visible or the browser can’t check for a face. Nothing from this player appears in the Teacher Studio.</p>
    </details>
  </>
}
