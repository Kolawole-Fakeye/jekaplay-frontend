import { useEffect, useState } from 'react';
import { Plus, X, Trash2 } from 'lucide-react';
import { api } from './api.js';

const SECTION_LABEL = { food: 'Food', drink: 'Drinks', store: 'Ingredients and supplies' };
const txt = (v) => (v === null || v === undefined ? '' : String(Number(v)));
const toKobo = (naira) => (naira === '' ? null : Math.round(Number(naira) * 100));

export default function StockSetup({ branch, onToast }) {
  const [data, setData] = useState(null);
  const [settings, setSettings] = useState(null);
  const [rice, setRice] = useState({ per: '', over: '', under: '' });
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const [a, b] = await Promise.all([api('/api/stock-book/items'), api('/api/stock-book/settings?branch_id=' + branch.id)]);
      setData(a);
      setSettings(b.settings);
      setRice({ per: txt(b.settings.scoops_per_set), over: txt(b.settings.variance_over), under: txt(b.settings.variance_under) });
      setError('');
    } catch (e) { setError(e.message); }
  }
  useEffect(() => { load(); }, [branch.id]);

  async function saveRice() {
    setBusy(true);
    try {
      await api('/api/stock-book/settings', { method: 'PUT', body: { branch_id: branch.id, scoops_per_set: Number(rice.per), variance_over: Number(rice.over), variance_under: Number(rice.under) } });
      onToast('Rice yield saved');
      await load();
    } catch (e) { onToast(e.message); } finally { setBusy(false); }
  }

  function openEdit(it) {
    setFormError('');
    setForm({
      id: it.id, name: it.name, section: it.section,
      store_unit: it.store_unit || '', kitchen_unit: it.kitchen_unit || '',
      pack: txt(it.units_per_store_unit), price: it.unit_price_kobo === null ? '' : String(it.unit_price_kobo / 100),
      is_active: it.is_active,
      dishes: it.dishes.map((d) => ({ menu_item_id: d.menu_item_id, qty: txt(d.qty_per_sale) })),
    });
  }

  function openNew() {
    setFormError('');
    setForm({ id: null, name: '', section: 'store', store_unit: '', kitchen_unit: '', pack: '', price: '', is_active: true, dishes: [] });
  }

  const setDish = (idx, patch) => setForm((f) => ({ ...f, dishes: f.dishes.map((d, i) => (i === idx ? { ...d, ...patch } : d)) }));

  async function save() {
    setFormError('');
    if (form.name.trim().length < 2) return setFormError('Enter the item name');
    if (form.price !== '' && !(Number(form.price) >= 0)) return setFormError('Enter the price in naira, or leave it blank');
    if (form.pack !== '' && !(Number(form.pack) > 0)) return setFormError('Enter how many make one pack, or leave it blank');
    const dishes = form.dishes.filter((d) => d.menu_item_id);
    if (dishes.some((d) => !(Number(d.qty) > 0))) return setFormError('Each dish needs an amount above zero');
    if (new Set(dishes.map((d) => d.menu_item_id)).size !== dishes.length) return setFormError('A dish is listed twice');
    setBusy(true);
    try {
      let id = form.id;
      if (!id) {
        const made = await api('/api/stock-book/items', { method: 'POST', body: { name: form.name.trim(), section: form.section, store_unit: form.store_unit, kitchen_unit: form.kitchen_unit } });
        id = made.item.id;
      }
      const patch = {
        store_unit: form.store_unit,
        units_per_store_unit: form.pack === '' ? null : Number(form.pack),
        unit_price_kobo: toKobo(form.price),
        is_active: form.is_active,
      };
      if (form.section !== 'store') patch.kitchen_unit = form.kitchen_unit;
      await api('/api/stock-book/items/' + id, { method: 'PATCH', body: patch });
      await api('/api/stock-book/items/' + id + '/dishes', { method: 'PUT', body: { dishes: dishes.map((d) => ({ menu_item_id: d.menu_item_id, qty_per_sale: Number(d.qty) })) } });
      onToast(form.name.trim() + ' saved');
      setForm(null);
      await load();
    } catch (e) { setFormError(e.message); } finally { setBusy(false); }
  }

  const groups = {};
  (data?.items || []).forEach((i) => { (groups[i.section] ||= []).push(i); });
  const needs = (i) => {
    const missing = [];
    if (i.section !== 'store' && !i.dishes.length) missing.push('no dishes linked');
    if (i.section !== 'store' && i.unit_price_kobo === null) missing.push('no price');
    if (!i.store_unit && i.section === 'store') missing.push('no unit');
    return missing;
  };

  return (
    <div>
      <p className="sub">Set the units, prices and which dishes use each item. This is what makes system sales and naira shortages work.</p>
      {error && <div className="err">{error}</div>}
      {!data && !error && <div className="center">Loading…</div>}

      {settings && (
        <div className="card">
          <b>Rice yield</b>
          <div className="mu">One set of rice should give this many scoops. Anything outside the allowed range is flagged.</div>
          <label>Scoops from one set</label>
          <input type="number" inputMode="decimal" min="0" value={rice.per} onChange={(e) => setRice({ ...rice, per: e.target.value })} />
          <div className="grid2">
            <div><label>Allowed extra (+)</label><input type="number" inputMode="decimal" min="0" value={rice.over} onChange={(e) => setRice({ ...rice, over: e.target.value })} /></div>
            <div><label>Allowed short (−)</label><input type="number" inputMode="decimal" min="0" value={rice.under} onChange={(e) => setRice({ ...rice, under: e.target.value })} /></div>
          </div>
          <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={saveRice}>Save rice yield</button>
        </div>
      )}

      {data && (
        <div className="card">
          <b>Add a new stock item</b>
          <div className="mu">Use this when you start buying something that is not in the stock book yet, such as a new ingredient or drink. It has nothing to do with the rice yield above.</div>
          <button className="btn" style={{ marginTop: 10 }} onClick={openNew}><Plus size={16} style={{ verticalAlign: -3 }} /> Add a new stock item</button>
        </div>
      )}

      {['food', 'drink', 'store'].filter((s) => groups[s]).map((s) => (
        <div key={s}>
          <h2 className="group">{SECTION_LABEL[s]}</h2>
          {groups[s].map((i) => {
            const miss = needs(i);
            return (
              <div className={'card' + (i.is_active ? '' : ' late')} key={i.id}>
                <div className="row">
                  <b>{i.name}</b>
                  {!i.is_active ? <span className="badge warn">Switched off</span> : miss.length > 0 ? <span className="badge warn">Needs setup</span> : <span className="badge go">Ready</span>}
                </div>
                <div className="mu">
                  {[i.store_unit && 'Store: ' + i.store_unit, i.kitchen_unit && 'Kitchen: ' + i.kitchen_unit, i.unit_price_kobo !== null && '₦' + i.unit_price_kobo / 100 + ' each'].filter(Boolean).join(' · ') || 'No units yet'}
                </div>
                {i.dishes.length > 0 && <div className="mu" style={{ fontSize: 13 }}>Used by: {i.dishes.map((d) => d.name).join(', ')}</div>}
                {miss.length > 0 && i.is_active && <div className="mu" style={{ fontSize: 13 }}>{miss.join(', ')}</div>}
                <div className="seg" style={{ marginTop: 10 }}><button onClick={() => openEdit(i)}>Edit</button></div>
              </div>
            );
          })}
        </div>
      ))}

      {form && (
        <div className="scrim" onClick={() => !busy && setForm(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="row"><h2>{form.id ? form.name : 'Add a new stock item'}</h2><button className="icon" onClick={() => setForm(null)} aria-label="Close"><X size={18} /></button></div>

            {!form.id && (<>
              <label>Item name</label>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <label>Where does it belong?</label>
              <select value={form.section} onChange={(e) => setForm({ ...form, section: e.target.value })}>
                <option value="food">Food</option>
                <option value="drink">Drinks</option>
                <option value="store">Ingredients and supplies</option>
              </select>
            </>)}

            <label>Store unit (what you count in the store)</label>
            <input value={form.store_unit} onChange={(e) => setForm({ ...form, store_unit: e.target.value })} placeholder="e.g. Packs, kg, Pieces" />
            {form.section !== 'store' && (<>
              <label>Kitchen unit (what is sold or served)</label>
              <input value={form.kitchen_unit} onChange={(e) => setForm({ ...form, kitchen_unit: e.target.value })} placeholder="e.g. Bottles, Scoops, Pieces" />
              {form.store_unit.trim() && form.kitchen_unit.trim() && form.store_unit.trim().toLowerCase() !== form.kitchen_unit.trim().toLowerCase() && (<>
                <label>How many {form.kitchen_unit.trim().toLowerCase()} in one {form.store_unit.trim().toLowerCase().replace(/s$/, '')}?</label>
                <input type="number" inputMode="decimal" min="0" step="any" value={form.pack} onChange={(e) => setForm({ ...form, pack: e.target.value })} placeholder="e.g. 6" />
              </>)}
            </>)}

            <label>Price for each {form.kitchen_unit.trim().toLowerCase() || form.store_unit.trim().toLowerCase() || 'unit'} (₦)</label>
            <input type="number" inputMode="decimal" min="0" step="any" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="Used to show shortages in naira" />

            {form.section !== 'store' && (<>
              <h2 className="group">Dishes that use it</h2>
              <div className="mu">How much of this item one dish takes. Sales are worked out from this.</div>
              {form.dishes.map((d, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
                  <select value={d.menu_item_id} onChange={(e) => setDish(idx, { menu_item_id: e.target.value })}>
                    <option value="">Choose dish</option>
                    {data.menu.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                  <input type="number" inputMode="decimal" min="0" step="any" style={{ maxWidth: 90 }} placeholder="Amount" value={d.qty} onChange={(e) => setDish(idx, { qty: e.target.value })} />
                  <button className="icon" aria-label="Remove dish" onClick={() => setForm({ ...form, dishes: form.dishes.filter((_, i) => i !== idx) })}><Trash2 size={16} /></button>
                </div>
              ))}
              <div className="seg" style={{ marginTop: 10 }}>
                <button onClick={() => setForm({ ...form, dishes: [...form.dishes, { menu_item_id: '', qty: '' }] })}>Add a dish</button>
              </div>
            </>)}

            {form.id && (
              <label className="check" style={{ marginTop: 14 }}>
                <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                <span>Keep in the stock book</span>
              </label>
            )}

            {formError && <div className="err">{formError}</div>}
            <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      )}
    </div>
  );
}
