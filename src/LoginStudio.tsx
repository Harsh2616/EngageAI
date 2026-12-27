import { useState } from 'react'
import { ArrowLeft, ArrowRight, GraduationCap, Presentation, ShieldCheck } from 'lucide-react'
import { useAuth } from './context/AuthContext'
import { dark, mono, panel, type Role } from './studio-ui'
import { ApiHttpError, getAccessToken, getActiveStudentId, loginWithConsent, registerAccount, saveConsent } from './services/api'

export type ConsentPrefs = [boolean, boolean, boolean]
export const defaultConsentPrefs: ConsentPrefs = [false, false, false]

const firstRunPreferences = [
  'Use playback & checks for my private Learning Compass',
  'Include anonymous struggle points in the 5+ student class map',
  'Optional self-study camera cues (processed on-device, zero video saved)',
] as const

const demoRoles = [
  {
    role: 'Student' as Role,
    title: 'Student · Harsh',
    body: 'Private Learning Compass & AI/ML/DL/CV/NLP Videos',
    icon: GraduationCap,
    badgeClass: 'bg-[#eaf2ed] text-sage',
    actionClass: 'text-sage',
  },
  {
    role: 'Teacher' as Role,
    title: 'Teacher · Aesha Sulthana',
    body: 'Student Engagement Dashboard & Class Reports',
    icon: Presentation,
    badgeClass: 'bg-[#fdf2e2] text-[#825100]',
    actionClass: 'text-[#825100]',
  },
  {
    role: 'Admin' as Role,
    title: 'Admin · Neha Kulkarni',
    body: 'Active Sessions & Institution System Health',
    icon: ShieldCheck,
    badgeClass: 'bg-[#eef1ee] text-ink',
    actionClass: 'text-muted',
  },
] as const

const field = 'mt-1.5 block min-h-11 w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-muted'

const demoCredentials: Record<Role, { email: string; user_name: string; student_id: string }> = {
  Student: { email: 'harsh@engageai.edu', user_name: 'Harsh', student_id: 'stu-harsh' },
  Teacher: { email: 'aesha@engageai.edu', user_name: 'Aesha Sulthana', student_id: 'tch-aesha' },
  Admin: { email: 'neha@engageai.edu', user_name: 'Neha Kulkarni', student_id: 'adm-neha' },
}

export default function LoginStudio({ prefs, onTogglePref, onEnter, onHome }: {
  prefs: ConsentPrefs
  onTogglePref: (index: number, checked: boolean) => void
  onEnter: (role: Role) => void
  onHome: () => void
}) {
  const { user, demoEnabled, applyAuthResponse, setOfflineFallbackUser } = useAuth()
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [userName, setUserName] = useState('')
  const [signupRole, setSignupRole] = useState<'Student' | 'Teacher'>('Student')
  const [inviteCode, setInviteCode] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [authError, setAuthError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleDemoRole(role: Role) {
    setAuthError('')
    setSubmitting(true)
    const creds = demoCredentials[role]
    try {
      const res = await loginWithConsent({
        email: creds.email,
        is_demo: true,
        role,
        user_name: creds.user_name,
        student_id: creds.student_id,
        compass_playback_checks: prefs[0],
        anonymous_class_map: prefs[1],
        optional_camera_cues: prefs[2],
      })
      if (res) {
        applyAuthResponse(res, true)
        onEnter(res.role)
      } else {
        setOfflineFallbackUser(role)
        onEnter(role)
      }
    } catch (err) {
      if (err instanceof ApiHttpError) {
        setAuthError(err.detail)
      } else {
        setAuthError('Unable to reach EngageAI auth service.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  function handleConsentToggle(index: number, checked: boolean) {
    onTogglePref(index, checked)
    if (!getAccessToken() || user?.role !== 'Student') return
    const next: ConsentPrefs = [
      index === 0 ? checked : prefs[0],
      index === 1 ? checked : prefs[1],
      index === 2 ? checked : prefs[2],
    ]
    void saveConsent({
      student_id: getActiveStudentId(),
      compass_playback_checks: next[0],
      anonymous_class_map: next[1],
      optional_camera_cues: next[2],
      retention_days: 30,
    }).catch(() => null)
  }

  return (
    <main className="grid min-h-screen grid-cols-1 lg:grid-cols-2">
      <section className="flex flex-col justify-between border-b border-line bg-ivory px-6 py-8 sm:px-10 lg:border-r lg:border-b-0 lg:px-16 lg:py-14">
        <div className="mx-auto flex w-full max-w-lg flex-col gap-9 lg:mx-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={onHome} className="inline-flex min-h-11 items-center gap-2.5 rounded-xl pr-2 text-[19px] font-bold tracking-[-0.055em] text-ink">
              <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-ink text-[#d2f0dc]">
                <svg viewBox="0 0 24 24" className="size-[22px]" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="8.3" stroke="currentColor" strokeOpacity=".65" />
                  <path d="m15.9 8.1-2 5.8-5.8 2 2-5.8 5.8-2Z" fill="currentColor" />
                  <circle cx="12" cy="12" r="1" fill="#191c1e" />
                </svg>
              </span>
              EngageAI
            </button>
            <button type="button" onClick={onHome} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-muted hover:text-sage">
              <ArrowLeft size={15} /> Back to home
            </button>
          </div>

          <div className="space-y-4">
            <span className={`inline-flex items-center gap-2 rounded-full border border-[#dce8df] bg-[#eef5ef] px-3 py-1.5 text-sage ${mono}`}>
              <ShieldCheck size={14} /> Privacy Charter
            </span>
            <h1 className="text-[clamp(2.35rem,4.4vw,3.35rem)] font-semibold leading-[1.06] tracking-[-0.055em] text-ink">
              Learning support without the lens.
            </h1>
            <p className="max-w-prose text-base leading-relaxed text-muted">
              EngageAI helps you find the exact moment a concept drifted—using playback and quick checks, never continuous video recording or punitive grading.
            </p>
          </div>

          <div className="space-y-3">
            <h2 className={`${mono} text-muted`}>1-click demo roles</h2>
            {!demoEnabled && (
              <p className="rounded-xl border border-line bg-white px-3.5 py-2.5 text-xs text-muted">
                1-click evaluator logins are disabled (`DEMO_MODE=false`). Use your university credentials on the right.
              </p>
            )}
            <div className="grid gap-3">
              {demoRoles.map(({ role, title, body, icon: Icon, badgeClass, actionClass }) => (
                <button
                  key={title}
                  type="button"
                  disabled={!demoEnabled || submitting}
                  onClick={() => { void handleDemoRole(role) }}
                  className={`${panel} flex min-h-11 w-full items-center justify-between gap-4 p-4 text-left transition-colors hover:bg-[#f3f5f2] disabled:opacity-50`}
                >
                  <span className="flex min-w-0 items-center gap-3.5">
                    <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${badgeClass}`}>
                      <Icon size={18} />
                    </span>
                    <span className="min-w-0">
                      <strong className="block text-sm font-semibold text-ink sm:text-base">{title}</strong>
                      <span className="block text-xs leading-5 text-muted sm:text-sm">{body}</span>
                    </span>
                  </span>
                  <span className={`shrink-0 text-xs font-semibold ${actionClass}`}>Use role</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-[#dce8df] bg-[#f3f8f4] p-4">
            <h3 className={`${mono} text-sage`}>All student logins (password: engageai-demo-2026)</h3>
            <div className="grid gap-1.5">
              {[
                { name: 'Harsh',     email: 'harsh@engageai.edu' },
                { name: 'Rasswanth', email: 'rasswanth@engageai.edu' },
                { name: 'Kiran',     email: 'kiran@engageai.edu' },
                { name: 'Aastha',    email: 'aastha@engageai.edu' },
                { name: 'Harshitha', email: 'harshitha@engageai.edu' },
              ].map(s => (
                <div key={s.email} className="flex items-center justify-between gap-2 rounded-lg border border-[#cfe0d3] bg-white px-3 py-2">
                  <span className="text-sm font-semibold text-ink">{s.name}</span>
                  <span className="font-mono text-xs text-muted">{s.email}</span>
                </div>
              ))}
              <div className="mt-1 flex items-center justify-between gap-2 rounded-lg border border-[#fce8d6] bg-[#fdf6ee] px-3 py-2">
                <span className="text-sm font-semibold text-[#825100]">Aesha Sulthana (Teacher)</span>
                <span className="font-mono text-xs text-muted">aesha@engageai.edu</span>
              </div>
            </div>
          </div>
        </div>

        <p className="mx-auto mt-10 w-full max-w-lg text-xs text-muted sm:text-sm lg:mx-0">
          Camera off by default · Zero video saved · Never for grading
        </p>
      </section>

      <section className="flex items-center justify-center bg-[#f3f5f2] px-4 py-10 sm:px-8 lg:px-14 lg:py-14">
        <form
          onSubmit={async event => {
            event.preventDefault()
            setAuthError('')
            setSubmitting(true)
            try {
              const targetEmail = email.trim()
              const res = mode === 'signup'
                ? await registerAccount({
                    email: targetEmail,
                    password,
                    user_name: userName.trim() || (signupRole === 'Teacher' ? 'Teacher User' : 'Student User'),
                    role: signupRole,
                    invite_code: signupRole === 'Teacher' ? inviteCode.trim() || undefined : undefined,
                    compass_playback_checks: prefs[0],
                    anonymous_class_map: prefs[1],
                    optional_camera_cues: prefs[2],
                  })
                : await loginWithConsent({
                    email: targetEmail,
                    password,
                    is_demo: false,
                    compass_playback_checks: prefs[0],
                    anonymous_class_map: prefs[1],
                    optional_camera_cues: prefs[2],
                  })
              if (res) {
                applyAuthResponse(res, false)
                onEnter(res.role)
              } else {
                setAuthError('Unable to reach EngageAI auth service. Start the backend or use a 1-click Demo Role for offline preview.')
              }
            } catch (err) {
              if (err instanceof ApiHttpError) {
                setAuthError(err.detail)
              } else {
                setAuthError('Unable to reach EngageAI auth service.')
              }
            } finally {
              setSubmitting(false)
            }
          }}
          className={`${panel} w-full max-w-lg space-y-5 p-6 shadow-[0_14px_34px_-24px_#191c1e2e] sm:p-8`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-2xl font-semibold tracking-[-0.035em] text-ink">
                {mode === 'signin' ? 'Sign in & set consent' : 'Create account & consent'}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Choose what EngageAI may use. Every setting is optional and unticked by default.
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-line bg-ivory p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => { setMode('signin'); setAuthError('') }}
                className={`rounded-lg px-3 py-1.5 transition-colors ${mode === 'signin' ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => { setMode('signup'); setAuthError('') }}
                className={`rounded-lg px-3 py-1.5 transition-colors ${mode === 'signup' ? 'bg-ink text-white' : 'text-muted hover:text-ink'}`}
              >
                Create account
              </button>
            </div>
          </div>

          {authError && (
            <p role="alert" className="rounded-xl border border-[#e3b9aa] bg-[#f6eae5] px-3.5 py-2.5 text-sm font-medium text-clay">
              {authError}
            </p>
          )}

          {mode === 'signup' && (
            <div className="space-y-2">
              <label className="block text-sm font-medium text-ink">
                Account Role
                <select
                  value={signupRole}
                  onChange={event => setSignupRole(event.target.value as 'Student' | 'Teacher')}
                  className={field}
                >
                  <option value="Student">Student (Join classrooms with code)</option>
                  <option value="Teacher">Teacher (Create classrooms &amp; share code)</option>
                </select>
              </label>
              <label className="block text-sm font-medium text-ink">
                Full Name
                <input
                  type="text"
                  required
                  minLength={2}
                  value={userName}
                  onChange={event => setUserName(event.target.value)}
                  placeholder="e.g. Aarav Mehta"
                  className={field}
                />
              </label>
              {signupRole === 'Teacher' && (
                <label className="block text-sm font-medium text-ink">
                  Teacher Invite Code
                  <input
                    type="password"
                    required
                    autoComplete="off"
                    value={inviteCode}
                    onChange={event => setInviteCode(event.target.value)}
                    placeholder="Institutional invite code"
                    className={field}
                  />
                </label>
              )}
              <p className="text-xs text-muted">
                Students can self-register directly. Teacher and Admin accounts require an institutional invite code.
              </p>
            </div>
          )}

          <label className="block text-sm font-medium text-ink">
            Email or University ID
            <input
              type="text"
              required
              autoComplete="off"
              value={email}
              onChange={event => setEmail(event.target.value)}
              placeholder="you@university.edu"
              className={field}
            />
          </label>

          <label className="block text-sm font-medium text-ink">
            Password
            <input
              type="password"
              required
              autoComplete="off"
              value={password}
              onChange={event => setPassword(event.target.value)}
              placeholder="Enter your password"
              className={field}
            />
          </label>

          <fieldset className="space-y-2.5 border-t border-line pt-4">
            <legend className="mb-1 text-sm font-semibold text-ink">First-Run Data Preferences (All optional)</legend>
            {firstRunPreferences.map((label, index) => (
              <label
                key={label}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-line bg-ivory px-3.5 py-2.5 text-sm leading-snug text-ink transition-colors hover:bg-[#eef1ed]"
              >
                <input
                  type="checkbox"
                  checked={prefs[index]}
                  onChange={event => handleConsentToggle(index, event.target.checked)}
                  className="mt-0.5 size-4 shrink-0 accent-sage"
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>

          <button type="submit" disabled={submitting} className={`${dark} min-h-12 w-full justify-center disabled:opacity-60`}>
            {mode === 'signin' ? 'Sign in to EngageAI' : 'Create EngageAI account'} <ArrowRight size={17} />
          </button>

          <div className="space-y-2 border-t border-line pt-4 text-xs leading-relaxed text-muted">
            <p>Account sign-in, password verification, and DPDP consent preferences are persisted by the FastAPI backend. 1-click evaluator logins require DEMO_MODE=true.</p>
            <p>
              Compliant with India’s <strong className="font-semibold text-ink">Digital Personal Data Protection (DPDP) Act, 2023</strong> (verifiable parental consent required for learners under 18) and <strong className="font-semibold text-ink">EU AI Act</strong> educational safeguards prohibiting emotion inference for grading or profiling.
            </p>
          </div>
        </form>
      </section>
    </main>
  )
}
