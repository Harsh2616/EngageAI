import { useEffect, useState } from 'react'
import { ChevronDown, ShieldCheck, UserX } from 'lucide-react'
import { clay, dark, Dialog, PageHeading, panel, soft } from './studio-ui'
import { connectAdminLms, fetchAdminSessions, fetchHealth, signOutAdminSession } from './services/api'

const healthChecks = [
  { title: 'Server', status: 'Operational · 99.98% uptime' },
  { title: 'Database', status: 'Healthy · 14ms read latency' },
  { title: 'Live Sync', status: 'Connected · 42ms round-trip' },
  { title: 'Security', status: 'DPDP & TLS 1.3 enforced' },
] as const

const sessionRows = [
  { name: 'Dr. Kavita Rao', role: 'Teacher', started: '09:52 IST' },
  { name: 'Aarav Mehta', role: 'Student', started: '10:01 IST' },
  { name: 'Rohan Verma', role: 'Student', started: '10:04 IST' },
  { name: 'Meera Nair', role: 'Student', started: '10:05 IST' },
  { name: 'Neha Kulkarni', role: 'Admin', started: '09:40 IST' },
] as const

const lmsProviders = ['Moodle (LTI 1.3)', 'Canvas (LTI 1.3)', 'Blackboard Learn (LTI 1.3)'] as const

type SessionRow = { id?: string; name: string; role: string; started: string; active?: boolean }

export default function AdminStudio({ ended, onEndSession }: {
  ended: string[]
  onEndSession: (name: string) => void
}) {
  const [confirmRow, setConfirmRow] = useState<SessionRow | null>(null)
  const [healthRows, setHealthRows] = useState<{ title: string; status: string }[]>(() => [...healthChecks])
  const [rows, setRows] = useState<SessionRow[]>(() =>
    sessionRows.map(r => ({ name: r.name, role: r.role, started: r.started }))
  )
  const [provider, setProvider] = useState<string>(lmsProviders[0])
  const [url, setUrl] = useState('https://lms.university.edu/lti')
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    let ignore = false
    void Promise.all([fetchHealth(), fetchAdminSessions()]).then(([health, sessions]) => {
      if (ignore) return
      if (health?.components?.length) {
        setHealthRows(health.components.map(c => ({ title: c.title, status: c.status })))
      }
      if (sessions?.length) {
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
    }).catch(() => null)
    return () => { ignore = true }
  }, [])

  const activeCount = rows.filter(r => r.active !== false && !ended.includes(r.name)).length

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
                const signedOut = row.active === false || ended.includes(row.name)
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
            void connectAdminLms({ provider, endpoint_url: url, connected: nextConnected }).then(res => {
              if (res) setConnected(res.connected)
            }).catch(() => null)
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
            }}
            className="min-h-11 w-full rounded-xl border border-line bg-[#f9faf8] px-3.5 text-sm text-ink sm:w-64"
          />

          <button type="submit" className={dark}>
            {connected ? 'Disconnect' : 'Connect LMS'}
          </button>
        </form>

        {connected && (
          <p role="status" className="basis-full border-t border-line pt-3 text-sm text-sage">
            {provider} configuration previewed ({url}). No connection was made or roster synced.
          </p>
        )}
      </section>

      {confirmRow && (
        <Dialog title="Sign out session?" close={() => setConfirmRow(null)}>
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-muted">
              End the sample session for <strong className="font-semibold text-ink">{confirmRow.name}</strong>? This only updates this preview tab and does not affect any real account.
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
                  onEndSession(target.name)
                  setRows(prev => prev.map(r => (r.id === target.id || r.name === target.name ? { ...r, active: false } : r)))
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
