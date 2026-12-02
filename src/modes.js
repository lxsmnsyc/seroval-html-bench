// The ways to embed data in a page. Each mode has an `embed` step, which the server runs
// for every page and the server benchmark times, and a `page` step, which wraps that
// output in the scripts that read it in the browser.
import {
  crossSerialize,
  getCrossReferenceHeader,
  serialize,
  toCrossJSON,
  toJSON,
} from 'seroval';

const SCOPE = 'd';

/** Escapes `<` so that JSON text cannot end its script or open a comment. */
function escapeJSON(text) {
  return text.replace(/</g, '\\u003c');
}

/** The reader of a JSON mode: the name of its global and the code that defines it. */
export const READERS = {
  json: "import { fromJSON } from 'seroval/read'; globalThis.SerovalReader = { fromJSON };",
  'json-cross':
    "import { fromCrossJSON } from 'seroval/read'; globalThis.SerovalReader = { fromCrossJSON };",
};

export const MODES = [
  {
    // `serialize`: one JavaScript expression that the browser runs as a script.
    name: 'js',
    plainOnly: false,
    embed: (data) => serialize(data),
    page: (embedded) => `<script>window.__data=${embedded}</script>`,
  },
  {
    // `crossSerialize`: JavaScript that stores its references in `$R[scope]`, which a
    // header script defines. Records of one page can share references this way.
    name: 'js-cross',
    plainOnly: false,
    embed: (data) => crossSerialize(data, { scopeId: SCOPE }),
    header: () => `<script>${getCrossReferenceHeader(SCOPE)}</script>`,
    page: (embedded) => `<script>window.__data=${embedded}</script>`,
  },
  {
    // `toJSON`: seroval's JSON nodes in a JSON script, read with `JSON.parse` and `fromJSON`.
    name: 'json',
    plainOnly: false,
    embed: (data) => escapeJSON(JSON.stringify(toJSON(data))),
    page: (embedded) =>
      `<script type="application/json" id="data">${embedded}</script>` +
      `<script>window.__data=SerovalReader.fromJSON(JSON.parse(document.getElementById('data').textContent))</script>`,
  },
  {
    // `toCrossJSON`: the JSON nodes of the cross mode, read with `fromCrossJSON` and a map of references.
    name: 'json-cross',
    plainOnly: false,
    embed: (data) => escapeJSON(JSON.stringify(toCrossJSON(data, { scopeId: SCOPE }))),
    page: (embedded) =>
      `<script type="application/json" id="data">${embedded}</script>` +
      `<script>window.__data=SerovalReader.fromCrossJSON(JSON.parse(document.getElementById('data').textContent),{refs:new Map()})</script>`,
  },
  {
    // The baseline without seroval: `JSON.stringify` and `JSON.parse`. It only runs on
    // datasets that plain JSON keeps whole.
    name: 'native-json',
    plainOnly: true,
    embed: (data) => escapeJSON(JSON.stringify(data)),
    page: (embedded) =>
      `<script type="application/json" id="data">${embedded}</script>` +
      `<script>window.__data=JSON.parse(document.getElementById('data').textContent)</script>`,
  },
];

/** Returns the modes that run on a dataset. */
export function selectModes(dataset, names) {
  const selected = [];
  for (const mode of MODES) {
    if ((names === undefined || names.includes(mode.name)) && (dataset.plain || !mode.plainOnly)) {
      selected.push(mode);
    }
  }
  return selected;
}

/**
 * Builds the page of a mode. The marks `reader-start` and `reader-end` wrap the reader
 * script of a JSON mode, and `read-start` and `read-end` wrap the scripts that hold and
 * read the data. The markup before the data stands in for the rendered page.
 */
export function buildPage(mode, embedded, reader) {
  const mark = (name) => `<script>performance.mark(${JSON.stringify(name)})</script>`;
  let head = '';
  if (reader !== undefined) {
    head += mark('reader-start') + `<script>${reader}</script>` + mark('reader-end');
  }
  if (mode.header) {
    head += mode.header();
  }
  return (
    `<!doctype html><html><head><meta charset="utf-8"><title>${mode.name}</title>${head}</head>` +
    `<body><main><h1>Page</h1><p>The data of this page is below.</p></main>` +
    mark('read-start') +
    mode.page(embedded) +
    mark('read-end') +
    '</body></html>'
  );
}
