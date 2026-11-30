/**
 * Tiny store that tracks "the app is waiting on the server".
 *
 * - Every API request made through src/axios.js is tracked automatically (opt out per request with
 *   `{ silent: true }`, e.g. type-ahead search or fire-and-forget logging).
 * - A screen can also hold the indicator with a custom label while it does a multi-step save:
 *   `const release = holdLoading("Publishing…"); … release();`
 *
 * <GlobalLoading /> renders the spinner + text from this state.
 */
const WRITE_METHODS = new Set(["post", "put", "patch", "delete"]);
// Safety net: never leave the spinner up forever if a request somehow never reports back.
const MAX_TRACK_MS = 60 * 1000;

let nextId = 1;
const requests = new Map(); // id -> { write }
const holds = new Map(); // id -> { label, blocking }
const listeners = new Set();

const EMPTY = { total: 0, writes: 0, blocking: false, label: null };
let snapshot = EMPTY;

function recompute() {
  let writes = 0;
  for (const r of requests.values()) if (r.write) writes += 1;
  let blocking = writes > 0;
  let label = null;
  for (const h of holds.values()) {
    if (h.blocking) blocking = true;
    if (h.label) label = h.label; // the most recent hold wins
  }
  const total = requests.size + holds.size;
  snapshot = total === 0 ? EMPTY : { total, writes, blocking, label };
  listeners.forEach((l) => l());
}

export function beginRequest(method) {
  const id = nextId++;
  requests.set(id, { write: WRITE_METHODS.has(String(method || "get").toLowerCase()) });
  setTimeout(() => endRequest(id), MAX_TRACK_MS);
  recompute();
  return id;
}

export function endRequest(id) {
  if (id != null && requests.delete(id)) recompute();
}

/** Keep the indicator up with a custom label. Returns a function that releases it. */
export function holdLoading(label, { blocking = true } = {}) {
  const id = nextId++;
  holds.set(id, { label, blocking });
  recompute();
  return () => {
    if (holds.delete(id)) recompute();
  };
}

export function subscribeLoading(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getLoadingSnapshot() {
  return snapshot;
}
