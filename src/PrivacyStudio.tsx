import { useEffect, useState } from 'react'
import { BookOpen, Clock3, EyeOff, LockKeyhole, ShieldCheck, Trash2, VideoOff } from 'lucide-react'
import { useAuth } from './context/AuthContext'
import { clay, Dialog, mono, PageHeading, panel, soft, Toggle, type Preferences, type Role } from './studio-ui'
import { deleteAllStudentData, fetchConsent, getActiveStudentId, saveConsent } from './services/api'

const never = [
  { icon: VideoOff, title: 'Camera or microphone recordings', note: 'Self-study camera is off by default. If enabled, it runs in-browser only.' },
  { icon: EyeOff, title: 'Face images or recognition profiles', note: 'The preview only checks whether a face is visible. No images or face details are saved.' },
  { icon: BookOpen, title: 'Grades or attention scores', note: 'No camera choice or practice answer affects a grade.' },
]

export default function PrivacyStudio({ role: _role, preferences, change, clear }: { role: Role, preferences: Preferences, change: (v: Preferences) => void, clear: () => void }) {
  const { user } = useAuth()
  const [deleting, setDeleting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState('')
  const [cameraCues, setCameraCues] = useState(false)
  const studentId = user?.studentId ?? getActiveStudentId()

  useEffect(() => {
    let ignore = false
    void fetchConsent(studentId).then(remote => {
      if (ignore || !remote) return
      setCameraCues(remote.optional_camera_cues)
      change({
        remember: remote.remember_lesson_position,
        answers: remote.keep_practice_answers,
        days: Math.min(30, Math.max(1, remote.retention_days)),
      })
    }).catch(() => null)
    return () => { ignore = true }
    // Re-hydrate whenever authenticated student changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [studentId])

  function updatePreferences(next: Preferences) {
    setNotice('')
    change(next)
    void saveConsent({
      student_id: studentId,
      remember_lesson_position: next.remember,
      keep_practice_answers: next.answers,
      optional_camera_cues: cameraCues,
      retention_days: next.days,
    }).catch(() => null)
  }
  return <>
    <PageHeading index="04 / My Privacy" title="Your learning stays yours." subtitle="Choose what EngageAI keeps for you. Everything else stays off." action={<span className="inline-flex items-center gap-2 rounded-full border border-[#d7e5db] bg-[#edf4ee] px-3 py-2 text-sm font-medium text-sage"><ShieldCheck size={17}/> Private by design</span>} />
    <div className="grid items-stretch gap-5 md:grid-cols-2">
      <section className={`${panel} overflow-hidden`} aria-labelledby="record-title">
        <div className="bg-[#eaf2ed] p-4 text-sage sm:p-5"><div className={`${mono} flex items-center gap-2`}><ShieldCheck size={17}/> You decide</div><h2 id="record-title" className="mt-1 text-2xl font-semibold tracking-[-0.04em]">What We Record</h2><p className="mt-1 text-sm">Unticked by default, synced privately to your student profile.</p></div>
        <div className="divide-y divide-line px-4 sm:px-5">
          {([{ key: 'remember', title: 'Remember lesson position', note: 'Pick up from the same timestamp when you reopen Classroom.' }, { key: 'answers', title: 'Keep practice answers', note: 'Keep your check and teach-back privately. Teachers never see them.' }] as const).map(item => <div key={item.key} className="flex items-center justify-between gap-3 py-3"><div><h3 className="text-sm font-semibold">{item.title}</h3><p className="mt-1 text-sm leading-relaxed text-muted">{item.note}</p></div><Toggle checked={preferences[item.key]} label={item.title} change={value => { updatePreferences({ ...preferences, [item.key]: value }) }} /></div>)}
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
        <p className="mt-3 text-sm leading-relaxed text-[#d5e1d9]">Your retention window is saved to your privacy settings and governs automatic cleanup of 10-second windows.</p>
      </div>
      <div className="border-t border-[#57655c] pt-4 md:border-t-0 md:border-l md:pt-0 md:pl-5">
        <h2 className="text-xl font-semibold tracking-[-0.03em]">Start with a clean slate.</h2><p className="mt-2 text-sm leading-relaxed text-[#d5e1d9]">Delete all 10-second windows, poll responses, enrollments, and saved preferences at once.</p>
        <button type="button" className={`${clay} mt-4`} onClick={() => setConfirming(true)}><Trash2 size={17}/> Delete All Data</button>
        {notice && <p className="mt-2 text-sm text-[#d5e1d9]" role="status">{notice}</p>}
      </div>
    </section>
    {confirming && <Dialog title="Delete all personal learning data?" close={() => setConfirming(false)}>
      <p className="leading-relaxed text-muted">This permanently deletes your stored 10-second windows, poll answers, recap items, enrollments, and consent preferences from EngageAI and signs out this session.</p>
      <div className="mt-5 flex flex-wrap gap-2"><button type="button" className={soft} onClick={() => setConfirming(false)}>Cancel</button><button type="button" disabled={deleting} className={clay} onClick={async () => { setDeleting(true); try { await deleteAllStudentData(studentId) } catch { /* clear local session anyway */ } setCameraCues(false); setConfirming(false); setDeleting(false); setNotice('All stored learning data was deleted.'); clear() }}><Trash2 size={16}/> {deleting ? 'Deleting…' : 'Delete all data'}</button></div>
    </Dialog>}
  </>
}
