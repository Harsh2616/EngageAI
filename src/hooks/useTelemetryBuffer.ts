import { useCallback, useEffect, useRef, useState } from 'react'
import {
  getAccessToken,
  getActiveStudentId,
  ingestWindow,
  type ClassroomMode,
  type IngestWindowRequest,
  type IngestWindowResponse,
} from '../services/api'

const OFFLINE_QUEUE_KEY = 'engageai_offline_windows'
const MAX_OFFLINE_QUEUE = 50

interface DeltaCounters {
  activePlaySec: number
  pauseCount: number
  rewindCount: number
  seekCount: number
  tabHiddenSec: number
  checkLatencyMs: number | null
  attempts: number
  hintsUsed: number
  helpRequests: number
  questionsAsked: number
  codingRuns: number
  codingErrors: number
  confidenceTap: number | null
  recovered: boolean | null
  videoPositionSec: number | null
}

function emptyDeltas(videoPositionSec: number | null = null): DeltaCounters {
  return {
    activePlaySec: 0,
    pauseCount: 0,
    rewindCount: 0,
    seekCount: 0,
    tabHiddenSec: 0,
    checkLatencyMs: null,
    attempts: 0,
    hintsUsed: 0,
    helpRequests: 0,
    questionsAsked: 0,
    codingRuns: 0,
    codingErrors: 0,
    confidenceTap: null,
    recovered: null,
    videoPositionSec,
  }
}

function readOfflineQueue(): IngestWindowRequest[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as IngestWindowRequest[]) : []
  } catch {
    return []
  }
}

function writeOfflineQueue(items: IngestWindowRequest[]): void {
  if (typeof window === 'undefined') return
  try {
    const capped = items.slice(-MAX_OFFLINE_QUEUE)
    if (capped.length === 0) window.localStorage.removeItem(OFFLINE_QUEUE_KEY)
    else window.localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(capped))
  } catch {
    // Storage quota full
  }
}

function clamp01(value: number): number {
  return Math.round(Math.min(1, Math.max(0, value)) * 10000) / 10000
}

export function useTelemetryBuffer({
  lectureId,
  chapterIndex,
  conceptId,
  mode,
  enabled,
  isPlaying,
  cameraActive,
  occludedFlag,
  visualScore = null,
}: {
  lectureId: string
  chapterIndex: number
  conceptId?: string
  mode: ClassroomMode
  enabled: boolean
  isPlaying: boolean
  cameraActive: boolean
  occludedFlag: boolean
  visualScore?: number | null
}) {
  const deltasRef = useRef<DeltaCounters>(emptyDeltas())
  const hiddenSinceRef = useRef<number | null>(null)
  const mountedRef = useRef(true)
  const [bufferedCount, setBufferedCount] = useState<number>(() => readOfflineQueue().length)
  const [lastIngested, setLastIngested] = useState<IngestWindowResponse | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const enqueueOffline = useCallback((payload: IngestWindowRequest) => {
    const next = [...readOfflineQueue(), payload].slice(-MAX_OFFLINE_QUEUE)
    writeOfflineQueue(next)
    setBufferedCount(next.length)
  }, [])

  const flushOfflineQueue = useCallback(async () => {
    if (!getAccessToken()) return
    const activeSid = getActiveStudentId()
    const queue = readOfflineQueue().filter(item => item.student_id === activeSid)
    if (queue.length === 0) {
      writeOfflineQueue([])
      if (mountedRef.current) setBufferedCount(0)
      return
    }

    const remaining: IngestWindowRequest[] = []
    for (let i = 0; i < queue.length; i++) {
      try {
        const res = await ingestWindow(queue[i])
        if (res === null) {
          remaining.push(...queue.slice(i))
          break
        }
        if (mountedRef.current) setLastIngested(res)
      } catch {
        // Drop malformed/unauthorized old items so queue never wedges permanently
      }
    }
    writeOfflineQueue(remaining)
    if (mountedRef.current) setBufferedCount(remaining.length)
  }, [])

  // Track active play seconds and document visibility hidden duration
  useEffect(() => {
    if (!isPlaying) return
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        deltasRef.current.activePlaySec += 1
      }
    }, 1000)
    return () => window.clearInterval(id)
  }, [isPlaying])

  useEffect(() => {
    function handleVisibility() {
      if (document.visibilityState === 'hidden') {
        hiddenSinceRef.current = Date.now()
      } else if (hiddenSinceRef.current !== null) {
        const hiddenSec = Math.round((Date.now() - hiddenSinceRef.current) / 1000)
        deltasRef.current.tabHiddenSec += Math.max(0, hiddenSec)
        hiddenSinceRef.current = null
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [])

  useEffect(() => {
    function handleOnline() {
      void flushOfflineQueue()
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [flushOfflineQueue])

  const flushWindow = useCallback(
    async (overrides?: Partial<IngestWindowRequest>) => {
      const d = deltasRef.current
      if (hiddenSinceRef.current !== null && document.visibilityState === 'hidden') {
        d.tabHiddenSec += Math.round((Date.now() - hiddenSinceRef.current) / 1000)
        hiddenSinceRef.current = Date.now()
      }

      // Compute normalized behavioral playback_score and interaction_score from real deltas
      const playRatio = mode === 'Recorded' ? Math.min(1, d.activePlaySec / 10) : 0.8
      const focusRatio = 1 - Math.min(0.65, d.tabHiddenSec / 12)
      const rewindPenalty = Math.min(0.35, d.rewindCount * 0.14)
      const pausePenalty = Math.min(0.15, Math.max(0, d.pauseCount - 1) * 0.06)
      const computedPlayback = clamp01(0.45 + 0.45 * playRatio * focusRatio - rewindPenalty - pausePenalty)

      const activityBoost =
        Math.min(0.22, d.attempts * 0.10) +
        Math.min(0.14, d.questionsAsked * 0.08) +
        (d.recovered === true ? 0.12 : 0) +
        (d.codingRuns > 0 && d.codingErrors === 0 ? 0.15 : 0)
      const latencyPenalty =
        d.checkLatencyMs !== null && d.checkLatencyMs > 12000 ? 0.08 : 0
      const codingErrorPenalty =
        d.codingErrors > 0 ? Math.min(0.22, d.codingErrors * 0.07) : 0
      const computedInteraction = clamp01(0.64 + activityBoost - latencyPenalty - codingErrorPenalty)

      const resolvedVisual = occludedFlag
        ? 0.16
        : cameraActive
          ? (visualScore !== null && visualScore !== undefined ? visualScore : 0.82)
          : null

      const payload: IngestWindowRequest = {
        student_id: getActiveStudentId(),
        lecture_id: lectureId,
        chapter_index: chapterIndex,
        concept_id: conceptId,
        mode,
        visual_score: resolvedVisual,
        playback_score: computedPlayback,
        interaction_score: computedInteraction,
        camera_active: cameraActive,
        occluded_flag: occludedFlag,
        coding_runs: d.codingRuns,
        coding_errors: d.codingErrors,
        confidence_tap: d.confidenceTap,
        attempts: d.attempts,
        hints_used: d.hintsUsed,
        help_requests: d.helpRequests,
        questions_asked: d.questionsAsked,
        recovered: d.recovered,
        video_position_sec: d.videoPositionSec,
        ...overrides,
      }

      // Reset delta accumulator immediately for next 10s window
      deltasRef.current = emptyDeltas(d.videoPositionSec)

      if (!getAccessToken()) return null

      try {
        const res = await ingestWindow(payload)
        if (res === null) {
          enqueueOffline(payload)
          return null
        }
        setLastIngested(res)
        if (readOfflineQueue().length > 0) {
          void flushOfflineQueue()
        }
        return res
      } catch {
        // Auth/validation error -> do not infinitely re-queue invalid payload
        return null
      }
    },
    [
      lectureId,
      chapterIndex,
      conceptId,
      mode,
      cameraActive,
      occludedFlag,
      visualScore,
      enqueueOffline,
      flushOfflineQueue,
    ],
  )

  // Periodic 10-second telemetry flush
  useEffect(() => {
    if (!enabled) return
    const id = window.setInterval(() => {
      void flushWindow()
    }, 10000)
    return () => window.clearInterval(id)
  }, [enabled, flushWindow])

  const recordPause = useCallback(() => {
    deltasRef.current.pauseCount += 1
  }, [])

  const recordSeek = useCallback((prevSec: number, nextSec: number) => {
    deltasRef.current.seekCount += 1
    deltasRef.current.videoPositionSec = Math.max(0, Math.round(nextSec))
    if (nextSec < prevSec) {
      deltasRef.current.rewindCount += 1
    }
  }, [])

  const recordAttempt = useCallback((confidenceTap?: number | null, latencyMs?: number) => {
    deltasRef.current.attempts += 1
    if (confidenceTap !== undefined && confidenceTap !== null) {
      deltasRef.current.confidenceTap = confidenceTap
    }
    if (latencyMs !== undefined) {
      deltasRef.current.checkLatencyMs = latencyMs
    }
  }, [])

  const recordHelp = useCallback((isHint: boolean) => {
    deltasRef.current.helpRequests += 1
    if (isHint) deltasRef.current.hintsUsed += 1
  }, [])

  const recordQuestion = useCallback(() => {
    deltasRef.current.questionsAsked += 1
  }, [])

  const recordCodingRun = useCallback((errorCount: number) => {
    deltasRef.current.codingRuns += 1
    deltasRef.current.codingErrors += Math.max(0, errorCount)
  }, [])

  const recordRecovery = useCallback((recovered: boolean) => {
    deltasRef.current.recovered = recovered
  }, [])

  const setVideoPosition = useCallback((sec: number) => {
    deltasRef.current.videoPositionSec = Math.max(0, Math.round(sec))
  }, [])

  return {
    bufferedCount,
    lastIngested,
    flushWindow,
    flushOfflineQueue,
    recordPause,
    recordSeek,
    recordAttempt,
    recordHelp,
    recordQuestion,
    recordCodingRun,
    recordRecovery,
    setVideoPosition,
  }
}
