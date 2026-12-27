export type RoleType = 'Student' | 'Teacher' | 'Admin'
export type ClassroomMode = 'Recorded' | 'Live Class' | 'Coding Lab'
export type CompassState =
  | 'On Track'
  | 'Deep Focus'
  | 'Stuck but Trying'
  | 'Drifting'
  | 'Needs Check-In'
export type ResearchLabel = 'Highly Engaged' | 'Moderately Engaged' | 'Disengaged'

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {}
const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV)

export const API_BASE_URL: string =
  env.VITE_API_URL ?? (isDev ? '' : 'http://127.0.0.1:8000')
export const SSE_BASE_URL: string =
  env.VITE_SSE_URL ?? env.VITE_API_URL ?? 'http://127.0.0.1:8000'

const TOKEN_KEY = 'engageai_jwt_token'
const STUDENT_ID_KEY = 'engageai_student_id'
const AUTH_USER_KEY = 'engageai_auth_user'

export interface StoredAuthUser {
  role: RoleType
  userName: string
  studentId: string
  email: string
  isDemo: boolean
}

export class ApiHttpError extends Error {
  readonly status: number
  readonly detail: string

  constructor(status: number, detail: string) {
    super(`HTTP ${status}: ${detail}`)
    this.name = 'ApiHttpError'
    this.status = status
    this.detail = detail
  }
}

let lastApiError: ApiHttpError | null = null

export function getLastApiError(): ApiHttpError | null {
  return lastApiError
}

export function getAccessToken(): string | null {
  if (typeof window === 'undefined') return null
  return window.localStorage.getItem(TOKEN_KEY)
}

export function setAccessToken(token: string | null): void {
  if (typeof window === 'undefined') return
  if (token) window.localStorage.setItem(TOKEN_KEY, token)
  else window.localStorage.removeItem(TOKEN_KEY)
}

export function getActiveStudentId(): string {
  if (typeof window === 'undefined') return 'stu-aarav'
  return window.localStorage.getItem(STUDENT_ID_KEY) || 'stu-aarav'
}

export function setActiveStudentId(studentId: string): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(STUDENT_ID_KEY, studentId)
}

export function getStoredAuthUser(): StoredAuthUser | null {
  if (typeof window === 'undefined') return null
  const raw = window.localStorage.getItem(AUTH_USER_KEY)
  if (!raw) return null
  try {
    return JSON.parse(raw) as StoredAuthUser
  } catch {
    return null
  }
}

export function setStoredAuthUser(user: StoredAuthUser | null): void {
  if (typeof window === 'undefined') return
  if (user) window.localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user))
  else window.localStorage.removeItem(AUTH_USER_KEY)
}

export function clearAuthSession(): void {
  const prevToken = getAccessToken()
  setAccessToken(null)
  setStoredAuthUser(null)
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(STUDENT_ID_KEY)
    window.localStorage.removeItem('engageai_offline_windows')
    try {
      const keysToRemove: string[] = []
      for (let i = 0; i < window.sessionStorage.length; i++) {
        const key = window.sessionStorage.key(i)
        if (key && key.startsWith('engageai_')) keysToRemove.push(key)
      }
      keysToRemove.forEach(k => window.sessionStorage.removeItem(k))
    } catch {
      // Ignore storage access restriction
    }
  }
  void prevToken
}

function buildHeaders(extra?: HeadersInit): HeadersInit {
  const token = getAccessToken()
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(extra ?? {}),
  }
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { detail?: unknown }
    if (typeof body?.detail === 'string') return body.detail
    if (Array.isArray(body?.detail) && body.detail.length > 0) {
      return body.detail
        .map((item) =>
          typeof item === 'object' && item !== null && 'msg' in item
            ? String((item as { msg?: unknown }).msg ?? 'Validation error')
            : String(item),
        )
        .join('; ')
    }
  } catch {
    // Non-JSON error body
  }
  return res.statusText || 'Request failed'
}

async function safeRequest<T>(
  path: string,
  init: RequestInit | undefined,
  fallback: T,
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers: buildHeaders(init?.headers),
      signal: init?.signal ?? AbortSignal.timeout(4500),
    })
  } catch {
    // Offline / timeout -> preserve graceful fallback mode
    return fallback
  }

  if (!res.ok) {
    const detail = await parseErrorDetail(res)
    const err = new ApiHttpError(res.status, detail)
    lastApiError = err
    // Surface client/auth/validation errors (401/403/404/409/413/422/429) explicitly
    if (res.status >= 400 && res.status < 500) {
      throw err
    }
    return fallback
  }

  lastApiError = null
  if (res.status === 204) return fallback
  return (await res.json()) as T
}

export interface HealthComponent {
  title: string
  status: string
  healthy: boolean
}

export interface HealthResponse {
  status: string
  demo_mode?: boolean
  components: HealthComponent[]
  active_sse_subscribers: number
  min_privacy_group_size: number
}

export interface RegisterRequest {
  email: string
  password: string
  user_name: string
  role: RoleType
  student_id?: string
  invite_code?: string
  compass_playback_checks?: boolean
  anonymous_class_map?: boolean
  optional_camera_cues?: boolean
}

export interface LoginConsentRequest {
  email: string
  password?: string
  is_demo?: boolean
  role?: RoleType
  user_name?: string
  student_id?: string
  compass_playback_checks?: boolean
  anonymous_class_map?: boolean
  optional_camera_cues?: boolean
}

export interface LoginResponse {
  access_token: string
  token_type: string
  session_id: string
  role: RoleType
  user_name: string
  student_id: string
  email: string
  institution_id: string
}

export interface UserSessionOut {
  id: string
  institution_id: string
  user_name: string
  email: string
  role: string
  started_at: string
  active: boolean
}

export interface LMSConfigOut {
  id: string
  institution_id: string
  provider: string
  endpoint_url: string
  connected: boolean
  last_synced_at: string | null
}

export interface FairnessGroupOut {
  title: string
  value: number
  total: string
  windows: number
}

export interface AdminFairnessResponse {
  camera_off_windows: number
  camera_on_windows: number
  zero_penalty_compliance_pct: number
  groups: FairnessGroupOut[]
}

export interface ConsentOut {
  student_id: string
  institution_id: string
  compass_playback_checks: boolean
  anonymous_class_map: boolean
  optional_camera_cues: boolean
  remember_lesson_position: boolean
  keep_practice_answers: boolean
  retention_days: number
  updated_at: string
}

export interface DeleteAllResponse {
  student_id: string
  deleted_windows: number
  deleted_poll_responses: number
  deleted_consents: number
  deleted_enrollments?: number
  status: string
}

export interface IngestWindowRequest {
  student_id: string
  lecture_id: string
  chapter_index: number
  concept_id?: string
  mode: ClassroomMode
  visual_score: number | null
  playback_score: number
  interaction_score: number
  camera_active: boolean
  occluded_flag: boolean
  i_am_lost?: boolean
  coding_runs?: number
  coding_errors?: number
  confidence_tap?: number | null
  attempts?: number
  hints_used?: number
  help_requests?: number
  questions_asked?: number
  teach_back_score?: number | null
  depth_level?: number
  recovered?: boolean | null
  video_position_sec?: number | null
  consented_support?: boolean
  support_note?: string | null
}

export interface IngestWindowResponse {
  window_id: string
  student_id: string
  lecture_id: string
  chapter_index: number
  concept_id?: string | null
  mode: ClassroomMode
  visual_contribution: number
  playback_contribution: number
  interaction_contribution: number
  total_score: number
  confidence: number
  evidence_quality: number
  zero_camera_penalty: boolean
  confidence_tap?: number | null
  teach_back_score?: number | null
  recovered?: boolean | null
  video_position_sec?: number | null
  compass_state: CompassState
  research_label: ResearchLabel
  drop_risk_pct: number
  timestamp: string
}

export interface CourseMasteryOut {
  course_id: string
  code: string
  title: string
  concepts_mastered: number
  concepts_total: number
  instructor_name: string
  mastery_pct: number
  default_lecture_id?: string | null
}

export interface RecapItemOut {
  id: string
  lecture_id: string
  course_id: string
  chapter_index: number
  timestamp_label: string
  title: string
  note: string
  flashcard_q: string
  flashcard_a: string
}

export interface BenchmarkStepOut {
  step: string
  f1_score: number
  stage: string
  title: string
  summary: string
  metric: string
}

export interface ConceptJourneyPointOut {
  chapter_index: number
  time_label: string
  title: string
  effort: number | null
  understanding: number | null
  compass_state: CompassState | null
  note: string
}

export interface RevisitClipOut {
  start_sec: number
  end_sec: number
  label: string
  chapter_index: number
}

export interface SessionReceiptOut {
  collected: string
  inferred: string
  visibility: string
  longest_sustained_windows?: number
  teach_back_depth?: string | null
}

export interface EngagementOverviewResponse {
  student_id: string
  lecture_id: string
  has_data: boolean
  compass_state: CompassState | null
  research_label: ResearchLabel | null
  continuous_score: number | null
  confidence: number
  drop_risk_pct: number | null
  drop_risk_label: string | null
  zero_camera_penalty: boolean
  shared_record: boolean
  stored_10s_fields: string[]
  courses: CourseMasteryOut[]
  recap_pack: RecapItemOut[]
  revisit_clips?: RevisitClipOut[]
  concept_journey?: ConceptJourneyPointOut[]
  e1_e5_ladder: BenchmarkStepOut[]
  benchmark_note: string
  session_receipt: SessionReceiptOut
  last_updated: string | null
}

export interface TeachBackEvaluateResponse {
  teach_back_score: number
  depth_level: number
  depth_label: 'surface' | 'procedural' | 'conceptual'
  matched_keywords: string[]
  feedback: string
}

export interface LectureOut {
  id: string
  institution_id: string
  course_id: string
  title: string
  mode: string
  instructor_name: string
  participant_count: number
  join_code?: string | null
  chapters?: string[]
  started_at: string
  active: boolean
}

export interface JoinLectureResponse {
  enrolled: boolean
  lecture: LectureOut
}

export interface ChapterLostSummary {
  chapter_index: number
  title: string
  total_windows: number
  reported_lost: number | null
  visible: boolean
  status: string
}

export interface SupportEntryOut {
  code: string
  chapter_index: number
  window: string
  issue: string
  positive_factor: string
  friction_factor: string
  positive_strength: number
  friction_strength: number
}

export interface ClassDashboardResponse {
  lecture: LectureOut
  lecture_id: string
  lecture_title: string
  course_code: string
  total_participants: number
  participant_count: number
  privacy_threshold: number
  compass_breakdown: Record<string, number>
  do_next_recommendation: string
  lost_moment_map: ChapterLostSummary[]
  drop_forecast_pct: number[]
  polls_count?: number
  recovered_pct?: number | null
  merged_struggle_clips?: RevisitClipOut[]
  support_list: SupportEntryOut[]
}

export interface PollOut {
  id: string
  lecture_id: string
  question: string
  options: string[]
  duration_seconds: number
  active: boolean
  created_at: string
  expires_at: string
}

export async function fetchHealth(): Promise<HealthResponse | null> {
  return safeRequest<HealthResponse | null>('/api/health', { method: 'GET' }, null)
}

export async function registerAccount(payload: RegisterRequest): Promise<LoginResponse | null> {
  const res = await safeRequest<LoginResponse | null>(
    '/api/auth/register',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
  if (res) {
    setAccessToken(res.access_token)
    setActiveStudentId(res.student_id)
    setStoredAuthUser({
      role: res.role,
      userName: res.user_name,
      studentId: res.student_id,
      email: res.email,
      isDemo: false,
    })
  }
  return res
}

export async function loginWithConsent(payload: LoginConsentRequest): Promise<LoginResponse | null> {
  const res = await safeRequest<LoginResponse | null>(
    '/api/auth/login',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
  if (res) {
    setAccessToken(res.access_token)
    setActiveStudentId(res.student_id)
    setStoredAuthUser({
      role: res.role,
      userName: res.user_name,
      studentId: res.student_id,
      email: res.email,
      isDemo: Boolean(payload.is_demo),
    })
  }
  return res
}

export async function logoutSession(): Promise<{ logged_out: boolean } | null> {
  return safeRequest<{ logged_out: boolean } | null>('/api/auth/logout', { method: 'POST' }, null)
}

export async function fetchAdminSessions(): Promise<UserSessionOut[] | null> {
  return safeRequest<UserSessionOut[] | null>('/api/admin/sessions', { method: 'GET' }, null)
}

export async function signOutAdminSession(sessionId: string): Promise<UserSessionOut | null> {
  return safeRequest<UserSessionOut | null>(
    `/api/admin/sessions/${encodeURIComponent(sessionId)}`,
    { method: 'DELETE' },
    null,
  )
}

export async function fetchAdminLms(): Promise<LMSConfigOut | null> {
  return safeRequest<LMSConfigOut | null>('/api/admin/lms', { method: 'GET' }, null)
}

export async function connectAdminLms(payload: {
  provider: string
  endpoint_url: string
  connected: boolean
}): Promise<LMSConfigOut | null> {
  return safeRequest<LMSConfigOut | null>(
    '/api/admin/lms/connect',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function fetchAdminFairness(): Promise<AdminFairnessResponse | null> {
  return safeRequest<AdminFairnessResponse | null>('/api/admin/fairness', { method: 'GET' }, null)
}

export async function fetchConsent(studentId = getActiveStudentId()): Promise<ConsentOut | null> {
  return safeRequest<ConsentOut | null>(
    `/api/consent/${encodeURIComponent(studentId)}`,
    { method: 'GET' },
    null,
  )
}

export async function saveConsent(payload: {
  student_id: string
  compass_playback_checks?: boolean
  anonymous_class_map?: boolean
  optional_camera_cues?: boolean
  remember_lesson_position?: boolean
  keep_practice_answers?: boolean
  retention_days?: number
}): Promise<ConsentOut | null> {
  return safeRequest<ConsentOut | null>(
    '/api/consent',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function deleteAllStudentData(
  studentId = getActiveStudentId(),
): Promise<DeleteAllResponse | null> {
  return safeRequest<DeleteAllResponse | null>(
    `/api/privacy/delete-all/${encodeURIComponent(studentId)}`,
    { method: 'DELETE' },
    null,
  )
}

export async function ingestWindow(
  payload: IngestWindowRequest,
): Promise<IngestWindowResponse | null> {
  return safeRequest<IngestWindowResponse | null>(
    '/api/ingest/window',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function fetchEngagement(
  studentId = getActiveStudentId(),
  lectureId = 'lec-ai-01',
): Promise<EngagementOverviewResponse | null> {
  return safeRequest<EngagementOverviewResponse | null>(
    `/api/engagement/${encodeURIComponent(studentId)}?lecture_id=${encodeURIComponent(lectureId)}`,
    { method: 'GET' },
    null,
  )
}

export async function correctEngagement(
  studentId: string,
  payload: {
    corrected_state?: CompassState
    share_record?: boolean
    lecture_id?: string
  },
): Promise<{ student_id: string; compass_state: CompassState; shared_record: boolean } | null> {
  return safeRequest(
    `/api/engagement/${encodeURIComponent(studentId)}/correct`,
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function evaluateTeachBack(payload: {
  lecture_id: string
  chapter_index: number
  concept_id?: string
  explanation: string
}): Promise<TeachBackEvaluateResponse | null> {
  return safeRequest<TeachBackEvaluateResponse | null>(
    '/api/teach-back/evaluate',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export interface PeerHintOut {
  id: string
  lecture_id: string
  chapter_index: number
  concept_id?: string | null
  hint_text: string
  created_at: string
}

export interface PeerHintListResponse {
  lecture_id: string
  chapter_index: number
  unlocked: boolean
  distinct_lost_students: number
  min_privacy_group_size: number
  hints: PeerHintOut[]
}

export async function fetchLectures(): Promise<LectureOut[] | null> {
  return safeRequest<LectureOut[] | null>('/api/lectures', { method: 'GET' }, null)
}

export async function fetchLectureDetails(lectureId: string): Promise<LectureOut | null> {
  return safeRequest<LectureOut | null>(
    `/api/lectures/${encodeURIComponent(lectureId)}`,
    { method: 'GET' },
    null,
  )
}

export async function createLecture(payload: {
  course_id: string
  title: string
  mode: ClassroomMode
  instructor_name?: string
  participant_count?: number
  chapters?: string[]
}): Promise<LectureOut | null> {
  return safeRequest<LectureOut | null>(
    '/api/lectures',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function joinLecture(joinCode: string): Promise<JoinLectureResponse | null> {
  return safeRequest<JoinLectureResponse | null>(
    '/api/lectures/join',
    { method: 'POST', body: JSON.stringify({ join_code: joinCode }) },
    null,
  )
}

export async function fetchPeerHints(
  lectureId: string,
  chapterIndex: number,
): Promise<PeerHintListResponse | null> {
  return safeRequest<PeerHintListResponse | null>(
    `/api/lectures/${encodeURIComponent(lectureId)}/peer-hints?chapter_index=${encodeURIComponent(String(chapterIndex))}`,
    { method: 'GET' },
    null,
  )
}

export async function submitPeerHint(
  lectureId: string,
  payload: { chapter_index: number; concept_id?: string; hint_text: string },
): Promise<PeerHintOut | null> {
  return safeRequest<PeerHintOut | null>(
    `/api/lectures/${encodeURIComponent(lectureId)}/peer-hints`,
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function fetchClassDashboard(
  lectureId = 'lec-ai-01',
): Promise<ClassDashboardResponse | null> {
  return safeRequest<ClassDashboardResponse | null>(
    `/api/dashboard/class/${encodeURIComponent(lectureId)}`,
    { method: 'GET' },
    null,
  )
}

export async function broadcastPoll(payload: {
  lecture_id: string
  question: string
  options: string[]
  duration_seconds?: number
}): Promise<PollOut | null> {
  return safeRequest<PollOut | null>(
    '/api/polls/broadcast',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function fetchActivePoll(lectureId = 'lec-ai-01'): Promise<PollOut | null> {
  return safeRequest<PollOut | null>(
    `/api/polls/active?lecture_id=${encodeURIComponent(lectureId)}`,
    { method: 'GET' },
    null,
  )
}

export async function respondToPoll(
  pollId: string,
  payload: { student_id: string; choice: string; confidence?: number },
): Promise<{ recorded: boolean } | null> {
  return safeRequest(
    `/api/polls/${encodeURIComponent(pollId)}/respond`,
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export function getReportExportUrl(lectureId: string, format: 'csv' | 'pdf'): string {
  return `${API_BASE_URL}/api/reports/${encodeURIComponent(lectureId)}/export?format=${format}`
}

export async function downloadLectureReport(
  lectureId: string,
  format: 'csv' | 'pdf',
): Promise<Blob | null> {
  const url = getReportExportUrl(lectureId, format)
  const token = getAccessToken()
  let res: Response
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      signal: AbortSignal.timeout(6000),
    })
  } catch {
    return null
  }
  if (!res.ok) {
    const detail = await parseErrorDetail(res)
    const err = new ApiHttpError(res.status, detail)
    lastApiError = err
    if (res.status >= 400 && res.status < 500) {
      throw err
    }
    return null
  }
  return await res.blob()
}

export function subscribeToLectureStream(
  lectureId: string,
  handlers: {
    onPoll?: (poll: PollOut) => void
    onPollBroadcast?: (poll: PollOut) => void
    onPollResponse?: (payload: { lecture_id: string; poll_id: string }) => void
    onWindowUpdate?: (payload: { lecture_id: string; chapter_index: number; i_am_lost?: boolean }) => void
    onWindowIngested?: (payload: { lecture_id: string; chapter_index: number; i_am_lost?: boolean }) => void
    onConnected?: () => void
  },
): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => {}
  }

  const token = getAccessToken()
  if (!token) {
    return () => {}
  }

  let closed = false
  const streamUrl = `${SSE_BASE_URL}/api/stream/lecture/${encodeURIComponent(lectureId)}?token=${encodeURIComponent(token)}`
  const source = new EventSource(streamUrl)

  source.addEventListener('connected', () => {
    handlers.onConnected?.()
  })

  source.addEventListener('poll_broadcast', (event) => {
    if (closed) return
    try {
      const parsed = JSON.parse((event as MessageEvent<string>).data) as PollOut
      handlers.onPoll?.(parsed)
      handlers.onPollBroadcast?.(parsed)
    } catch {
      // Ignore malformed SSE payload
    }
  })

  source.addEventListener('poll_response', (event) => {
    if (closed) return
    try {
      const parsed = JSON.parse((event as MessageEvent<string>).data) as {
        lecture_id: string
        poll_id: string
      }
      handlers.onPollResponse?.(parsed)
    } catch {
      // Ignore malformed SSE payload
    }
  })

  source.addEventListener('window_update', (event) => {
    if (closed) return
    try {
      const parsed = JSON.parse((event as MessageEvent<string>).data) as {
        lecture_id: string
        chapter_index: number
        i_am_lost?: boolean
      }
      handlers.onWindowUpdate?.(parsed)
      handlers.onWindowIngested?.(parsed)
    } catch {
      // Ignore malformed SSE payload
    }
  })

  return () => {
    closed = true
    source.close()
  }
}

export interface BenchmarkDatasetInfo {
  name: string
  institution: string
  samples: number
  subjects?: number
  target_labels: string[]
  engagement_scale?: string
  modality: string
  preprocessing: string
  notes: string
}

export interface BenchmarkSummaryResponse {
  is_synthetic?: boolean
  data_source?: string
  disclaimer?: string
  datasets: BenchmarkDatasetInfo[]
  ethical_limitations: string[]
}

export interface ModelEvaluationResponse {
  algorithm: string
  is_synthetic?: boolean
  data_source?: string
  disclaimer?: string
  train_samples: number
  test_samples: number
  accuracy: number
  macro_f1: number
  confusion_matrix: number[][]
  labels: string[]
  feature_importances: Record<string, number>
}

export interface LectureQuizOption {
  id: string
  text: string
}

export interface LectureQuizItem {
  id: string
  lecture_id?: string
  chapter_index?: number
  question: string
  options: LectureQuizOption[]
  correct_option_id?: string | null
  explanation?: string | null
  lecture_time_s: number
}

export interface QuizSubmitResponse {
  status: string
  quiz_id: string
  lecture_id: string
  is_correct: boolean
  correct_option_id: string
  explanation: string
}

export async function fetchBenchmarkSummary(): Promise<BenchmarkSummaryResponse | null> {
  return safeRequest<BenchmarkSummaryResponse | null>(
    '/api/evaluation/benchmark_summary',
    { method: 'GET' },
    null,
  )
}

export async function runModelEvaluation(
  algorithm: 'random_forest' | 'logistic_regression' = 'random_forest',
): Promise<ModelEvaluationResponse | null> {
  return safeRequest<ModelEvaluationResponse | null>(
    `/api/evaluation/run_model_evaluation?algorithm=${encodeURIComponent(algorithm)}`,
    { method: 'POST' },
    null,
  )
}

export async function fetchLectureQuizzes(lectureId: string): Promise<LectureQuizItem[]> {
  return safeRequest<LectureQuizItem[]>(
    `/api/interactions/quizzes/${encodeURIComponent(lectureId)}`,
    { method: 'GET' },
    [],
  )
}

export async function createLectureQuiz(
  lectureId: string,
  payload: {
    chapter_index?: number
    question: string
    options: LectureQuizOption[]
    correct_option_id: string
    explanation?: string
    lecture_time_s?: number
  },
): Promise<LectureQuizItem | null> {
  return safeRequest<LectureQuizItem | null>(
    `/api/interactions/quizzes/${encodeURIComponent(lectureId)}`,
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function deleteLectureQuiz(
  lectureId: string,
  quizId: string,
): Promise<{ status: string } | null> {
  return safeRequest<{ status: string } | null>(
    `/api/interactions/quizzes/${encodeURIComponent(lectureId)}/${encodeURIComponent(quizId)}`,
    { method: 'DELETE' },
    null,
  )
}

export async function submitLectureQuiz(payload: {
  student_id: string
  lecture_id: string
  quiz_id: string
  selected_option_id: string
  response_time_s?: number
}): Promise<QuizSubmitResponse | null> {
  return safeRequest<QuizSubmitResponse | null>(
    '/api/interactions/submit_quiz',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export interface StudentActivityAlert {
  group_label: string
  topic: string
  group_size: number
  copy_paste: number
  zoom_shortcut: number
  video_skip: number
  tab_switch: number
  gaze_away: number
  risk_score: number
  risk_level: 'Low' | 'Moderate' | 'High'
}

export interface TeacherInsightsResponse {
  lecture_id: string
  privacy_threshold: number
  distinct_students: number
  cohort_visible: boolean
  privacy_notice: string
  student_alerts: StudentActivityAlert[]
  total_integrity_flags: number | null
  total_video_skips: number | null
  total_gaze_away: number | null
  total_tab_switches: number | null
}

export async function logStudentActivity(payload: {
  student_id: string
  lecture_id: string
  event_type: 'copy_paste' | 'zoom_shortcut' | 'video_skip' | 'tab_switch' | 'gaze_away'
  detail?: string
  topic?: string
}): Promise<void> {
  await safeRequest(
    '/api/interactions/activity',
    { method: 'POST', body: JSON.stringify(payload) },
    null,
  )
}

export async function fetchTeacherInsights(lectureId: string): Promise<TeacherInsightsResponse | null> {
  return safeRequest<TeacherInsightsResponse | null>(
    `/api/interactions/teacher-insights/${encodeURIComponent(lectureId)}`,
    { method: 'GET' },
    null,
  )
}

export async function queryTeacherAssistant(
  lectureId: string,
  question: string,
): Promise<{ answer: string } | null> {
  return safeRequest<{ answer: string } | null>(
    '/api/interactions/assistant',
    { method: 'POST', body: JSON.stringify({ lecture_id: lectureId, question }) },
    null,
  )
}
