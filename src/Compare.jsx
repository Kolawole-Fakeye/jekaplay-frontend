import { useState } from 'react';
import { api, naira } from './api.js';

const TZ = 'Africa/Lagos';
const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const nowTime = () => new Date().toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' });
const shiftDay = (ymd, n) => {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// Lagos has no daylight saving, so it is always UTC+1.
const toIso = (d, t) => new Date(`${d}T${t}:00+01:00`).toISOString();
const label = (iso) => new Date(iso).toLocaleString('en-NG', { timeZone: TZ, day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

function Period({ title, v, set }) {
  return (
    <div className="card">
      <b>{title}</b>
      <label>From</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input type="date" value={v.fromD} onChange={(e) => set({ ...v, fromD: e.target.value })} />
        <input type="time" value={v.fromT} onChange={(e) => set({ ...v, fromT: e.target.value })} />
      </div>
      <label>To</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input type="date" value={v.toD} onChange={(e) => set({ ...v, toD: e.target.value })} />
        <input type="time" value={v.toT} onChange={(e) => set({ ...v, toT: e.target.value })} />
      </div>
    </div>
  );
}

export default function Compare({ branch }) {
  const t = todayStr();
  const [a, setA] = useState({ fromD: t, fromT: '00:00', toD: t, toT: nowTime() });
  const [b, setB] = useState({ fromD: shiftDay(t, -1), fromT: '00:00', toD: shiftDay(t, -1), toT: nowTime() });
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    setBusy(true); setError(''); setRes(null);
    try {
      const get = (p) => api(`/api/ops/reports/period?branch_id=${branch.id}&from=${encodeURIComponent(toIso(p.fromD, p.fromT))}&to=${encodeURIComponent(toIso(p.toD, p.toT))}`);
      const [ra, rb] = await Promise.all([get(a), get(b)]);
      setRes({ a: ra, b: rb });
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }

  let diff = null;
  let rows = [];
  if (res) {
    const d = res.a.revenue_kobo - res.b.revenue_kobo;
    const pct = res.b.revenue_kobo > 0 ? Math.round((d / res.b.revenue_kobo) * 100) : null;
    diff = { d, pct };
    const names = new Set([...res.a.items.map((i) => i.name), ...res.b.items.map((i) => i.name)]);
    rows = [...names].map((n) => ({
      name: n,
      a: res.a.items.find((i) => i.name === n)?.quantity || 0,
      b: res.b.items.find((i) => i.name === n)?.quantity || 0,
    })).sort((x, y) => (y.a + y.b) - (x.a + x.b));
  }

  return (
    <div>
      <p className="sub">Pick two exact periods, with the time of day, and see sales side by side. Cancelled orders are left out.</p>
      <Period title="Period A" v={a} set={setA} />
      <Period title="Period B" v={b} set={setB} />
      <button className="btn" disabled={busy} onClick={run}>{busy ? 'Comparing…' : 'Compare'}</button>
      {error && <div className="err">{error}</div>}

      {res && (<>
        <div className="grid2" style={{ marginTop: 14 }}>
          <div className="card" style={{ margin: 0 }}>
            <div className="mu">Period A</div>
            <div className="mu" style={{ fontSize: 12 }}>{label(res.a.from)} to {label(res.a.to)}</div>
            <div className="mu" style={{ marginTop: 8 }}>Sales</div><div className="big">{naira(res.a.revenue_kobo)}</div>
            <div className="mu" style={{ marginTop: 8 }}>Orders</div><b>{res.a.orders}</b>
          </div>
          <div className="card" style={{ margin: 0 }}>
            <div className="mu">Period B</div>
            <div className="mu" style={{ fontSize: 12 }}>{label(res.b.from)} to {label(res.b.to)}</div>
            <div className="mu" style={{ marginTop: 8 }}>Sales</div><div className="big">{naira(res.b.revenue_kobo)}</div>
            <div className="mu" style={{ marginTop: 8 }}>Orders</div><b>{res.b.orders}</b>
          </div>
        </div>
        <div className="card" style={{ marginTop: 12 }}>
          {diff.d === 0
            ? <b>Sales are the same in both periods.</b>
            : <b>Period A is {naira(Math.abs(diff.d))} {diff.d > 0 ? 'higher' : 'lower'} than Period B{diff.pct !== null ? ` (${diff.pct > 0 ? '+' : ''}${diff.pct}%)` : ''}.</b>}
        </div>

        <h2 className="group">Items sold</h2>
        <div className="card">
          {rows.length === 0 && <span className="mu">No sales in either period.</span>}
          {rows.length > 0 && <div className="row mu"><span>Item</span><span>A · B</span></div>}
          {rows.map((r) => <div className="row" key={r.name}><span>{r.name}</span><b>{r.a} · {r.b}</b></div>)}
        </div>
      </>)}
    </div>
  );
}
