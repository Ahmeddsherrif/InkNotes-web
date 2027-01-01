// Turns raw errors into readable log entries. Pure: no DOM and no imports.
// Line 1 says what failed; the lines under it say where, why and what led up to it.

// "app://inknotes/object-actions.js:54:31" -> "object-actions.js:54:31", so redaction cannot hide the place.
export const shorten = (text) => String(text == null ? '' : text)
  .replace(/\b(?:app|https?|file|blob):\/\/[^\s()'"]*\/([\w.-]+\.(?:js|css|html))(?:\?[^\s():'"]*)?/g, '$1');

const HINTS = [
  [/is not defined/, 'The code uses a name that was never defined or imported (app bug).'],
  [/is not a function/, 'Something that is not a function was called: a missing export or a wrong object (app bug).'],
  [/(Cannot (read|set) propert|undefined is not an object|null is not an object|is (undefined|null))/, 'Expected data or a screen element was missing (app bug or incomplete data).'],
  [/QuotaExceeded|quota/i, 'Device storage is full. Free some space and export a backup.'],
  [/Failed to fetch|NetworkError|Load failed|Network error/i, 'The network request did not get through. Check the connection.'],
  [/JSON|Unexpected token/, 'Data could not be read: the file or reply is damaged or not in the expected format.'],
  [/InvalidStateError|TransactionInactive|database/i, 'Local database problem. Close other copies of the app and reopen.'],
  [/NotAllowedError|Permission|denied/i, 'The system or browser refused permission.'],
  [/Maximum call stack|too much recursion/, 'Code kept calling itself without stopping (app bug).'],
];
export const hint = (text) => HINTS.find(([re]) => re.test(text))?.[1] || '';

// Reads Chrome ("at name (file:1:2)") and Safari ("name@file:1:2") stacks.
export function frames(stack) {
  return shorten(stack).split('\n').map((line) => {
    const m = /^\s*at (?:(.*?) \()?(.*?):(\d+):(\d+)\)?\s*$/.exec(line) || /^(.*?)@(.*?):(\d+):(\d+)\s*$/.exec(line);
    return m && { fn: m[1] || '(unnamed)', file: m[2], line: m[3], col: m[4] };
  }).filter(Boolean);
}
const place = (f) => `${f.file}:${f.line}:${f.col} in ${f.fn}`;

export function describe(error, label, extra = {}) {
  const name = error?.name || 'Error', message = error?.message || String(error);
  const list = frames(error?.stack || ''), out = [`${label}: ${name}: ${message}`];
  const where = list[0] ? place(list[0]) : extra.where;
  if (where) out.push(`  Where: ${shorten(where)}`);
  if (list.length > 1) out.push(`  Called from: ${list.slice(1, 6).map(place).join(' ← ')}`);
  const why = hint(`${name} ${message}`);
  if (why) out.push(`  Meaning: ${why}`);
  return out.join('\n');
}
