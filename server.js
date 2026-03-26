const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = 3000;
const DB_PATH = path.join(__dirname, 'db.json');

app.use(express.json());
app.use(express.static(__dirname));

// ─── DB helpers ───
function readDB() {
  if (!fs.existsSync(DB_PATH)) {
    const initial = {
      employees: [],
      log: [],
      settings: {
        adminLogin: 'admin',
        adminPass: 'admin123',
        version: '1.0',
        qrToken: crypto.randomUUID()
      }
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  const db = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
  if (!db.settings.qrToken) {
    db.settings.qrToken = crypto.randomUUID();
    writeDB(db);
  }
  return db;
}

function writeDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// ─── AUTH ───
app.post('/api/login', (req, res) => {
  const { login, password } = req.body;
  const db = readDB();

  if (login === db.settings.adminLogin && password === db.settings.adminPass) {
    return res.json({ ok: true, role: 'admin', name: 'Администратор' });
  }

  const emp = db.employees.find(e => e.iin === login && e.active !== false);
  if (!emp) return res.json({ ok: false, message: 'Пользователь не найден' });

  const expected = emp.iin.slice(-6) + 'abc';
  if (password !== expected) return res.json({ ok: false, message: 'Неверный пароль' });

  res.json({ ok: true, role: 'user', name: emp.name, iin: emp.iin });
});

// ─── EMPLOYEES ───
app.get('/api/employees', (req, res) => {
  const db = readDB();
  res.json(db.employees);
});

app.post('/api/employees', (req, res) => {
  const { iin, name, role } = req.body;
  if (!iin || !name) return res.status(400).json({ ok: false, message: 'ИИН и ФИО обязательны' });
  if (!/^\d{12}$/.test(iin)) return res.status(400).json({ ok: false, message: 'ИИН должен содержать 12 цифр' });

  const db = readDB();
  if (db.employees.find(e => e.iin === iin)) {
    return res.status(400).json({ ok: false, message: 'Сотрудник с таким ИИН уже существует' });
  }

  db.employees.push({ iin, name, role: role || 'Сотрудник', active: true });
  writeDB(db);
  res.json({ ok: true });
});

app.delete('/api/employees/:iin', (req, res) => {
  const db = readDB();
  const idx = db.employees.findIndex(e => e.iin === req.params.iin);
  if (idx === -1) return res.status(404).json({ ok: false, message: 'Не найден' });
  db.employees.splice(idx, 1);
  writeDB(db);
  res.json({ ok: true });
});

// ─── LOG ───
app.get('/api/log', (req, res) => {
  const db = readDB();
  let entries = db.log;
  if (req.query.from) {
    const [fy, fm, fd] = req.query.from.split('-');
    const from = new Date(+fy, +fm - 1, +fd);
    entries = entries.filter(e => {
      const [d, m, y] = e.date.split('.');
      return new Date(+y, +m - 1, +d) >= from;
    });
  }
  if (req.query.to) {
    const [ty, tm, td] = req.query.to.split('-');
    const to = new Date(+ty, +tm - 1, +td);
    entries = entries.filter(e => {
      const [d, m, y] = e.date.split('.');
      return new Date(+y, +m - 1, +d) <= to;
    });
  }
  if (req.query.iin) {
    entries = entries.filter(e => e.iin === req.query.iin);
  }
  res.json(entries);
});

// ─── SCAN — сотрудник сканирует QR-токен ───
app.post('/api/scan', (req, res) => {
  const { token, iin } = req.body;
  const db = readDB();

  if (token !== db.settings.qrToken) {
    return res.status(403).json({ ok: false, message: 'QR-код недействителен. Попросите администратора обновить QR.' });
  }

  const emp = db.employees.find(e => e.iin === iin && e.active !== false);
  if (!emp) return res.status(404).json({ ok: false, message: 'Сотрудник не найден' });

  const now = new Date();
  const date = formatDate(now);
  const time = formatTime(now);

  const already = db.log.find(e => e.iin === iin && e.date === date);
  if (already) {
    return res.status(409).json({ ok: false, alreadyTime: already.time, message: `Вы уже отмечены сегодня в ${already.time}` });
  }

  const entry = { iin: emp.iin, name: emp.name, date, time };
  db.log.push(entry);
  writeDB(db);
  res.json({ ok: true, entry });
});

// ─── QR TOKEN ───
app.get('/api/qr-token', (req, res) => {
  const db = readDB();
  res.json({ token: db.settings.qrToken });
});

app.post('/api/qr-token/regenerate', (req, res) => {
  const db = readDB();
  db.settings.qrToken = crypto.randomUUID();
  writeDB(db);
  res.json({ ok: true, token: db.settings.qrToken });
});

// ─── SETTINGS ───
app.put('/api/settings', (req, res) => {
  const { adminPass } = req.body;
  const db = readDB();
  if (adminPass) db.settings.adminPass = adminPass;
  writeDB(db);
  res.json({ ok: true });
});

// ─── UTILS ───
function formatDate(d) {
  return [d.getDate(), d.getMonth() + 1, d.getFullYear()]
    .map((n, i) => i < 2 ? String(n).padStart(2, '0') : n).join('.');
}
function formatTime(d) {
  return [d.getHours(), d.getMinutes()].map(n => String(n).padStart(2, '0')).join(':');
}

app.listen(PORT, () => {
  console.log('\n✅ Сервер запущен: http://localhost:' + PORT);
  console.log('📁 База данных: ' + DB_PATH);
  console.log('🔑 Логин админа: admin / admin123\n');
});