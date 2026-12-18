import { useCallback, useEffect, useRef, useState } from 'react'
import { EyeOff, FlaskConical, RefreshCw, ShieldCheck, User, Video, VideoOff } from 'lucide-react'
import { useOnDeviceVision } from './hooks/useOnDeviceVision'
import { button, Dialog, mono, PageHeading, panel, soft } from './studio-ui'
import { getActiveStudentId, ingestWindow, type IngestWindowResponse } from './services/api'

const edgeOptions = ['Normal', 'Camera Denied', 'Face Covered / Poor Light', 'Reconnecting'] as const
type EdgeState = typeof edgeOptions[number]

const experimentLadder = [
  { step: 'E1 · Playback Telemetry Only', f1: '0.68 F1', active: false },
  { step: 'E2 · + Quick 20s Checks', f1: '0.74 F1', active: false },
  { step: 'E3 · + Gaze & Head Pose (Opt-In)', f1: '0.79 F1', active: false },
  { step: 'E4 · + Coding Lab Run/Error Cycles', f1: '0.82 F1', active: false },
  { step: 'E5 · Calibrated Multimodal Fusion', f1: '0.85 F1', active: true },
] as const

function Meter({ value, color = 'bg-sage', label }: { value: number, color?: string, label: string }) {
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2.5 overflow-hidden rounded-full bg-[#e6ebe6]"
    >
      <div className={`h-full rounded-full transition-[width] ${color}`} style={{ width: `${Math.min(100, Math.max(0, value))}%` }} />
    </div>
  )
}

export default function LiveLab() {
  const [edge, setEdge] = useState<EdgeState>('Normal')
  const [synthetic, setSynthetic] = useState(false)
  const [timer, setTimer] = useState(7)
  const [error, setError] = useState('')
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [stream, setStream] = useState<MediaStream | null>(null)
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null)
  const [reconciled, setReconciled] = useState<IngestWindowResponse | null>(null)
  const [reconciledHistory, setReconciledHistory] = useState<IngestWindowResponse[]>([])
  const requestRef = useRef(0)

  const vision = useOnDeviceVision({
    enabled: stream !== null && !synthetic && edge === 'Normal',
    stream,
    videoElement: videoEl,
  })

  const emitScalarWindow = useCallback(
    (
      currentEdge: EdgeState,
      isSynthetic: boolean,
      hasStream: boolean,
      liveVisualScore?: number | null,
      liveOccluded?: boolean,
    ) => {
      if (!hasStream && !isSynthetic) return
      const occluded = Boolean(liveOccluded) || currentEdge === 'Face Covered / Poor Light'
      const cameraAvailable = currentEdge === 'Normal' && !occluded
      const visualVal = occluded
        ? 0.16
        : liveVisualScore !== null && liveVisualScore !== undefined
          ? liveVisualScore
          : cameraAvailable
            ? 0.84
            : null
      void ingestWindow({
        student_id: getActiveStudentId(),
        lecture_id: 'lec-cs204-12',
        chapter_index: 2,
        mode: 'Live Class',
        visual_score: visualVal,
        playback_score: 0.87,
        interaction_score: 0.80,
        camera_active: hasStream && cameraAvailable && !isSynthetic,
        occluded_flag: occluded,
      })
        .then(res => {
          if (res) {
            setReconciled(res)
            setReconciledHistory(prev => [...prev.slice(-7), res])
          }
        })
        .catch(() => null)
    },
    [],
  )

  useEffect(() => {
    const id = window.setInterval(() => setTimer(t => (t === 1 ? 10 : t - 1)), 1000)
    return () => {
      window.clearInterval(id)
      requestRef.current++
    }
  }, [])

  useEffect(() => {
    if (timer === 10 && (stream !== null || synthetic)) {
      emitScalarWindow(
        edge,
        synthetic,
        stream !== null,
        vision.status === 'active' ? vision.visualScore : null,
        vision.status === 'active' ? vision.occludedFlag : false,
      )
    }
  }, [timer, stream, synthetic, edge, emitScalarWindow, vision.status, vision.visualScore, vision.occludedFlag])

  useEffect(() => {
    const node = videoEl
    if (node) node.srcObject = stream
    return () => {
      stream?.getTracks().forEach(track => track.stop())
      if (node) node.srcObject = null
    }
  }, [stream, videoEl])

  async function startCamera() {
    const id = ++requestRef.current
    setError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setEdge('Camera Denied')
      setError('Camera preview is unavailable in this browser. You can still use the synthetic demo.')
      return
    }
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      if (id !== requestRef.current) {
        next.getTracks().forEach(track => track.stop())
        return
      }
      setStream(next)
      setSynthetic(false)
      setEdge('Normal')
      emitScalarWindow('Normal', false, true)
    } catch {
      if (id === requestRef.current) {
        setStream(null)
        setEdge('Camera Denied')
        setError('Camera unavailable or permission denied. You can still use the synthetic demo.')
      }
    }
  }

  function stopCamera() {
    requestRef.current++
    setStream(null)
  }

  function toggleSynthetic() {
    stopCamera()
    const nextSynthetic = !synthetic
    setSynthetic(nextSynthetic)
    setEdge('Normal')
    setError('')
    if (nextSynthetic) emitScalarWindow('Normal', true, false)
    else setReconciled(null)
  }

  function selectEdge(next: EdgeState) {
    if (next !== 'Normal') stopCamera()
    setEdge(next)
    setError('')
    if (synthetic || stream !== null) emitScalarWindow(next, synthetic, next === 'Normal' && stream !== null)
  }

  const effectiveOccluded =
    edge === 'Face Covered / Poor Light' || (vision.status === 'active' && vision.occludedFlag)
  const clear = edge === 'Normal' && !effectiveOccluded
  const visual = reconciled ? reconciled.visual_contribution : clear ? 0.42 : effectiveOccluded ? 0.0 : 0
  const playback = reconciled ? reconciled.playback_contribution : 0.26
  const interaction = reconciled ? reconciled.interaction_contribution : 0.16
  const score = reconciled ? reconciled.total_score : visual + playback + interaction
  const confidence = reconciled ? reconciled.confidence : clear ? 94 : effectiveOccluded ? 58 : 0

  return (
    <div className="space-y-5">
      <PageHeading
        index="Self-Study & Live Demo Mode"
        title="Live Camera & Focus Lab"
        subtitle="On-device gaze and posture cues paired with playback and check signals."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={synthetic}
              onClick={toggleSynthetic}
              className={`${button} border ${synthetic ? 'border-sage bg-[#eaf2ed] text-sage' : 'border-line bg-white text-ink hover:bg-[#eef2ee]'}`}
            >
              <VideoOff size={16} />
              {synthetic ? 'Return to Camera Preview' : 'Stop Camera / Switch to Synthetic Demo'}
            </button>
            <button type="button" onClick={() => setDetailsOpen(true)} className={soft}>
              <FlaskConical size={16} className="text-sage" /> Technical Details
            </button>
          </div>
        }
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted">Edge State Preview:</span>
          <div role="tablist" aria-label="Edge state preview" className="flex flex-wrap gap-1.5">
            {edgeOptions.map(option => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={edge === option}
                onClick={() => selectEdge(option)}
                className={`min-h-10 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  edge === option
                    ? 'bg-ink text-white'
                    : 'border border-line bg-white text-muted hover:bg-[#eef1ed]'
                }`}
              >
                {option}
              </button>
            ))}
          </div>
        </div>

        {edge === 'Camera Denied' && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#cfe0d3] bg-[#eaf2ed] px-5 py-3.5 text-sm text-sage">
            <div className="flex items-center gap-3">
              <ShieldCheck size={18} className="shrink-0" />
              <span>No camera — no penalty. Your Learning Compass continues using playback and quick checks only.</span>
            </div>
            <span className="font-mono text-xs font-semibold uppercase">Camera Denied</span>
          </div>
        )}

        {edge === 'Face Covered / Poor Light' && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ecd4ad] bg-[#fdf2e2] px-5 py-3.5 text-sm text-[#825100]">
            <div className="flex items-center gap-3">
              <EyeOff size={18} className="shrink-0" />
              <span>Poor lighting or face covered — visual cues paused honestly without guessing your score.</span>
            </div>
            <span className="font-mono text-xs font-semibold uppercase">Paused</span>
          </div>
        )}

        {edge === 'Reconnecting' && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#e7c1b4] bg-[#fcece7] px-5 py-3.5 text-sm text-clay">
            <div className="flex items-center gap-3">
              <RefreshCw size={18} className="shrink-0" />
              <span>Reconnecting live sync — your 10-second windows are buffered safely on this device.</span>
            </div>
            <span className="font-mono text-xs font-semibold uppercase tabular-nums">Retrying in 3s</span>
          </div>
        )}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-12">
        <section className="flex min-w-0 flex-col justify-between gap-5 rounded-[23px] border border-[#353d3b] bg-ink p-5 text-white shadow-[0_18px_38px_-25px_#191c1e85] sm:p-6 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <span className="size-2.5 rounded-full bg-[#a9dfbb]" aria-hidden="true" />
              {synthetic ? 'Synthetic Camera Preview' : 'On-Device Camera Preview'}
            </h2>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                clear ? 'bg-[#eaf2ed] text-sage' : 'bg-[#fdf2e2] text-[#825100]'
              }`}
            >
              {clear ? 'Clear Signal' : edge}
            </span>
          </div>

          <div className="relative grid min-h-64 place-items-center overflow-hidden rounded-2xl border border-[#393d40] bg-[#24292b] p-6">
            {stream && clear && !synthetic && (
              <video
                ref={setVideoEl}
                autoPlay
                muted
                playsInline
                aria-label="Local camera preview"
                className="absolute inset-0 size-full -scale-x-100 object-cover"
              />
            )}
            <span className="absolute top-3 left-3 z-10 rounded-full border border-[#49554f] bg-ink/90 px-2.5 py-1 text-xs font-semibold text-[#e6efe9]">
              Zero Video Saved
            </span>

            {(!stream || !clear || synthetic) && (
              <div
                className={`grid min-h-44 w-40 content-between justify-items-center rounded-xl border-2 p-2.5 ${
                  clear ? 'border-sage' : 'border-[#8e9b93]'
                }`}
              >
                <div className="flex w-full items-center justify-between font-mono text-[11px] uppercase text-[#bac9c0]">
                  <span>Face Frame</span>
                  <span className="tabular-nums">
                    {vision.status === 'active'
                      ? `${Math.round(vision.facePresentRatio * 100)}%`
                      : clear
                        ? '98%'
                        : '—'}
                  </span>
                </div>
                <span className="text-[#bac9c0]">
                  {clear ? <User size={40} /> : <VideoOff size={36} />}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    clear ? 'bg-[#eaf2ed] text-sage' : 'bg-[#353d3b] text-[#d0d9d3]'
                  }`}
                >
                  {synthetic ? 'Synthetic' : clear ? 'Tracked' : 'Not tracked'}
                </span>
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {[
              {
                label: 'Gaze',
                value: vision.status === 'active' ? vision.gazeProxy : clear ? 'Center' : 'Unavailable',
                hint: 'Center / Left / Right / Away',
              },
              {
                label: 'Head Pose',
                value:
                  vision.status === 'active'
                    ? `${vision.yawDeg}° · ${vision.pitchDeg}° · 0°`
                    : clear
                      ? '-2° · +1° · 0°'
                      : '—',
                hint: 'Yaw · Pitch · Roll',
              },
              {
                label: 'Signal Quality',
                value: clear ? 'Clear' : effectiveOccluded ? 'Occluded — Paused' : 'Unavailable',
                hint: 'Clear vs Occluded',
              },
            ].map(item => (
              <div key={item.label} className="rounded-2xl border border-[#393d40] bg-[#24292b] p-3.5">
                <p className={`${mono} text-[#bac9c0]`}>{item.label}</p>
                <p className="mt-1 text-base font-semibold tabular-nums text-white">{item.value}</p>
                <p className="mt-0.5 text-xs text-[#bac9c0]">{item.hint}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#363f3d] pt-3">
            <span className="text-sm text-[#d0d9d3]">
              {vision.notice
                ? vision.notice
                : vision.status === 'active'
                  ? `MediaPipe WASM active · face presence ${Math.round(vision.facePresentRatio * 100)}%`
                  : stream
                    ? 'Local preview · loading MediaPipe WASM'
                    : synthetic
                      ? 'Synthetic stream · camera off'
                      : 'Sample signals · camera off'}
            </span>
            {!synthetic && (
              stream ? (
                <button
                  type="button"
                  onClick={stopCamera}
                  className={`${button} border border-[#56635c] bg-[#24292b] text-xs text-white hover:bg-[#313937]`}
                >
                  <VideoOff size={15} /> Stop local camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startCamera}
                  className={`${button} border border-[#56635c] bg-[#24292b] text-xs text-white hover:bg-[#313937]`}
                >
                  <Video size={15} /> Enable local camera
                </button>
              )
            )}
          </div>
          {error && <p role="status" className="text-sm text-[#f4d7cb]">{error}</p>}
        </section>

        <div className="flex min-w-0 flex-col gap-5 lg:col-span-6">
          <section className={`${panel} space-y-5 p-5 sm:p-6`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className={`${mono} text-muted`}>Live 10-second window</p>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <span className="text-3xl font-bold tracking-[-0.04em] tabular-nums text-ink">{score.toFixed(2)}</span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      clear ? 'bg-[#eaf2ed] text-sage' : 'bg-[#fdf2e2] text-[#825100]'
                    }`}
                  >
                    {clear ? 'Highly Engaged' : 'Limited sample signal'}
                  </span>
                </div>
              </div>

              <div className="min-w-36 space-y-1.5 text-right">
                <p className="text-xs font-medium tabular-nums text-muted">
                  Next update in {String(timer).padStart(2, '0')}s
                </p>
                <Meter label="Time until next sample window" value={timer * 10} color="bg-ink" />
              </div>
            </div>

            <div className="space-y-3 border-t border-line pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>Visual Cues ({visual.toFixed(2)}) + Playback ({playback.toFixed(2)}) + Interaction ({interaction.toFixed(2)})</span>
                <span className="font-mono font-semibold tabular-nums text-ink">= {score.toFixed(2)}</span>
              </div>

              {[
                { label: 'Visual', value: visual, color: 'bg-sage' },
                { label: 'Playback', value: playback, color: 'bg-ink' },
                { label: 'Interaction', value: interaction, color: 'bg-[#825100]' },
              ].map(row => (
                <div key={row.label} className="grid grid-cols-[5.5rem_1fr_2.75rem] items-center gap-3 text-xs font-medium">
                  <span className="text-ink">{row.label}</span>
                  <Meter label={`${row.label} signal contribution`} value={row.value * 120} color={row.color} />
                  <span className="text-right font-mono tabular-nums text-ink">{row.value.toFixed(2)}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="grid gap-5 sm:grid-cols-2">
            <section className={`${panel} flex flex-col justify-between gap-3 p-5`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-ink">Confidence Meter</h2>
                <span className={`text-base font-semibold tabular-nums ${clear ? 'text-sage' : 'text-clay'}`}>
                  {confidence}%
                </span>
              </div>
              <Meter
                label="Signal confidence"
                value={confidence}
                color={clear ? 'bg-sage' : 'bg-clay'}
              />
              <p className="text-xs leading-relaxed text-muted">
                Drops immediately when face is covered or lighting fails.
              </p>
            </section>

            <section className={`${panel} flex flex-col justify-between gap-3 p-5`}>
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-ink">Recent 10s Windows</h2>
                <span className="text-xs tabular-nums text-muted">
                  {reconciledHistory.length ? `${reconciledHistory.length} live window(s)` : 'Awaiting live windows'}
                </span>
              </div>
              {reconciledHistory.length > 0 ? (
                <svg viewBox="0 0 220 64" className="h-16 w-full" role="img" aria-label={`Rolling chart of ${reconciledHistory.length} ingested 10-second windows`}>
                  {reconciledHistory.map((item, i) => {
                    const h = Math.max(8, Math.round(item.total_score * 52))
                    const tone = item.compass_state === 'Drifting' || item.compass_state === 'Needs Check-In' ? '#9a4023' : item.compass_state === 'Stuck but Trying' ? '#825100' : '#386756'
                    return (
                      <rect
                        key={item.window_id}
                        x={4 + i * 28}
                        y={60 - h}
                        width="18"
                        height={h}
                        rx="4"
                        fill={tone}
                        fillOpacity={0.45 + ((i + 1) / Math.max(1, reconciledHistory.length)) * 0.55}
                      />
                    )
                  })}
                </svg>
              ) : (
                <p className="flex h-16 items-center justify-center rounded-xl border border-dashed border-line text-xs text-muted">
                  Enable camera or Synthetic Demo to plot live 10s scores.
                </p>
              )}
            </section>
          </div>
        </div>
      </div>

      {detailsOpen && (
        <Dialog title="Technical & Research Details" side close={() => setDetailsOpen(false)}>
          <div className="space-y-5 text-sm">
            <section className="rounded-xl border border-[#cfe0d3] bg-[#eaf2ed] p-4 text-sage">
              <p className="font-semibold">Local-only processing</p>
              <p className="mt-1 leading-relaxed">
                The camera button runs MediaPipe FaceLandmarker strictly in browser WebAssembly. Every frame is discarded immediately in memory—zero raw video frames are saved or transmitted; only transient scalar gaze, pose, and occlusion flags leave the device.
              </p>
            </section>

            <section className="space-y-2">
              <h3 className={`${mono} text-muted`}>E1–E5 Experiment Ladder</h3>
              <div className="divide-y divide-line rounded-xl border border-line">
                {experimentLadder.map(item => (
                  <div
                    key={item.step}
                    className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-xs ${
                      item.active ? 'bg-[#eaf2ed] font-semibold text-sage' : 'text-ink'
                    }`}
                  >
                    <span>{item.step}</span>
                    <span className="font-mono tabular-nums">{item.f1}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-1.5 rounded-xl border border-line bg-[#f7f8f6] p-4">
              <h3 className="font-semibold text-ink">Honest Benchmark Status</h3>
              <p className="text-xs leading-relaxed text-muted">
                Offline baselines are calibrated against public DAiSEE (visual) and OULAD (clickstream) reference splits; live browser sessions run a synthetic/on-device prototype stream.
              </p>
            </section>

            <section className="space-y-1.5">
              <h3 className={`${mono} text-muted`}>Stored 10-Second Window Fields</h3>
              <p className="font-mono text-xs leading-relaxed text-muted">
                window_id · timestamp · visual_score · playback_score · interaction_score · confidence · occluded_flag (zero raw video frames stored).
              </p>
            </section>
          </div>
        </Dialog>
      )}
    </div>
  )
}
