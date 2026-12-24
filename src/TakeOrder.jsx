import { useEffect, useMemo, useState } from 'react';
import { Minus, Plus, ShoppingBag, X, Search, UserPlus } from 'lucide-react';
import { api, naira, getSession } from './api.js';
import { SlipButton } from './SlipPrint.jsx';
import { newRef, nextLocalNo, saveMenu, loadMenu, cacheSet, cacheGet, enqueue, getQueue, getHeld, addHeld, releaseHeld } from './offline.js';

const ALL = 'All';
const TYPES = [['eat_in', 'Eat-in'], ['pickup', 'Pick-up'], ['delivery', 'Delivery']];

// When the server did not answer in time, the next orders skip the wait and print at once from this laptop.
// They upload in the background, and the server is tried again after this many minutes.
let serverFailedAt = 0;
const LOCAL_FIRST_MS = 5 * 60 * 1000;

// A 4-digit pick-up code made on this laptop. The same code is printed on the slip and sent with the order,
// so the slip still works at Collect after an order taken offline has been uploaded.
function makeCode(branchId) {
  const used = new Set(getQueue().filter((i) => i.body?.branch_id === branchId).map((i) => i.body.pickup_code));
  let c = '';
  for (let i = 0; i < 50; i++) {
    c = String(1000 + Math.floor(Math.random() * 9000));
    if (!used.has(c)) break;
  }
  return c;
}

export default function TakeOrder({ branch, onToast }) {
  const [menu, setMenu] = useState(null);
  const [error, setError] = useState('');
  const [cat, setCat] = useState('');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState({});
  const [open, setOpen] = useState(false);
  const [type, setType] = useState('eat_in');
  const [customer, setCustomer] = useState(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  const [newCust, setNewCust] = useState(null);
  const [zones, setZones] = useState([]);
  const [zone, setZone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [sheetError, setSheetError] = useState('');
  const [slip, setSlip] = useState(null);
  const [savedMenu, setSavedMenu] = useState(false);
  const [autoPrint, setAutoPrint] = useState(() => { try { return localStorage.getItem('jekaplay_autoprint') === '1'; } catch { return false; } });

  useEffect(() => {
    // Show the menu saved on this laptop straight away, then refresh it from the server if the network answers.
    const kept0 = loadMenu(branch.id);
    setMenu(kept0 || null); setCat(kept0 ? ALL : ''); setCart({}); setError(''); setZones([]); setZone(''); setSavedMenu(false);
    api('/api/ops/menu?branch_id=' + branch.id, { timeoutMs: 8000 })
      .then((d) => {
        saveMenu(branch.id, d.menu);
        setMenu(d.menu); setCat(ALL);
        // Keep the delivery areas on this laptop too, so delivery orders can be taken offline.
        api('/api/ops/delivery-zones?branch_id=' + branch.id, { timeoutMs: 15000 }).then((z) => cacheSet('zones_' + branch.id, z.zones)).catch(() => {});
      })
      .catch((e) => {
        // No connection: keep using the menu this laptop saved the last time it was online.
        const kept = e.status === 0 ? loadMenu(branch.id) : null;
        if (kept) { setMenu(kept); setCat(ALL); setSavedMenu(true); }
        else setError(e.status === 0 ? 'No connection, and this laptop has no saved menu yet. Connect to the internet once so it can save the menu.' : e.message);
      });
  }, [branch.id]);

  useEffect(() => {
    if (type !== 'delivery' || zones.length) return;
    api('/api/ops/delivery-zones?branch_id=' + branch.id, { timeoutMs: 15000 })
      .then((d) => { cacheSet('zones_' + branch.id, d.zones); setZones(d.zones); setZone(d.zones[0]?.id || ''); })
      .catch((e) => {
        const kept = e.status === 0 ? cacheGet('zones_' + branch.id) : null;
        if (kept && kept.length) { setZones(kept); setZone(kept[0].id); }
        else setSheetError(e.message);
      });
  }, [type, branch.id, zones.length]);

  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => {
      api('/api/customers/search?q=' + encodeURIComponent(q.trim())).then((d) => setFound(d.customers)).catch(() => setFound([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const categories = useMemo(() => [...new Set((menu || []).map((m) => m.category))], [menu]);
  const byId = useMemo(() => Object.fromEntries((menu || []).map((m) => [m.id, m])), [menu]);
  // The takeaway pack on the menu (any item with "takeaway" in its name). Pick-up and delivery orders get one
  // automatically as soon as there is food in the order. Staff can raise, lower or remove it, and that choice wins.
  const packItem = useMemo(() => (menu || []).find((m) => /take\s*-?\s*away/i.test(m.name || '')) || null, [menu]);
  const eff = useMemo(() => {
    if (!packItem || type === 'eat_in' || packItem.id in cart) return cart;
    const hasFood = Object.entries(cart).some(([id, n]) => n > 0 && id !== packItem.id);
    return hasFood ? { ...cart, [packItem.id]: 1 } : cart;
  }, [cart, type, packItem]);
  const lines = Object.entries(eff).filter(([id, n]) => n > 0 && byId[id]).map(([id, n]) => ({ ...byId[id], n }));
  const count = lines.reduce((a, l) => a + l.n, 0);
  const subtotal = lines.reduce((a, l) => a + l.price_kobo * l.n, 0);
  const zoneObj = zones.find((z) => z.id === zone);
  const fee = type === 'delivery' && zoneObj ? zoneObj.fee_kobo : 0;

  const change = (id, d) => setCart((c) => ({ ...c, [id]: Math.max(0, ((id in c ? c[id] : eff[id]) || 0) + d) }));

  async function addCustomer() {
    setSheetError('');
    try {
      const d = await api('/api/customers', { method: 'POST', body: { full_name: newCust.name, phone: newCust.phone } });
      setCustomer(d.customer); setNewCust(null); setQ('');
    } catch (e) { setSheetError(e.status === 0 ? 'Saving a new customer needs a connection. Place the order without a customer.' : e.message); }
  }

  function clearOrder() {
    setCart({}); setOpen(false); setCustomer(null); setNotes(''); setAddress('');
  }

  const [held, setHeld] = useState(getHeld);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);
  const me = getSession()?.user?.id || null;
  const mine = held.filter((i) => i.userId === me);

  // Sends the order, or keeps it on this laptop to upload later. Returns the saved order, or null when offline.
  async function send(body, extra) {
    if (Date.now() - serverFailedAt >= LOCAL_FIRST_MS) {
      try {
        const d = await api('/api/ops/orders', { method: 'POST', body, timeoutMs: 3000 });
        serverFailedAt = 0;
        return d.order;
      } catch (e) {
        if (e?.status !== 0) throw e;
        serverFailedAt = Date.now();
      }
    }
    if (!enqueue({ ref: body.client_ref, userId: me, body, ...extra })) throw new Error('This laptop could not save the order. Write it on paper and tell the supervisor.');
    return null;
  }

  async function place() {
    setBusy(true); setSheetError('');
    const placedAt = new Date().toISOString();
    const body = {
      branch_id: branch.id, order_type: type, customer_id: customer?.id || null,
      delivery_zone_id: type === 'delivery' ? zone : null,
      delivery_address: type === 'delivery' ? address : null,
      notes: notes || null,
      items: lines.map((l) => ({ menu_item_id: l.id, quantity: l.n })),
      client_ref: newRef(), placed_at: placedAt, pickup_code: makeCode(branch.id), hold: true,
    };
    const localNo = nextLocalNo();
    const data = {
      order_no: localNo, pickup_code: body.pickup_code, placed_at: placedAt,
      branch: branch.name, order_type: type, customer: customer?.full_name || null,
      notes: body.notes, delivery_fee_kobo: fee, total_kobo: subtotal + fee, print_no: 1,
      items: lines.map((l) => ({ name: l.name, quantity: l.n, line_total_kobo: l.price_kobo * l.n })),
    };
    try {
      const order = await send(body, { localNo, slip: data, savedAt: placedAt });
      if (order) { data.order_no = order.order_no; data.pickup_code = order.pickup_code; body.pickup_code = order.pickup_code; }
      if (!addHeld({ ref: body.client_ref, userId: me, body, localNo, data })) throw new Error('This laptop could not hold the order. Tell the supervisor.');
      setHeld(getHeld());
      onToast('Order #' + data.order_no + ' is awaiting payment');
      clearOrder();
    } catch (e) { setSheetError(e.message); }
    setBusy(false);
  }

  async function pay(item) {
    if (busy || !window.confirm(`Payment received for #${item.data.order_no}, ${naira(item.data.total_kobo)}? This cannot be undone.`)) return;
    setBusy(true);
    try {
      const order = await send({ ...item.body, paid: true }, { localNo: item.localNo, slip: item.data, savedAt: item.data.placed_at });
      releaseHeld(item.ref); setHeld(getHeld());
      const total = item.data.total_kobo;
      if (order) setSlip({ id: order.id, no: order.order_no, total });
      else setSlip({ local: true, no: item.data.order_no, code: item.data.pickup_code, total, data: { ...item.data, offline: true, printed_at: new Date().toISOString() } });
    } catch (e) { onToast(e.message); }
    setBusy(false);
  }

  // Once a day, someone confirms the laptop's date before any order is taken. Works offline.
  const clockDay = new Date().toLocaleDateString('en-CA');
  const [okDay, setOkDay] = useState(() => localStorage.getItem('jekaplay_datecheck'));
  if (okDay !== clockDay) {
    return (
      <div className="card" style={{ textAlign: 'center' }}>
        <p className="mu">This device says today is</p>
        <h2>{new Date().toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</h2>
        <p>{new Date().toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}</p>
        <button className="btn" onClick={() => { localStorage.setItem('jekaplay_datecheck', clockDay); setOkDay(clockDay); }}>Yes, that is correct</button>
        <p className="mu small">If it is wrong, do not take orders yet. Correct the date and time on this device, then reload.</p>
      </div>
    );
  }

  if (error) return <div className="err">{error}</div>;
  if (!menu) return <div className="center">Loading the menu…</div>;

  const dish = (m) => (
        <div className={'card dish' + (m.is_available ? '' : ' off')} key={m.id}>
          <div>
            <h3>{m.name}</h3>
            {m.description && <div className="mu">{m.description}</div>}
            <div className="price">{naira(m.price_kobo)}</div>
            {!m.is_available && <span className="badge">Not available now</span>}
          </div>
          <div className="qty">
            {(eff[m.id] || 0) > 0 && (<>
              <button className="qb" onClick={() => change(m.id, -1)} aria-label={'Remove one ' + m.name}><Minus size={18} /></button>
              <span>{eff[m.id]}</span>
            </>)}
            <button className="qb add" disabled={!m.is_available} onClick={() => change(m.id, 1)} aria-label={'Add ' + m.name}><Plus size={18} /></button>
          </div>
        </div>
  );


  return (
    <div>
      <div className="eyebrow">{branch.name}</div>
      <h1 className="h1">Take an <b>order</b></h1>
      <p className="sub">Tap + to add dishes. The order is saved against your login.</p>
      {mine.length > 0 && (
        <div style={{ marginBottom: 12 }}>
          <h2 className="group">Awaiting payment ({mine.length})</h2>
          {mine.map((i) => (
            <div className="card" key={i.ref} style={{ borderLeft: '6px solid #d97706' }}>
              <div className="row"><b>#{i.data.order_no}</b><b>{naira(i.data.total_kobo)}</b></div>
              <div className="mu">{i.data.items.map((l) => l.quantity + '× ' + l.name).join(', ')} · {Math.max(0, Math.round((Date.now() - new Date(i.data.placed_at)) / 60000))} min</div>
              <button className="btn" style={{ marginTop: 8 }} disabled={busy} onClick={() => pay(i)}>{busy ? 'Please wait…' : 'Payment received'}</button>
            </div>
          ))}
        </div>
      )}
      {savedMenu && <div className="card" style={{ marginBottom: 10 }}><b>Offline.</b> <span className="mu">Using the menu saved on this laptop. Orders are kept here and upload when the network returns.</span></div>}
      {menu && <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search dishes" style={{ marginBottom: 10 }} />}
      <div className="chips">
        {[ALL, ...categories].map((c) => <button key={c} className={'chip' + (cat === c ? ' on' : '')} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      {search.trim()
        ? (() => {
          const found = (menu || []).filter((m) => m.name.toLowerCase().includes(search.trim().toLowerCase()));
          return found.length === 0 ? <div className="card mu">No dish matches "{search.trim()}".</div> : found.map(dish);
        })()
        : cat === ALL
        ? categories.map((c) => (
          <section key={c}>
            <h2 className="group">{c}</h2>
            {menu.filter((m) => m.category === c).map(dish)}
          </section>
        ))
        : menu.filter((m) => m.category === cat).map(dish)}

      {count > 0 && !open && (
        <div className="cartbar"><button onClick={() => setOpen(true)}><span><ShoppingBag size={18} style={{ verticalAlign: -3 }} /> {count} item{count > 1 ? 's' : ''}</span><span>{naira(subtotal)}</span></button></div>
      )}

      {open && (
        <div className="scrim" onClick={() => setOpen(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="row"><h2>Review order</h2><button className="icon" onClick={() => setOpen(false)} aria-label="Close"><X size={18} /></button></div>
            {lines.map((l) => (
              <div className="row" key={l.id}>
                <span>{l.n}× {l.name}</span>
                <span className="qty">
                  <button className="qb" onClick={() => change(l.id, -1)}><Minus size={16} /></button>
                  <button className="qb add" onClick={() => change(l.id, 1)}><Plus size={16} /></button>
                  <b style={{ minWidth: 72, textAlign: 'right' }}>{naira(l.price_kobo * l.n)}</b>
                </span>
              </div>
            ))}
            <label>Order type</label>
            <div className="seg">{TYPES.map(([v, l]) => <button key={v} className={type === v ? 'on' : ''} onClick={() => setType(v)}>{l}</button>)}</div>

            <label>Customer (optional)</label>
            {customer ? (
              <div className="row card" style={{ margin: 0 }}><span><b>{customer.full_name}</b><div className="mu">{customer.phone}</div></span><button className="icon" onClick={() => setCustomer(null)}><X size={16} /></button></div>
            ) : newCust ? (
              <div>
                <input placeholder="Customer name" value={newCust.name} onChange={(e) => setNewCust({ ...newCust, name: e.target.value })} />
                <input style={{ marginTop: 8 }} inputMode="tel" placeholder="WhatsApp number" value={newCust.phone} onChange={(e) => setNewCust({ ...newCust, phone: e.target.value })} />
                <div className="seg" style={{ marginTop: 8 }}><button onClick={() => setNewCust(null)}>Cancel</button><button className="on" onClick={addCustomer}>Save customer</button></div>
              </div>
            ) : (
              <div>
                <div style={{ position: 'relative' }}><Search size={16} style={{ position: 'absolute', left: 14, top: 17, color: 'var(--mu)' }} /><input style={{ paddingLeft: 38 }} placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                {found.map((c) => <button key={c.id} className="row card" style={{ width: '100%', margin: '6px 0' }} onClick={() => { setCustomer(c); setQ(''); }}><b>{c.full_name}</b><span className="mu">{c.phone}</span></button>)}
                <button className="chip" style={{ marginTop: 8 }} onClick={() => setNewCust({ name: '', phone: '' })}><UserPlus size={14} style={{ verticalAlign: -2 }} /> New customer</button>
              </div>
            )}

            {type === 'delivery' && (<>
              <label>Delivery area (approved zones only)</label>
              {zones.length ? (
                <select value={zone} onChange={(e) => setZone(e.target.value)}>{zones.map((z) => <option key={z.id} value={z.id}>{z.name} · {naira(z.fee_kobo)}</option>)}</select>
              ) : <div className="mu">No approved delivery zones are set for this outlet yet.</div>}
              <label>Delivery address</label>
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Street and landmark" />
            </>)}

            <label>Note for the kitchen (optional)</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. no pepper" />
            <div style={{ marginTop: 14 }}>
              <div className="row"><span className="mu">Items</span><span>{naira(subtotal)}</span></div>
              {type === 'delivery' && <div className="row"><span className="mu">Delivery</span><span>{naira(fee)}</span></div>}
              <div className="row total"><span>Total</span><span>{naira(subtotal + fee)}</span></div>
            </div>
            {sheetError && <div className="err">{sheetError}</div>}
            <button className="btn" disabled={busy || (type === 'delivery' && !zoneObj)} onClick={place}>{busy ? 'Saving…' : 'Hold for payment'}</button>
          </div>
        </div>
      )}

      {slip && (
        <div className="scrim" onClick={() => setSlip(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="row"><h2>Order #{slip.no} {slip.local ? 'saved' : 'recorded'}</h2><button className="icon" onClick={() => setSlip(null)} aria-label="Close"><X size={18} /></button></div>
            {slip.local && <p className="mu" style={{ margin: '6px 0' }}>Saved on this laptop with pick-up code <b>{slip.code}</b>. It uploads when the network returns.</p>}
            <div className="row total"><span>Total</span><span>{naira(slip.total)}</span></div>
            <SlipButton orderId={slip.id} slip={slip.data} auto={autoPrint} once onToast={onToast} />
            <label className="check" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={autoPrint} onChange={(e) => { setAutoPrint(e.target.checked); try { localStorage.setItem('jekaplay_autoprint', e.target.checked ? '1' : '0'); } catch { /* ignore */ } }} />
              <span>Print automatically after each order (this laptop)</span>
            </label>
            <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => setSlip(null)}>Done, next order</button>
          </div>
        </div>
      )}
    </div>
  );
}
