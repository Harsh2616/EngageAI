import { useMemo, useState } from 'react'
import QRCode from 'qrcode'
import { Check, Copy, Link2, QrCode } from 'lucide-react'
import { mono, panel, soft } from '../studio-ui'

export function JoinQrCard({
  joinCode,
  lectureTitle,
  compact = false,
}: {
  joinCode: string
  lectureTitle?: string
  compact?: boolean
}) {
  const [copiedMode, setCopiedMode] = useState<'code' | 'link' | null>(null)
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8443'
  const joinUrl = `${origin}/join/${encodeURIComponent(joinCode)}`

  const qrMatrix = useMemo(() => {
    try {
      const qr = QRCode.create(joinUrl, { errorCorrectionLevel: 'M' })
      const size = qr.modules.size
      const rects: { x: number; y: number }[] = []
      for (let row = 0; row < size; row++) {
        for (let col = 0; col < size; col++) {
          if (qr.modules.get(row, col)) {
            rects.push({ x: col, y: row })
          }
        }
      }
      return { size, rects }
    } catch {
      return null
    }
  }, [joinUrl])

  async function handleCopy(kind: 'code' | 'link') {
    const text = kind === 'code' ? joinCode : joinUrl
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Clipboard fallback when denied
    }
    setCopiedMode(kind)
    window.setTimeout(() => setCopiedMode(prev => (prev === kind ? null : prev)), 2000)
  }

  return (
    <div className={`${panel} bg-[#f8faf8] p-3.5 sm:p-4`}>
      <div className={`flex ${compact ? 'flex-col items-start' : 'flex-wrap items-center justify-between'} gap-3`}>
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className={`${mono} flex items-center gap-1.5 text-sage`}>
            <QrCode size={14} /> Class Join Code
          </p>
          {lectureTitle && <p className="text-sm font-semibold text-ink">{lectureTitle}</p>}
          <p className="font-mono text-2xl font-bold tracking-[0.2em] text-ink">{joinCode}</p>
          <p className="truncate font-mono text-xs text-muted">{joinUrl}</p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => void handleCopy('code')}
              className={`${soft} min-h-9 px-3 py-1 text-xs`}
            >
              {copiedMode === 'code' ? <><Check size={14} className="text-sage" /> Code copied</> : <><Copy size={14} /> Copy code</>}
            </button>
            <button
              type="button"
              onClick={() => void handleCopy('link')}
              className={`${soft} min-h-9 px-3 py-1 text-xs`}
            >
              {copiedMode === 'link' ? <><Check size={14} className="text-sage" /> Link copied</> : <><Link2 size={14} /> Copy join URL</>}
            </button>
          </div>
        </div>

        {qrMatrix && (
          <div className="shrink-0 rounded-xl border border-line bg-white p-2">
            <svg
              role="img"
              aria-label={`QR code for class join code ${joinCode}`}
              viewBox={`-2 -2 ${qrMatrix.size + 4} ${qrMatrix.size + 4}`}
              className={compact ? 'size-24' : 'size-28 sm:size-32'}
              shapeRendering="crispEdges"
            >
              <rect x={-2} y={-2} width={qrMatrix.size + 4} height={qrMatrix.size + 4} fill="#ffffff" />
              {qrMatrix.rects.map(({ x, y }) => (
                <rect key={`${x}-${y}`} x={x} y={y} width={1} height={1} fill="#191c1e" />
              ))}
            </svg>
          </div>
        )}
      </div>
    </div>
  )
}
