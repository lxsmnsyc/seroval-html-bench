// Bundles the reader of each JSON mode for the browser: seroval's read entry, minified,
// as one classic script that defines `SerovalReader`.
import { build } from 'esbuild';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { READERS } from './modes.js';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Returns the bundled reader of each JSON mode, with its size. */
export async function bundleReaders() {
  const readers = {};
  for (const [name, source] of Object.entries(READERS)) {
    const result = await build({
      stdin: { contents: source, resolveDir: root, loader: 'js' },
      bundle: true,
      minify: true,
      format: 'iife',
      platform: 'browser',
      target: 'es2022',
      write: false,
      legalComments: 'none',
    });
    const code = result.outputFiles[0].text;
    if (/<\/script|<!--/i.test(code)) {
      throw new Error(`The reader of ${name} would end its script`);
    }
    const bytes = Buffer.from(code);
    readers[name] = {
      code,
      raw: bytes.length,
      gzip: gzipSync(bytes, { level: 9 }).length,
      brotli: brotliCompressSync(bytes).length,
    };
  }
  return readers;
}
