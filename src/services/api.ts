import type { Role } from '../studio-ui'

const rawApiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '')

export const API_BASE_URL = rawApiUrl || (import.meta.env.DEV ? 'http://127.0.0.1:8000' : '')
export const SSE_BASE_URL = rawApiUrl || 'http://127.0.0.1:8000'

const TOKEN_KEY = 'engageai_jwt'
const STUDENT_ID_KEY = 'engageai_student_id'
const DEFAULT_STUDENT_ID = 'stu-aarav'

let memoryToken: string | null = null
let memoryStudentId: string = DEFAULT_STUDENT_ID

export function getAuthToken(): string | null {
  if (memoryToken) return memoryToken
  try {
    return window.sessionStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setAuthToken(token: string | null): void {
  memoryToken = token
  try {
    if (token) window.sessionStorage.setItem(TOKEN_KEY, token)
    else window.sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    /* ignore storage restrictions */
  }
}

export function getActiveStudentId(): string {
  try {
    return window.sessionStorage.getItem(STUDENT_ID_KEY) || memoryStudentId
  } catch {
    return memoryStudentId
  }
}

export function setActiveStudentId(studentId: string): void {
  memoryStudentId = studentId
  try {
    window.sessionStorage.setItem(STUDENT_ID_KEY, studentId)
  } catch {
    /* ignore storage restrictions */
  }
}

export type ClassroomMode = 'Recorded' | 'Live Class' | 'Coding Lab'
export type CompassState = 'On Track' | 'Deep Focus' | 'Stuck but Trying' | 'Drifting' | 'Needs Check-In'
export type ResearchLabel = 'Highly Engaged' | 'Moderately Engaged' | 'Disengaged'

export interface HealthComponent {
  title: string
  status: string
  healthy: boolean
}

export interface HealthResponse {
  status: string
  components: HealthComponent[]
  active_sse_subscribers: number
  min_privacy_group_size: number
}

export interface LoginRequest {
  email: string
  role: Role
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
  role: Role
  user_name: string
  student_id: string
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

export interface LMSConnectRequest {
  provider: string
  endpoint_url: string
  connected: boolean
}

export interface LMSConfigOut {
  id: string
  institution_id: string
  provider: string
  endpoint_url: string
  connected: boolean
  last_synced_at: string | null
}

export interface ConsentUpdateRequest {
  student_id: string
  compass_playback_checks: boolean
  anonymous_class_map: boolean
  optional_camera_cues: boolean
  retention_days: number
}

export interface ConsentOut {
  student_id: string
  institution_id: string
  compass_playback_checks: boolean
  anonymous_class_map: boolean
  optional_camera_cues: boolean
  retention_days: number
  updated_at: string
}

export interface DeleteAllResponse {
  student_id: string
  deleted_windows: number
  deleted_poll_responses: number
  deleted_consents: number
  status: string
}

export interface IngestWindowRequest {
  student_id: string
  lecture_id?: string
  chapter_index?: number
  mode?: ClassroomMode
  visual_score?: number | null
  playback_score: number
  interaction_score: number
  camera_active?: boolean
  occluded_flag?: boolean
  i_am_lost?: boolean
  coding_runs?: number
  coding_errors?: number
  consented_support?: boolean
  support_note?: string | null
}

export interface IngestWindowResponse {
  window_id: string
  student_id: string
  lecture_id: string
  mode: ClassroomMode
  timestamp: string
  visual_score: number
  playback_score: number
  interaction_score: number
  visual_contribution: number
  playback_contribution: number
  interaction_contribution: number
  total_score: number
  confidence: number
  camera_active: boolean
  occluded_flag: boolean
  compass_state: CompassState
  research_label: ResearchLabel
  drop_risk_pct: number
  drop_risk_label: string
  zero_camera_penalty: boolean
}

export interface CourseMasteryOut {
  id: string
  code: string
  title: string
  concepts_mastered: number
  concepts_total: number
  mastery_pct: number
}

export interface RecapItemOut {
  id: string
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
}

export interface EngagementOverviewResponse {
  student_id: string
  compass_state: CompassState
  effort: number
  understanding: number
  research_label: ResearchLabel
  continuous_score: number
  drop_risk_pct: number
  drop_risk_label: string
  confidence: number
  shared_record: boolean
  courses: CourseMasteryOut[]
  recap_pack: RecapItemOut[]
  session_receipt: Record<string, string>
  e1_e5_ladder: BenchmarkStepOut[]
  benchmark_note: string
  stored_10s_fields: string[]
}

export interface EngagementCorrectionRequest {
  corrected_state?: CompassState
  share_record?: boolean
}

export interface EngagementCorrectionResponse {
  student_id: string
  compass_state: CompassState
  shared_record: boolean
  preview_notice: string
}

export interface LectureOut {
  id: string
  course_id: string
  title: string
  mode: string
  instructor_name: string
  participant_count: number
  started_at: string
  active: boolean
}

export interface LectureCreateRequest {
  course_id?: string
  title: string
  mode?: ClassroomMode
  instructor_name?: string
  participant_count?: number
}

export interface ChapterLostSummary {
  chapter_index: number
  title: string
  visible: boolean
  reported_lost: number | null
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
  privacy_threshold: number
  total_participants: number
  compass_breakdown: Record<string, number>
  lost_moment_map: ChapterLostSummary[]
  drop_forecast_pct: number[]
  support_list: SupportEntryOut[]
}

export interface PollBroadcastRequest {
  lecture_id?: string
  question: string
  options: string[]
  duration_seconds?: number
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

export interface PollRespondRequest {
  student_id: string
  choice: string
  confidence?: number
}

export interface PollRespondResponse {
  poll_id: string
  student_id: string
  choice: string
  confidence: number
  recorded: boolean
}

async function safeRequest<T>(path: string, init?: RequestInit): Promise<T | null> {
  try {
    const token = getAuthToken()
    const headers = new Headers(init?.headers)
    if (!headers.has('Content-Type') && init?.body) {
      headers.set('Content-Type', 'application/json')
    }
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`)
    }

    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      signal: init?.signal ?? AbortSignal.timeout(3500),
    })
    if (!response.ok) return null
    return (await response.json()) as T
  } catch {
    return null
  }
}

export function fetchHealth(): Promise<HealthResponse | null> {
  return safeRequest<HealthResponse>('/api/health')
}

export async function loginWithConsent(payload: LoginRequest): Promise<LoginResponse | null> {
  const res = await safeRequest<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  if (res) {
    setAuthToken(res.access_token)
    setActiveStudentId(res.student_id)
  }
  return res
}

export function fetchAdminSessions(): Promise<UserSessionOut[] | null> {
  return safeRequest<UserSessionOut[]>('/api/admin/sessions')
}

export function signOutAdminSession(sessionId: string): Promise<UserSessionOut | null> {
  return safeRequest<UserSessionOut>(`/api/admin/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  })
}

export function connectAdminLms(payload: LMSConnectRequest): Promise<LMSConfigOut | null> {
  return safeRequest<LMSConfigOut>('/api/admin/lms/connect', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchConsent(studentId: string = getActiveStudentId()): Promise<ConsentOut | null> {
  return safeRequest<ConsentOut>(`/api/consent/${encodeURIComponent(studentId)}`)
}

export function saveConsent(payload: ConsentUpdateRequest): Promise<ConsentOut | null> {
  return safeRequest<ConsentOut>('/api/consent', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function deleteAllStudentData(
  studentId: string = getActiveStudentId(),
): Promise<DeleteAllResponse | null> {
  const res = await safeRequest<DeleteAllResponse>(`/api/privacy/delete-all/${encodeURIComponent(studentId)}`, {
    method: 'DELETE',
  })
  if (res) {
    setAuthToken(null)
  }
  return res
}

export function ingestWindow(payload: IngestWindowRequest): Promise<IngestWindowResponse | null> {
  return safeRequest<IngestWindowResponse>('/api/ingest/window', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchEngagement(
  studentId: string = getActiveStudentId(),
): Promise<EngagementOverviewResponse | null> {
  return safeRequest<EngagementOverviewResponse>(`/api/engagement/${encodeURIComponent(studentId)}`)
}

export function correctEngagement(
  studentId: string,
  payload: EngagementCorrectionRequest,
): Promise<EngagementCorrectionResponse | null> {
  return safeRequest<EngagementCorrectionResponse>(`/api/engagement/${encodeURIComponent(studentId)}/correct`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchLectures(): Promise<LectureOut[] | null> {
  return safeRequest<LectureOut[]>('/api/lectures')
}

export function createLecture(payload: LectureCreateRequest): Promise<LectureOut | null> {
  return safeRequest<LectureOut>('/api/lectures', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchClassDashboard(lectureId: string = 'lec-cs204-12'): Promise<ClassDashboardResponse | null> {
  return safeRequest<ClassDashboardResponse>(`/api/dashboard/class/${encodeURIComponent(lectureId)}`)
}

export function broadcastPoll(payload: PollBroadcastRequest): Promise<PollOut | null> {
  return safeRequest<PollOut>('/api/polls/broadcast', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchActivePoll(lectureId: string = 'lec-cs204-12'): Promise<PollOut | null> {
  return safeRequest<PollOut>(`/api/polls/active?lecture_id=${encodeURIComponent(lectureId)}`)
}

export function respondToPoll(pollId: string, payload: PollRespondRequest): Promise<PollRespondResponse | null> {
  return safeRequest<PollRespondResponse>(`/api/polls/${encodeURIComponent(pollId)}/respond`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function getReportExportUrl(lectureId: string, format: 'csv' | 'pdf'): string {
  return `${API_BASE_URL}/api/reports/${encodeURIComponent(lectureId)}/export?format=${format}`
}

export interface LectureStreamHandlers {
  onConnected?: (lectureId: string) => void
  onPollBroadcast?: (poll: PollOut) => void
  onWindowIngested?: (event: { lecture_id: string; chapter_index: number; mode: ClassroomMode; i_am_lost: boolean }) => void
  onError?: () => void
}

/**
 * Subscribe to native FastAPI SSE stream directly at SSE_BASE_URL,
 * with automatic reconnect and lightweight polling fallback.
 */
export function subscribeToLectureStream(lectureId: string, handlers: LectureStreamHandlers): () => void {
  let closed = false
  let source: EventSource | null = null
  let reconnectTimer: number | null = null
  let pollTimer: number | null = null
  let retryMs = 1500

  function stopPolling() {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer)
      pollTimer = null
    }
  }

  function startPollingFallback() {
    if (pollTimer !== null || closed) return
    pollTimer = window.setInterval(async () => {
      if (closed) return
      const poll = await fetchActivePoll(lectureId)
      if (poll && !closed) handlers.onPollBroadcast?.(poll)
    }, 5000)
  }

  function connect() {
    if (closed) return
    if (typeof EventSource === 'undefined') {
      startPollingFallback()
      return
    }

    source = new EventSource(`${SSE_BASE_URL}/api/stream/lecture/${encodeURIComponent(lectureId)}`)

    source.addEventListener('connected', () => {
      retryMs = 1500
      stopPolling()
      handlers.onConnected?.(lectureId)
    })

    source.addEventListener('poll_broadcast', event => {
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as PollOut
        handlers.onPollBroadcast?.(parsed)
      } catch {
        /* ignore malformed frame */
      }
    })

    source.addEventListener('window_ingested', event => {
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as {
          lecture_id: string
          chapter_index: number
          mode: ClassroomMode
          i_am_lost: boolean
        }
        handlers.onWindowIngested?.(parsed)
      } catch {
        /* ignore malformed frame */
      }
    })

    source.onerror = () => {
      source?.close()
      source = null
      handlers.onError?.()
      startPollingFallback()
      if (!closed) {
        reconnectTimer = window.setTimeout(() => {
          retryMs = Math.min(retryMs * 2, 15000)
          connect()
        }, retryMs)
      }
    }
  }

  connect()

  return () => {
    closed = true
    source?.close()
    stopPolling()
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer)
  }
}
