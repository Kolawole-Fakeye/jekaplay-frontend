import express from 'express';
import path from 'path';
import fs from 'fs';
import initSqlJs from 'sql.js';
import pkg from 'pdf-to-printer';

const { print } = pkg;

const app = express();
app.use(express.json());
app.use(express.static(path.resolve('dist')));

const DB_PATH = path.resolve('orders.sqlite');
const SQL = await initSqlJs();
const db = fs.existsSync(DB_PATH)
  ? new SQL.Database(fs.readFileSync(DB_PATH))
  : new SQL.Database();

db.run(`
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_code TEXT NOT NULL,
    items_json TEXT NOT NULL,
    total REAL NOT NULL,
    synced INTEGER DEFAULT 0,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
`);

function persistDB() {
  fs.writeFileSync(DB_PATH, Buffer.from(db.export()));
}

app.post('/api/auth/login', (req, res) => {
  const { phone, pin } = req.body || {};
  console.log('Login attempt:', { phone, pin: pin ? '****' : '' });

  if (!phone || !pin) {
    return res.status(400).json({ error: 'Phone and PIN are required.' });
  }

  return res.json({
    accessToken: 'offline-local-token',
    refreshToken: 'offline-local-refresh',
    user: {
      id: 1,
      name: 'Counter Staff',
      phone: String(phone),
      role: 'staff',
    },
  });
});

app.post('/api/orders', async (req, res) => {
  try {
    const { orderCode, items, total } = req.body;
    const finalCode = orderCode || `OFF-${Math.floor(1000 + Math.random() * 9000)}`;

    db.run(
      `INSERT INTO orders (order_code, items_json, total, synced) VALUES (?, ?, ?, 0)`,
      [finalCode, JSON.stringify(items || []), total || 0]
    );
    persistDB();

    if (req.body.pdfPath && fs.existsSync(req.body.pdfPath)) {
      await print(req.body.pdfPath, { printer: 'Xprinter XP-58' });
    }

    return res.json({ success: true, mode: 'OFFLINE', orderCode: finalCode });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.listen(3000, '0.0.0.0', () => {
  console.log('JEKAPLAY OFFLINE SERVER RUNNING at http://localhost:3000');
});
