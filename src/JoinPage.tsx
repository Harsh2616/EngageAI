import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { ArrowRight, Compass, LogIn, QrCode, Radio } from 'lucide-react'
import { useAuth } from './context/AuthContext'
import { ApiHttpError, joinLecture, type LectureOut } from './services/api'
import { dark, mono, PageHeading, panel, soft } from './studio-ui'

export default function JoinPage() {
  const { code } = useParams<{ code?: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { user, demoEnabled, switchDemoRole } = useAuth()

  const [inputCode, setInputCode] = useState((code ?? '').toUpperCase())
  const [status, setStatus] = useState<'idle' | 'joining' | 'joined' | 'error'>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const [joinedLecture, setJoinedLecture] = useState<LectureOut | null>(null)
  const [newlyEnrolled, setNewlyEnrolled] = useState(true)
  const autoAttemptedRef = useRef<string | null>(null)

  const handleJoin = useCallback(async (rawCode: string) => {
    const cleaned = rawCode.trim().toUpperCase()
    if (cleaned.length < 4) {
      setStatus('error')
      setErrorMsg('Enter a valid 6-character class join code (e.g. CS204A).')
      return
    }
    setStatus('joining')
    setErrorMsg('')
    try {
      const res = await joinLecture(cleaned)
      if (res) {
        setJoinedLecture(res.lecture)
        setNewlyEnrolled(res.enrolled)
        setStatus('joined')
      } else {
        // Offline fallback for seeded demo codes
        const offlineMap: Record<string, LectureOut> = {
          AI101A: {
            id: 'lec-ai-01',
            institution_id: 'inst-demo-01',
            course_id: 'course-ai',
            title: 'Introduction to Artificial Intelligence',
            mode: 'Recorded',
            instructor_name: 'Aesha Sulthana',
            participant_count: 5,
            join_code: 'AI101A',
            chapters: ['What is AI?', 'Search Algorithms', 'Knowledge Representation', 'Machine Learning Basics', 'AI Ethics & Future'],
            started_at: new Date().toISOString(),
            active: true,
          },
          ML201B: {
            id: 'lec-ml-01',
            institution_id: 'inst-demo-01',
            course_id: 'course-ml',
            title: 'Supervised & Unsupervised Learning',
            mode: 'Recorded',
            instructor_name: 'Aesha Sulthana',
            participant_count: 5,
            join_code: 'ML201B',
            chapters: ['Supervised Learning', 'Linear Regression', 'Decision Trees', 'Clustering (K-Means)', 'Model Evaluation'],
            started_at: new Date().toISOString(),
            active: true,
          },
          DL301C: {
            id: 'lec-dl-01',
            institution_id: 'inst-demo-01',
            course_id: 'course-dl',
            title: 'Neural Networks & Backpropagation',
            mode: 'Recorded',
            instructor_name: 'Aesha Sulthana',
            participant_count: 5,
            join_code: 'DL301C',
            chapters: ['Perceptrons', 'Activation Functions', 'Backpropagation', 'CNNs & RNNs', 'Transformers'],
            started_at: new Date().toISOString(),
            active: true,
          },
          CV401D: {
            id: 'lec-cv-01',
            institution_id: 'inst-demo-01',
            course_id: 'course-cv',
            title: 'Image Processing & Object Detection',
            mode: 'Recorded',
            instructor_name: 'Aesha Sulthana',
            participant_count: 5,
            join_code: 'CV401D',
            chapters: ['Image Basics', 'Edge Detection', 'Convolutional Filters', 'Object Detection', 'Semantic Segmentation'],
            started_at: new Date().toISOString(),
            active: true,
          },
          NLP501E: {
            id: 'lec-nlp-01',
            institution_id: 'inst-demo-01',
            course_id: 'course-nlp',
            title: 'Text Processing & Transformers',
            mode: 'Recorded',
            instructor_name: 'Aesha Sulthana',
            participant_count: 5,
            join_code: 'NLP501E',
            chapters: ['Tokenization', 'Word Embeddings', 'RNNs for NLP', 'Attention Mechanism', 'BERT & GPT'],
            started_at: new Date().toISOString(),
            active: true,
          },
        }
        const match = offlineMap[cleaned]
        if (match) {
          setJoinedLecture(match)
          setNewlyEnrolled(true)
          setStatus('joined')
        } else {
          setStatus('error')
          setErrorMsg('Backend unavailable and code does not match a local sample session.')
        }
      }
    } catch (err) {
      setStatus('error')
      setErrorMsg(err instanceof ApiHttpError ? err.detail : 'Unable to join lecture right now.')
    }
  }, [])

  useEffect(() => {
    if (code) {
      setInputCode(code.toUpperCase())
    }
  }, [code])

  useEffect(() => {
    if (!user || !code) return
    const key = `${user.studentId}:${code.toUpperCase()}`
    if (autoAttemptedRef.current === key) return
    autoAttemptedRef.current = key
    void handleJoin(code)
  }, [user, code, handleJoin])

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeading
        index="Join Session"
        title="Enter your class."
        subtitle="Use the 6-character code or QR shared in Zoom, Google Meet, Teams, or the lecture hall."
      />

      {!user ? (
        <section className={`${panel} space-y-5 p-6 sm:p-8`}>
          <div className="flex items-start gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#eaf2ed] text-sage">
              <QrCode size={20} />
            </span>
            <div>
              <h2 className="text-xl font-semibold tracking-[-0.03em] text-ink">
                {inputCode ? `Sign in to join ${inputCode}` : 'Sign in to join a class'}
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">
                Your 10-second Compass and check responses stay private to your student account.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            {demoEnabled && (
              <button
                type="button"
                className={dark}
                onClick={async () => {
                  const role = await switchDemoRole('Student')
                  if (role && inputCode.trim()) {
                    void handleJoin(inputCode)
                  }
                }}
              >
                <Compass size={16} /> Continue as Demo Student (Aarav)
              </button>
            )}
            <button
              type="button"
              className={soft}
              onClick={() => navigate(`/login?next=${encodeURIComponent(location.pathname)}`)}
            >
              <LogIn size={16} /> Sign in or Create Account
            </button>
          </div>
        </section>
      ) : (
        <section className={`${panel} space-y-5 p-6 sm:p-8`}>
          <form
            onSubmit={event => {
              event.preventDefault()
              void handleJoin(inputCode)
            }}
            className="flex flex-wrap items-end gap-3"
          >
            <label className="min-w-48 flex-1 text-sm font-medium text-ink">
              6-Character Join Code
              <input
                type="text"
                required
                minLength={4}
                maxLength={12}
                value={inputCode}
                onChange={event => {
                  setInputCode(event.target.value.toUpperCase())
                  if (status === 'error') setStatus('idle')
                }}
                placeholder="e.g. CS204A"
                className="mt-1.5 block min-h-11 w-full rounded-xl border border-line bg-[#f9faf8] px-3.5 font-mono text-base font-semibold tracking-[0.16em] text-ink uppercase"
              />
            </label>
            <button type="submit" disabled={status === 'joining'} className={dark}>
              {status === 'joining' ? 'Joining…' : 'Join Session'} <ArrowRight size={16} />
            </button>
          </form>

          <p className="text-xs text-muted">
            Sample codes to try: <span className="font-mono font-semibold text-ink">CS204A</span>,{' '}
            <span className="font-mono font-semibold text-ink">CS301B</span>,{' '}
            <span className="font-mono font-semibold text-ink">MA108C</span>.
          </p>

          {status === 'error' && errorMsg && (
            <p role="alert" className="rounded-xl border border-[#e3b9aa] bg-[#f6eae5] px-4 py-3 text-sm font-medium text-clay">
              {errorMsg}
            </p>
          )}

          {status === 'joined' && joinedLecture && (
            <div className="space-y-4 rounded-2xl border border-[#d7e5db] bg-[#edf4ee] p-5">
              <div>
                <p className={`${mono} text-sage`}>
                  {newlyEnrolled ? 'Joined class session' : 'Already enrolled'} · {joinedLecture.join_code}
                </p>
                <h2 className="mt-1 text-xl font-semibold tracking-[-0.03em] text-ink">
                  {joinedLecture.title}
                </h2>
                <p className="mt-1 text-sm text-muted">
                  {joinedLecture.mode} · {joinedLecture.instructor_name} · {joinedLecture.participant_count} participants
                </p>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate(`/sidecar/${encodeURIComponent(joinedLecture.id)}`)}
                  className={dark}
                >
                  <Radio size={16} /> Open Live Sidecar (Zoom / Meet / Phone)
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/classroom/${encodeURIComponent(joinedLecture.id)}`)}
                  className={soft}
                >
                  Open Full Classroom <ArrowRight size={16} />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
