import { useEffect, useRef, useState } from 'react'

export type GazeProxy = 'Center' | 'Left' | 'Right' | 'Away' | 'Unavailable'
export type VisionStatus = 'idle' | 'loading' | 'active' | 'wasm_unavailable'

export interface OnDeviceVisionState {
  status: VisionStatus
  facePresentRatio: number
  yawAbsMean: number
  pitchAbsMean: number
  yawDeg: number
  pitchDeg: number
  gazeProxy: GazeProxy
  occludedFlag: boolean
  visualScore: number | null
  notice: string | null
}

const DEFAULT_STATE: OnDeviceVisionState = {
  status: 'idle',
  facePresentRatio: 0,
  yawAbsMean: 0,
  pitchAbsMean: 0,
  yawDeg: 0,
  pitchDeg: 0,
  gazeProxy: 'Unavailable',
  occludedFlag: false,
  visualScore: null,
  notice: null,
}

export function useOnDeviceVision({
  enabled,
  stream,
  videoElement,
}: {
  enabled: boolean
  stream: MediaStream | null
  videoElement: HTMLVideoElement | null
}): OnDeviceVisionState {
  const [state, setState] = useState<OnDeviceVisionState>(DEFAULT_STATE)
  const presenceRingRef = useRef<number[]>([])
  const yawRingRef = useRef<number[]>([])
  const pitchRingRef = useRef<number[]>([])

  useEffect(() => {
    if (!enabled || !stream || !videoElement) {
      presenceRingRef.current = []
      yawRingRef.current = []
      pitchRingRef.current = []
      setState(DEFAULT_STATE)
      return
    }

    let cancelled = false
    let rafId = 0
    let lastSampleMs = 0
    let landmarker: { detectForVideo: (v: HTMLVideoElement, ts: number) => { faceLandmarks?: Array<Array<{ x: number; y: number; z?: number }>> }; close?: () => void } | null = null

    async function init() {
      setState(prev => ({ ...prev, status: 'loading', notice: null }))
      try {
        const vision = await import('@mediapipe/tasks-vision')
        if (cancelled) return

        const fileset = await vision.FilesetResolver.forVisionTasks(
          'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm',
        )
        if (cancelled) return

        landmarker = await vision.FaceLandmarker.createFromOptions(fileset, {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
          },
          runningMode: 'VIDEO',
          numFaces: 1,
        })
        if (cancelled) {
          landmarker.close?.()
          return
        }

        setState(prev => ({ ...prev, status: 'active', notice: null }))

        const tick = (nowMs: number) => {
          if (cancelled) return
          rafId = window.requestAnimationFrame(tick)

          if (nowMs - lastSampleMs < 200) return
          lastSampleMs = nowMs

          if (!videoElement || videoElement.readyState < 2 || !landmarker) return

          try {
            const result = landmarker.detectForVideo(videoElement, nowMs)
            const landmarks = result.faceLandmarks?.[0]
            if (landmarks && landmarks.length > 263) {
              const nose = landmarks[1]
              const leftEye = landmarks[33]
              const rightEye = landmarks[263]
              const forehead = landmarks[10]
              const chin = landmarks[152]

              const eyeMidX = (leftEye.x + rightEye.x) / 2
              const eyeSpan = Math.max(0.05, Math.abs(rightEye.x - leftEye.x))
              const rawYaw = ((nose.x - eyeMidX) / eyeSpan) * 60

              const faceMidY = (forehead.y + chin.y) / 2
              const faceHeight = Math.max(0.05, Math.abs(chin.y - forehead.y))
              const rawPitch = ((nose.y - faceMidY) / faceHeight) * 55

              presenceRingRef.current = [...presenceRingRef.current, 1].slice(-10)
              yawRingRef.current = [...yawRingRef.current, Math.abs(rawYaw)].slice(-10)
              pitchRingRef.current = [...pitchRingRef.current, Math.abs(rawPitch)].slice(-10)

              const presence =
                presenceRingRef.current.reduce((a, b) => a + b, 0) / presenceRingRef.current.length
              const yawAbs =
                yawRingRef.current.reduce((a, b) => a + b, 0) / yawRingRef.current.length
              const pitchAbs =
                pitchRingRef.current.reduce((a, b) => a + b, 0) / pitchRingRef.current.length

              let gazeProxy: GazeProxy = 'Center'
              if (Math.abs(rawYaw) > 15) gazeProxy = rawYaw < 0 ? 'Left' : 'Right'
              else if (Math.abs(rawPitch) > 15) gazeProxy = 'Away'

              const occluded = presence < 0.35
              const visualScore = occluded
                ? 0.16
                : Math.round(Math.max(0.35, Math.min(0.95, 0.92 - yawAbs * 0.01 - pitchAbs * 0.008)) * 100) / 100

              setState({
                status: 'active',
                facePresentRatio: Math.round(presence * 100) / 100,
                yawAbsMean: Math.round(yawAbs * 10) / 10,
                pitchAbsMean: Math.round(pitchAbs * 10) / 10,
                yawDeg: Math.round(rawYaw),
                pitchDeg: Math.round(rawPitch),
                gazeProxy,
                occludedFlag: occluded,
                visualScore,
                notice: null,
              })
            } else {
              presenceRingRef.current = [...presenceRingRef.current, 0].slice(-10)
              const presence =
                presenceRingRef.current.reduce((a, b) => a + b, 0) / presenceRingRef.current.length
              const occluded = presence < 0.35

              setState(prev => ({
                ...prev,
                status: 'active',
                facePresentRatio: Math.round(presence * 100) / 100,
                gazeProxy: 'Unavailable',
                occludedFlag: occluded,
                visualScore: occluded ? 0.16 : prev.visualScore,
              }))
            }
          } catch {
            // Skip frame if video dimensions temporarily unavailable
          }
        }

        rafId = window.requestAnimationFrame(tick)
      } catch {
        if (!cancelled) {
          setState({
            ...DEFAULT_STATE,
            status: 'wasm_unavailable',
            notice: 'WASM Unavailable / Edge Preview — camera stays local with playback-only Compass.',
          })
        }
      }
    }

    void init()

    return () => {
      cancelled = true
      if (rafId) window.cancelAnimationFrame(rafId)
      try {
        landmarker?.close?.()
      } catch {
        // Ignore WASM teardown error
      }
    }
  }, [enabled, stream, videoElement])

  return state
}
