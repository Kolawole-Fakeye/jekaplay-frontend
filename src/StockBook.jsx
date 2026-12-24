import { useEffect, useState } from 'react';
import { Warehouse, ChefHat, ChevronDown, ChevronUp } from 'lucide-react';
import { api, naira } from './api.js';
import StockSetup from './StockSetup.jsx';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Lagos' });
const show = (v) => (v === null || v === undefined ? '—' : String(Number(v)));
const SECS = { store: [['food', 'Food'], ['drink', 'Drinks'], ['store', 'Ingredients']], kitchen: [['food', 'Food'], ['drink', 'Drinks']] };
const VIEW_INFO = {
  store: ['Store', 'Stock kept in the store room: bought, released to the kitchen, and counted.'],
  kitchen: ['Kitchen', 'What the kitchen works with today: opening, added, sold, and counted.'],
};

// How each figure behaves. admin = Admin or Owner records it; once = entered once, then only the Owner can change it;
// sys = worked out by the system; ro = shown only.
function fieldsFor(it, view) {
  if (view === 'store') {
    return [
      ['store_opening', 'Opening', 'ro'],
      ['store_added', 'Bought from market', 'admin'],
      ['store_released', 'Released to kitchen', 'admin'],
      ['store_closing', 'System closing', 'sys'],
      ['store_manual', 'Counted', 'once'],
    ];
  }
  return [
    ['kitchen_opening', 'Opening', 'ro'],
    ['kitchen_adjusted', 'Adjusted opening', 'once', 'Only if what is really there differs. A note is needed.'],
    ['kitchen_added', it.is_rice_dish ? 'Scoops from cooking' : 'Added', 'once'],
    ...(it.is_rice_dish ? [['sets_cooked', 'Sets cooked', 'once']] : []),
    ['system_sales', 'System sales', 'ro'],
    ['kitchen_closing', 'System closing', 'sys'],
    ['kitchen_manual', 'Counted', 'once'],
  ];
}

function diffText(flag, diff, kobo, unit) {
  if (!flag) return null;
  const n = Math.abs(diff);
  const money = kobo ? ' (' + naira(Math.abs(kobo)) + ')' : '';
  return (flag === 'shortage' ? 'Short by ' : 'Extra ') + n + (unit ? ' ' + unit.toLowerCase() : '') + money;
}

function flagsOf(it) {
  const out = [];
  const s = diffText(it.store_flag, it.store_diff, it.store_diff_kobo, it.store_unit);
  if (s) out.push('Store: ' + s);
  const k = diffText(it.kitchen_flag, it.kitchen_diff, it.kitchen_diff_kobo, it.kitchen_unit);
  if (k) out.push('Kitchen: ' + k);
  const y = it.yield_check;
  if (y && y.status !== 'ok') out.push('Yield: ' + (y.status === 'shortage' ? 'short by ' : 'extra ') + y.amount + ' scoops (expected ' + y.expected_min + ' to ' + y.expected_max + ')');
  return out;
}

export default function StockBook({ branch, role, onToast }) {
  const isOwner = role === 'owner';
  const isAdmin = role === 'owner' || role === 'admin';
  const [date, setDate] = useState(today());
  const [view, setView] = useState('store');
  const [sec, setSec] = useState({ store: 'food', kitchen: 'food' });
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState('');
  const [mode, setMode] = useState('book');

  async function load() {
    try {
      const d = await api(`/api/stock-book/day?branch_id=${branch.id}&date=${date}`);
      setData(d);
      setError('');
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { setData(null); setDrafts({}); load(); }, [branch.id, date]);

  const canEdit = (kind, value) => {
    if (!data) return false;
    if (isOwner) return kind === 'admin' || kind === 'once';
    if (data.closed) return false;
    if (kind === 'admin') return isAdmin;
    if (kind === 'once') return value === null || value === undefined || Number(value) === 0;
    return false;
  };

  const setDraft = (id, field, v) => setDrafts((d) => ({ ...d, [id]: { ...(d[id] || {}), [field]: v } }));

  async function save(it) {
    const dr = drafts[it.stock_item_id] || {};
    const body = { branch_id: branch.id, date, stock_item_id: it.stock_item_id };
    for (const [f, , kind] of [...fieldsFor(it, 'store'), ...fieldsFor(it, 'kitchen')]) {
      if (kind !== 'admin' && kind !== 'once') continue;
      if (dr[f] === undefined || dr[f] === '') continue;
      if (!canEdit(kind, it[f])) continue;
      const v = Number(dr[f]);
      if (!Number.isFinite(v) || v < 0) return onToast('Enter a number of zero or more');
      if (v !== Number(it[f] ?? NaN)) body[f] = v;
    }
    if (dr.notes !== undefined && dr.notes !== (it.notes || '')) body.notes = dr.notes;
    if (Object.keys(body).length === 3) return onToast('Nothing new to save');
    setBusy(it.stock_item_id);
    try {
      await api('/api/stock-book/day/entry', { method: 'PUT', body });
      onToast(it.name + ' saved');
      setDrafts((d) => { const n = { ...d }; delete n[it.stock_item_id]; return n; });
      await load();
    } catch (e) { onToast(e.message); } finally { setBusy(''); }
  }

  const flagged = (data?.items || []).filter((i) => flagsOf(i).length > 0);
  const bag = data?.rice_bag_check;

  const renderCard = (it, v) => {
          const dr = drafts[it.stock_item_id] || {};
          const unit = v === 'store' ? it.store_unit : it.kitchen_unit;
          const flag = v === 'store'
            ? diffText(it.store_flag, it.store_diff, it.store_diff_kobo, it.store_unit)
            : diffText(it.kitchen_flag, it.kitchen_diff, it.kitchen_diff_kobo, it.kitchen_unit);
          const dirty = Object.keys(dr).length > 0;
          const y = v === 'kitchen' ? it.yield_check : null;
          return (
            <div className="card" key={it.stock_item_id}>
              <div className="row">
                <b>{it.name}</b>
                <span className="mu">{unit || 'unit not set'}</span>
              </div>
              {fieldsFor(it, v).map(([f, label, kind, hint]) => {
                const value = it[f];
                const editable = (kind === 'admin' || kind === 'once') && canEdit(kind, value);
                return (
                  <div className="row" key={f}>
                    <span>{label}{hint && editable && <div className="mu" style={{ fontSize: 12 }}>{hint}</div>}</span>
                    {editable ? (
                      <input
                        style={{ maxWidth: 110, textAlign: 'right' }}
                        type="number" inputMode="decimal" min="0" step="any"
                        value={dr[f] !== undefined ? dr[f] : (value === null || Number(value) === 0 ? '' : String(Number(value)))}
                        placeholder={show(value)}
                        onChange={(e) => setDraft(it.stock_item_id, f, e.target.value)}
                      />
                    ) : kind === 'sys' && value === null ? (
                      <span className="mu">Hidden until counted</span>
                    ) : (
                      <b>{show(value)}</b>
                    )}
                  </div>
                );
              })}
              {flag && <div className="row"><span className="badge warn">{flag}</span></div>}
              {y && y.status !== 'ok' && <div className="row"><span className="badge warn">Yield {y.status === 'shortage' ? 'short by ' : 'extra '}{y.amount} scoops (expected {y.expected_min} to {y.expected_max})</span></div>}
              {y && y.status === 'ok' && <div className="mu">Yield is within the allowed range.</div>}
              <label>Notes</label>
              <textarea rows={2} value={dr.notes !== undefined ? dr.notes : (it.notes || '')} onChange={(e) => setDraft(it.stock_item_id, 'notes', e.target.value)} placeholder="Explain any difference" />
              {dirty && <button className="btn" style={{ marginTop: 10 }} disabled={busy === it.stock_item_id} onClick={() => save(it)}>{busy === it.stock_item_id ? 'Saving…' : 'Save ' + it.name}</button>}
            </div>
          );
  };

  const renderPanel = (v) => {
    const list = (data?.items || []).filter((i) => (v === 'store' ? i.has_store : i.has_kitchen));
    const done = list.filter((i) => (v === 'store' ? i.store_manual : i.kitchen_manual) !== null).length;
    const isOpen = view === v;
    const secs = SECS[v];
    const q = search.trim().toLowerCase();
    const shown = q ? list.filter((i) => i.name.toLowerCase().includes(q)) : list.filter((i) => i.section === sec[v]);
    const Icon = v === 'store' ? Warehouse : ChefHat;
    return (
      <div className="card" key={v} style={{ marginTop: 12 }}>
        <div role="button" tabIndex={0} onClick={() => setView(isOpen ? null : v)} onKeyDown={(e) => e.key === 'Enter' && setView(isOpen ? null : v)}
          style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer' }}>
          <Icon size={20} />
          <h2 style={{ margin: 0, flex: 1 }}>{VIEW_INFO[v][0]}</h2>
          <span className="badge">{done} of {list.length} counted</span>
          {isOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </div>
        {isOpen && (<>
          <div className="mu" style={{ marginTop: 6 }}>{VIEW_INFO[v][1]}</div>
          <div className="seg" style={{ flexWrap: 'wrap', marginTop: 10 }}>
            {secs.map(([id, label]) => (
              <button key={id} className={!q && sec[v] === id ? 'on' : ''} onClick={() => { setSearch(''); setSec((x) => ({ ...x, [v]: id })); }}>
                {label} ({list.filter((i) => i.section === id).length})
              </button>
            ))}
          </div>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={'Search the ' + VIEW_INFO[v][0].toLowerCase() + ' items'} style={{ marginTop: 10 }} />
          {shown.length === 0 && <div className="mu" style={{ marginTop: 10 }}>{q ? 'No item matches "' + search.trim() + '".' : 'Nothing here yet.'}</div>}
          {shown.map((it) => renderCard(it, v))}
        </>)}
      </div>
    );
  };

  const modeSwitch = isOwner && (
    <div className="seg" style={{ margin: '8px 0 12px' }}>
      <button className={mode === 'book' ? 'on' : ''} onClick={() => setMode('book')}>Daily book</button>
      <button className={mode === 'setup' ? 'on' : ''} onClick={() => setMode('setup')}>Setup</button>
    </div>
  );
  if (isOwner && mode === 'setup') {
    return (
      <div>
        <div className="eyebrow">Stock book</div>
        <h1 className="h1">Stock <b>setup</b></h1>
        {modeSwitch}
        <StockSetup branch={branch} onToast={onToast} />
      </div>
    );
  }

  return (
    <div>
      <div className="eyebrow">Stock book</div>
      <h1 className="h1">Store and <b>kitchen</b></h1>
      {modeSwitch}
      <label>Day</label>
      <input type="date" value={date} max={today()} onChange={(e) => e.target.value && setDate(e.target.value)} />
      {data?.closed && <div className="card"><span className="badge warn">Day closed</span> <span className="mu">Only the Overall admin can change this day.</span></div>}
      {error && <div className="err">{error}</div>}
      {!data && !error && <div className="center">Loading…</div>}

      {data && (<>
        {role === 'supervisor' ? (
          <div className="card mu">Count what is really there and enter it. The system closing shows once you have counted.</div>
        ) : (flagged.length > 0 || (bag && bag.status !== 'ok')) && (
          <div className="card">
            <b>Needs attention</b>
            {bag && bag.status !== 'ok' && (
              <div className="row"><span>Rice: {bag.bags} bag{bag.bags === 1 ? '' : 's'} released, {bag.sets} set{bag.sets === 1 ? '' : 's'} cooked (expected {bag.expected_min_sets} to {bag.expected_max_sets})</span><span className="badge warn">{bag.status === 'shortage' ? 'Short ' : 'Extra '}{bag.amount} sets</span></div>
            )}
            {flagged.map((i) => (
              <div key={i.stock_item_id} style={{ marginTop: 6 }}>
                <b>{i.name}</b>
                {flagsOf(i).map((t) => <div className="mu" key={t}>{t}</div>)}
              </div>
            ))}
          </div>
        )}

        {['store', 'kitchen'].map(renderPanel)}
      </>)}
    </div>
  );
}
