// Throwaway: keeps PAD_MB of small objects, as an app with that much more loaded has.
const n = Math.round((Number(process.env.PAD_MB) * 2 ** 20) / 40)
if (n > 0) globalThis.pad = Array.from({ length: n }, (_, i) => ({ i, a: i }))
