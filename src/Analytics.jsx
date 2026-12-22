import { useEffect, useMemo, useState } from 'react';
import { api, naira } from './api.js';

const TZ = 'Africa/Lagos';
const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const shift = (ymd, n) => {
  const d = new Date(ymd + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
const dayList = (from, to) => { const out = []; for (let d = from; d <= to && out.length < 120; d = shift(d, 1)) out.push(d); return out; };
const shortDay = (ymd) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-NG', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const compact = (kobo) => {
  const n = Number(kobo) / 100;
  if (n >= 1e6) return '₦' + (n / 1e6).toFixed(1) + 'm';
  if (n >= 1e3) return '₦' + (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k';
  return '₦' + Math.round(n);
};
const COLORS = ['#2bb673', '#f5a524', '#4f8cff', '#e5484d', '#a06bff', '#14b8a6'];
const outletName = (n) => String(n || '').replace('Jekaplay ', '');

const PRESETS = [['today', 'Today'], ['7d', '7 days'], ['30d', '30 days'], ['month', 'This month'], ['custom', 'Choose dates']];
function presetRange(p) {
  const t = todayStr();
  if (p === 'today') return { from: t, to: t };
  if (p === '7d') return { from: shift(t, -6), to: t };
  if (p === '30d') return { from: shift(t, -29), to: t };
  if (p === 'month') return { from: t.slice(0, 8) + '01', to: t };
  return null;
}

function summarise(data) {
  const byBranch = {};
  let revenue = 0;
  let orders = 0;
  for (const r of data?.daily || []) {
    revenue += r.revenue_kobo; orders += r.orders;
    const b = (byBranch[r.branch_id] ||= { revenue: 0, orders: 0 });
    b.revenue += r.revenue_kobo; b.orders += r.orders;
  }
  return { revenue, orders, avg: orders ? Math.round(revenue / orders) : 0, byBranch };
}

function perDay(data, days, branchId) {
  const m = {};
  for (const r of data?.daily || []) if (!branchId || r.branch_id === branchId) m[r.day] = (m[r.day] || 0) + r.revenue_kobo;
  return days.map((d) => m[d] || 0);
}

function Legend({ items }) {
  return (
    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', margin: '6px 0' }}>
      {items.map((i) => (
        <span key={i.label} className="mu" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span style={{ width: 16, height: 0, borderTop: `3px ${i.dash ? 'dashed' : 'solid'} ${i.color}`, display: 'inline-block' }} />{i.label}
        </span>
      ))}
    </div>
  );
}

function LineChart({ series, xFrom, xTo }) {
  const W = 340, H = 190, L = 46, R = 10, T = 10, B = 26;
  const n = Math.max(...series.map((s) => s.values.length), 1);
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const ticks = [0, max / 2, max];
  const txt = { fill: 'var(--mu)', fontSize: 10 };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label="Sales by day">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} style={{ stroke: 'var(--bd)' }} strokeWidth="1" />
          <text x={L - 6} y={y(t) + 3} textAnchor="end" style={txt}>{compact(t)}</text>
        </g>
      ))}
      {series.map((s) => (
        <g key={s.label}>
          {s.values.length > 1 && (
            <polyline fill="none" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dash ? '5 4' : undefined} strokeLinejoin="round" strokeLinecap="round"
              points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
          )}
          {s.values.length <= 31 && s.values.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="3" fill={s.color} />)}
        </g>
      ))}
      <text x={L} y={H - 6} style={txt}>{xFrom}</text>
      <text x={W - R} y={H - 6} textAnchor="end" style={txt}>{xTo}</text>
    </svg>
  );
}

function Bar({ value, max, color }) {
  return (
    <div style={{ background: 'var(--s2)', borderRadius: 8, height: 14, overflow: 'hidden' }}>
      <div style={{ width: Math.max(value > 0 ? 2 : 0, (value / max) * 100) + '%', height: '100%', background: color, borderRadius: 8 }} />
    </div>
  );
}

const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 100) : null);
function Delta({ a, b }) {
  const p = pct(a, b);
  if (p === null) return null;
  return <span className={'badge' + (p >= 0 ? ' go' : ' warn')}>{p > 0 ? '+' : ''}{p}%</span>;
}

export default function Analytics() {
  const [branches, setBranches] = useState([]);
  const [ids, setIds] = useState([]);
  const [preset, setPreset] = useState('7d');
  const [range, setRange] = useState(presetRange('7d'));
  const [cmp, setCmp] = useState('none');
  const [custB, setCustB] = useState({ from: shift(todayStr(), -13), to: shift(todayStr(), -7) });
  const [A, setA] = useState(null);
  const [Bd, setBd] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api('/api/ops/branches').then((d) => { setBranches(d.branches); setIds(d.branches.map((b) => b.id)); }).catch((e) => setError(e.message));
  }, []);

  const rangeB = useMemo(() => {
    if (cmp === 'none') return null;
    if (cmp === 'custom') return custB;
    const len = daysBetween(range.from, range.to);
    const to = shift(range.from, -1);
    return { from: shift(to, -(len - 1)), to };
  }, [cmp, custB.from, custB.to, range.from, range.to]);

  const key = ids.join(',') + '|' + range.from + range.to + '|' + (rangeB ? rangeB.from + rangeB.to : '');
  useEffect(() => {
    if (!ids.length || !range.from || !range.to) return undefined;
    let on = true;
    const get = (r) => api(`/api/manage/analytics/sales?from=${r.from}&to=${r.to}&branch_ids=${ids.join(',')}`);
    setLoading(true);
    Promise.all([get(range), rangeB ? get(rangeB) : Promise.resolve(null)])
      .then(([a, b]) => { if (on) { setA(a); setBd(b); setError(''); } })
      .catch((e) => { if (on) { setError(e.message); setA(null); setBd(null); } })
      .finally(() => { if (on) setLoading(false); });
    return () => { on = false; };
  }, [key]);

  function pick(p) {
    setPreset(p);
    const r = presetRange(p);
    if (r) setRange(r);
  }
  const toggleOutlet = (id) => setIds((cur) => (cur.includes(id) ? (cur.length > 1 ? cur.filter((x) => x !== id) : cur) : [...cur, id]));

  const sa = summarise(A);
  const sb = summarise(Bd);
  const daysA = dayList(range.from, range.to);
  const daysB = rangeB ? dayList(rangeB.from, rangeB.to) : [];
  const nameOf = (id) => outletName(branches.find((b) => b.id === id)?.name);
  const colorOf = (id) => COLORS[Math.max(0, ids.indexOf(id)) % COLORS.length];

  const lineSeries = !A ? [] : rangeB
    ? [{ label: 'This period', color: COLORS[0], values: perDay(A, daysA) }, { label: 'Compared with', color: '#8a8f98', dash: true, values: perDay(Bd, daysB) }]
    : ids.length > 1
      ? ids.map((id) => ({ label: nameOf(id), color: colorOf(id), values: perDay(A, daysA, id) }))
      : [{ label: nameOf(ids[0]) || 'Sales', color: COLORS[0], values: perDay(A, daysA) }];

  const outletRows = ids.map((id) => ({ id, name: nameOf(id), a: sa.byBranch[id]?.revenue || 0, b: sb.byBranch[id]?.revenue || 0 }));
  const outletMax = Math.max(1, ...outletRows.flatMap((r) => [r.a, r.b]));
  const itemMax = Math.max(1, ...(A?.items || []).map((i) => i.revenue_kobo));
  const empty = A && sa.orders === 0;

  return (
    <div>
      <div className="eyebrow">Analytics</div>
      <h1 className="h1">Sales <b>at a glance</b></h1>

      <label>Period</label>
      <div className="seg" style={{ flexWrap: 'wrap' }}>
        {PRESETS.map(([id, label]) => <button key={id} className={preset === id ? 'on' : ''} onClick={() => pick(id)}>{label}</button>)}
      </div>
      {preset === 'custom' && (
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input type="date" value={range.from} max={todayStr()} onChange={(e) => e.target.value && setRange({ ...range, from: e.target.value })} />
          <input type="date" value={range.to} max={todayStr()} onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} />
        </div>
      )}

      <label>Compare with</label>
      <select value={cmp} onChange={(e) => setCmp(e.target.value)}>
        <option value="none">No comparison</option>
        <option value="previous">The period just before</option>
        <option value="custom">Choose other dates</option>
      </select>
      {cmp === 'custom' && (
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input type="date" value={custB.from} max={todayStr()} onChange={(e) => e.target.value && setCustB({ ...custB, from: e.target.value })} />
          <input type="date" value={custB.to} max={todayStr()} onChange={(e) => e.target.value && setCustB({ ...custB, to: e.target.value })} />
        </div>
      )}
      {rangeB && <div className="mu" style={{ marginTop: 6 }}>Comparing {shortDay(range.from)} to {shortDay(range.to)} with {shortDay(rangeB.from)} to {shortDay(rangeB.to)}.</div>}

      {branches.length > 1 && (<>
        <label>Outlets</label>
        <div className="seg" style={{ flexWrap: 'wrap' }}>
          {branches.map((b) => <button key={b.id} className={ids.includes(b.id) ? 'on' : ''} onClick={() => toggleOutlet(b.id)}>{outletName(b.name)}</button>)}
        </div>
      </>)}

      {error && <div className="err">{error}</div>}
      {loading && !A && <div className="center">Loading…</div>}

      {A && (<>
        <div className="grid2" style={{ marginTop: 14 }}>
          <div className="card" style={{ margin: 0 }}>
            <div className="mu">Sales</div>
            <div className="big">{naira(sa.revenue)}</div>
            {Bd && <div style={{ marginTop: 4 }}><Delta a={sa.revenue} b={sb.revenue} /> <span className="mu">vs {naira(sb.revenue)}</span></div>}
          </div>
          <div className="card" style={{ margin: 0 }}>
            <div className="mu">Orders</div>
            <div className="big">{sa.orders}</div>
            {Bd && <div style={{ marginTop: 4 }}><Delta a={sa.orders} b={sb.orders} /> <span className="mu">vs {sb.orders}</span></div>}
          </div>
        </div>
        <div className="card">
          <div className="row"><span className="mu">Average order</span><b>{naira(sa.avg)}</b></div>
          {Bd && <div className="row"><span className="mu">Before</span><span><b>{naira(sb.avg)}</b> <Delta a={sa.avg} b={sb.avg} /></span></div>}
        </div>

        {empty && <div className="card mu">No sales in this period.</div>}

        {!empty && (<>
          <h2 className="group">{rangeB ? 'Sales each day, compared' : ids.length > 1 ? 'Sales each day by outlet' : 'Sales each day'}</h2>
          <div className="card">
            <Legend items={lineSeries} />
            <LineChart series={lineSeries} xFrom={shortDay(range.from)} xTo={shortDay(range.to)} />
            {rangeB && <div className="mu" style={{ fontSize: 12 }}>Days are lined up from the start of each period.</div>}
          </div>

          {(ids.length > 1 || Bd) && (<>
            <h2 className="group">Sales by outlet</h2>
            <div className="card">
              {Bd && <Legend items={[{ label: 'This period', color: COLORS[0] }, { label: 'Compared with', color: '#8a8f98' }]} />}
              {outletRows.map((r) => (
                <div key={r.id} style={{ margin: '10px 0' }}>
                  <div className="row"><b>{r.name}</b><span><b>{naira(r.a)}</b> {Bd && <Delta a={r.a} b={r.b} />}</span></div>
                  <Bar value={r.a} max={outletMax} color={Bd ? COLORS[0] : colorOf(r.id)} />
                  {Bd && (<><div style={{ height: 4 }} /><Bar value={r.b} max={outletMax} color="#8a8f98" /><div className="mu" style={{ fontSize: 12 }}>Before: {naira(r.b)}</div></>)}
                </div>
              ))}
            </div>
          </>)}

          <h2 className="group">Best sellers</h2>
          <div className="card">
            {A.items.length === 0 && <span className="mu">No items sold.</span>}
            {A.items.map((i) => {
              const before = Bd?.items.find((x) => x.name === i.name);
              return (
                <div key={i.name} style={{ margin: '10px 0' }}>
                  <div className="row"><b>{i.name}</b><span>{i.quantity} sold · <b>{naira(i.revenue_kobo)}</b></span></div>
                  <Bar value={i.revenue_kobo} max={itemMax} color={COLORS[0]} />
                  {Bd && <div className="mu" style={{ fontSize: 12 }}>{before ? 'Before: ' + before.quantity + ' sold' : 'Not sold in the other period'}{before && <> <Delta a={i.quantity} b={before.quantity} /></>}</div>}
                </div>
              );
            })}
            <div className="mu" style={{ fontSize: 12 }}>Top 15 dishes by sales. Cancelled and unpaid orders are left out.</div>
          </div>
        </>)}
      </>)}
    </div>
  );
}
