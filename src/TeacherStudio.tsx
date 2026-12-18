import { useState } from 'react'
import { Activity, ArrowRight, ArrowUpRight, Download, Flag, Radio, ShieldCheck, Users } from 'lucide-react'
import { motion } from 'motion/react'
import { button, chapters, clock, Dialog, mono, PageHeading, panel, soft, spring, Toggle } from './studio-ui'

const compass = [
  { label: 'On Track', count: 14, color: '#386756' },
  { label: 'Stuck but Trying', count: 9, color: '#825100' },
  { label: 'Drifting', count: 5, color: '#9a4023' },
]
const total = 28
const forecast = [
  [5, 6, 6, 7, 7], [7, 8, 8, 9, 8], [11, 13, 17, 20, 19], [10, 11, 12, 12, 11], [5, 5, 6, 5, 5],
]
const support = [
  { code: 'S014', chapter: 2, window: '14:10–15:20', issue: 'Choosing the smaller group', plus: 'Recognized the green-marble clue', minus: 'Counted all possible outcomes', a: 75, b: 62 },
  { code: 'S021', chapter: 2, window: '14:35–15:40', issue: 'Counting the shared outcomes', plus: 'Identified the smaller group', minus: 'Included non-striped marbles in the top count', a: 69, b: 58 },
  { code: 'S006', chapter: 3, window: '18:05–19:10', issue: 'Following a single branch', plus: 'Picked the right first branch', minus: 'Added where the example multiplied', a: 82, b: 52 },
]

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url; link.download = name; link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function exportClass(format: 'PDF' | 'CSV') {
  const visible = chapters.filter(c => c.lost >= 5)
  if (format === 'CSV') {
    download(new Blob([['chapter,start,reported_lost', ...visible.map(c => `${c.title},${clock(c.at)},${c.lost}`)].join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'engageai-class-summary.csv')
    return
  }
  const lines = ['EngageAI | Class summary', 'Probability and uncertainty - illustrative sample', 'Only chapter totals of 5 or more appear.', '', ...visible.map(c => `${clock(c.at)}  ${c.title}: ${c.lost} reported lost`), '', 'No individual records are included.']
  const body = `BT /F1 15 Tf 48 748 Td 23 TL ${lines.map(line => `(${line}) Tj T*`).join('\n')} ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = [0, ...objects.map((value, i) => { const offset = pdf.length; pdf += `${i + 1} 0 obj\n${value}\nendobj\n`; return offset })]
  const start = pdf.length
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  download(new Blob([pdf], { type: 'application/pdf' }), 'engageai-class-summary.pdf')
}

function Map({ selected, select }: { selected: number, select: (v: number) => void }) {
  const samples = Array.from({ length: 141 }, (_, i) => {
    const x = 35 + i * 5
    const swell = chapters.reduce((sum, c, j) => c.lost < 5 ? sum : sum + c.lost * 8 * Math.exp(-((i / 140 - (j + .5) / 5) ** 2) / .006), 0)
    return { x, swell, wave: Math.sin(i * 1.86) * 5 + Math.sin(i * .29) * 6 }
  })
  const layer = (i: number) => samples.map((p, j) => `${j ? 'L' : 'M'}${p.x} ${(119 - (i - 5) * 8 - p.swell * (.26 + i * .063) + p.wave * (.35 + i * .08)).toFixed(1)}`).join(' ')
  return <section className={`${panel} min-w-0 p-4 sm:p-6`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className={`${mono} text-sage`}>01 / Across the lesson</p><h2 className="mt-1 text-2xl font-semibold tracking-[-0.04em]">Lost-Moment Map</h2></div>
      <span className="inline-flex items-center gap-2 rounded-full bg-[#eaf2ed] px-3 py-2 text-sm font-semibold text-sage"><ShieldCheck size={16}/> 5+ Student Privacy Active</span>
    </div>
    <div className="mt-4 overflow-hidden rounded-2xl border border-[#414c45] bg-ink">
      <svg viewBox="0 0 770 175" className="block min-h-28 w-full" role="img" aria-label="Lost reports rise highest during Conditional probability at minute 14, with smaller peaks at minutes 8 and 18. Small groups are hidden.">
        <defs><linearGradient id="map-heat"><stop stopColor="#b5d5bd"/><stop offset=".28" stopColor="#d8a68d"/><stop offset=".50" stopColor="#ff9b72"/><stop offset=".7" stopColor="#e9b190"/><stop offset="1" stopColor="#a2c1ab"/></linearGradient><pattern id="map-grid" width="25" height="22" patternUnits="userSpaceOnUse"><path d="M25 0H0V22" stroke="#45544c" fill="none" opacity=".70" /></pattern></defs>
        <rect width="770" height="175" fill="url(#map-grid)" />
        <motion.rect initial={false} animate={{ x: 35 + selected * 140 }} transition={spring} y="0" width="140" height="175" fill="#dce9dd" opacity=".09" />
        <motion.path initial={false} animate={{ x: 105 + selected * 140 }} transition={spring} d="M0 9V165" stroke="#dbebdd" strokeOpacity=".66" strokeDasharray="3 6" />
        {Array.from({ length: 10 }, (_, i) => <path key={i} d={layer(i)} fill="none" stroke="url(#map-heat)" opacity={.25 + i * .065} strokeWidth={i === 8 ? 2.5 : 1.2} />)}
      </svg>
    </div>
    <div className="mt-2 flex flex-wrap gap-1.5">{chapters.map((c, i) => <button key={c.at} type="button" className={`${button} grow justify-between px-2.5 ${i === selected ? 'bg-[#eaf2ed] text-sage' : 'text-muted hover:bg-[#f1f4f0]'}`} onClick={() => select(i)} aria-pressed={selected === i}><span className="font-mono text-xs">{clock(c.at)}</span>{c.short}</button>)}</div>
    <div aria-live="polite" className="mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-line pt-3 text-sm"><span className="font-semibold">{chapters[selected].title}</span><span className={chapters[selected].lost >= 5 ? 'font-semibold text-clay' : 'text-muted'}>{chapters[selected].lost >= 5 ? `${chapters[selected].lost} students reported getting lost` : 'Hidden · below the 5-student threshold'}</span></div>
  </section>
}

function ClassReadout({ selected }: { selected: number }) {
  const values = forecast[selected]
  const points = values.map((v, i) => [12 + i * 62, 63 - v * 2.45])
  const path = points.map(([x, y], i) => !i ? `M${x} ${y}` : `C${x - 31} ${points[i - 1][1]} ${x - 31} ${y} ${x} ${y}`).join(' ')
  return <section className={`${panel} min-w-0 p-4 sm:p-5`}>
    <p className={`${mono} text-sage`}>02 / Class readout</p><h2 className="mt-1 text-xl font-semibold tracking-[-0.04em]">Class Compass</h2>
    <p className="mt-1 text-sm text-muted">{total} sample responses · class-wide</p>
    <div className="mt-4 space-y-3">{compass.map(s => <div key={s.label}><div className="mb-1 flex items-center justify-between gap-2 text-sm"><span>{s.label}</span><span className="font-mono tabular-nums">{s.count}/{total}</span></div><div className="h-2 rounded-full bg-[#e6ebe6]"><div className="h-full rounded-full" style={{ width: `${s.count / total * 100}%`, background: s.color }} /></div></div>)}</div>
    <div className="mt-5 border-t border-line pt-4">
      <h3 className="text-sm font-semibold">2-minute drop forecast</h3>
      {chapters[selected].lost >= 5 ? <><svg viewBox="0 0 272 73" className="mt-1 block w-full" role="img" aria-label={`Illustrative class drop estimate: ${values[0]} to ${values[4]} percent over two minutes.`}><path d={`${path}L260 64H12Z`} fill="#f1e5de"/><path d="M12 64H260" stroke="#d5dbd6" strokeDasharray="3 5"/><path d={path} fill="none" stroke="#9a4023" strokeWidth="2.5" /><circle cx="260" cy={points[4][1]} r="3.5" fill="#9a4023" /></svg><div className="flex justify-between gap-1 text-xs font-mono text-muted"><span>Now · {values[0]}%</span><span>+2m · {values[4]}%</span></div></> : <p className="mt-3 rounded-xl bg-[#f0f4ef] p-3 text-sm text-muted">Not enough shared reports to show an estimate.</p>}
      <p className="mt-2 text-sm text-muted">Illustrative class estimate, not an individual prediction.</p>
    </div>
  </section>
}

export default function TeacherStudio({ broadcast, send }: { broadcast: number, send: () => void }) {
  const [selected, setSelected] = useState(2)
  const [consented, setConsented] = useState(false)
  const [entry, setEntry] = useState<typeof support[number] | null>(null)
  const [notice, setNotice] = useState('')
  const rows = support.filter(s => s.chapter === selected)
  return <>
    <PageHeading index="04 / Teacher Studio" title="Teach the next moment." subtitle="A whole-class view of where to slow down, without watching anyone." action={<span className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-2 text-sm text-muted"><Users size={17}/> Sample classroom</span>} />
    <section className="relative overflow-hidden rounded-[21px] border border-[#414a44] bg-ink p-4 text-white sm:p-6">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_right,#38483f,transparent_72%)]"/>
      <div className="relative flex flex-wrap items-end justify-between gap-4"><div className="min-w-0 border-l-2 border-[#dc977c] pl-3 sm:pl-4"><p className={`${mono} flex items-center gap-2 text-[#efb29c]`}><Flag size={15}/> Do Next</p><h2 className="mt-1 text-2xl font-semibold tracking-[-0.04em] sm:text-3xl">Re-explain Min 14: <span className="text-[#efb29c]">9 students lost</span></h2><p className="mt-2 text-sm text-[#d0dfd5]">Start with why the clue narrows the group to green marbles.</p></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${button} bg-[#eaf3ec] text-ink hover:bg-[#d0e7d7]`} onClick={() => { send(); setNotice('20s check added to the Classroom in this tab.') }}><Radio size={16}/> Broadcast 20s Check</button>
          {(['PDF', 'CSV'] as const).map(format => <button type="button" key={format} aria-label={`Export class summary as ${format}`} className={`${button} border border-[#88978f] text-white hover:bg-[#3e4c44]`} onClick={() => { exportClass(format); setNotice(`${format} class summary downloaded.`) }}><Download size={16}/>{format}</button>)}
        </div>
      </div>
      {(notice || broadcast > 0) && <p role="status" className="relative mt-3 text-sm text-[#d0dfd5]">{notice || 'A 20s check is ready in the Classroom in this tab.'}</p>}
    </section>
    <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,2.2fr)_minmax(250px,1fr)]"><Map selected={selected} select={setSelected} /><ClassReadout selected={selected} /></div>
    <section className={`${panel} mt-5 p-4 sm:p-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3"><div><p className={`${mono} text-sage`}>03 / Shared by choice</p><h2 className="mt-1 text-2xl font-semibold tracking-[-0.04em]">Anonymous Support List</h2><p className="mt-1 text-sm text-muted">Only sample learners who opted in are shown. No names or camera data.</p></div><div className="flex items-center gap-2 text-sm font-semibold"><span>Show consented examples</span><Toggle checked={consented} change={setConsented} label="Show consented examples" /></div></div>
      {consented && rows.length ? <div className="mt-4 grid gap-2">{rows.map(row => <button type="button" key={row.code} onClick={() => setEntry(row)} className="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 rounded-xl border border-line px-3 py-2 text-left text-sm hover:bg-[#f3f6f2] sm:grid-cols-[5rem_9rem_minmax(0,1fr)_auto]"><span className="font-mono font-semibold text-sage">{row.code}</span><span className="font-mono text-muted">{row.window}</span><span className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">{row.issue}</span><span className="col-start-3 row-start-1 inline-flex items-center gap-1 font-semibold text-sage sm:col-start-4">Why <ArrowUpRight size={15}/></span></button>)}</div> :
        <p className="mt-4 rounded-xl bg-[#f3f6f2] p-3 text-sm text-muted">{consented ? 'No consented examples for this chapter. Try Conditional or Tree diagrams.' : 'The list is closed by default. Turn on the sample view to see how consented support works.'}</p>}
    </section>
    {entry && <Dialog title={`Why ${entry.code} hit a snag`} side close={() => setEntry(null)}>
      <p className={`${mono} text-sage`}>{entry.window} / sample learning moment</p><p className="mt-4 text-muted">This learner chose to share where they got stuck. Their shared practice answers point to a specific step, not a lack of ability.</p>
      {[{ title: 'What clicked', label: entry.plus, value: entry.a, color: 'bg-sage', text: 'text-sage' }, { title: 'What got in the way', label: entry.minus, value: entry.b, color: 'bg-clay', text: 'text-clay' }].map(item => <div key={item.title} className="mt-5"><p className={`text-sm font-semibold ${item.text}`}>{item.title}</p><div className="my-1 flex justify-between gap-2 text-sm"><span>{item.label}</span><span className="shrink-0 font-mono">{item.value}%</span></div><div className="h-2 rounded-full bg-[#e6ebe6]"><div className={`h-2 rounded-full ${item.color}`} style={{ width: `${item.value}%` }}/></div></div>)}
      <p className="mt-4 text-sm text-muted">Bar lengths represent example evidence strength, not a grade.</p><p className="mt-5 flex items-start gap-2 rounded-xl bg-[#eaf2ed] p-3 text-sm text-sage"><ArrowRight className="mt-0.5 shrink-0" size={16}/> Rework one example together, then offer the same check to the whole class.</p>
    </Dialog>}
  </>
}
