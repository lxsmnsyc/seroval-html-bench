// The server side: how long each mode takes to turn the data into the text it embeds,
// and how large that text is.
import { brotliCompressSync, gzipSync } from 'node:zlib';

/** Runs `fn` for `ms` milliseconds and returns the mean time of one call, in microseconds. */
function timeCalls(fn, ms) {
  let count = 0;
  let sink = 0;
  const start = performance.now();
  while (performance.now() - start < ms) {
    sink += fn().length;
    count++;
  }
  if (sink === 0) {
    throw new Error('Every embed was empty');
  }
  return ((performance.now() - start) * 1000) / count;
}

/** Returns the median of numbers. */
function findMedian(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Measures each mode on a dataset. Each round times every mode once, in a rotating order,
 * so that load on the machine falls on all of them, and the result is the median round.
 */
export function measureServer(data, modes, { rounds, ms }) {
  const samples = new Map();
  for (const mode of modes) {
    // Warm up, so the JIT has compiled the serializer before the first round.
    timeCalls(() => mode.embed(data), Math.min(ms, 300));
    samples.set(mode.name, []);
  }
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < modes.length; i++) {
      const mode = modes[(i + round) % modes.length];
      samples.get(mode.name).push(timeCalls(() => mode.embed(data), ms));
    }
  }
  const results = {};
  for (const mode of modes) {
    const bytes = Buffer.from(mode.embed(data));
    results[mode.name] = {
      serializeUs: findMedian(samples.get(mode.name)),
      raw: bytes.length,
      gzip: gzipSync(bytes, { level: 9 }).length,
      brotli: brotliCompressSync(bytes).length,
    };
  }
  return results;
}
