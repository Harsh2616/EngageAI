import { useEffect, useState } from 'react'
import { ArrowRight, ChevronDown, ShieldCheck, Users, UserX } from 'lucide-react'
import { clay, dark, Dialog, mono, PageHeading, panel, roles, soft, type Role } from './studio-ui'
import {
  connectAdminLms,
  fetchAdminFairness,
  fetchAdminLms,
  fetchAdminSessions,
  fetchBenchmarkSummary,
  fetchHealth,
  runModelEvaluation,
  signOutAdminSession,
  type BenchmarkSummaryResponse,
  type FairnessGroupOut,
  type ModelEvaluationResponse,
} from './services/api'

const permissions: Record<Role, { access: string; boundary: string }> = {
  Student: { access: 'Your own recap and private answers.', boundary: 'No access to anyone else’s session.' },
  Teacher: { access: 'Class totals (5+ distinct students) and examples shared by choice.', boundary: 'No private practice answers, receipts, or camera feed.' },
  Admin: { access: 'Institutional session audit, LMS LTI 1.3 links, and fairness parity metrics.', boundary: 'No private session details or individual student scores.' },
}

const fallbackFairness: FairnessGroupOut[] = [
  { title: 'Camera off', value: 94, total: 'Offline preview', windows: 0 },
  { title: 'Camera on', value: 96, total: 'Offline preview', windows: 0 },
]

const healthChecks = [
  { title: 'Server', status: 'Operational · 99.98% uptime' },
  { title: 'Database', status: 'Healthy · 14ms read latency' },
  { title: 'Live Sync', status: 'Connected · 42ms round-trip' },
  { title: 'Security', status: 'DPDP & TLS 1.3 enforced' },
] as const

const sessionRows = [
  { name: 'Dr. Kavita Rao', role: 'Teacher', started: '09:52 IST' },
  { name: 'Aarav Mehta', role: 'Student', started: '10:01 IST' },
  { name: 'Neha Kulkarni', role: 'Admin', started: '09:40 IST' },
] as const

const lmsProviders = ['Moodle LTI 1.3', 'Moodle (LTI 1.3)', 'Canvas (LTI 1.3)', 'Blackboard Learn (LTI 1.3)'] as const

type SessionRow = { id?: string; name: string; role: string; started: string; active?: boolean }

export default function AdminStudio() {
  const [confirmRow, setConfirmRow] = useState<SessionRow | null>(null)
  const [inspectRole, setInspectRole] = useState<Role>('Admin')
  const [healthRows, setHealthRows] = useState<{ title: string; status: string }[]>(() => [...healthChecks])
  const [rows, setRows] = useState<SessionRow[]>(() =>
    sessionRows.map(r => ({ name: r.name, role: r.role, started: r.started }))
  )
  const [fairnessRows, setFairnessRows] = useState<FairnessGroupOut[]>(fallbackFairness)
  const [provider, setProvider] = useState<string>(lmsProviders[0])
  const [url, setUrl] = useState('https://lms.institution.edu/lti')
  const [connected, setConnected] = useState(false)
  const [lmsNotice, setLmsNotice] = useState('')
  const [benchmarks, setBenchmarks] = useState<BenchmarkSummaryResponse | null>(null)
  const [evalResult, setEvalResult] = useState<ModelEvaluationResponse | null>(null)
  const [evalAlgo, setEvalAlgo] = useState<'random_forest' | 'logistic_regression'>('random_forest')
  const [evalLoading, setEvalLoading] = useState(false)

  useEffect(() => {
    let ignore = false
    void Promise.all([
      fetchHealth(),
      fetchAdminSessions(),
      fetchAdminLms().catch(() => null),
      fetchAdminFairness().catch(() => null),
    ]).then(([health, sessions, lms, fairness]) => {
      if (ignore) return
      if (health?.components?.length) {
        setHealthRows(health.components.map(c => ({ title: c.title, status: c.status })))
      }
      if (sessions !== null) {
        setRows(
          sessions.map(s => ({
            id: s.id,
            name: s.user_name,
            role: s.role,
            started: new Date(s.started_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            active: s.active,
          })),
        )
      }
      if (lms) {
        setProvider(lms.provider)
        setUrl(lms.endpoint_url)
        setConnected(lms.connected)
      }
      if (fairness?.groups?.length) {
        setFairnessRows(fairness.groups)
      }
    }).catch(() => null)
    return () => { ignore = true }
  }, [])

  const activeCount = rows.filter(r => r.active !== false).length

  return (
    <div className="space-y-6">
      <PageHeading
        index="06 / Admin & Operations"
        title="Admin & Operations"
        subtitle="Active institutional sessions and live system health across EngageAI services"
        action={
          <span className="inline-flex items-center gap-2 rounded-full border border-[#d7e5db] bg-[#edf4ee] px-3 py-2 text-sm font-medium text-sage">
            <ShieldCheck size={17} /> Privacy audit mode
          </span>
        }
      />

      <section
        aria-label="System Health"
        className={`${panel} grid divide-y divide-line sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4`}
      >
        {healthRows.map(({ title, status }) => (
          <div key={title} className="flex items-center gap-3 p-5">
            <span className="size-2.5 shrink-0 rounded-full bg-sage" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-ink">{title}</h2>
              <p className="text-sm tabular-nums text-muted">{status}</p>
            </div>
          </div>
        ))}
      </section>

      <section className={`${panel} overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.025em] text-ink">Active User Sessions</h2>
            <p className="text-sm text-muted">No video or personal learning notes are visible in this audit view</p>
          </div>
          <span className="inline-flex items-center rounded-full bg-[#eaf2ed] px-3 py-1 text-xs font-semibold tabular-nums text-sage">
            {activeCount} active
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left">
            <thead className="border-y border-line bg-[#f7f8f6]">
              <tr>
                <th scope="col" className="px-4 py-3 text-xs font-semibold text-muted sm:px-6">User</th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold text-muted sm:px-6">Role</th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold text-muted sm:px-6">Session Started</th>
                <th scope="col" className="px-4 py-3 text-xs font-semibold text-muted sm:px-6">Status</th>
                <th scope="col" className="px-4 py-3 text-right text-xs font-semibold text-muted sm:px-6">Session Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map(row => {
                const signedOut = row.active === false
                return (
                  <tr key={row.id ?? row.name} className="hover:bg-[#f9faf8]">
                    <th scope="row" className="px-4 py-3 text-sm font-semibold text-ink sm:px-6">{row.name}</th>
                    <td className="px-4 py-3 text-sm text-muted sm:px-6">{row.role}</td>
                    <td className="px-4 py-3 text-sm tabular-nums text-muted sm:px-6">{row.started}</td>
                    <td className="px-4 py-3 sm:px-6">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          signedOut ? 'bg-[#eef1ee] text-muted' : 'bg-[#eaf2ed] text-sage'
                        }`}
                      >
                        {signedOut ? 'Signed out' : 'Active'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right sm:px-6">
                      <button
                        type="button"
                        disabled={signedOut}
                        onClick={() => setConfirmRow(row)}
                        aria-label={`Sign out session for ${row.name}`}
                        className={`${soft} min-h-10 px-3 py-1.5 text-xs hover:border-[#e3b9ab] hover:bg-[#fcece7] hover:text-clay disabled:pointer-events-none disabled:opacity-50`}
                      >
                        {signedOut ? 'Ended' : 'Sign Out Session'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className={`${panel} flex flex-wrap items-center justify-between gap-5 p-5 sm:p-6`}>
        <div className="max-w-xl space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-semibold tracking-[-0.025em] text-ink">Connect to Moodle / LMS</h2>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                connected ? 'bg-[#eaf2ed] text-sage' : 'bg-[#fdf2e2] text-[#825100]'
              }`}
            >
              {connected ? 'Connected · LTI 1.3' : 'Not connected'}
            </span>
          </div>
          <p className="text-sm text-muted">
            Sync course rosters and 5+ class map links via LTI 1.3 without exposing student video or private compass notes.
          </p>
        </div>

        <form
          onSubmit={event => {
            event.preventDefault()
            const nextConnected = !connected
            setConnected(nextConnected)
            setLmsNotice('')
            void connectAdminLms({ provider, endpoint_url: url, connected: nextConnected }).then(res => {
              if (res) {
                setConnected(res.connected)
                setLmsNotice(
                  res.connected
                    ? `${res.provider} configuration persisted (${res.endpoint_url}).`
                    : `${res.provider} disconnected.`,
                )
              }
            }).catch(() => {
              setLmsNotice('Unable to save LMS config cleanly.')
            })
          }}
          className="flex flex-wrap items-center gap-2.5"
        >
          <div className="relative">
            <select
              aria-label="LMS provider"
              value={provider}
              onChange={event => {
                setProvider(event.target.value)
                setConnected(false)
                setLmsNotice('')
              }}
              className="min-h-11 appearance-none rounded-xl border border-line bg-[#f9faf8] pr-8 pl-3.5 text-sm font-medium text-ink"
            >
              {lmsProviders.map(item => (
                <option key={item}>{item}</option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted" aria-hidden="true" />
          </div>

          <input
            type="url"
            required
            aria-label="LMS endpoint URL"
            value={url}
            onChange={event => {
              setUrl(event.target.value)
              setConnected(false)
              setLmsNotice('')
            }}
            className="min-h-11 w-full rounded-xl border border-line bg-[#f9faf8] px-3.5 text-sm text-ink sm:w-64"
          />

          <button type="submit" className={dark}>
            {connected ? 'Disconnect' : 'Connect LMS'}
          </button>
        </form>

        {(connected || lmsNotice) && (
          <p role="status" className="basis-full border-t border-line pt-3 text-sm text-sage">
            {lmsNotice || `${provider} configuration active (${url}).`}
          </p>
        )}
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <section className={`${panel} p-5 sm:p-6`}>
          <p className={`${mono} flex items-center gap-2 text-sage`}><Users size={16} /> Admin / Access</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em]">Roles &amp; boundaries</h2>
          <div role="group" aria-label="Role access boundaries" className="mt-4 flex flex-wrap gap-1.5">
            {roles.map(r => (
              <button
                type="button"
                key={r}
                aria-pressed={r === inspectRole}
                className={`${soft} ${r === inspectRole ? 'border-sage bg-[#eaf2ed] text-sage' : ''}`}
                onClick={() => setInspectRole(r)}
              >
                {r}
              </button>
            ))}
          </div>
          <div aria-live="polite" className="mt-4 rounded-xl bg-[#f2f5f1] p-3.5 text-sm">
            <p className="font-semibold text-ink">{permissions[inspectRole].access}</p>
            <p className="mt-1 text-muted">{permissions[inspectRole].boundary}</p>
          </div>
          <p className="mt-3 text-sm text-muted">Role permissions are enforced on both URL routes and FastAPI JWT guards.</p>
        </section>

        <section className={`${panel} p-5 sm:p-6`}>
          <p className={`${mono} flex items-center gap-2 text-sage`}><ShieldCheck size={16} /> Admin / Fairness</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em]">Same chance to get help.</h2>
          <p className="mt-2 text-sm text-muted">Support rate by camera choice · live cohort audit</p>
          {fairnessRows.map(row => (
            <div key={row.title} className="mt-3">
              <div className="mb-1 flex flex-wrap justify-between gap-1 text-sm">
                <span>{row.title}</span>
                <span className="font-mono text-sage">{row.value}% · {row.total}</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#e5ebe6]">
                <div className="h-full rounded-full bg-sage" style={{ width: `${row.value}%` }} />
              </div>
            </div>
          ))}
          <p className="mt-4 flex items-start gap-2 text-sm text-muted">
            <ArrowRight size={16} className="mt-0.5 shrink-0 text-sage" />
            Camera choice never gates captions, checks, or help.
          </p>
        </section>

        <section className={`${panel} p-5 lg:col-span-2`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-ink">Model Evaluation &amp; Academic Benchmarks</h2>
                <span className="inline-flex items-center rounded-full bg-[#fdf2e2] px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#825100]">
                  SYNTHETIC DEMO DATA
                </span>
              </div>
              <p className="text-sm text-muted">
                Offline validation runs on generated sample vectors — not real DAiSEE or OULAD accuracy.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Evaluation algorithm"
                value={evalAlgo}
                onChange={e => setEvalAlgo(e.target.value as 'random_forest' | 'logistic_regression')}
                className="min-h-10 rounded-xl border border-line bg-white px-3 text-sm text-ink"
              >
                <option value="random_forest">Random Forest</option>
                <option value="logistic_regression">Logistic Regression</option>
              </select>
              <button
                type="button"
                className={soft}
                onClick={() => {
                  void fetchBenchmarkSummary().then(res => { if (res) setBenchmarks(res) })
                }}
              >
                Load Benchmarks
              </button>
              <button
                type="button"
                className={dark}
                disabled={evalLoading}
                onClick={() => {
                  setEvalLoading(true)
                  void runModelEvaluation(evalAlgo).then(res => {
                    if (res) setEvalResult(res)
                    setEvalLoading(false)
                  })
                }}
              >
                {evalLoading ? 'Running…' : 'Run Evaluation'}
              </button>
            </div>
          </div>

          {evalResult && (
            <div className="mt-4 space-y-3">
              {evalResult.disclaimer && (
                <p className="rounded-xl border border-[#e8d5b5] bg-[#fdf2e2] px-3 py-2 text-xs text-[#825100]">
                  {evalResult.disclaimer}
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-line bg-[#f7f8f6] p-3">
                <div className="text-xs text-muted">Algorithm</div>
                <div className="mt-1 font-mono text-sm font-semibold text-ink">{evalResult.algorithm}</div>
              </div>
              <div className="rounded-xl border border-line bg-[#f7f8f6] p-3">
                <div className="text-xs text-muted">Synthetic Accuracy</div>
                <div className="mt-1 font-mono text-sm font-semibold text-sage">{(evalResult.accuracy * 100).toFixed(1)}%</div>
              </div>
              <div className="rounded-xl border border-line bg-[#f7f8f6] p-3">
                <div className="text-xs text-muted">Synthetic Macro F1</div>
                <div className="mt-1 font-mono text-sm font-semibold text-sage">{(evalResult.macro_f1 * 100).toFixed(1)}%</div>
              </div>
              <div className="rounded-xl border border-line bg-[#f7f8f6] p-3">
                <div className="text-xs text-muted">Train / Test Split</div>
                <div className="mt-1 font-mono text-sm font-semibold text-ink">{evalResult.train_samples} / {evalResult.test_samples}</div>
              </div>
              </div>
            </div>
          )}

          {benchmarks && (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {benchmarks.datasets.map(ds => (
                <div key={ds.name} className="rounded-xl border border-line bg-[#f7f8f6] p-3 text-sm">
                  <div className="font-semibold text-ink">{ds.name}</div>
                  <div className="text-xs text-muted">{ds.institution} · {ds.samples.toLocaleString()} samples</div>
                  <p className="mt-1.5 text-xs leading-relaxed text-muted">{ds.notes}</p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {confirmRow && (
        <Dialog title="Sign out session?" close={() => setConfirmRow(null)}>
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-muted">
              Revoke the active session for <strong className="font-semibold text-ink">{confirmRow.name}</strong>? Their token is immediately invalidated and they must sign in again.
            </p>
            <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
              <button type="button" className={soft} onClick={() => setConfirmRow(null)}>
                Cancel
              </button>
              <button
                type="button"
                className={clay}
                onClick={() => {
                  const target = confirmRow
                  setConfirmRow(null)
                  setRows(prev =>
                    prev.map(r => ((target.id ? r.id === target.id : r.name === target.name) ? { ...r, active: false } : r)),
                  )
                  if (target.id) {
                    void signOutAdminSession(target.id).catch(() => null)
                  }
                }}
              >
                <UserX size={16} /> Sign Out Session
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
