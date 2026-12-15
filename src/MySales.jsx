import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api, naira, lagosTime } from './api.js';

export default function MySales() {
  const [sales, setSales] = useState(null);
  const [all, setAll] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      const d = await api('/api/ops/my-sales');
      setSales(d.sales); setAll(!!d.all);
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => { load(); }, []);

  return (
    <div>
      <div className="eyebrow">Your account</div>
      {all ? <h1 className="h1">All <b>sales</b></h1> : <h1 className="h1">Your last <b>3 sales</b></h1>}
      <p className="sub">{all ? 'Every outlet, newest first (latest 200).' : 'Only sales taken on your own login appear here.'}</p>
      {error && <div className="err">{error}</div>}
      {!sales && !error && <div className="center">Loading…</div>}
      {sales && sales.length === 0 && <div className="card center">No sales yet. Take your first order.</div>}
      {sales && sales.map((s) => (
        <div className="card" key={s.id}>
          <div className="row">
            <b>Order #{s.order_no}</b>
            <span className="badge go">{s.status.replace(/_/g, ' ')}</span>
          </div>
          <div className="mu">{lagosTime(s.placed_at)} · {s.branch}{all && s.staff ? ' · ' + s.staff : ''} · {s.order_type.replace('_', ' ')}</div>
          <div style={{ margin: '8px 0' }}>{(s.items || []).map((i) => i.quantity + '× ' + i.name).join(', ')}</div>
          <div className="row total"><span>Total</span><span>{naira(s.total_kobo)}</span></div>
        </div>
      ))}
      <button className="btn ghost" onClick={load}><RefreshCw size={18} /> Refresh</button>
    </div>
  );
}
