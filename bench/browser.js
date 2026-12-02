// The browser side: cold loads of each page in Chrome, reading the marks that the page sets.
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { summarize } from '../src/summarize.js';

const CHROME_PATHS = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    path.join(os.homedir(), 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome'),
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'],
  win32: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'],
};

/** Returns the path of Chrome: `CHROME_PATH`, or the first install found. */
function findChrome() {
  if (process.env.CHROME_PATH) {
    return process.env.CHROME_PATH;
  }
  for (const file of CHROME_PATHS[process.platform] ?? []) {
    if (existsSync(file)) {
      return file;
    }
  }
  throw new Error('No Chrome found. Set CHROME_PATH to a Chrome or Chromium executable.');
}

/** Serves the pages from memory, at `/<key>`. */
function servePages(pages) {
  const server = createServer((request, response) => {
    const html = pages.get(decodeURIComponent(request.url.slice(1)));
    response.setHeader('cache-control', 'no-store');
    if (html === undefined) {
      response.statusCode = 404;
      response.end();
      return;
    }
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(html);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

/** Returns the median of numbers. */
function findMedian(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Loads a page in a new browser context and returns its timings. */
async function loadPage(browser, url, cpu) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const cdp = await context.newCDPSession(page);
  if (cpu > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  }
  await page.goto(url, { waitUntil: 'load' });
  const timings = await page.evaluate(`(() => {
    const at = (name) => performance.getEntriesByName(name)[0]?.startTime;
    const span = (from, to) => (at(from) === undefined ? 0 : at(to) - at(from));
    const navigation = performance.getEntriesByType('navigation')[0];
    return {
      readerMs: span('reader-start', 'reader-end'),
      readMs: span('read-start', 'read-end'),
      domInteractiveMs: navigation.domInteractive,
      summary: (${summarize.toString()})(window.__data),
    };
  })()`);
  await context.close();
  if (errors.length > 0) {
    throw new Error(`${url}: ${errors.join('; ')}`);
  }
  return timings;
}

/**
 * Loads each page `runs` times after `warmup` loads that do not count, alternating the pages
 * of a dataset so that load on the machine falls on all of them. Checks every read against
 * the summary of the data. `pages` maps `dataset/mode` to `{ html, summary }`.
 */
export async function measureBrowser(pages, { runs, warmup, cpu, onDataset }) {
  const html = new Map();
  const byDataset = new Map();
  for (const [key, page] of pages) {
    html.set(key, page.html);
    const dataset = key.split('/')[0];
    if (!byDataset.has(dataset)) {
      byDataset.set(dataset, []);
    }
    byDataset.get(dataset).push(key);
  }
  const server = await servePages(html);
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const results = {};
  try {
    for (const [dataset, keys] of byDataset) {
      const samples = new Map();
      for (const key of keys) {
        samples.set(key, []);
      }
      for (let run = 0; run < warmup + runs; run++) {
        for (let i = 0; i < keys.length; i++) {
          const key = keys[(i + run) % keys.length];
          const timings = await loadPage(browser, `${base}/${key}`, cpu);
          if (timings.summary !== pages.get(key).summary) {
            throw new Error(`${key} read different data: ${timings.summary}`);
          }
          if (run >= warmup) {
            samples.get(key).push(timings);
          }
        }
      }
      results[dataset] = {};
      for (const key of keys) {
        const list = samples.get(key);
        function pick(field) {
          const values = [];
          for (const sample of list) {
            values.push(sample[field]);
          }
          return findMedian(values);
        }
        const readerMs = pick('readerMs');
        const readMs = pick('readMs');
        results[dataset][key.split('/')[1]] = {
          readerMs,
          readMs,
          domInteractiveMs: pick('domInteractiveMs'),
        };
      }
      onDataset?.(dataset, results[dataset]);
    }
  } finally {
    await browser.close();
    server.close();
  }
  return results;
}
