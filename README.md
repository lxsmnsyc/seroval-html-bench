# seroval-html-bench

Benchmarks the ways [seroval](https://github.com/lxsmnsyc/seroval) can embed data in a server-rendered HTML page. It measures what each one costs to write on the server and to read in the browser.

A server that renders a page often sends data with it, for the client code to pick up. seroval can write that data as code, which the browser runs as a script. It can also write JSON, which the client parses and rebuilds with seroval's reader. This suite measures both, with a plain `JSON.stringify` baseline.

## Modes

| Mode | Server writes | Browser reads |
| --- | --- | --- |
| `js` | `serialize(data)` in a `<script>` | runs the script |
| `js-cross` | `crossSerialize(data, { scopeId })` in a `<script>`, after the `getCrossReferenceHeader` script | runs the script |
| `json` | `JSON.stringify(toJSON(data))` in a `<script type="application/json">` | `fromJSON(JSON.parse(text))` |
| `json-cross` | `JSON.stringify(toCrossJSON(data, { scopeId }))` in a `<script type="application/json">` | `fromCrossJSON(JSON.parse(text), { refs })` |
| `native-json` | `JSON.stringify(data)` in a `<script type="application/json">` | `JSON.parse(text)` |

The JSON modes escape `<` as `<`, so the data cannot end its script. The `js` modes need no escaping step, because seroval already writes `<` in strings as `\x3C`.

The JSON modes need seroval's reader in the browser. The page carries it as an inline script, bundled and minified with esbuild from `seroval/read`, so it costs no request. The `js` modes need no library in the browser.

`native-json` runs only on datasets that plain JSON keeps whole.

## Datasets

All datasets come from a seeded random generator, so every run embeds the same values. See [`src/datasets.js`](src/datasets.js).

| Dataset | Contents |
| --- | --- |
| `rows-100`, `rows-1000`, `rows-10000` | Rows of `{ id, label, done, score }`, as a table page holds |
| `tree-4x6` | A tree of objects 6 levels deep with 4 children each (5,461 nodes) |
| `graph-200` | 200 users with `Date`, `Set` and cyclic `friends` references, and a `Map` of 1,000 posts that share their author objects. Plain JSON cannot hold it |
| `text-500` | 500 items of long strings with `</script>`, `<!--`, quotes, backslashes, U+2028, U+2029 and text outside ASCII |

## What is measured

On the server, in Node:

- **Embedded**: the size of the text each mode puts in the page, raw, gzip -9 and brotli.
- **Server serialize**: the time to turn the data into that text, including `JSON.stringify` and escaping for the JSON modes. The result is the median of several rounds. Each round times every mode once, in a rotating order, so load on the machine falls on all of them.

In the browser, cold loads of each page in headless Chrome, each in a new browser context, with the CPU slowed down (4x by default). The page sets `performance.mark` calls around the scripts:

- **Browser reader**: the time to run the inline reader script of a JSON mode (parse and compile of seroval's reader). The `js` modes and `native-json` have none.
- **Browser read**: the time from the mark before the data's script to the mark after the data is on `window.__data`. For the `js` modes, this is the compile and run of the data script. For the JSON modes, it is `JSON.parse` and the seroval reader.
- **Reader + read**: the sum of the two.
- **DOM interactive**: `domInteractive` of the navigation, the time until the browser finished parsing the HTML.

After each load, the page summarizes `window.__data`: counts of each type of value, references to objects already seen, and sums of numbers, string lengths and dates. The run stops if the summary differs from the server's. So every mode is checked to read back the same data, cycles and shared references included.

The pages of a dataset load in a rotating order, and the first loads of each page do not count. The values are medians.

## Run it

You need Node 22 or later, pnpm and Chrome or Chromium.

```bash
pnpm install
pnpm bench
```

A full run takes about 10 minutes. It prints a markdown table for each dataset and writes `results/<time>.md` and `results/<time>.json`.

Options:

```text
--only <side>       server or browser (default: both).
--datasets <names>  Comma separated (default: all).
--modes <names>     Comma separated (default: all).
--rounds <n>        Server rounds per mode (default: 7).
--duration <ms>     Length of one server round (default: 500).
--runs <n>          Browser loads per page (default: 20).
--warmup <n>        Browser loads per page that do not count (default: 3).
--cpu <rate>        Chrome CPU slowdown (default: 4).
```

Set `CHROME_PATH` to pick the browser. For example, a quick run of two datasets:

```bash
pnpm bench --datasets rows-1000,graph-200 --runs 5
```

## Results

A run of `pnpm bench` on 2026-12-02. The machine was busy: the load average climbed from 3.7 to 6.3 during the run. Treat differences under about 10% as equal.

In short:

- `js` is the fastest seroval mode to read in the browser on every dataset, and the smallest embed. On plain data from `rows-1000` up, `native-json` reads 1.2 to 2.6 times faster than `js`, and on `rows-100` it is slower. It cannot hold dates, maps, sets or references.
- The JSON modes embed 1.3 to 3.2 times the raw bytes of `js`, because each value is a node such as `{"t":1,"s":"..."}`. After compression the gap is 1.1 to 2 times.
- The JSON modes read 1.2 to 3.6 times slower than `js`, plus 2.6 ms to run the inline reader once. The gap is smallest on `graph-200`, which has many references and non-JSON values.
- On the server, the JSON modes are within 10% of `js` on `rows-100`, `rows-1000` and `tree-4x6`. They are 10 to 15% faster on `rows-10000` and `graph-200`, and 1.7 times slower on `text-500`.
- `json` and `json-cross` cost the same. `js-cross` writes a `$R[n]` slot for every object, so it is larger and slower to read than `js`, most of all on `tree-4x6`.

seroval 1.8.3, Node v26.12.1, Apple M2 (8 cores, 8 GB), darwin 27.2.0. Load average 3.69 at the start, 6.32 at the end. Server: median of 7 rounds of 500 ms. Browser: median of 20 cold loads per page in headless Chrome, CPU slowed 4x.

Reader scripts of the JSON modes (raw / gzip / brotli): json 12.7 kB / 4.7 kB / 4.3 kB, json-cross 12.7 kB / 4.7 kB / 4.2 kB.

### rows-100

| Mode | Embedded (raw / gzip / brotli) | Server serialize | Browser reader | Browser read | Reader + read | DOM interactive |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| js | 5.6 kB / 1.5 kB / 1.3 kB | 52.5 µs | none | 1.00 ms | 1.00 ms | 19.20 ms |
| js-cross | 6.3 kB / 1.8 kB / 1.5 kB | 61.5 µs | none | 1.40 ms | 1.40 ms | 19.80 ms |
| json | 15.0 kB / 2.0 kB / 1.6 kB | 53.9 µs | 2.60 ms | 3.60 ms | 6.20 ms | 24.60 ms |
| json-cross | 14.9 kB / 2.0 kB / 1.6 kB | 53.7 µs | 2.60 ms | 3.60 ms | 6.20 ms | 24.60 ms |
| native-json | 6.7 kB / 1.6 kB / 1.3 kB | 7.1 µs | none | 1.50 ms | 1.50 ms | 19.70 ms |

### rows-1000

| Mode | Embedded (raw / gzip / brotli) | Server serialize | Browser reader | Browser read | Reader + read | DOM interactive |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| js | 57.1 kB / 12.4 kB / 10.9 kB | 554.2 µs | none | 4.10 ms | 4.10 ms | 24.10 ms |
| js-cross | 65.0 kB / 15.3 kB / 12.1 kB | 645.7 µs | none | 6.10 ms | 6.10 ms | 25.90 ms |
| json | 151.1 kB / 17.2 kB / 13.5 kB | 607.6 µs | 2.60 ms | 10.70 ms | 13.30 ms | 33.60 ms |
| json-cross | 151.0 kB / 17.2 kB / 13.5 kB | 594.6 µs | 2.80 ms | 10.40 ms | 13.20 ms | 33.90 ms |
| native-json | 67.8 kB / 12.8 kB / 11.1 kB | 76.2 µs | none | 2.60 ms | 2.60 ms | 21.20 ms |

### rows-10000

| Mode | Embedded (raw / gzip / brotli) | Server serialize | Browser reader | Browser read | Reader + read | DOM interactive |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| js | 579.8 kB / 117.7 kB / 99.3 kB | 6613.5 µs | none | 41.80 ms | 41.80 ms | 67.20 ms |
| js-cross | 668.8 kB / 146.7 kB / 110.6 kB | 7699.9 µs | none | 61.20 ms | 61.20 ms | 87.90 ms |
| json | 1528.8 kB / 168.6 kB / 122.3 kB | 5918.8 µs | 2.60 ms | 84.70 ms | 87.30 ms | 119.00 ms |
| json-cross | 1528.8 kB / 168.6 kB / 122.3 kB | 5827.3 µs | 2.60 ms | 87.80 ms | 90.40 ms | 122.90 ms |
| native-json | 686.8 kB / 121.9 kB / 102.1 kB | 801.4 µs | none | 16.30 ms | 16.30 ms | 42.90 ms |

### tree-4x6

| Mode | Embedded (raw / gzip / brotli) | Server serialize | Browser reader | Browser read | Reader + read | DOM interactive |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| js | 237.9 kB / 34.3 kB / 28.3 kB | 2885.3 µs | none | 18.40 ms | 18.40 ms | 39.90 ms |
| js-cross | 336.0 kB / 62.8 kB / 47.7 kB | 3783.4 µs | none | 40.80 ms | 40.80 ms | 62.70 ms |
| json | 767.4 kB / 69.3 kB / 53.0 kB | 3128.3 µs | 2.60 ms | 57.50 ms | 60.10 ms | 88.80 ms |
| json-cross | 767.4 kB / 69.3 kB / 52.9 kB | 3123.4 µs | 2.70 ms | 61.40 ms | 64.10 ms | 91.70 ms |
| native-json | 270.6 kB / 35.1 kB / 28.5 kB | 314.2 µs | none | 7.40 ms | 7.40 ms | 30.20 ms |

### graph-200

| Mode | Embedded (raw / gzip / brotli) | Server serialize | Browser reader | Browser read | Reader + read | DOM interactive |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| js | 147.9 kB / 34.7 kB / 28.5 kB | 1723.7 µs | none | 15.70 ms | 15.70 ms | 34.70 ms |
| js-cross | 177.8 kB / 40.6 kB / 33.3 kB | 1800.3 µs | none | 26.50 ms | 26.50 ms | 46.20 ms |
| json | 288.4 kB / 43.1 kB / 34.3 kB | 1474.6 µs | 2.70 ms | 18.80 ms | 21.50 ms | 44.00 ms |
| json-cross | 287.6 kB / 42.6 kB / 34.0 kB | 1516.8 µs | 2.70 ms | 18.60 ms | 21.30 ms | 42.40 ms |

### text-500

| Mode | Embedded (raw / gzip / brotli) | Server serialize | Browser reader | Browser read | Reader + read | DOM interactive |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| js | 183.6 kB / 28.5 kB / 25.0 kB | 701.8 µs | none | 5.30 ms | 5.30 ms | 26.30 ms |
| js-cross | 187.5 kB / 30.0 kB / 26.2 kB | 885.6 µs | none | 6.40 ms | 6.40 ms | 28.70 ms |
| json | 232.1 kB / 31.4 kB / 27.2 kB | 1200.6 µs | 2.70 ms | 13.30 ms | 16.00 ms | 37.30 ms |
| json-cross | 232.1 kB / 31.4 kB / 27.2 kB | 1204.1 µs | 2.60 ms | 13.10 ms | 15.70 ms | 36.90 ms |
| native-json | 187.6 kB / 28.7 kB / 25.2 kB | 235.4 µs | none | 4.60 ms | 4.60 ms | 25.90 ms |

## Planned

- Other serializer libraries that embed data in HTML, such as [devalue](https://github.com/sveltejs/devalue), as more modes. Each would run on the same datasets and be checked the same way.

## Limits

- Each page holds one record of data. Streaming many records into one page (seroval's stream modes) is not measured.
- Chrome rounds `performance.now()`, so reads under about 0.1 ms show as 0. The slowed CPU keeps most reads well above that.
- The browser runs headless on the same machine as the server, so the network costs nothing. A larger embed costs more on a real network, which the gzip and brotli sizes show.
- The reader is inline in the page. A real app bundles seroval with its client code. It pays for the reader once per bundle load, and may already load it for other uses.
