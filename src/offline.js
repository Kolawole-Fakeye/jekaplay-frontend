// Offline support for the counter laptop. It remembers the menu, keeps orders taken with no internet,
// and uploads them as soon as the connection is back. Everything here lives in this browser only.

const QUEUE_KEY = 'jekaplay_offline_queue';
const DEVICE_KEY = 'jekaplay_device';
const SEQ_KEY = 'jekaplay_local_seq';

const lagosDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const read = (k, d) => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : d;
  } catch {
    return d;
  }
};
const write = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
};

// A reference that is unique to one order. Sending it again can never create the order twice.
export const newRef = () => {
  try {
    if (crypto.randomUUID) return crypto.randomUUID();
  } catch { /* fall through */ }
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
};

// A number for slips printed with no internet, such as KD-007: two letters for this laptop, then a count that restarts each day.
export function nextLocalNo() {
  let dev = read(DEVICE_KEY, null);
  if (!dev) {
    dev = String.fromCharCode(65 + Math.floor(Math.random() * 26), 65 + Math.floor(Math.random() * 26));
    write(DEVICE_KEY, dev);
  }
  const day = lagosDay();
  const seq = read(SEQ_KEY, { day, n: 0 });
  const n = seq.day === day ? seq.n + 1 : 1;
  write(SEQ_KEY, { day, n });
  return `${dev}-${String(n).padStart(3, '0')}`;
}

// ---- the saved menu and other small things worth keeping for offline starts ----
export const saveMenu = (branchId, menu) => write('jekaplay_menu_' + branchId, { at: Date.now(), menu });
export const loadMenu = (branchId) => read('jekaplay_menu_' + branchId, null)?.menu || null;
export const cacheSet = (k, v) => write('jekaplay_cache_' + k, v);
export const cacheGet = (k) => read('jekaplay_cache_' + k, null);

// ---- orders waiting to be uploaded ----
const listeners = new Set();
export const getQueue = () => read(QUEUE_KEY, []);
const notify = () => {
  const q = getQueue();
  listeners.forEach((fn) => fn(q));
};
const setQueue = (q) => {
  const ok = write(QUEUE_KEY, q);
  notify();
  return ok;
};
export const onQueue = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

// Returns false if this laptop could not store the order (storage full or blocked). Staff must then write it on paper.
export function enqueue(item) {
  return setQueue([...getQueue().filter((i) => i.ref !== item.ref), item]);
}
export function dismiss(ref) {
  setQueue(getQueue().filter((i) => i.ref !== ref));
}

let syncing = false;

// Uploads waiting orders one at a time, oldest first. Only orders taken under this login are sent, so every order
// keeps the right staff name. Stops quietly when the connection or the login is not ready, and tries again later.
export async function syncQueue(api, userId) {
  if (syncing) return { uploaded: 0 };
  syncing = true;
  let uploaded = 0;
  try {
    for (const item of getQueue()) {
      if (item.rejected || item.userId !== userId) continue;
      try {
        await api('/api/ops/orders', { method: 'POST', body: item.body, timeoutMs: 20000 });
        setQueue(getQueue().filter((i) => !(i.ref === item.ref && i.body.payment_method === item.body.payment_method)));
        uploaded += 1;
      } catch (e) {
        const st = typeof e?.status === 'number' ? e.status : 0;
        // No connection (0), logged out (401), too many requests (429) or server trouble (5xx): keep the order and try again later.
        if (st === 0 || st === 401 || st === 429 || st >= 500) break;
        // The server refused this order for a real reason. Keep it, mark it, and let a person decide.
        setQueue(getQueue().map((i) => (i.ref === item.ref ? { ...i, rejected: String(e?.message || 'Refused by the server').slice(0, 200) } : i)));
      }
    }
  } finally {
    syncing = false;
  }
  return { uploaded };
}

// ---- orders waiting for payment on this laptop. Nothing removes one except payment. ----
export const getHeld = () => read('jekaplay_held', []);
export const addHeld = (item) => write('jekaplay_held', [...getHeld(), item]);
export const releaseHeld = (ref) => write('jekaplay_held', getHeld().filter((i) => i.ref !== ref));
