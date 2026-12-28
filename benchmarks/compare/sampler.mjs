// Throwaway: which functions allocate what only a full garbage collection frees.
import { Session } from 'node:inspector'
const s = new Session(); s.connect(); const wait = Number(process.env.SAMPLE_AFTER ?? 3000)
setTimeout(() => s.post('HeapProfiler.startSampling', { samplingInterval: 16384, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: false }), wait).unref()
process.on('SIGTERM', () => s.post('HeapProfiler.stopSampling', (err, r) => {
  const by = new Map(); let all = 0
  const walk = (n) => { const c = n.callFrame; const k = `${c.functionName || '(anonymous)'} ${c.url.replace(/^.*\/(lib|node_modules)\//, '$1/')}:${c.lineNumber + 1}:${c.columnNumber + 1}`; by.set(k, (by.get(k) ?? 0) + n.selfSize); all += n.selfSize; n.children.forEach(walk) }
  if (r) walk(r.profile.head); console.log(`OLD total ${(all / 1e6).toFixed(1)} MB`)
  for (const [k, v] of [...by].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(`OLD ${(v / 1e6).toFixed(2).padStart(8)} MB  ${k}`)
  process.exit()
}))
