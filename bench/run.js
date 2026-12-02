// Runs the benchmarks and writes the results to results/<time>.md and .json.
import { mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { parseArgs } from 'node:util';
import { createRequire } from 'node:module';
import { DATASETS } from '../src/datasets.js';
import { MODES, buildPage, selectModes } from '../src/modes.js';
import { bundleReaders } from '../src/readers.js';
import { summarize } from '../src/summarize.js';
import { measureBrowser } from './browser.js';
import { measureServer } from './server.js';

/** Joins the names of a list of named things. */
function joinNames(items) {
  const names = [];
  for (const item of items) {
    names.push(item.name);
  }
  return names.join(', ');
}

const HELP = `Usage: pnpm bench [options]

  --only <side>       server or browser (default: both).
  --datasets <names>  Comma separated (default: all). ${joinNames(DATASETS)}
  --modes <names>     Comma separated (default: all). ${joinNames(MODES)}
  --rounds <n>        Server rounds per mode (default: 7).
  --duration <ms>     Length of one server round (default: 500).
  --runs <n>          Browser loads per page (default: 20).
  --warmup <n>        Browser loads per page that do not count (default: 3).
  --cpu <rate>        Chrome CPU slowdown (default: 4).
  --help              Show this message.

Set CHROME_PATH to pick the browser.`;

const { values: flags } = parseArgs({
  options: {
    only: { type: 'string' },
    datasets: { type: 'string' },
    modes: { type: 'string' },
    rounds: { type: 'string', default: '7' },
    duration: { type: 'string', default: '500' },
    runs: { type: 'string', default: '20' },
    warmup: { type: 'string', default: '3' },
    cpu: { type: 'string', default: '4' },
    help: { type: 'boolean', default: false },
  },
});
if (flags.help) {
  console.log(HELP);
  process.exit(0);
}

/** Splits a comma separated flag, or returns undefined when it is not set. */
function splitList(value) {
  return value === undefined ? undefined : value.split(',');
}

/** Formats bytes as B or kB. */
function formatBytes(bytes) {
  return bytes < 1000 ? `${bytes} B` : `${(bytes / 1000).toFixed(1)} kB`;
}

const datasetNames = splitList(flags.datasets);
const modeNames = splitList(flags.modes);
const runServer = flags.only === undefined || flags.only === 'server';
const runBrowser = flags.only === undefined || flags.only === 'browser';

const readers = await bundleReaders();
const require = createRequire(import.meta.url);
const environment = {
  date: new Date().toISOString(),
  seroval: require('seroval/package.json').version,
  node: process.version,
  cpu: os.cpus()[0]?.model,
  cores: os.cpus().length,
  memoryGB: Math.round(os.totalmem() / 2 ** 30),
  platform: `${os.platform()} ${os.release()}`,
  loadStart: os.loadavg(),
  flags,
};

const datasets = [];
for (const dataset of DATASETS) {
  if (datasetNames === undefined || datasetNames.includes(dataset.name)) {
    datasets.push(dataset);
  }
}

const results = { environment, readers: {}, datasets: {} };
for (const [name, reader] of Object.entries(readers)) {
  results.readers[name] = { raw: reader.raw, gzip: reader.gzip, brotli: reader.brotli };
}

// The data, the pages and the summaries that the browser checks against.
const pages = new Map();
const prepared = [];
for (const dataset of datasets) {
  const data = dataset.make();
  const modes = selectModes(dataset, modeNames);
  const summary = summarize(data);
  prepared.push({ dataset, data, modes });
  results.datasets[dataset.name] = {};
  for (const mode of modes) {
    pages.set(`${dataset.name}/${mode.name}`, {
      html: buildPage(mode, mode.embed(data), readers[mode.name]?.code),
      summary,
    });
  }
}

if (runServer) {
  for (const { dataset, data, modes } of prepared) {
    const server = measureServer(data, modes, {
      rounds: Number(flags.rounds),
      ms: Number(flags.duration),
    });
    for (const [mode, values] of Object.entries(server)) {
      results.datasets[dataset.name][mode] = { ...values };
    }
    console.error(`[server] ${dataset.name} done`);
  }
}

if (runBrowser) {
  await measureBrowser(pages, {
    runs: Number(flags.runs),
    warmup: Number(flags.warmup),
    cpu: Number(flags.cpu),
    onDataset(dataset, values) {
      for (const [mode, timings] of Object.entries(values)) {
        Object.assign((results.datasets[dataset][mode] ??= {}), timings);
      }
      console.error(`[browser] ${dataset} done`);
    },
  });
}
environment.loadEnd = os.loadavg();

// The markdown report: one table per dataset.
let report = `## Results\n\n`;
report += `seroval ${environment.seroval}, Node ${environment.node}, ${environment.cpu} (${environment.cores} cores, ${environment.memoryGB} GB), ${environment.platform}. `;
report += `Load average ${environment.loadStart[0].toFixed(2)} at the start, ${environment.loadEnd[0].toFixed(2)} at the end. `;
report += `Server: median of ${flags.rounds} rounds of ${flags.duration} ms. Browser: median of ${flags.runs} cold loads per page in headless Chrome, CPU slowed ${flags.cpu}x.\n\n`;
report += `Reader scripts of the JSON modes (raw / gzip / brotli): `;
const readerParts = [];
for (const [name, reader] of Object.entries(results.readers)) {
  readerParts.push(`${name} ${formatBytes(reader.raw)} / ${formatBytes(reader.gzip)} / ${formatBytes(reader.brotli)}`);
}
report += `${readerParts.join(', ')}.\n`;
for (const [name, modes] of Object.entries(results.datasets)) {
  report += `\n### ${name}\n\n`;
  report += '| Mode | Embedded (raw / gzip / brotli) | Server serialize | Browser reader | Browser read | Reader + read | DOM interactive |\n';
  report += '| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n';
  for (const [mode, value] of Object.entries(modes)) {
    const size = value.raw === undefined ? '' : `${formatBytes(value.raw)} / ${formatBytes(value.gzip)} / ${formatBytes(value.brotli)}`;
    const serialize = value.serializeUs === undefined ? '' : `${value.serializeUs.toFixed(1)} µs`;
    const ms = (n) => (n === undefined ? '' : n === 0 ? 'none' : `${n.toFixed(2)} ms`);
    const total = value.readMs === undefined ? undefined : value.readMs + value.readerMs;
    report += `| ${mode} | ${size} | ${serialize} | ${ms(value.readerMs)} | ${ms(value.readMs)} | ${ms(total)} | ${ms(value.domInteractiveMs)} |\n`;
  }
}

mkdirSync('results', { recursive: true });
const stamp = environment.date.replace(/[:.]/g, '-');
writeFileSync(`results/${stamp}.json`, JSON.stringify(results, null, 2));
writeFileSync(`results/${stamp}.md`, report);
console.log(report);
console.error(`Wrote results/${stamp}.md and .json`);
