import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { api, naira } from './api.js';
import { slipToRawBtLink } from './slipEscpos.js';
import { LOGO_PNG } from './slipLogo.js';

// Paper roll width in millimetres (58 or 80). The printable area is a little narrower than the paper.
export const SLIP_MM = 58;
const BODY_MM = SLIP_MM <= 58 ? 48 : 72;
const FS = SLIP_MM <= 58 ? 11 : 12;

// Only the slip prints. Everything else on the page is hidden while printing.
const CSS = `
#slip-print{display:none}
@media print{
  @page{margin:0}
  html,body{background:#fff!important;margin:0!important;padding:0!important}
  body>*:not(#slip-print){display:none!important}
  #slip-print{display:block;width:${BODY_MM}mm;margin:0 auto;padding:3mm 0 8mm;color:#000;background:#fff;font:${FS}px/1.35 Arial,Helvetica,sans-serif}
  #slip-print .c{text-align:center}
  #slip-print .brand{font-size:${FS + 8}px;font-weight:800;letter-spacing:.5px}
  #slip-print .big{font-size:${FS + 8}px;font-weight:800;line-height:1.1}
  #slip-print .code{font-size:${FS + 8}px;font-weight:800;letter-spacing:4px}
  #slip-print .r{display:flex;justify-content:space-between;gap:6px}
  #slip-print .r span:first-child{min-width:0;overflow-wrap:anywhere}
  #slip-print .r span:last-child{white-space:nowrap}
  #slip-print hr{border:0;border-top:1px dashed #000;margin:5px 0}
  #slip-print .tot{font-size:${FS + 2}px;font-weight:800}
  #slip-print .sm{font-size:${FS - 1}px}
  #slip-print .it{font-size:${FS + 1}px;font-weight:800;text-transform:uppercase;line-height:1.2;overflow-wrap:anywhere}
  #slip-print .pr{text-align:right;font-size:${FS + 1}px;font-weight:800}
  #slip-print .flag{border:2px solid #000;text-align:center;font-weight:800;padding:2px 0;margin:4px 0;letter-spacing:1px}
}`;

const TYPE = { eat_in: 'Eat-in', pickup: 'Pick-up', delivery: 'Delivery' };
const fmt = (iso) => new Date(iso).toLocaleString('en-NG', { timeZone: 'Africa/Lagos', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });

// How this device prints: "browser" opens the normal print window (laptops); "rawbt" sends the slip straight
// to the RawBT app on an Android phone, with no print window. Android phones default to RawBT.
const MODE_KEY = 'jekaplay_printmode';
export function getPrintMode() {
  try {
    const m = localStorage.getItem(MODE_KEY);
    if (m === 'browser' || m === 'rawbt') return m;
  } catch { /* ignore */ }
  return /Android/i.test(navigator.userAgent) ? 'rawbt' : 'browser';
}
function setPrintMode(m) { try { localStorage.setItem(MODE_KEY, m); } catch { /* ignore */ } }

// Makes the printed page exactly as long as this slip, so no blank paper comes out after it.
// (Browsers ignore a page height of "auto", so the slip is measured and the real height is written in.)
function fitPage() {
  try {
    const el = document.getElementById('slip-print');
    if (!el) return;
    const before = el.getAttribute('style');
    el.style.cssText = `display:block;position:absolute;left:-9999px;top:0;visibility:hidden;width:${BODY_MM}mm;padding:3mm 0 8mm;font:${FS}px/1.35 Arial,Helvetica,sans-serif`;
    const mm = Math.ceil((el.offsetHeight * 25.4) / 96) + 2;
    if (before === null) el.removeAttribute('style');
    else el.setAttribute('style', before);
    let tag = document.getElementById('slip-page-size');
    if (!tag) {
      tag = document.createElement('style');
      tag.id = 'slip-page-size';
      document.head.appendChild(tag);
    }
    tag.textContent = `@media print{@page{size:${BODY_MM}mm ${mm}mm;margin:0}}`;
  } catch { /* if measuring fails, the slip still prints at the printer's own page length */ }
}

function emit(slip) {
  if (getPrintMode() === 'rawbt') {
    window.location.href = slipToRawBtLink(slip, { naira, fmt });
    return;
  }
  fitPage();
  window.print();
}

function SlipPaper({ s }) {
  const flag = s.test ? 'TEST SLIP' : s.print_no > 1 ? `REPRINT (copy ${s.print_no})` : null;
  return createPortal(
    <div id="slip-print">
      <style>{CSS}</style>
      <img src={LOGO_PNG} alt="Jekaplay" style={{ width: '100%', display: 'block' }} />
      <div className="c">{String(s.branch || '').replace('Jekaplay ', '')}</div>
      {flag && <div className="flag">{flag}</div>}
      <hr />
      <div className="c sm">ORDER NUMBER</div>
      <div className="c big">#{s.order_no}</div>
      {s.pickup_code && (<>
        <div className="c sm" style={{ marginTop: 5 }}>PICK-UP CODE</div>
        <div className="c code">{s.pickup_code}</div>
      </>)}
      <hr />
      <div className="sm">{fmt(s.placed_at)}</div>
      <div className="sm">{TYPE[s.order_type] || ''}{s.customer ? ' · ' + s.customer : ''}</div>
      <hr />
      {s.items.map((l, i) => (
        <div className="r it" key={i} style={{ marginBottom: 3 }}><span>{l.quantity}× {l.name}</span><span>{naira(l.line_total_kobo)}</span></div>
      ))}
      <hr />
      {s.delivery_fee_kobo > 0 && <div className="r"><span>Delivery</span><span>{naira(s.delivery_fee_kobo)}</span></div>}
      <div className="r tot"><span>TOTAL</span><span>{naira(s.total_kobo)}</span></div>
      {s.notes && (<><hr /><div className="it">Note: {s.notes}</div></>)}
      <hr />
      <div className="c sm">Hand this slip to the service counter to collect your meal.</div>
      <div className="c sm" style={{ marginTop: 3 }}>Thank you!</div>
      {s.print_no > 1 && <div className="c sm" style={{ marginTop: 3 }}>Printed {fmt(s.printed_at)}</div>}
    </div>,
    document.body
  );
}

// Prints an order's slip. Normally it fetches the slip from the server; for an order saved on this laptop with no
// network, the slip is handed in directly (given) and nothing is fetched. Lives outside any list so a screen refresh cannot interrupt a print.
export function SlipRunner({ orderId, slip: given, onDone, onToast }) {
  const [slip, setSlip] = useState(given || null);
  useEffect(() => {
    if (given) return undefined;
    let live = true;
    api(`/api/ops/orders/${orderId}/slip`)
      .then((d) => { if (live) setSlip(d.slip); })
      .catch((e) => { if (onToast) onToast(e.message); if (onDone) onDone(); });
    return () => { live = false; };
  }, [orderId]);
  useEffect(() => {
    if (!slip) return undefined;
    const t = setTimeout(() => {
      emit(slip);
      setTimeout(() => { if (onDone) onDone(); }, 1200);
    }, 200);
    return () => clearTimeout(t);
  }, [slip]);
  return slip ? <SlipPaper s={slip} /> : null;
}

// A button that prints (or reprints) one order's slip. With auto, it prints as soon as it appears.
export function SlipButton({ orderId, slip, label = 'Print slip', className = 'btn', style, auto = false, once = false, onToast }) {
  const [on, setOn] = useState(false);
  const [printed, setPrinted] = useState(false);
  useEffect(() => { if (auto) setOn(true); }, [orderId, slip]);
  return (
    <>
      <button className={className} style={style} disabled={on || printed} onClick={() => setOn(true)}>
        <Printer size={16} style={{ verticalAlign: -3 }} /> {on ? 'Printing…' : printed ? 'Slip printed' : label}
      </button>
      {on && <SlipRunner orderId={orderId} slip={slip} onToast={onToast} onDone={() => { setOn(false); if (once) setPrinted(true); }} />}
    </>
  );
}

const TEST = {
  test: true, order_no: 'TEST', pickup_code: '0000', placed_at: new Date().toISOString(), branch: 'Jekaplay', order_type: 'pickup',
  customer: 'Printer check', notes: null, delivery_fee_kobo: 0, total_kobo: 150000, print_no: 1, printed_at: new Date().toISOString(),
  items: [{ name: 'Jollof rice with beef', quantity: 1, line_total_kobo: 100000 }, { name: 'Water (EVA)', quantity: 1, line_total_kobo: 30000 }, { name: 'Pack', quantity: 1, line_total_kobo: 20000 }],
};

// Print-method choice and a sample slip, so a new laptop, phone or printer can be checked in a minute.
export function TestSlipButton() {
  const [s, setS] = useState(null);
  const [mode, setMode] = useState(getPrintMode());
  useEffect(() => {
    if (!s) return undefined;
    const t = setTimeout(() => {
      emit(s);
      setTimeout(() => setS(null), 1200);
    }, 200);
    return () => clearTimeout(t);
  }, [s]);
  const pick = (m) => { setPrintMode(m); setMode(m); };
  return (
    <>
      <div className="mu small" style={{ marginBottom: 6 }}>Print method on this device</div>
      <div className="seg" style={{ maxWidth: 360, margin: '0 auto 10px' }}>
        <button className={mode === 'browser' ? 'on' : ''} onClick={() => pick('browser')}>Laptop (print window)</button>
        <button className={mode === 'rawbt' ? 'on' : ''} onClick={() => pick('rawbt')}>Phone (RawBT app)</button>
      </div>
      <button className="link" disabled={!!s} onClick={() => setS({ ...TEST, placed_at: new Date().toISOString(), printed_at: new Date().toISOString() })}>
        <Printer size={14} style={{ verticalAlign: -2 }} /> Printer test slip
      </button>
      {s && <SlipPaper s={s} />}
    </>
  );
}
