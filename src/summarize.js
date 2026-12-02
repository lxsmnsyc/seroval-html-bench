// Returns a summary of a value, which the browser benchmark compares with the summary of
// the data on the server to check that each mode read the data back whole. It counts
// values by kind, adds up numbers, string lengths and dates, and counts references to
// objects already seen, so a lost cycle or shared reference changes the result.
//
// The function closes over nothing, because the browser benchmark sends its source to the page.
export function summarize(root) {
  const seen = new Set();
  const summary = { objects: 0, arrays: 0, maps: 0, sets: 0, dates: 0, strings: 0, numbers: 0, booleans: 0, refs: 0, total: 0 };
  const stack = [root];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === 'string') {
      summary.strings++;
      summary.total += value.length;
    } else if (typeof value === 'number') {
      summary.numbers++;
      summary.total += value;
    } else if (typeof value === 'boolean') {
      summary.booleans++;
    } else if (value !== null && typeof value === 'object') {
      if (seen.has(value)) {
        summary.refs++;
        continue;
      }
      seen.add(value);
      if (value instanceof Date) {
        summary.dates++;
        summary.total += value.getTime() / 1e6;
      } else if (value instanceof Map) {
        summary.maps++;
        for (const [key, item] of value) {
          stack.push(key, item);
        }
      } else if (value instanceof Set) {
        summary.sets++;
        for (const item of value) {
          stack.push(item);
        }
      } else if (Array.isArray(value)) {
        summary.arrays++;
        for (const item of value) {
          stack.push(item);
        }
      } else {
        summary.objects++;
        for (const key of Object.keys(value)) {
          summary.total += key.length;
          stack.push(value[key]);
        }
      }
    }
  }
  summary.total = Math.round(summary.total);
  return JSON.stringify(summary);
}
