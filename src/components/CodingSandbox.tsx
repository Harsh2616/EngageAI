import { useState } from 'react'
import { Code2, Play, RotateCcw } from 'lucide-react'
import { button, mono } from '../studio-ui'

const STARTER_CODE = `// Return P(striped | green): use greenTotal as the denominator (guard greenTotal === 0)
function conditionalProb(greenStriped, greenTotal, allMarbles) {
  return greenStriped / allMarbles;
}`

interface SandboxTestResult {
  name: string
  passed: boolean
  expected: number
  actual: string
}

function runInWorker(code: string): Promise<{
  results: SandboxTestResult[]
  errorMessage: string | null
  durationMs: number
}> {
  return new Promise(resolve => {
    const start = performance.now()
    const workerSource = `
      self.onmessage = function(e) {
        const userCode = e.data;
        const cases = [
          { name: 'conditionalProb(2, 5, 8) === 0.4', args: [2, 5, 8], expected: 0.4 },
          { name: 'conditionalProb(3, 6, 12) === 0.5', args: [3, 6, 12], expected: 0.5 },
          { name: 'conditionalProb(0, 0, 5) === 0 (zero guard)', args: [0, 0, 5], expected: 0 },
        ];
        try {
          const factory = new Function(userCode + '; return typeof conditionalProb === "function" ? conditionalProb : null;');
          const fn = factory();
          if (typeof fn !== 'function') {
            self.postMessage({ errorMessage: 'ReferenceError: define function conditionalProb(greenStriped, greenTotal, allMarbles)', results: [] });
            return;
          }
          const results = cases.map(c => {
            const val = fn(c.args[0], c.args[1], c.args[2]);
            const passed = typeof val === 'number' && !Number.isNaN(val) && Math.abs(val - c.expected) < 1e-6;
            return { name: c.name, passed, expected: c.expected, actual: String(val) };
          });
          self.postMessage({ errorMessage: null, results });
        } catch (err) {
          self.postMessage({ errorMessage: err && err.message ? err.name + ': ' + err.message : String(err), results: [] });
        }
      };
    `
    const blob = new Blob([workerSource], { type: 'application/javascript' })
    const workerUrl = URL.createObjectURL(blob)
    const worker = new Worker(workerUrl)
    let settled = false

    const timeout = window.setTimeout(() => {
      if (settled) return
      settled = true
      worker.terminate()
      URL.revokeObjectURL(workerUrl)
      resolve({
        results: [],
        errorMessage: 'Execution timed out after 1500ms (infinite loop guard).',
        durationMs: Math.round(performance.now() - start),
      })
    }, 1500)

    worker.onmessage = event => {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      worker.terminate()
      URL.revokeObjectURL(workerUrl)
      resolve({
        results: event.data.results ?? [],
        errorMessage: event.data.errorMessage ?? null,
        durationMs: Math.round(performance.now() - start),
      })
    }

    worker.onerror = err => {
      if (settled) return
      settled = true
      window.clearTimeout(timeout)
      worker.terminate()
      URL.revokeObjectURL(workerUrl)
      resolve({
        results: [],
        errorMessage: err.message || 'SyntaxError in sandbox code',
        durationMs: Math.round(performance.now() - start),
      })
    }

    worker.postMessage(code)
  })
}

export function CodingSandbox({
  synthetic,
  runs,
  passed,
  errorCount,
  onRunResult,
}: {
  synthetic: boolean
  runs: number
  passed: boolean
  errorCount: number
  onRunResult: (res: { allPassed: boolean; errorCount: number; summary: string }) => void
}) {
  const [code, setCode] = useState(STARTER_CODE)
  const [running, setRunning] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(
    'Logic mismatch: used allMarbles (8) instead of greenTotal (5)',
  )
  const [results, setResults] = useState<SandboxTestResult[]>([])
  const [durationMs, setDurationMs] = useState<number | null>(null)

  async function handleRun() {
    setRunning(true)
    const outcome = await runInWorker(code)
    setDurationMs(outcome.durationMs)
    setResults(outcome.results)

    if (outcome.errorMessage) {
      setErrorMsg(outcome.errorMessage)
      onRunResult({
        allPassed: false,
        errorCount: 3,
        summary: outcome.errorMessage,
      })
    } else {
      const failed = outcome.results.filter(r => !r.passed).length
      const allPassed = failed === 0 && outcome.results.length === 3
      setErrorMsg(
        allPassed
          ? null
          : `${failed} of ${outcome.results.length} unit tests failed. Condition on greenTotal and guard greenTotal === 0.`,
      )
      onRunResult({
        allPassed,
        errorCount: failed,
        summary: allPassed
          ? `All 3 unit tests passed in ${outcome.durationMs}ms.`
          : `${failed} test(s) failed.`,
      })
    }
    setRunning(false)
  }

  return (
    <section className="space-y-4 rounded-[23px] border border-[#353d3b] bg-ink p-5 text-white shadow-[0_18px_38px_-25px_#191c1e85] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className={`${mono} text-[#bac9c0]`}>Camera-Free JS Sandbox (Web Worker)</p>
          <h2 className="mt-1 flex items-center gap-2 text-lg font-semibold tracking-[-0.025em]">
            <Code2 size={18} className="text-[#a9dfbb]" /> conditional_prob.js — Live Runner
          </h2>
        </div>
        <div className="flex items-center gap-2">
          {synthetic && (
            <span className="inline-flex items-center rounded-full bg-sage px-2.5 py-0.5 font-mono text-xs font-semibold text-white">
              SYNTHETIC DEMO
            </span>
          )}
          <span className="rounded-full border border-[#49554f] bg-[#252b2b] px-3 py-1 font-mono text-xs tabular-nums text-[#d9ecdf]">
            {runs} runs · {passed ? '0 errors' : `${errorCount} failed`}
          </span>
        </div>
      </div>

      <label className="block">
        <span className="sr-only">JavaScript solution code</span>
        <textarea
          rows={6}
          spellCheck={false}
          value={code}
          onChange={e => setCode(e.target.value)}
          onPaste={() => {
            window.dispatchEvent(new CustomEvent('engageai-integrity', { detail: { type: 'copy_paste', detail: 'Pasted code into Coding Sandbox' } }))
          }}
          onKeyDown={e => {
            if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '=' || e.key === '-')) {
              window.dispatchEvent(new CustomEvent('engageai-integrity', { detail: { type: 'zoom_shortcut', detail: `Pressed Ctrl+${e.key}` } }))
            } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'c' || e.key.toLowerCase() === 'v')) {
              window.dispatchEvent(new CustomEvent('engageai-integrity', { detail: { type: 'copy_paste', detail: `Pressed Ctrl+${e.key.toUpperCase()}` } }))
            }
          }}
          className="w-full rounded-2xl border border-[#3e4844] bg-[#24292b] p-4 font-mono text-xs leading-relaxed text-[#e6efe9] outline-none focus:border-[#a9dfbb] sm:text-sm"
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRun()}
            className={`${button} bg-[#eaf3ec] text-ink hover:bg-[#d0e7d7] disabled:opacity-60`}
          >
            <Play size={15} fill="currentColor" /> {running ? 'Running tests…' : 'Run Code (3 Tests)'}
          </button>
          <button
            type="button"
            onClick={() => {
              setCode(STARTER_CODE)
              setResults([])
              setErrorMsg('Reset to starter snippet.')
            }}
            className={`${button} border border-[#54615b] text-[#d0dfd5] hover:bg-[#2c3431]`}
          >
            <RotateCcw size={14} /> Reset
          </button>
        </div>
        {durationMs !== null && (
          <span className="font-mono text-xs text-[#bac9c0]">{durationMs} ms</span>
        )}
      </div>

      <div className={`rounded-2xl border p-4 ${passed ? 'border-sage bg-[#22322b]' : 'border-[#8d4935] bg-[#2b2321]'}`}>
        <p className={`font-mono text-xs font-semibold uppercase ${passed ? 'text-[#a9dfbb]' : 'text-[#efb29c]'}`}>
          Console · Run #{runs}
        </p>
        {errorMsg ? (
          <p className="mt-1 font-mono text-xs text-[#e6efe9] sm:text-sm">{errorMsg}</p>
        ) : (
          <p className="mt-1 font-mono text-xs text-[#a9dfbb] sm:text-sm">
            All 3 assertions passed (greenTotal denominator + zero-guard verified).
          </p>
        )}
        {results.length > 0 && (
          <ul className="mt-2.5 space-y-1 border-t border-[#ffffff1a] pt-2 font-mono text-xs">
            {results.map(item => (
              <li key={item.name} className={item.passed ? 'text-[#a9dfbb]' : 'text-[#efb29c]'}>
                {item.passed ? 'PASS' : 'FAIL'} · {item.name} (got {item.actual})
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
