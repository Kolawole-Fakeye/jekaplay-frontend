import { useEffect, useState } from 'react';
import { ShoppingBag, ReceiptText, LogOut, Sun, Moon, ClipboardList, Users, UserCog, Package, BarChart3, MoreHorizontal, Utensils, PackageCheck, BookOpen, TrendingUp, WifiOff, CloudUpload, X } from 'lucide-react';
import { api, getSession, onSession, logout, naira, lagosTime } from './api.js';
import { cacheGet, cacheSet, getQueue, onQueue, syncQueue } from './offline.js';
import { Auth, SetPin } from './Login.jsx';
import { LegalPage } from './Legal.jsx';
import CustomerApp from './CustomerApp.jsx';
import TakeOrder from './TakeOrder.jsx';
import MySales from './MySales.jsx';
import Board from './Board.jsx';
import StaffCustomers from './StaffCustomers.jsx';
import Team from './Team.jsx';
import Stock from './Stock.jsx';
import StockBook from './StockBook.jsx';
import Analytics from './Analytics.jsx';
import Reports from './Reports.jsx';
import Menu from './Menu.jsx';
import Collect from './Collect.jsx';

const BLINK_CSS = `@keyframes jkblink{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.25;transform:scale(1.18)}}
.jk-new{position:absolute;top:2px;right:calc(50% - 28px);min-width:18px;height:18px;padding:0 5px;border-radius:9px;background:#e5232d;color:#fff;font-size:11px;font-weight:700;line-height:18px;text-align:center;animation:jkblink 1s infinite;pointer-events:none}`;

const ROLE_LABEL = { owner: 'Overall admin', admin: 'Admin', supervisor: 'Supervisor', staff: 'Staff' };

function Main() {
  const [session, setSession] = useState(getSession());
  const [me, setMe] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('jekaplay_theme') || 'dark');
  const [branches, setBranches] = useState([]);
  const [branchId, setBranchId] = useState('');
  const [tab, setTab] = useState('board');
  const [toast, setToast] = useState('');
  const [newCount, setNewCount] = useState(0);
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  const [queue, setQueue] = useState(getQueue());
  const [showQueue, setShowQueue] = useState(false);

  useEffect(() => onSession(setSession), []);
  useEffect(() => onQueue(setQueue), []);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('jekaplay_theme', theme); } catch { /* ignore */ }
  }, [theme]);

  useEffect(() => {
    if (!session) { setMe(null); return; }
    // Open at once with the details this laptop saved for the same login, then refresh them if the network answers.
    const kept = cacheGet('me');
    if (kept && kept.id === session.user?.id) setMe((m) => m || kept);
    api('/api/auth/me', { timeoutMs: 8000 })
      .then((d) => { cacheSet('me', d.user); setMe(d.user); })
      .catch(() => {});
  }, [session?.refreshToken]);

  useEffect(() => {
    if (!me || me.role === 'customer' || me.must_change_pin) return;
    const apply = (list) => {
      setBranches(list);
      setBranchId((b) => (list.some((x) => x.id === b) ? b : list[0]?.id || ''));
    };
    const kept = cacheGet('branches_' + me.id);
    if (kept) apply(kept);
    api('/api/ops/branches', { timeoutMs: 8000 })
      .then((d) => { cacheSet('branches_' + me.id, d.branches); apply(d.branches); })
      .catch(() => {});
  }, [me?.id, me?.must_change_pin]);

  // Orders taken with no network go up as soon as the connection is back, and every 30 seconds until they have.
  useEffect(() => {
    if (!me || me.role === 'customer' || me.must_change_pin) return undefined;
    let alive = true;
    const go = async () => {
      if (!getQueue().some((i) => !i.rejected && i.userId === me.id)) return;
      const r = await syncQueue(api, me.id);
      if (alive && r.uploaded > 0) setToast(r.uploaded + ' offline order' + (r.uploaded > 1 ? 's' : '') + ' uploaded');
    };
    go();
    const t = setInterval(go, 30000);
    window.addEventListener('online', go);
    return () => { alive = false; clearInterval(t); window.removeEventListener('online', go); };
  }, [me?.id, me?.role, me?.must_change_pin]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  // Orders nobody has started yet: drives the red blinking alert on the Orders tab.
  useEffect(() => {
    if (!branchId || !me || me.role === 'customer' || me.must_change_pin) { setNewCount(0); return; }
    let on = true;
    const go = () => api('/api/ops/orders/new-count?branch_id=' + branchId).then((d) => { if (on) setNewCount(d.count); }).catch(() => {});
    go();
    const t = setInterval(go, 8000);
    return () => { on = false; clearInterval(t); };
  }, [branchId, me?.id, me?.must_change_pin]);

  if (!session) return <Auth theme={theme} />;
  if (!me) return <div className="center" style={{ paddingTop: '40vh' }}>Loading…</div>;
  if (me.must_change_pin) return <SetPin digits={me.role === 'customer' ? 4 : 6} onDone={() => setMe({ ...me, must_change_pin: false })} />;
  if (me.role === 'customer') return <CustomerApp me={me} theme={theme} setTheme={setTheme} />;

  const branch = branches.find((b) => b.id === branchId);
  const rejected = queue.filter((i) => i.rejected).length;
  const waiting = queue.length - rejected;
  // Logging in needs the internet, so warn before anyone logs out of a laptop that is offline or still holds orders.
  const doLogout = () => {
    if (!online && !window.confirm('This laptop is offline. If you log out you cannot log back in until the network returns. Log out?')) return;
    if (online && waiting > 0 && !window.confirm('Orders are still waiting to upload. They stay safe on this laptop and upload after you log in again with the network. Log out?')) return;
    logout();
  };
  const logo = theme === 'light' ? '/jekaplay-wordmark-black.png' : '/jekaplay-wordmark-green.png';
  const canHelp = ['owner', 'admin', 'supervisor'].includes(me.role);
  const isMgr = canHelp;
  const isAdmin = ['owner', 'admin'].includes(me.role);
  const isOwner = me.role === 'owner';
  const moreTabs = ['sales', 'customers', 'team', 'menu', 'stockbook', 'analytics'];
  const tabs = isMgr
    ? [['board', 'Orders', ClipboardList], ['order', 'New order', ShoppingBag], ['collect', 'Collect', PackageCheck], ['stock', 'Stock', Package], ['reports', 'Reports', BarChart3], ['more', 'More', MoreHorizontal]]
    : [['board', 'Orders', ClipboardList], ['order', 'New order', ShoppingBag], ['collect', 'Collect', PackageCheck], ['sales', 'My sales', ReceiptText]];

  return (
    <div className="app">
      <style>{BLINK_CSS}</style>
      {toast && <div className="toast">{toast}</div>}
      <header className="top">
        <img className="logo" src={logo} alt="Jekaplay" />
        <span className="grow" />
        {branches.length > 1 && (
          <select className="pill" value={branchId} onChange={(e) => setBranchId(e.target.value)} aria-label="Outlet">
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name.replace('Jekaplay ', '')}</option>)}
          </select>
        )}
        <button className="icon" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label="Switch light or dark">
          {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
        </button>
        <button className="icon" onClick={doLogout} aria-label="Log out"><LogOut size={18} /></button>
      </header>
      <div className="mu" style={{ marginBottom: 4 }}>{me.full_name} · {ROLE_LABEL[me.role] || me.role}</div>

      {(!online || queue.length > 0) && (
        <button className="card" onClick={() => setShowQueue(true)} style={{ width: '100%', textAlign: 'left', margin: '0 0 10px' }}>
          {online ? <CloudUpload size={16} style={{ verticalAlign: -3 }} /> : <WifiOff size={16} style={{ verticalAlign: -3 }} />}{' '}
          <b>{online ? 'Uploading' : 'Offline'}</b>
          <span className="mu">
            {!online && waiting === 0 ? ' · orders will be saved on this laptop' : ''}
            {waiting > 0 ? ' · ' + waiting + ' order' + (waiting > 1 ? 's' : '') + (online ? ' waiting to upload' : ' saved on this laptop') : ''}
            {rejected > 0 ? ' · ' + rejected + ' need' + (rejected > 1 ? '' : 's') + ' attention' : ''}
          </span>
        </button>
      )}

      {showQueue && (
        <div className="scrim" onClick={() => setShowQueue(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="row"><h2>Orders on this laptop</h2><button className="icon" onClick={() => setShowQueue(false)} aria-label="Close"><X size={18} /></button></div>
            {queue.length === 0 ? <div className="mu">Everything has uploaded.</div> : queue.map((i) => (
              <div className="card" key={i.ref}>
                <div className="row"><b>#{i.localNo}</b><span>{naira(i.slip?.total_kobo)}</span></div>
                <div className="mu">{lagosTime(i.savedAt)}{i.userId !== me.id ? ' · taken under another login' : ''}</div>
                {i.rejected ? (
                  <>
                    <div className="err">{i.rejected}</div>
                    <div className="mu">Kept on this laptop. Show this to the supervisor.</div>
                  </>
                ) : <div className="mu">Waiting to upload</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'team' ? (
        <Team me={me} />
      ) : tab === 'menu' && isOwner ? (
        <Menu onToast={setToast} />
      ) : tab === 'analytics' && isAdmin ? (
        <Analytics />
      ) : tab === 'more' ? (
        <div>
          <div className="eyebrow">More</div>
          <h1 className="h1">Your <b>tools</b></h1>
          {[['sales', 'My sales', 'Your last three sales', ReceiptText, true], ['customers', 'Customers', 'Find a customer or reset a PIN', Users, true], ['team', 'Team', 'Add staff, place them at outlets', UserCog, isAdmin], ['analytics', 'Sales analytics', 'Charts and comparing days and outlets', TrendingUp, isAdmin], ['stockbook', 'Stock book', 'Daily store and kitchen count', BookOpen, isMgr], ['menu', 'Menu', 'Prices, dishes on or off, recipe amounts', Utensils, isOwner]]
            .filter((x) => x[4])
            .map(([id, title, sub, Icon]) => (
              <button key={id} className="outlet" onClick={() => setTab(id)}><Icon size={22} /><span><b>{title}</b><div className="mu">{sub}</div></span></button>
            ))}
        </div>
      ) : !branch ? (
        <div className="card center">You are not placed at an outlet yet. Ask the overall admin to place you.</div>
      ) : tab === 'board' ? (
        <Board branch={branch} role={me.role} onToast={setToast} />
      ) : tab === 'order' ? (
        <TakeOrder branch={branch} onToast={setToast} />
      ) : tab === 'collect' ? (
        <Collect branch={branch} role={me.role} onToast={setToast} />
      ) : tab === 'stock' ? (
        <Stock branch={branch} role={me.role} onToast={setToast} />
      ) : tab === 'stockbook' && isMgr ? (
        <StockBook branch={branch} role={me.role} onToast={setToast} />
      ) : tab === 'reports' ? (
        <Reports branch={branch} onGo={setTab} />
      ) : tab === 'sales' ? (
        <MySales />
      ) : (
        <StaffCustomers />
      )}

      <nav className="nav staffnav">
        <div>
          {tabs.map(([id, label, Icon]) => (
            <button key={id} style={id === 'board' ? { position: 'relative' } : undefined} className={tab === id || (id === 'more' && moreTabs.includes(tab)) ? 'on' : ''} onClick={() => setTab(id)}>{id === 'board' && newCount > 0 && <span className="jk-new" aria-label={newCount + ' new orders'}>{newCount}</span>}<Icon size={24} />{label}</button>
          ))}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const on = () => setHash(window.location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const page = { '#/terms': 'terms', '#/privacy': 'privacy', '#/contact': 'contact' }[hash] || null;
  return (
    <>
      <Main />
      {page && <LegalPage page={page} theme={document.documentElement.dataset.theme || 'dark'} />}
    </>
  );
}
