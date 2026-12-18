import { useEffect, useState } from 'react'
import { ArrowRight, BookOpen, Clock3, EyeOff, LockKeyhole, ShieldCheck, Trash2, Users, VideoOff } from 'lucide-react'
import { clay, Dialog, mono, PageHeading, panel, roles, soft, Toggle, type Preferences, type Role } from './studio-ui'
import { deleteAllStudentData, fetchConsent, getActiveStudentId, saveConsent } from './services/api'

const never = [
  { icon: VideoOff, title: 'Camera or microphone recordings', note: 'Self-study camera is off by default. If enabled, it is a local preview only.' },
  { icon: EyeOff, title: 'Face images or recognition profiles', note: 'The preview only checks whether a face is visible. No images or face details are saved.' },
  { icon: BookOpen, title: 'Grades or attention scores', note: 'No camera choice or practice answer affects a grade.' },
]
const permissions = {
  Student: { access: 'Your own recap and private answers.', boundary: 'No access to anyone else’s session.' },
  Teacher: { access: 'Class totals and examples shared by choice.', boundary: 'No private practice answers, receipts, or camera feed.' },
  Admin: { access: 'The example retention policy and fairness overview.', boundary: 'No private session details or individual scores.' },
}
const fairness = [
  { title: 'Camera off', value: 94, total: '47 / 50' },
  { title: 'Camera on', value: 96, total: '48 / 50' },
]

export default function PrivacyStudio({ role, preferences, change, clear }: { role: Role, preferences: Preferences, change: (v: Preferences) => void, clear: () => void }) {
  const [deleting, setDeleting] = useState(false)
  const [notice, setNotice] = useState('')
  const [previewRole, setPreviewRole] = useState<Role>(role)
  const [cameraCues, setCameraCues] = useState(false)

  useEffect(() => {
    let ignore = false
    void fetchConsent(getActiveStudentId()).then(remote => {
      if (ignore || !remote) return
      setCameraCues(remote.optional_camera_cues)
      change({
        remember: remote.remember_lesson_position,
        answers: remote.keep_practice_answers,
        days: Math.min(30, Math.max(1, remote.retention_days)),
      })
    }).catch(() => null)
    return () => { ignore = true }
    // Hydrate once on mount from backend consent store if available
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function updatePreferences(next: Preferences) {
    setNotice('')
    change(next)
    void saveConsent({
      student_id: getActiveStudentId(),
      remember_lesson_position: next.remember,
      keep_practice_answers: next.answers,
      optional_camera_cues: cameraCues,
      retention_days: next.days,
    }).catch(() => null)
  }
  return <>
    <PageHeading index="05 / Privacy & Admin" title="Your learning stays yours." subtitle="Choose what this tab holds onto. Everything else stays off." action={<span className="inline-flex items-center gap-2 rounded-full border border-[#d7e5db] bg-[#edf4ee] px-3 py-2 text-sm font-medium text-sage"><ShieldCheck size={17}/> Private by design</span>} />
    <div className="grid items-stretch gap-5 md:grid-cols-2">
      <section className={`${panel} overflow-hidden`} aria-labelledby="record-title">
        <div className="bg-[#eaf2ed] p-4 text-sage sm:p-5"><div className={`${mono} flex items-center gap-2`}><ShieldCheck size={17}/> You decide</div><h2 id="record-title" className="mt-1 text-2xl font-semibold tracking-[-0.04em]">What We Record</h2><p className="mt-1 text-sm">Optional, and only held in this tab.</p></div>
        <div className="divide-y divide-line px-4 sm:px-5">
          {([{ key: 'remember', title: 'Remember lesson position', note: 'Pick up from the same timestamp when you reopen Classroom in this tab.' }, { key: 'answers', title: 'Keep practice answers', note: 'Keep your check and teach-back for this tab only. Teachers never see them.' }] as const).map(item => <div key={item.key} className="flex items-center justify-between gap-3 py-3"><div><h3 className="text-sm font-semibold">{item.title}</h3><p className="mt-1 text-sm leading-relaxed text-muted">{item.note}</p></div><Toggle checked={preferences[item.key]} label={item.title} change={value => { updatePreferences({ ...preferences, [item.key]: value }) }} /></div>)}
        </div>
      </section>
      <section className={`${panel} overflow-hidden`} aria-labelledby="never-title">
        <div className="bg-[#f6eae5] p-4 text-clay sm:p-5"><div className={`${mono} flex items-center gap-2`}><LockKeyhole size={16}/> Non-negotiable</div><h2 id="never-title" className="mt-1 text-2xl font-semibold tracking-[-0.04em]">Never Record</h2><p className="mt-1 text-sm">These aren’t available to turn on.</p></div>
        <div className="divide-y divide-line px-4 sm:px-5">{never.map(({ icon: Icon, title, note }) => <div key={title} className="flex gap-3 py-3"><Icon size={18} className="mt-0.5 shrink-0 text-clay"/><div><h3 className="text-sm font-semibold">{title}</h3><p className="mt-1 text-sm leading-relaxed text-muted">{note}</p></div></div>)}</div>
      </section>
    </div>
    <section className="mt-5 grid gap-5 rounded-[21px] border border-[#404b44] bg-ink p-4 text-white sm:p-6 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div>
        <p className={`${mono} flex items-center gap-2 text-[#c6dfcf]`}><Clock3 size={16}/> Data lifetime</p>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><label htmlFor="retention" className="text-xl font-semibold tracking-[-0.03em]">Auto-delete after</label><output htmlFor="retention" className="rounded-full border border-[#718278] px-3 py-1.5 font-mono text-sm tabular-nums text-[#d7ecde]">{preferences.days} days</output></div>
        <input value={preferences.days} min={1} max={30} onChange={event => { updatePreferences({ ...preferences, days: Number(event.target.value) }) }} id="retention" type="range" aria-valuetext={`${preferences.days} days`} className="block h-11 w-full accent-[#bce5cc]" />
        <div className="flex justify-between text-sm text-[#d5e1d9]"><span>1 day</span><span>30 days</span></div>
        <p className="mt-3 text-sm leading-relaxed text-[#d5e1d9]">This is a policy preview. The demo clears when you close or reload the tab, regardless of the slider.</p>
      </div>
      <div className="border-t border-[#57655c] pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-5">
        <h2 className="text-xl font-semibold tracking-[-0.03em]">Start with a clean slate.</h2><p className="mt-2 text-sm leading-relaxed text-[#d5e1d9]">Clear this tab’s session, lesson progress, answers, and preferences at once.</p>
        <button type="button" className={`${clay} mt-4`} onClick={() => setDeleting(true)}><Trash2 size={17}/> Delete All Data</button>
        {notice && <p className="mt-2 text-sm text-[#d5e1d9]" role="status">{notice}</p>}
      </div>
    </section>
    <div className="mt-5 grid gap-5 md:grid-cols-2">
      <section className={`${panel} p-4 sm:p-6`}>
        <p className={`${mono} flex items-center gap-2 text-sage`}><Users size={16}/> Admin / Access</p><h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em]">Roles & boundaries</h2>
        <div role="group" aria-label="Preview role permissions" className="mt-4 flex flex-wrap gap-1.5">{roles.map(r => <button type="button" key={r} aria-pressed={r === previewRole} className={`${soft} ${r === previewRole ? 'border-sage bg-[#eaf2ed] text-sage' : ''}`} onClick={() => setPreviewRole(r)}>{r}</button>)}</div>
        <div aria-live="polite" className="mt-4 rounded-xl bg-[#f2f5f1] p-3 text-sm"><p className="font-semibold">{permissions[previewRole].access}</p><p className="mt-1 text-muted">{permissions[previewRole].boundary}</p></div>
        <p className="mt-3 text-sm text-muted">Role controls preview what each view can show. They don’t grant access or create accounts.</p>
      </section>
      <section className={`${panel} p-4 sm:p-6`}>
        <p className={`${mono} flex items-center gap-2 text-sage`}><ShieldCheck size={16}/> Admin / Fairness</p><h2 className="mt-2 text-2xl font-semibold tracking-[-0.04em]">Same chance to get help.</h2><p className="mt-2 text-sm text-muted">Help offered by camera choice · illustrative comparison</p>
        {fairness.map(row => <div key={row.title} className="mt-3"><div className="mb-1 flex flex-wrap justify-between gap-1 text-sm"><span>{row.title}</span><span className="font-mono text-sage">{row.value}% · {row.total}</span></div><div className="h-2 overflow-hidden rounded-full bg-[#e5ebe6]"><div className="h-full rounded-full bg-sage" style={{ width: `${row.value}%` }}/></div></div>)}
        <p className="mt-4 flex items-start gap-2 text-sm text-muted"><ArrowRight size={16} className="mt-0.5 shrink-0 text-sage"/> Camera choice never gates captions, checks, or help. These bars are not measured from this tab.</p>
      </section>
    </div>
    {deleting && <Dialog title="Delete all data in this tab?" close={() => setDeleting(false)}>
      <p className="leading-relaxed text-muted">This removes your Companion session, saved lesson position, practice answers, and preferences. The public sample lesson and sample class summary will still be available.</p>
      <div className="mt-5 flex flex-wrap gap-2"><button type="button" className={soft} onClick={() => setDeleting(false)}>Cancel</button><button type="button" className={clay} onClick={() => { void deleteAllStudentData(getActiveStudentId()).catch(() => null); setCameraCues(false); clear(); setDeleting(false); setNotice('All data in this tab was cleared.') }}><Trash2 size={16}/> Delete all data</button></div>
    </Dialog>}
  </>
}
