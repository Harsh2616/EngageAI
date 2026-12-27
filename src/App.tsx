import { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import * as Switch from '@radix-ui/react-switch'
import { Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, Check,
  ChevronDown, ChevronLeft, ChevronRight, Compass, Flag, GraduationCap, Layers3, LockKeyhole,
  LogOut, Play, QrCode, Radio, RotateCcw, Share2, ShieldCheck, Trash2, VideoOff, X,
} from 'lucide-react'
import Classroom, { noAnswers, type LessonAnswers } from './Classroom'
import LiveLab from './LiveLab'
import TeacherStudio from './TeacherStudio'
import PrivacyStudio from './PrivacyStudio'
import AdminStudio from './AdminStudio'
import LoginStudio, { defaultConsentPrefs, type ConsentPrefs } from './LoginStudio'
import JoinPage from './JoinPage'
import SidecarStudio from './SidecarStudio'
import { OnboardingTour } from './components/OnboardingTour'
import { defaultRouteForRole, useAuth } from './context/AuthContext'
import { defaults, roles, type Preferences, type Role } from './studio-ui'
import {
  correctEngagement,
  fetchEngagement,
  getActiveStudentId,
  type CompassState,
  type EngagementOverviewResponse,
} from './services/api'

const spring = { type: 'spring', stiffness: 235, damping: 27 } as const
const mono = 'font-mono text-xs font-medium tracking-[0.1em] uppercase'
const btn = 'inline-flex min-h-11 items-center justify-center gap-2.5 rounded-xl px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50'
const primary = `${btn} bg-ink text-white hover:bg-[#353a3c]`
const secondary = `${btn} border border-line bg-white hover:bg-[#eef1ed]`
const panel = 'rounded-[20px] border border-line bg-white'
const focus = 'outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2 focus-visible:ring-offset-ink'

const charter = [
  { icon: VideoOff, title: 'Camera off by default', body: 'Learning doesn’t need a lens.' },
  { icon: LockKeyhole, title: 'Zero video saved', body: 'Nothing recorded. Nothing stored.' },
  { icon: ShieldCheck, title: 'No penalty without camera', body: 'Opting out never holds you back.' },
  { icon: GraduationCap, title: 'Never for grading', body: 'A companion, not a scorekeeper.' },
]
const signals = [
  { label: 'On Track', effort: 78, understanding: 83, color: '#bce5cc', ink: '#386756', message: 'The idea is clicking. Keep going at your own pace.' },
  { label: 'Stuck but Trying', effort: 81, understanding: 35, color: '#f1c685', ink: '#825100', message: 'You’re putting in the effort. Try revisiting the example.' },
  { label: 'Drifting', effort: 31, understanding: 29, color: '#efad95', ink: '#9a4023', message: 'A pause might help. Pick one moment to go back to.' },
  { label: 'Coasting', effort: 36, understanding: 75, color: '#c3d8e7', ink: '#38596e', message: 'This seems familiar. Try explaining it in your own words.' },
  { label: 'Not Enough Evidence', effort: null, understanding: null, color: '#d3d9d5', ink: '#505852', message: 'There’s too little here to draw a conclusion.' },
] as const
const courses = [
  { name: 'AI-101 Artificial Intelligence', done: 0, total: 5, pct: 0, lectureId: 'lec-ai-01' },
  { name: 'ML-201 Machine Learning',        done: 0, total: 5, pct: 0, lectureId: 'lec-ml-01' },
  { name: 'DL-301 Deep Learning',           done: 0, total: 5, pct: 0, lectureId: 'lec-dl-01' },
  { name: 'CV-401 Computer Vision',         done: 0, total: 5, pct: 0, lectureId: 'lec-cv-01' },
  { name: 'NLP-501 NLP',                    done: 0, total: 5, pct: 0, lectureId: 'lec-nlp-01' },
] as const
const courseFallbackLectureIds = ['lec-ai-01', 'lec-ml-01', 'lec-dl-01', 'lec-cv-01', 'lec-nlp-01'] as const

const researchMetrics = [
  { label: 'Highly Engaged', score: '0.84', risk: '11% · Low', hint: 'Steady playback & checks', bg: '#386756', text: '#ffffff' },
  { label: 'Moderate', score: '0.57', risk: '35% · Medium', hint: 'Pause & replay spikes', bg: '#825100', text: '#ffffff' },
  { label: 'Disengaged', score: '0.31', risk: '62% · High', hint: 'Extended idle window', bg: '#9a4023', text: '#ffffff' },
  { label: 'Moderate', score: '0.68', risk: '22% · Low', hint: 'Fast playback pace', bg: '#38596e', text: '#ffffff' },
  { label: 'Not enough evidence', score: '—', risk: '—', hint: 'Awaiting 10s window', bg: '#505852', text: '#ffffff' },
] as const
const signalToCompass: CompassState[] = ['On Track', 'Stuck but Trying', 'Drifting', 'On Track', 'Needs Check-In']
const compassToSignal: Record<CompassState, number> = {
  'On Track': 0,
  'Deep Focus': 0,
  'Stuck but Trying': 1,
  'Drifting': 2,
  'Needs Check-In': 4,
}
const concepts = [
  { time: '02:10', title: 'One marble at a time', signal: 0, note: 'Start by counting the outcomes you want, then divide by the number of equally likely outcomes.' },
  { time: '08:24', title: 'Independent events', signal: 3, note: 'Two events are independent when knowing one happened doesn’t change the probability of the other.' },
  { time: '14:32', title: 'Conditional probability', signal: 1, note: 'Once you know event B happened, only outcomes in B are possible. Divide the outcomes shared by A and B by the outcomes in B.' },
  { time: '18:06', title: 'Reading a tree diagram', signal: 2, note: 'Multiply probabilities as you follow a branch. Add the probabilities of paths that lead to the same outcome.' },
  { time: '24:10', title: 'Putting it together', signal: 0, note: 'Before calculating, ask: did the new information change the set of possible outcomes?' },
]
const flashcards = [
  { q: 'What changes when you condition on event B?', a: 'Your set of possible outcomes shrinks to just the outcomes where B happened.' },
  { q: 'When are two events independent?', a: 'When knowing that one event happened doesn’t change the probability of the other.' },
]

function BrandMark() {
  return <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-ink text-[#d2f0dc]">
    <svg viewBox="0 0 24 24" className="size-[22px]" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.3" stroke="currentColor" strokeOpacity=".65"/><path d="m15.9 8.1-2 5.8-5.8 2 2-5.8 5.8-2Z" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="#191c1e"/></svg>
  </span>
}

function getNavItems(role: Role | null): { label: string; to: string }[] {
  if (role === 'Student') {
    return [
      { label: 'Home', to: '/' },
      { label: 'Companion', to: '/companion' },
      { label: 'Classroom', to: '/classroom' },
      { label: 'My Privacy', to: '/privacy' },
    ]
  }
  if (role === 'Teacher') {
    return [
      { label: 'Home', to: '/' },
      { label: 'Teacher Studio', to: '/teacher' },
    ]
  }
  if (role === 'Admin') {
    return [
      { label: 'Home', to: '/' },
      { label: 'Admin & Fairness', to: '/admin' },
    ]
  }
  return [
    { label: 'Home', to: '/' },
    { label: 'Join Class', to: '/join' },
    { label: 'Sign in', to: '/login' },
  ]
}

function Header({ low, setLow, navigateTo }: {
  low: boolean
  setLow: (low: boolean) => void
  navigateTo: (path: string) => void
}) {
  const { user, signOut } = useAuth()
  const location = useLocation()
  const navItems = getNavItems(user?.role ?? null)

  function isActivePath(to: string): boolean {
    if (to === '/') return location.pathname === '/'
    return location.pathname === to || location.pathname.startsWith(`${to}/`)
  }

  return <header className="mx-auto max-w-[1376px] px-4 pt-5 sm:px-8 lg:pt-7">
    {user && <OnboardingTour role={user.role.toLowerCase() as 'student' | 'teacher' | 'admin'} />}
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[26px] border border-line bg-white px-3 py-2 shadow-[0_4px_18px_#191c1e06] sm:px-5 xl:rounded-full">
      <button type="button" className="inline-flex min-h-11 items-center gap-2.5 rounded-xl pr-2 text-[19px] font-bold tracking-[-0.055em]" onClick={() => navigateTo('/')}><BrandMark />EngageAI</button>
      <nav aria-label="Main navigation" className="order-last flex w-full flex-wrap items-center gap-0.5 border-t border-line pt-1 xl:order-none xl:w-auto xl:border-0 xl:pt-0">
        {navItems.map(item => (
          <button
            type="button"
            key={item.to}
            aria-current={isActivePath(item.to) ? 'page' : undefined}
            onClick={() => navigateTo(item.to)}
            className={`min-h-11 rounded-full px-2.5 text-sm font-medium transition-colors sm:px-4 ${isActivePath(item.to) ? 'bg-[#eef1ee] text-ink' : 'text-muted hover:bg-[#f3f5f2]'}`}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <div className="flex flex-wrap items-center gap-x-3 sm:gap-x-4">
        <Switch.Root checked={low} onCheckedChange={setLow} aria-label="Low-Data mode" className="group inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium">
          <span className="relative h-[19px] w-[34px] rounded-full bg-[#c9cecb] transition-colors group-data-[state=checked]:bg-sage"><Switch.Thumb className="absolute top-[3px] left-[3px] size-[13px] rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-[15px]"/></span><span>Low-Data</span>
        </Switch.Root>
        {user ? (
          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-line bg-[#f8f9f7] px-3 py-1.5 text-xs font-semibold text-ink sm:inline-flex">
              {user.userName} · {user.role}
            </span>
            <button
              type="button"
              onClick={() => { signOut(); navigateTo('/') }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-xs font-semibold text-muted hover:bg-[#f3f5f2] hover:text-ink"
            >
              <LogOut size={14} /> Sign out
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => navigateTo('/login')}
            className="inline-flex min-h-11 items-center rounded-full border border-line bg-[#f8f9f7] px-3.5 text-sm font-semibold text-ink hover:bg-[#eef1ed]"
          >
            Sign in &amp; consent
          </button>
        )}
      </div>
    </div>
  </header>
}

function DemoRoleSwitcherBanner({ navigateTo }: { navigateTo: (path: string) => void }) {
  const { user, demoEnabled, demoBannerError, switchingRole, switchDemoRole } = useAuth()
  if (!demoEnabled || !user?.isDemo) return null

  return (
    <div className="mx-auto mt-3 max-w-[1376px] px-4 sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#d7e5db] bg-[#eef5ef] px-3.5 py-2 text-xs text-ink">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`${mono} text-sage`}>Demo Role Switcher</span>
          <span className="text-muted">Switch authenticated demo workspace:</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {roles.map(r => {
            const activeRole = user?.role === r
            return (
              <button
                key={r}
                type="button"
                disabled={switchingRole !== null}
                aria-pressed={activeRole}
                onClick={async () => {
                  const next = await switchDemoRole(r)
                  if (next) navigateTo(defaultRouteForRole(next))
                }}
                className={`min-h-9 rounded-full px-3 text-xs font-semibold transition-colors ${
                  activeRole
                    ? 'bg-ink text-white'
                    : 'border border-line bg-white text-ink hover:bg-[#f3f5f2]'
                } disabled:opacity-60`}
              >
                {switchingRole === r ? `Signing in…` : r}
              </button>
            )
          })}
        </div>
        {demoBannerError && (
          <p role="alert" className="basis-full text-xs font-medium text-clay">
            {demoBannerError}
          </p>
        )}
      </div>
    </div>
  )
}

function ProtectedRoute({
  allowRoles,
  children,
}: {
  allowRoles?: Role[]
  children: React.ReactElement
}) {
  const { user } = useAuth()
  const location = useLocation()

  if (!user) {
    return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />
  }
  if (allowRoles && !allowRoles.includes(user.role)) {
    return <Navigate to={defaultRouteForRole(user.role)} replace />
  }
  return children
}

function CompassPlot({ signal, animate }: { signal: number, animate: boolean }) {
  const { effort, understanding, color } = signals[signal]
  const x = understanding === null ? 250 : 250 + (understanding - 50) * 2.35
  const y = effort === null ? 160 : 160 - (effort - 50) * 2.35
  return <svg viewBox="0 0 500 310" className="mx-auto block w-full max-w-[510px]" role="img" aria-label={effort === null ? 'Not enough evidence to plot a position' : `Effort ${effort} of 100, understanding ${understanding} of 100`}>
    <g stroke="#333a3b" strokeWidth="1">
      <path d="M48 59H452M48 109H452M48 210H452M48 260H452M99 34V283M149 34V283M350 34V283M401 34V283" strokeDasharray="2 5" />
      {[34, 64, 94, 124].map(r => <circle key={r} cx="250" cy="160" r={r} fill={r === 124 ? '#242a2a' : 'none'} fillOpacity=".55" />).reverse()}
      <path d="M48 160H452M250 29V283" stroke="#515a58" />
      <path d="m246 36 4-7 4 7m191 120 7 4-7 4" fill="none" stroke="#7c8a84" />
    </g>
    <g stroke="#626e69">
      {Array.from({ length: 72 }, (_, i) => {
        const angle = i * Math.PI / 36, inner = i % 6 === 0 ? 116 : 120
        return <line key={i} x1={250 + inner * Math.cos(angle)} y1={160 + inner * Math.sin(angle)} x2={250 + 124 * Math.cos(angle)} y2={160 + 124 * Math.sin(angle)} opacity={i % 6 === 0 ? 1 : .52} />
      })}
    </g>
    <g fill="#b2beb7" fontFamily="IBM Plex Mono, monospace" fontSize="13" letterSpacing=".75">
      <text x="250" y="19" textAnchor="middle">EFFORT</text>
      <text x="447" y="303" textAnchor="end">UNDERSTANDING</text>
      <text x="60" y="67">STUCK</text><text x="440" y="67" textAnchor="end">ON TRACK</text>
      <text x="60" y="253">DRIFTING</text><text x="440" y="253" textAnchor="end">COASTING</text>
    </g>
    <circle cx="250" cy="160" r="3" fill="#8e9e95" />
    {effort !== null && <>
      <motion.path initial={false} animate={{ d: `M250 160 H${x} V${y}` }} transition={animate ? spring : { duration: 0 }} fill="none" stroke={color} strokeOpacity=".65" strokeDasharray="4 4" />
      <motion.g initial={false} animate={{ x, y }} transition={animate ? spring : { duration: 0 }}>
        <circle r="23" fill={color} fillOpacity=".09" />
        <circle r="15" fill={color} fillOpacity=".12" stroke={color} strokeOpacity=".55" />
        <circle r="6" fill={color} />
        <circle r="2" fill="#293632" />
      </motion.g>
    </>}
  </svg>
}

function Instrument({ signal, onChange, low, home = false, research = false, liveMetric }: {
  signal: number, onChange: (n: number) => void, low: boolean, home?: boolean, research?: boolean,
  liveMetric?: { label: string; score: string; risk: string } | null
}) {
  const current = signals[signal]
  const fallbackMetric = researchMetrics[signal]
  const metric = liveMetric
    ? { ...fallbackMetric, label: liveMetric.label, score: liveMetric.score, risk: liveMetric.risk }
    : fallbackMetric
  const stepper = <div className="flex shrink-0 items-center gap-0.5">
    <button type="button" className={`grid size-11 place-items-center rounded-lg text-[#e2ece5] hover:bg-[#3b4942] ${focus}`} aria-label="Previous learning state" onClick={() => onChange((signal + 4) % 5)}><ChevronLeft size={18} /></button>
    <span className="text-xs font-mono tabular-nums text-[#d0d9d3]">{String(signal + 1).padStart(2, '0')} / 05</span>
    <button type="button" className={`grid size-11 place-items-center rounded-lg text-[#e2ece5] hover:bg-[#3b4942] ${focus}`} aria-label="Next learning state" onClick={() => onChange((signal + 1) % 5)}><ChevronRight size={18} /></button>
  </div>
  return <section aria-label="Learning Compass" className="relative flex min-w-0 flex-col overflow-hidden rounded-[23px] border border-[#343b3b] bg-ink text-white shadow-[0_18px_38px_-25px_#191c1e85]">
    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_52%,#27332f_0%,transparent_68%)]" />
    <div className="relative flex flex-wrap items-start justify-between gap-2 px-4 pt-5 sm:px-7 sm:pt-6">
      <div>
        <div className={`mb-1.5 flex items-center gap-2 text-[#bac9c0] ${mono}`}><Activity size={14} />{home ? 'Interactive preview' : 'Session instrument'}</div>
        <h2 className="text-xl font-semibold tracking-[-0.035em] sm:text-2xl">Learning Compass</h2>
      </div>
      <span className={`mt-0.5 inline-flex min-h-7 items-center gap-2 rounded-full border border-[#46564e] bg-[#25332d] px-2.5 text-[#d9ecdf] ${mono}`}><span className="size-1.5 rounded-full bg-[#a9dfbb]" /> {low ? 'Low-data' : 'Private sync'}</span>
    </div>
    <div className="relative px-1 pt-2 pb-3 sm:px-5 sm:pt-4 sm:pb-4"><CompassPlot signal={signal} animate={!low} /></div>
    <div className="relative mx-3 mb-3 rounded-[14px] border border-[#414a47] bg-[#252b2b] py-2 pr-2 pl-3.5 sm:mx-5 sm:mb-5 sm:py-2.5 sm:pl-4">
      {research ? <div className="space-y-3 py-1 pr-1.5">
        <div aria-live="polite" className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1">
            <span className={`text-[#bac9c0] ${mono}`}>3-Class Label</span>
            <div><span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: metric.bg, color: metric.text }}>{metric.label}</span></div>
            <span className="text-xs text-[#d0d9d3]">vs. Moderate / Disengaged</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className={`text-[#bac9c0] ${mono}`}>Continuous Score</span>
            <span className="text-xl font-semibold tracking-[-0.03em] tabular-nums text-white">{metric.score}</span>
            <span className="text-xs tabular-nums text-[#d0d9d3]">Scale 0.00 – 1.00</span>
          </div>
          <div className="flex flex-col gap-1">
            <span className={`text-[#bac9c0] ${mono}`}>2-Min Drop Risk</span>
            <span className="text-xl font-semibold tracking-[-0.03em] tabular-nums text-white">{metric.risk}</span>
            <span className="text-xs text-[#d0d9d3]">{metric.hint}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#3b4341] pt-1.5">
          <span className="text-xs text-[#bac9c0]">Compass state: <strong className="font-semibold text-white">{current.label}</strong></span>
          {stepper}
        </div>
      </div> : <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div aria-live="polite" className="min-w-0 flex-1 basis-44 py-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold" style={{ color: current.color }}><span className="size-2 shrink-0 rounded-full bg-current" />{current.label}</div>
          <p className="mt-1 text-sm leading-snug text-[#d0d9d3]">{current.message}</p>
        </div>
        {stepper}
      </div>}
    </div>
  </section>
}

function Charter() {
  return <section className="border-t border-line pt-6" aria-labelledby="charter-title">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 id="charter-title" className={`inline-flex items-center gap-2 text-sage ${mono}`}><ShieldCheck size={17} /> The Privacy Charter</h2>
      <span className="text-sm text-muted">Yours by design. Not an afterthought.</span>
    </div>
    <div className="grid overflow-hidden rounded-[20px] border border-line bg-white sm:grid-cols-2 lg:grid-cols-4">
      {charter.map(({ icon: Icon, title, body }, index) => <div key={title} className={`flex min-w-0 items-start gap-3 px-4 py-5 xl:px-5 ${index ? 'border-t border-line' : ''} ${index % 2 ? 'sm:border-l sm:border-t-0' : ''} ${index ? 'lg:border-l lg:border-t-0' : ''}`}><span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-[#eaf2ed] text-sage"><Icon size={18} strokeWidth={1.7} /></span><div><h3 className="text-sm font-semibold leading-5">{title}</h3><p className="mt-1 text-sm leading-5 text-muted">{body}</p></div></div>)}
    </div>
  </section>
}

function Home({ navigateTo, preview, setPreview, low }: { navigateTo: (path: string) => void, preview: number, setPreview: (i: number) => void, low: boolean }) {
  const { user } = useAuth()
  const [joinCode, setJoinCode] = useState('')
  const primaryPath = user ? defaultRouteForRole(user.role) : '/companion'
  const primaryLabel = user?.role === 'Teacher' ? 'Open Teacher Studio' : user?.role === 'Admin' ? 'Open Admin Studio' : 'Open Companion'

  return <>
    <section className="grid items-center gap-9 pb-9 lg:grid-cols-[minmax(0,0.94fr)_minmax(0,1.06fr)] lg:gap-10 lg:pb-12">
      <div className="min-w-0 lg:pb-2">
        <div className={`mb-6 inline-flex items-center gap-2 rounded-full border border-[#dce8df] bg-[#eef5ef] px-3 py-2 text-sage ${mono}`}><Compass size={15} /> A private learning companion</div>
        <motion.h1 initial={low ? false : { opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={spring} className="text-[clamp(2.8rem,6vw,4.55rem)] font-semibold leading-[1.01] tracking-[-0.064em]">
          Find the moment<br className="hidden sm:block" /> <span className="text-sage">you got lost.</span>
        </motion.h1>
        <p className="mt-6 max-w-[410px] text-[17px] leading-[1.7] text-muted sm:text-lg">EngageAI helps you get back on track with the right moment to revisit, without watching you or grading you.</p>
        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" onClick={() => navigateTo(primaryPath)} className={`${primary} min-h-13 px-5`}>{primaryLabel} <ArrowUpRight size={17} /></button>
          <button type="button" onClick={() => navigateTo(user?.role === 'Student' ? '/privacy' : '/login')} className={`${secondary} min-h-13 px-5`}><ShieldCheck size={17} className="text-sage" /> How privacy works</button>
        </div>

        <form
          onSubmit={event => {
            event.preventDefault()
            const cleaned = joinCode.trim().toUpperCase()
            navigateTo(cleaned ? `/join/${encodeURIComponent(cleaned)}` : '/join')
          }}
          className="mt-6 flex max-w-md flex-wrap items-center gap-2 rounded-2xl border border-line bg-white p-2"
        >
          <QrCode size={18} className="ml-2 shrink-0 text-sage" aria-hidden="true" />
          <input
            type="text"
            aria-label="Join with 6-digit class code"
            maxLength={12}
            value={joinCode}
            onChange={e => setJoinCode(e.target.value.toUpperCase())}
            placeholder="6-digit class code (e.g. CS204A)"
            className="min-h-10 min-w-44 flex-1 bg-transparent px-2 font-mono text-xs font-semibold tracking-[0.12em] text-ink uppercase outline-none placeholder:font-sans placeholder:tracking-normal placeholder:font-normal placeholder:normal-case placeholder:text-muted"
          />
          <button type="submit" className={`${secondary} min-h-10 px-3.5 text-xs`}>Join class <ArrowRight size={14} /></button>
        </form>

        <p className="mt-5 flex items-center gap-2 text-sm text-muted"><span className="size-1.5 rounded-full bg-sage" /> No camera. No judgment. Just a way back.</p>
      </div>
      <Instrument signal={preview} onChange={setPreview} low={low} home />
    </section>
    <Charter />
  </>
}

function Journey({ point, corrections, choose, journeyPoints }: {
  point: number
  corrections: Record<number, number>
  choose: (i: number) => void
  journeyPoints?: EngagementOverviewResponse['concept_journey']
}) {
  const items = journeyPoints?.length
    ? journeyPoints.map((jp, i) => ({
        time: jp.time_label,
        title: jp.title,
        effort: jp.effort ?? signals[corrections[i] ?? concepts[i]?.signal ?? 4].effort,
        understanding: jp.understanding ?? signals[corrections[i] ?? concepts[i]?.signal ?? 4].understanding,
      }))
    : concepts.map((c, i) => {
        const sig = signals[corrections[i] ?? c.signal]
        return { time: c.time, title: c.title, effort: sig.effort, understanding: sig.understanding }
      })
  const active = items[point] ?? items[0]
  const safePoint = Math.min(point, Math.max(0, items.length - 1))
  const xFor = (i: number) => (items.length > 1 ? 40 + (i * 520) / (items.length - 1) : 300)
  const stepHalf = items.length > 1 ? 260 / (items.length - 1) : 0
  const graph = (key: 'effort' | 'understanding') => {
    const positions = items.map((s, i) => ({
      x: xFor(i),
      y: s[key] === null ? null : 126 - (s[key] ?? 0) * 1.02,
    }))
    const d = positions.map((p, i) => {
      const prev = positions[i - 1]
      if (p.y === null) return ''
      if (!prev || prev.y === null) return `M ${p.x} ${p.y}`
      return `C ${prev.x + stepHalf} ${prev.y}, ${p.x - stepHalf} ${p.y}, ${p.x} ${p.y}`
    }).join(' ')
    return { d, positions }
  }
  return <section className={`${panel} p-4 sm:p-6`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className={`${mono} text-sage`}>02 / Across the lesson</p><h2 className="mt-1 text-2xl font-semibold tracking-[-0.04em]">Concept Journey</h2></div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted"><span className="flex items-center gap-2"><i className="h-1 w-4 rounded bg-sage" />Understanding</span><span className="flex items-center gap-2"><i className="h-1 w-4 rounded bg-clay" />Effort</span></div>
    </div>
    <div className="mt-5 grid items-center gap-5 lg:grid-cols-[minmax(0,2.1fr)_minmax(230px,1fr)]">
      <div className="min-w-0">
        <svg viewBox="0 0 600 140" className="block w-full" role="img" aria-label={`Effort and understanding across ${items.length} lesson moments. Select a timestamp for exact values.`}>
          {[24, 75, 126].map(y => <path key={y} d={`M40 ${y}H560`} stroke="#dce3df" strokeDasharray="4 5" />)}
          <path d={`M${xFor(safePoint)} 16V126`} stroke="#9baaa1" strokeDasharray="4 4" />
          {(['effort', 'understanding'] as const).map((key, index) => {
            const { d, positions } = graph(key), color = index ? '#386756' : '#9a4023'
            return <g key={key}><path d={d} fill="none" stroke={color} strokeWidth="13" opacity=".12" strokeLinecap="round"/><path d={d} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"/>{positions.map((p, i) => p.y === null ? null : <circle key={i} cx={p.x} cy={p.y} r={i === safePoint ? 6 : 3.5} fill={color} stroke="white" strokeWidth="1.5" />)}</g>
          })}
        </svg>
        <div className="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))` }}>
          {items.map((c, i) => <button type="button" key={`${c.time}-${i}`} onClick={() => choose(i)} aria-label={`${c.time}, ${c.title}`} aria-pressed={i === safePoint} className={`min-h-11 rounded-lg px-0.5 font-mono text-xs tabular-nums sm:text-sm ${i === safePoint ? 'bg-[#eaf2ed] font-semibold text-sage' : 'text-muted hover:bg-[#f3f5f2]'}`}>{c.time}</button>)}
        </div>
      </div>
      <div className="rounded-2xl border border-line bg-[#f7f8f6] p-4">
        <p className="text-sm font-semibold">{active?.title ?? concepts[point]?.title ?? 'Lesson step'}</p>
        {(['understanding', 'effort'] as const).map((key, i) => <div key={key} className="mt-3">
          <div className="mb-1 flex items-center justify-between gap-2 text-sm text-muted"><span className="capitalize">{key}</span><span className="font-mono tabular-nums">{active[key] === null ? 'No estimate' : `${active[key]} / 100`}</span></div>
          <div className="h-2 overflow-hidden rounded-full bg-[#e2e7e3]"><div className={`h-full rounded-full transition-[width] ${i ? 'bg-clay' : 'bg-sage'}`} style={{ width: `${active[key] ?? 0}%` }} /></div>
        </div>)}
      </div>
    </div>
  </section>
}

function Companion({ active, deleted, setActive, restart, low, point, signal, corrections, choose, changeSignal, open, reviewed, course, onSelectCourse, shared, setShared, research, setResearch, researchMode, engagement, onJoinCode }: {
  active: boolean, deleted: boolean, setActive: (v: boolean) => void, restart: () => void, low: boolean, point: number,
  signal: number, corrections: Record<number, number>, choose: (i: number) => void, changeSignal: (i: number) => void, open: (modal: Modal) => void, reviewed: boolean,
  course: number, onSelectCourse: (index: number, lectureId: string) => void, shared: boolean, setShared: (v: boolean) => void,
  research: boolean, setResearch: (v: boolean) => void, researchMode: boolean,
  engagement: EngagementOverviewResponse | null, onJoinCode: (code: string) => void
}) {
  const [joinInput, setJoinInput] = useState('')
  const reviewDate = new Date()
  reviewDate.setDate(reviewDate.getDate() + 2)
  const date = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(reviewDate)
  const courseList = engagement?.courses?.length
    ? engagement.courses.map((c, idx) => ({
        name: `${c.code} ${c.title}`,
        done: c.concepts_mastered,
        total: c.concepts_total,
        pct: c.mastery_pct,
        lectureId: c.default_lecture_id ?? courseFallbackLectureIds[idx] ?? 'lec-cs204-12',
      }))
    : courses.map(c => ({ ...c }))
  const selectedCourse = courseList[course] ?? courseList[0]
  const recapList = engagement?.recap_pack?.length
    ? engagement.recap_pack.slice(0, 3).map(r => ({ chapter: r.chapter_index, time: r.timestamp_label, title: r.title }))
    : [1, 2, 3].map(i => ({ chapter: i, time: concepts[i].time, title: concepts[i].title }))
  const ladderText = engagement?.e1_e5_ladder?.length
    ? engagement.e1_e5_ladder.map(s => `${s.step.split(' ')[0]} (${s.f1_score.toFixed(2)})`).join(' → ')
    : 'E1 Playback (0.68 F1) → E2 Checks (0.74) → E3 Gaze (0.79) → E4 Coding Lab (0.82) → E5 Fusion (0.85 F1).'
  const benchmarkText = engagement?.benchmark_note || 'Calibrated on DAiSEE & OULAD reference splits; live demo uses camera-free or on-device cues.'
  const storedFieldsText = engagement?.stored_10s_fields?.length
    ? `${engagement.stored_10s_fields.join(', ')}.`
    : 'window_id, timestamp, visual_score, playback_score, interaction_score, confidence, occluded_flag.'

  const isBackendEmpty = engagement !== null && !engagement.has_data
  const effectiveSignal =
    engagement?.has_data && engagement.compass_state
      ? (corrections[point] ?? compassToSignal[engagement.compass_state])
      : signal
  const liveMetric = engagement && engagement.has_data && engagement.compass_state && engagement.continuous_score !== null && effectiveSignal === compassToSignal[engagement.compass_state]
    ? { label: engagement.research_label ?? 'Pending', score: engagement.continuous_score.toFixed(2), risk: engagement.drop_risk_label ?? 'Pending' }
    : isBackendEmpty
      ? { label: 'Awaiting Data', score: '—', risk: 'No windows yet' }
      : null

  return <>
    <div className="mb-7 flex flex-wrap items-end justify-between gap-5">
      <div><p className={`${mono} text-sage`}>01 / Student Companion</p><h1 className="mt-2 text-[clamp(2.45rem,5vw,3.5rem)] font-semibold leading-tight tracking-[-0.055em]">Your learning compass.</h1><p className="mt-2 text-muted">{active ? `${selectedCourse.name} · Active lesson` : 'A private place to pick up where you left off.'}</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <form
          onSubmit={event => {
            event.preventDefault()
            if (joinInput.trim()) onJoinCode(joinInput.trim().toUpperCase())
          }}
          className="flex items-center gap-1.5 rounded-full border border-line bg-white p-1 pl-3"
        >
          <QrCode size={15} className="text-sage" aria-hidden="true" />
          <input
            type="text"
            aria-label="Join class code"
            maxLength={12}
            value={joinInput}
            onChange={e => setJoinInput(e.target.value.toUpperCase())}
            placeholder="Join code…"
            className="w-28 bg-transparent font-mono text-xs font-semibold text-ink uppercase outline-none placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-muted"
          />
          <button type="submit" className={`${secondary} min-h-9 rounded-full px-3 text-xs`}>Join</button>
        </form>

        {researchMode && (
          <>
            <div role="tablist" aria-label="Compass view mode" className="flex flex-wrap gap-1 rounded-full border border-line bg-white p-1">
              {([['Companion View', false], ['3-Class Research View', true]] as const).map(([label, value]) => <button type="button" key={label} role="tab" aria-selected={research === value} onClick={() => setResearch(value)} className={`min-h-11 rounded-full px-4 text-sm font-semibold transition-colors ${research === value ? 'bg-ink text-white' : 'text-muted hover:bg-[#eef1ed]'}`}>{label}</button>)}
            </div>
            <div aria-label="Session preview state" role="group" className="flex flex-wrap gap-1 rounded-full border border-line bg-white p-1">
              {[true, false].map(value => <button type="button" key={String(value)} aria-pressed={value === active} disabled={value && deleted} onClick={() => setActive(value)} className={`min-h-11 rounded-full px-4 text-sm font-semibold ${value === active ? 'bg-ink text-white' : 'text-muted hover:bg-[#eef1ed]'} disabled:opacity-50`}>{value ? 'Active' : 'Honest empty state'}</button>)}
            </div>
          </>
        )}
      </div>
    </div>
    {(!active || isBackendEmpty) ? <section className={`${panel} flex min-h-84 flex-col items-center justify-center px-5 py-12 text-center`}>
      <span className="mb-4 grid size-14 place-items-center rounded-2xl bg-[#eaf2ed] text-sage"><Compass size={27} /></span>
      <h2 className="text-3xl font-semibold tracking-[-0.04em]">{deleted ? 'Session cleared.' : 'Nothing to infer yet.'}</h2>
      <p className="mt-3 max-w-md text-muted">{deleted ? 'Your session and corrections were removed.' : `There are no 10-second learning windows recorded for ${selectedCourse.name} yet. Complete a check in Classroom or Sidecar to generate your Compass.`}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {deleted ? (
          <button type="button" className={secondary} onClick={restart}>Load a fresh sample <ArrowRight size={17} /></button>
        ) : (
          <button type="button" className={primary} onClick={() => onJoinCode('CS204A')}>Join a class session <ArrowRight size={17} /></button>
        )}
      </div>
    </section> : <div className="space-y-5">
      <section aria-label="Cross-Course Record" className={`${panel} flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3 sm:px-5`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`${mono} mr-1 text-muted`}>Cross-Course Record</span>
          {courseList.map((item, i) => (
            <button
              key={item.name}
              type="button"
              aria-pressed={i === course}
              onClick={() => onSelectCourse(i, item.lectureId)}
              className={`min-h-11 rounded-full px-3.5 text-sm font-medium transition-colors ${i === course ? 'bg-ink text-white' : 'border border-line bg-[#f8f9f7] text-muted hover:bg-[#eef1ed]'}`}
            >
              {item.name}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm tabular-nums text-ink">{selectedCourse.name} · {selectedCourse.done}/{selectedCourse.total} concepts mastered ({selectedCourse.pct}%)</span>
          <Switch.Root
            checked={shared}
            disabled={!engagement?.has_data}
            onCheckedChange={setShared}
            aria-label="Share my record"
            className="group inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-[#f8f9f7] px-3.5 text-sm font-medium text-ink hover:bg-[#eef1ed] disabled:opacity-50"
          >
            <span className="relative h-[19px] w-[34px] rounded-full bg-[#c9cecb] transition-colors group-data-[state=checked]:bg-sage"><Switch.Thumb className="block size-[13px] translate-x-[3px] translate-y-[3px] rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-[18px]" /></span>
            <span>Share my record</span>
          </Switch.Root>
        </div>
        {shared && <p role="status" className="basis-full border-t border-line pt-2.5 text-sm text-sage">Sharing preference saved for {selectedCourse.name}.</p>}
      </section>
      <div className="grid items-stretch gap-5 lg:grid-cols-[minmax(0,1.22fr)_minmax(0,0.78fr)]">
        <Instrument signal={effectiveSignal} onChange={changeSignal} low={low} research={researchMode && research} liveMetric={liveMetric} />
        <section className={`${panel} flex flex-col p-4 sm:p-6`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><p className={`${mono} text-sage`}>Your next small steps</p><h2 className="mt-1 text-2xl font-semibold tracking-[-0.04em]">Recap Pack</h2></div>
            <button type="button" className={`${btn} bg-clay text-white hover:bg-[#7e321a]`} onClick={() => { changeSignal(1); open({kind: 'rewatch', index: point}) }}><Flag size={15} /> I’m lost</button>
          </div>
          <p className="mt-1.5 text-sm text-muted">Go back to the idea, not the whole lesson.</p>
          <div className="mt-4 space-y-1.5">
            {recapList.map(item => <button type="button" key={`${item.time}-${item.title}`} className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-line px-3 py-1.5 text-left text-sm font-medium hover:bg-[#f1f5f2]" onClick={() => { choose(Math.min(concepts.length - 1, item.chapter)); open({ kind: 'rewatch', index: Math.min(concepts.length - 1, item.chapter) }) }}><Play size={15} className="shrink-0 text-sage" /><span className="font-mono tabular-nums text-sage">{item.time}</span><span className="flex-1">{item.title}</span><ChevronRight size={15} /></button>)}
          </div>
          {engagement?.revisit_clips && engagement.revisit_clips.length > 0 && (
            <div className="mt-3 rounded-xl bg-[#f3f6f2] px-3 py-2 text-xs text-muted">
              <span className="font-semibold text-ink">Moments to Revisit:</span>{' '}
              {engagement.revisit_clips.map(clip => clip.label).join(' · ')}
            </div>
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            {(engagement?.recap_pack?.length ? engagement.recap_pack.slice(0, 2) : flashcards).map((_, i) => <button type="button" key={i} className={`${secondary} justify-start px-2.5 sm:px-3`} onClick={() => open({ kind: 'flashcard', index: i })}><Layers3 size={16} className="shrink-0 text-sage" /> Flashcard {i + 1}</button>)}
          </div>
          <button type="button" onClick={() => open({kind: 'review'})} className="mt-3 flex min-h-11 flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-[#eaf2ed] px-3 py-2 text-left text-sm font-semibold text-sage hover:bg-[#dfece3]"><CalendarDays size={17} /> {reviewed ? 'Review noted' : 'Review in 2 days'} <span className="ml-auto font-mono">{date}</span></button>
        </section>
      </div>
      <Journey point={point} corrections={corrections} choose={choose} journeyPoints={engagement?.concept_journey} />
      <section className={`${panel} flex flex-wrap items-center justify-between gap-3 p-4 sm:p-6`}>
        <div><p className={`${mono} text-sage`}>03 / Only you</p><h2 className="mt-1 text-xl font-semibold tracking-[-0.03em]">Session Receipt</h2><p className="mt-1 text-sm text-muted">What was collected, what was inferred, and who can see it.</p></div>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={secondary} onClick={() => open({kind: 'receipt'})}>View receipt</button>
          <button type="button" className={secondary} onClick={() => open({kind: 'correct'})}><Flag size={15} /> That’s wrong</button>
          <button type="button" className={secondary} onClick={() => open({kind: 'share'})}><Share2 size={15} /> Share</button>
          <button type="button" className={`${secondary} text-clay`} onClick={() => open({kind: 'delete'})}><Trash2 size={15} /> Delete</button>
        </div>
      </section>
      {researchMode && (
        <details className={`${panel} group px-4 sm:px-6`}>
          <summary className="flex min-h-13 cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-semibold text-ink [&::-webkit-details-marker]:hidden">
            <span>Privacy &amp; Technical Details (E1–E5 Ladder, Benchmarks &amp; 10s Fields)</span>
            <span className="inline-flex shrink-0 items-center gap-2 text-xs font-normal text-muted">
              <span className="hidden sm:inline">Closed by default</span>
              <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden="true" />
            </span>
          </summary>
          <div className="grid gap-4 border-t border-line py-4 text-sm text-muted md:grid-cols-3">
            <div>
              <p className="mb-1 font-semibold text-ink">E1–E5 Experiment Ladder</p>
              <p>{ladderText}</p>
            </div>
            <div>
              <p className="mb-1 font-semibold text-ink">Benchmark Honesty</p>
              <p>{benchmarkText}</p>
            </div>
            <div>
              <p className="mb-1 font-semibold text-ink">Stored 10s Window Fields</p>
              <p className="font-mono text-xs leading-relaxed">{storedFieldsText}</p>
            </div>
          </div>
        </details>
      )}
    </div>}
  </>
}

type Modal = { kind: 'rewatch' | 'flashcard', index: number } | { kind: 'review' | 'receipt' | 'correct' | 'share' | 'delete' }

function SessionDialog({ modal, close, point, signal, correct, remove, review, reviewed, engagement }: {
  modal: Modal, close: () => void, point: number, signal: number, correct: (i: number) => void, remove: () => void, review: () => void, reviewed: boolean,
  engagement?: EngagementOverviewResponse | null
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [flipped, setFlipped] = useState(false)
  const [copyState, setCopyState] = useState('')
  const liveConcept = engagement?.concept_journey?.[point]
  const liveRecap =
    engagement?.recap_pack?.find(r => r.chapter_index === (modal.kind === 'rewatch' ? modal.index : -1)) ??
    engagement?.recap_pack?.[modal.kind === 'rewatch' ? modal.index : -1]
  const fallbackConcept = concepts[point] ?? concepts[0]
  const current = {
    time: liveConcept?.time_label ?? fallbackConcept.time,
    title: liveConcept?.title ?? fallbackConcept.title,
    note: liveConcept?.note ?? fallbackConcept.note,
  }
  const receipt = engagement?.session_receipt
  const liveCard = engagement?.recap_pack?.[modal.kind === 'flashcard' ? modal.index : -1]
  const rewatchFallback = modal.kind === 'rewatch' ? (concepts[modal.index] ?? fallbackConcept) : fallbackConcept
  const cardFallback = modal.kind === 'flashcard' ? (flashcards[modal.index] ?? flashcards[0]) : flashcards[0]
  useEffect(() => {
    const previous = document.activeElement
    const dialog = ref.current
    dialog?.showModal()
    return () => { dialog?.close(); if (previous instanceof HTMLElement) previous.focus() }
  }, [])
  const titles = {
    rewatch: 'Revisit this moment', flashcard: 'Practice from memory', review: 'A little distance helps',
    receipt: 'Your session receipt', correct: 'You know your learning best', share: 'Share a moment, not a record', delete: 'Delete this session?',
  }
  return <dialog ref={ref} aria-labelledby="dialog-title" onCancel={event => { event.preventDefault(); close() }} className="fixed inset-0 m-auto max-h-[90dvh] w-[min(calc(100%_-_2rem),32rem)] overflow-auto rounded-[20px] border border-line bg-white p-5 text-ink shadow-2xl backdrop:bg-[#191c1e70] sm:p-7">
    <div className="mb-4 flex items-start justify-between gap-3"><h2 id="dialog-title" className="pt-2 text-2xl font-semibold tracking-[-0.04em]">{titles[modal.kind]}</h2><button type="button" className={`${secondary} size-11 shrink-0 px-0`} onClick={close} aria-label="Close dialog"><X size={19} /></button></div>
    {modal.kind === 'rewatch' && <><p className={`${mono} text-sage`}>{liveRecap?.timestamp_label ?? rewatchFallback.time} / Lesson note</p><h3 className="mt-2 text-lg font-semibold">{liveRecap?.title ?? rewatchFallback.title}</h3><p className="mt-2 leading-relaxed text-muted">{liveRecap?.note ?? rewatchFallback.note}</p></>}
    {modal.kind === 'flashcard' && <><p className="leading-relaxed text-muted">{liveCard?.flashcard_q ?? cardFallback.q}</p>{flipped && <p role="status" className="mt-4 rounded-xl bg-[#eaf2ed] p-4 text-sage">{liveCard?.flashcard_a ?? cardFallback.a}</p>}<button type="button" className={`${primary} mt-4`} onClick={() => setFlipped(v => !v)} aria-expanded={flipped}><RotateCcw size={16} />{flipped ? 'Hide answer' : 'Reveal answer'}</button></>}
    {modal.kind === 'review' && <><p className="leading-relaxed text-muted">Come back in two days and try both flashcards without checking the answers.</p><button type="button" className={`${primary} mt-5`} onClick={review}><Check size={17} /> {reviewed ? 'Remove review note' : 'Note my review'}</button></>}
    {modal.kind === 'receipt' && <dl className="space-y-4 text-sm leading-relaxed text-muted"><div><dt className="font-semibold text-ink">What was collected</dt><dd>{receipt?.collected ?? '10s playback checkpoints and self-check taps. Zero raw camera or audio data.'}</dd></div><div><dt className="font-semibold text-ink">What was inferred</dt><dd>{receipt?.inferred ?? `${current.title}: ${signals[signal].label}. Not a grade.`}</dd></div><div><dt className="font-semibold text-ink">Steady Streak &amp; Teach-Back</dt><dd>Longest steady focus streak: {receipt?.longest_sustained_windows ?? 0} window(s){receipt?.teach_back_depth ? ` · Latest Teach-Back depth: ${receipt.teach_back_depth}` : ''}.</dd></div><div><dt className="font-semibold text-ink">Who can see it</dt><dd>{receipt?.visibility ?? 'Private to your student account.'}</dd></div></dl>}
    {modal.kind === 'correct' && <><p className="mb-4 text-sm text-muted">Choose what better describes your experience at {current.time}. This updates your Compass and Concept Journey.</p><div className="grid gap-2">{signals.map((s, i) => <button type="button" key={s.label} className={`${secondary} justify-start`} aria-pressed={i === signal} onClick={() => correct(i)}><span className="size-2 rounded-full" style={{ background: s.ink }} />{s.label}{i === signal && <Check className="ml-auto" size={16} />}</button>)}</div></>}
    {modal.kind === 'share' && <><label htmlFor="share-note" className="mb-2 block text-sm text-muted">Only this lesson note will be shared. No signals or receipt details are included.</label><textarea id="share-note" className="min-h-28 w-full rounded-xl border border-line p-3 text-sm" readOnly value={`${current.time} · ${current.title}\n${current.note}`} /><button type="button" className={`${primary} mt-4`} onClick={async () => { try { await navigator.clipboard.writeText(`${current.time} · ${current.title}\n${current.note}`); setCopyState('Lesson note copied.') } catch { setCopyState('Clipboard unavailable. Select the note above to copy it manually.') } }}><Share2 size={16} /> Copy lesson note</button><p role="status" className="mt-2 text-sm text-muted">{copyState}</p></>}
    {modal.kind === 'delete' && <><p className="text-muted">This clears your session receipt, corrections, and review note.</p><div className="mt-5 flex flex-wrap gap-2"><button type="button" className={secondary} onClick={close}>Cancel</button><button type="button" className={`${btn} bg-clay text-white hover:bg-[#7e321a]`} onClick={remove}><Trash2 size={16} /> Delete session</button></div></>}
  </dialog>
}

function ClassroomRoute({ broadcast, preferences, retainedTime, saveTime, retainedAnswers, saveAnswers, onLost, openLab, openSidecar, researchMode }: {
  broadcast: number
  preferences: Preferences
  retainedTime: number | null
  saveTime: (v: number | null) => void
  retainedAnswers: LessonAnswers
  saveAnswers: (v: LessonAnswers) => void
  onLost: (chapter: number) => void
  openLab: () => void
  openSidecar: (id: string) => void
  researchMode: boolean
}) {
  const { lectureId } = useParams<{ lectureId?: string }>()
  return (
    <Classroom
      broadcast={broadcast}
      preferences={preferences}
      retainedTime={retainedTime}
      saveTime={saveTime}
      retainedAnswers={retainedAnswers}
      saveAnswers={saveAnswers}
      lost={onLost}
      openLiveLab={openLab}
      openSidecar={openSidecar}
      lectureId={lectureId ?? 'lec-ai-01'}
      researchMode={researchMode}
    />
  )
}

export default function App() {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { user, researchMode, setResearchMode, signOut } = useAuth()

  const [low, setLow] = useState(false)
  const [preview, setPreview] = useState(0)
  const [active, setActive] = useState(true)
  const [deleted, setDeleted] = useState(false)
  const [point, setPoint] = useState(2)
  const [corrections, setCorrections] = useState<Record<number, number>>({})
  const [reviewed, setReviewed] = useState(false)
  const [preferences, setPreferences] = useState<Preferences>(defaults)
  const [retainedTime, saveTime] = useState<number | null>(null)
  const [retainedAnswers, saveAnswers] = useState<LessonAnswers>(noAnswers)
  const [broadcast, setBroadcast] = useState(0)
  const [modal, setModal] = useState<Modal | null>(null)
  const [course, setCourse] = useState(0)
  const [activeLectureId, setActiveLectureId] = useState('lec-ai-01')
  const [shared, setShared] = useState(false)
  const [research, setResearch] = useState(false)
  const [consentPrefs, setConsentPrefs] = useState<ConsentPrefs>(defaultConsentPrefs)
  const [engagement, setEngagement] = useState<EngagementOverviewResponse | null>(null)
  const main = useRef<HTMLElement>(null)
  const signal = corrections[point] ?? (concepts[point] ?? concepts[0]).signal
  const changeSignal = (i: number) => setCorrections(values => ({ ...values, [point]: i }))

  useEffect(() => {
    setEngagement(null)
    setCorrections({})
    setShared(false)
    setCourse(0)
    setActiveLectureId('lec-ai-01')
    setDeleted(false)
    setActive(true)
    setModal(null)
  }, [user?.studentId])

  function navigateTo(path: string) {
    navigate(path)
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!researchMode) {
      setResearch(false)
    }
  }, [researchMode])

  useEffect(() => {
    if (location.pathname !== '/companion' || user?.role !== 'Student') return
    let ignore = false
    void fetchEngagement(getActiveStudentId(), activeLectureId).then(res => {
      if (ignore || !res) return
      setEngagement(res)
      setShared(res.shared_record)
    }).catch(() => null)
    return () => { ignore = true }
  }, [location.pathname, user?.role, user?.studentId, activeLectureId])

  function handleSelectCourse(index: number, lectureId: string) {
    setCourse(index)
    setActiveLectureId(lectureId)
    setCorrections({})
  }

  function handleShareRecord(next: boolean) {
    setShared(next)
    void correctEngagement(getActiveStudentId(), {
      share_record: next,
      lecture_id: activeLectureId,
    }).then(res => {
      if (!res) return
      setShared(res.shared_record)
      setEngagement(prev => (prev ? { ...prev, shared_record: res.shared_record } : prev))
    }).catch(() => null)
  }

  function handleCorrectSignal(i: number) {
    changeSignal(i)
    const state = signalToCompass[i]
    void correctEngagement(getActiveStudentId(), {
      corrected_state: state,
      lecture_id: activeLectureId,
    }).then(res => {
      if (!res) return
      setEngagement(prev => (prev ? { ...prev, compass_state: res.compass_state } : prev))
    }).catch(() => null)
  }

  function clearSession() {
    setCorrections({}); setReviewed(false); setDeleted(true); setActive(false); setPoint(2); setShared(false); setModal(null)
  }

  function clearAll() {
    clearSession()
    setEngagement(null)
    setPreferences(defaults)
    saveTime(null)
    saveAnswers(noAnswers)
    setBroadcast(0)
    setPreview(0)
    setLow(false)
    setCourse(0)
    setActiveLectureId('lec-ai-01')
    setResearch(false)
    setConsentPrefs(defaultConsentPrefs)
    signOut()
    if (typeof window !== 'undefined') {
      window.sessionStorage.clear()
    }
  }

  function changePreferences(next: Preferences) {
    setPreferences(next)
    if (!next.remember) saveTime(null)
    if (!next.answers) saveAnswers(noAnswers)
  }

  const isLoginRoute = location.pathname === '/login'

  return <MotionConfig reducedMotion={low ? 'always' : 'user'}>
    {isLoginRoute ? (
      <LoginStudio
        prefs={consentPrefs}
        onTogglePref={(index, checked) => setConsentPrefs(prev => prev.map((v, i) => i === index ? checked : v) as ConsentPrefs)}
        onEnter={nextRole => {
          const nextParam = searchParams.get('next')
          if (nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//')) {
            navigateTo(nextParam)
          } else {
            navigateTo(defaultRouteForRole(nextRole))
          }
        }}
        onHome={() => navigateTo('/')}
      />
    ) : (
      <div className="min-h-screen">
        <Header low={low} setLow={setLow} navigateTo={navigateTo} />
        <DemoRoleSwitcherBanner navigateTo={navigateTo} />
        <main ref={main} tabIndex={-1} className={`mx-auto max-w-[1328px] px-4 outline-none sm:px-8 ${location.pathname === '/' ? 'pt-9 lg:pt-14' : 'pt-9 lg:pt-12'}`}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={location.pathname} initial={low ? false : { opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={low ? undefined : { opacity: 0 }} transition={low ? { duration: 0 } : spring}>
              <Routes>
                <Route path="/" element={<Home navigateTo={navigateTo} preview={preview} setPreview={setPreview} low={low} />} />
                <Route path="/join" element={<JoinPage />} />
                <Route path="/join/:code" element={<JoinPage />} />
                <Route
                  path="/companion"
                  element={
                    <ProtectedRoute allowRoles={['Student']}>
                      <Companion
                        active={active}
                        deleted={deleted}
                        setActive={setActive}
                        restart={() => { setDeleted(false); setActive(true); setPoint(2) }}
                        low={low}
                        point={point}
                        signal={signal}
                        corrections={corrections}
                        choose={setPoint}
                        changeSignal={changeSignal}
                        open={setModal}
                        reviewed={reviewed}
                        course={course}
                        onSelectCourse={handleSelectCourse}
                        shared={shared}
                        setShared={handleShareRecord}
                        research={research}
                        setResearch={setResearch}
                        researchMode={researchMode}
                        engagement={engagement}
                        onJoinCode={code => navigateTo(`/join/${encodeURIComponent(code)}`)}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/classroom"
                  element={
                    <ProtectedRoute allowRoles={['Student', 'Teacher']}>
                      <ClassroomRoute
                        broadcast={broadcast}
                        preferences={preferences}
                        retainedTime={retainedTime}
                        saveTime={saveTime}
                        retainedAnswers={retainedAnswers}
                        saveAnswers={saveAnswers}
                        onLost={chapter => { setPoint(chapter); setCorrections(values => ({ ...values, [chapter]: 1 })); setDeleted(false); setActive(true) }}
                        openLab={() => navigateTo('/lab')}
                        openSidecar={id => navigateTo(`/sidecar/${encodeURIComponent(id)}`)}
                        researchMode={researchMode}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/classroom/:lectureId"
                  element={
                    <ProtectedRoute allowRoles={['Student', 'Teacher']}>
                      <ClassroomRoute
                        broadcast={broadcast}
                        preferences={preferences}
                        retainedTime={retainedTime}
                        saveTime={saveTime}
                        retainedAnswers={retainedAnswers}
                        saveAnswers={saveAnswers}
                        onLost={chapter => { setPoint(chapter); setCorrections(values => ({ ...values, [chapter]: 1 })); setDeleted(false); setActive(true) }}
                        openLab={() => navigateTo('/lab')}
                        openSidecar={id => navigateTo(`/sidecar/${encodeURIComponent(id)}`)}
                        researchMode={researchMode}
                      />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/sidecar/:lectureId"
                  element={
                    <ProtectedRoute allowRoles={['Student']}>
                      <SidecarStudio />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/privacy"
                  element={
                    <ProtectedRoute allowRoles={['Student']}>
                      <div className="space-y-7">
                        <PrivacyStudio role={user?.role ?? 'Student'} preferences={preferences} change={changePreferences} clear={clearAll} />
                        <Charter />
                      </div>
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/teacher"
                  element={
                    <ProtectedRoute allowRoles={['Teacher']}>
                      <TeacherStudio broadcast={broadcast} send={() => setBroadcast(value => value + 1)} />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/admin"
                  element={
                    <ProtectedRoute allowRoles={['Admin']}>
                      <AdminStudio />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/lab"
                  element={
                    researchMode ? (
                      <LiveLab />
                    ) : (
                      <section className={`${panel} mx-auto max-w-xl space-y-4 p-6 text-center sm:p-8`}>
                        <p className={`${mono} text-sage`}>Opt-in Research &amp; Demo Sandbox</p>
                        <h1 className="text-2xl font-semibold tracking-[-0.035em]">Live Camera &amp; Focus Lab is off by default</h1>
                        <p className="text-sm leading-relaxed text-muted">
                          EngageAI works camera-free for every classroom. Enable Research &amp; Demo Mode if you want to inspect experimental on-device camera cues and E1–E5 benchmark views.
                        </p>
                        <div className="flex flex-wrap justify-center gap-2 pt-2">
                          <button type="button" className={primary} onClick={() => setResearchMode(true)}>
                            Enable Research &amp; Demo Sandbox
                          </button>
                          <button type="button" className={secondary} onClick={() => navigateTo('/')}>
                            Back to Home
                          </button>
                        </div>
                      </section>
                    )
                  }
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </motion.div>
          </AnimatePresence>
        </main>
        <footer className="mx-auto flex max-w-[1328px] flex-wrap items-center justify-between gap-3 px-4 pt-6 pb-6 text-sm text-muted sm:px-8">
          <span className="inline-flex items-center gap-2"><Radio size={15} className="text-sage" /> Camera-free core · Zero video stored</span>
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-xs font-medium text-muted hover:text-ink">
              <input
                type="checkbox"
                checked={researchMode}
                onChange={e => setResearchMode(e.target.checked)}
                className="size-4 accent-sage"
              />
              <span>Research &amp; Demo Mode</span>
            </label>
            {researchMode && (
              <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1 font-medium text-sage hover:underline" onClick={() => navigateTo('/lab')}>
                Research &amp; Demo Sandbox <ArrowUpRight size={14} />
              </button>
            )}
            <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 font-medium hover:text-sage" onClick={() => navigateTo('/login')}>Sign in &amp; consent</button>
            {location.pathname === '/' ? (
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 font-medium hover:text-sage" onClick={() => navigateTo(user?.role === 'Student' ? '/privacy' : '/join')}>
                {user?.role === 'Student' ? 'My Privacy' : 'Join with code'} <ArrowDown size={15} />
              </button>
            ) : (
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 font-medium hover:text-sage" onClick={() => navigateTo('/')}><ArrowLeft size={15} /> Back to home</button>
            )}
          </div>
        </footer>
        {modal && <SessionDialog modal={modal} close={() => setModal(null)} point={point} signal={signal} correct={i => { handleCorrectSignal(i); setModal(null) }} remove={() => { clearSession(); requestAnimationFrame(() => main.current?.focus()) }} review={() => setReviewed(v => !v)} reviewed={reviewed} engagement={engagement} />}
      </div>
    )}
  </MotionConfig>
}
