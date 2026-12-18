import { useEffect, useRef, type ReactNode } from 'react'
import * as Switch from '@radix-ui/react-switch'
import { X } from 'lucide-react'

export const mono = 'font-mono text-xs font-medium uppercase tracking-[0.11em]'
export const panel = 'rounded-[20px] border border-line bg-white'
export const button = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors'
export const soft = `${button} border border-line bg-white hover:bg-[#eef2ee]`
export const dark = `${button} bg-ink text-white hover:bg-[#353a3c]`
export const clay = `${button} bg-clay text-white hover:bg-[#803219]`
export const spring = { type: 'spring', stiffness: 245, damping: 29 } as const
export const roles = ['Student', 'Teacher', 'Admin'] as const
export type Role = typeof roles[number]
export type Preferences = { remember: boolean, answers: boolean, days: number }
export const defaults: Preferences = { remember: false, answers: false, days: 30 }
export const chapters = [
  { at: 0, short: 'The setup', title: 'One marble at a time', lost: 0, en: 'Start with all the marbles in the bag. Each one is a possible outcome.', kn: 'ಚೀಲದಲ್ಲಿರುವ ಎಲ್ಲಾ ಗೋಲಿಗಳಿಂದ ಪ್ರಾರಂಭಿಸಿ. ಪ್ರತಿಯೊಂದು ಗೋಲಿಯೂ ಒಂದು ಸಂಭವನೀಯ ಫಲಿತಾಂಶ.', hi: 'थैले की सभी गोलियों से शुरू करें। हर गोली एक संभावित परिणाम है।' },
  { at: 480, short: 'Independence', title: 'Independent events', lost: 5, en: 'Putting the marble back keeps the odds the same for the next draw.', kn: 'ಗೋಲಿಯನ್ನು ಹಿಂದಿರಿಸಿದರೆ ಮುಂದಿನ ಆಯ್ಕೆಯ ಸಂಭವನೀಯತೆ ಬದಲಾಗುವುದಿಲ್ಲ.', hi: 'गोली वापस रखने से अगली बार की संभावनाएँ वही रहती हैं।' },
  { at: 840, short: 'Conditional', title: 'Conditional probability', lost: 9, en: 'Once you know the marble is green, only the green marbles count.', kn: 'ಗೋಲಿ ಹಸಿರು ಎಂದು ತಿಳಿದಾಗ, ಹಸಿರು ಗೋಲಿಗಳನ್ನು ಮಾತ್ರ ಎಣಿಸಿ.', hi: 'जब पता है कि गोली हरी है, तो केवल हरी गोलियाँ गिनें।' },
  { at: 1080, short: 'Tree diagrams', title: 'Reading a tree diagram', lost: 6, en: 'Follow a branch and multiply; add the paths that reach the same outcome.', kn: 'ಒಂದು ಕೊಂಬೆಯ ಹಾದಿಯಲ್ಲಿ ಗುಣಿಸಿ; ಒಂದೇ ಫಲಿತಾಂಶಕ್ಕೆ ಬರುವ ಹಾದಿಗಳನ್ನು ಸೇರಿಸಿ.', hi: 'एक शाखा की संभावनाओं को गुणा करें; समान परिणाम वाली राहों को जोड़ें।' },
  { at: 1440, short: 'Practice', title: 'Putting it together', lost: 0, en: 'Before counting, ask which outcomes are still possible.', kn: 'ಎಣಿಸುವ ಮೊದಲು, ಯಾವ ಫಲಿತಾಂಶಗಳು ಇನ್ನೂ ಸಾಧ್ಯ ಎಂದು ಕೇಳಿ.', hi: 'गिनने से पहले पूछें कि कौन से परिणाम अब भी संभव हैं।' },
]
export const duration = 1680
export const clock = (time: number) => `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(Math.floor(time % 60)).padStart(2, '0')}`
export const chapterAt = (time: number) => chapters.reduce((found, item, i) => time >= item.at ? i : found, 0)

export function PageHeading({ index, title, subtitle, action }: { index: string, title: string, subtitle: string, action?: ReactNode }) {
  return <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
    <div><p className={`${mono} text-sage`}>{index}</p><h1 className="mt-2 text-[clamp(2.6rem,6vw,3.65rem)] font-semibold leading-[1.04] tracking-[-0.06em]">{title}</h1><p className="mt-3 text-sm text-muted sm:text-base">{subtitle}</p></div>
    {action}
  </div>
}

export function Toggle({ checked, change, label }: { checked: boolean, change: (v: boolean) => void, label: string }) {
  return <Switch.Root checked={checked} onCheckedChange={change} aria-label={label} className="group grid min-h-11 min-w-11 shrink-0 place-items-center rounded-xl">
    <span className="relative h-6 w-10 rounded-full border border-[#85928a] bg-[#dce2de] transition-colors group-data-[state=checked]:border-sage group-data-[state=checked]:bg-sage"><Switch.Thumb className="absolute top-[3px] left-[3px] size-4 rounded-full bg-white shadow-sm transition-transform data-[state=checked]:translate-x-4" /></span>
  </Switch.Root>
}

export function Dialog({ title, close, children, side = false }: { title: string, close: () => void, children: ReactNode, side?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    const previous = document.activeElement
    dialog?.showModal()
    return () => { dialog?.close(); if (previous instanceof HTMLElement) previous.focus() }
  }, [])
  return <dialog ref={ref} aria-labelledby="workspace-dialog" onCancel={event => { event.preventDefault(); close() }} className={`fixed overflow-auto border border-line bg-white p-5 text-ink shadow-2xl backdrop:bg-[#191c1e78] sm:p-7 ${side ? 'inset-y-0 right-0 left-auto ml-auto h-dvh max-h-none w-full max-w-[440px] rounded-l-[20px] open:animate-[drawer-in_230ms_ease-out]' : 'inset-0 m-auto max-h-[90dvh] w-[min(calc(100%_-_2rem),32rem)] rounded-[20px]'}`}>
    <div className="mb-4 flex items-start justify-between gap-3"><h2 id="workspace-dialog" className="pt-2 text-2xl font-semibold tracking-[-0.04em]">{title}</h2><button onClick={close} className={`${soft} size-11 shrink-0 px-0`} aria-label="Close dialog"><X size={19}/></button></div>
    {children}
  </dialog>
}
