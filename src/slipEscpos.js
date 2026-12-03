// Builds a plain-text ESC/POS receipt for 58mm thermal printers (32 characters per line)
// and wraps it in the link that the RawBT Android app understands.

import { LOGO_RASTER_B64, LOGO_WIDTH_BYTES, LOGO_HEIGHT } from './slipLogo.js';

const COLS = 32;

// Text sizes for the slip. 0x00 = normal, 0x01 = double height, 0x11 = double width and height.
// Everything is normal size and bold, to match the printer's own test page. Change a number here to tune the slip.
const SIZE_ID = 0x01;     // order number and pick-up code
const SIZE_FOOD = 0x00;   // food lines and their prices
const SIZE_TOTAL = 0x00;  // total
const SIZE_NOTE = 0x00;   // kitchen note

// Thermal printers handle plain ASCII best, so swap anything else for a simple equivalent.
const ascii = (t) =>
  String(t ?? '')
    .replace(/₦/g, 'N')
    .replace(/×/g, 'x')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E]/g, '');

function wrap(text, width = COLS) {
  const out = [];
  let line = '';
  for (const word of ascii(text).split(/\s+/).filter(Boolean)) {
    if (word.length > width) {
      if (line) { out.push(line); line = ''; }
      for (let i = 0; i < word.length; i += width) out.push(word.slice(i, i + width));
    } else if ((line + ' ' + word).trim().length > width) {
      out.push(line);
      line = word;
    } else {
      line = (line + ' ' + word).trim();
    }
  }
  if (line) out.push(line);
  return out;
}

// Left text and right-hand amount on one line, wrapping long names onto extra lines first.
function lr(left, right, width = COLS) {
  const r = ascii(right);
  const room = width - r.length - 1;
  const parts = wrap(left, Math.max(room, 8));
  if (parts.length === 0) parts.push('');
  const last = parts.pop();
  const lines = parts.slice();
  lines.push(last + ' '.repeat(Math.max(1, width - last.length - r.length)) + r);
  return lines;
}

const TYPE = { eat_in: 'Eat-in', pickup: 'Pick-up', delivery: 'Delivery' };

export function slipToBytes(s, { naira, fmt }) {
  const b = [];
  const raw = (...n) => b.push(...n);
  const line = (t = '') => { for (const ch of ascii(t)) b.push(ch.charCodeAt(0)); b.push(10); };
  const align = (n) => raw(0x1b, 0x61, n);
  const bold = (on) => raw(0x1b, 0x45, on ? 1 : 0);
  const size = (n) => raw(0x1d, 0x21, n);
  const rule = () => line('-'.repeat(COLS));

  raw(0x1b, 0x40); // reset the printer
  align(1);
  // The approved logo, as a bit image (GS v 0).
  raw(0x1d, 0x76, 0x30, 0x00, LOGO_WIDTH_BYTES & 255, LOGO_WIDTH_BYTES >> 8, LOGO_HEIGHT & 255, LOGO_HEIGHT >> 8);
  for (const x of Buffer.from(LOGO_RASTER_B64, 'base64')) b.push(x);
  line(String(s.branch || '').replace('Jekaplay ', ''));
  if (s.test) { bold(1); line('*** TEST SLIP ***'); bold(0); }
  else if (s.print_no > 1) { bold(1); line(`** REPRINT (copy ${s.print_no}) **`); bold(0); }
  rule();
  line('ORDER NUMBER');
  bold(1); size(SIZE_ID); line('#' + s.order_no); size(0); bold(0);
  if (s.pickup_code) {
    line('PICK-UP CODE');
    bold(1); size(SIZE_ID); line(String(s.pickup_code)); size(0); bold(0);
  }
  rule();
  align(0);
  line(fmt(s.placed_at));
  wrap((TYPE[s.order_type] || '') + (s.customer ? ' - ' + s.customer : '')).forEach(line);
  rule();
  // The food and its price: bold capitals, price on the right of the same line.
  bold(1); size(SIZE_FOOD);
  for (const i of s.items) lr(`${i.quantity}x ${i.name}`.toUpperCase(), naira(i.line_total_kobo)).forEach(line);
  size(0); bold(0);
  rule();
  if (s.delivery_fee_kobo > 0) lr('Delivery', naira(s.delivery_fee_kobo)).forEach(line);
  bold(1); size(SIZE_TOTAL); lr('TOTAL', naira(s.total_kobo)).forEach(line); size(0); bold(0);
  if (s.notes) {
    rule();
    bold(1); size(SIZE_NOTE); wrap('NOTE: ' + s.notes.toUpperCase()).forEach(line); size(0); bold(0);
  }
  rule();
  align(1);
  wrap('Hand this slip to the service counter to collect your meal.').forEach(line);
  line('Thank you!');
  if (s.print_no > 1) line('Printed ' + fmt(s.printed_at));
  raw(0x1b, 0x64, 4); // feed a few lines so the slip can be torn off
  return b;
}

export function slipToRawBtLink(s, helpers) {
  const bytes = slipToBytes(s, helpers);
  let bin = '';
  for (const x of bytes) bin += String.fromCharCode(x);
  return `intent:base64,${btoa(bin)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`;
}
