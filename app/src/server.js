require('./db');
const express = require('express');
const path = require('path');
const { auth, publicRouter, router: authedRouter } = require('./auth');
const { ApiError, bad } = require('./util');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store'); next(); });

// publik: login, register, me, health
app.use('/api', publicRouter);
// semua yang lain wajib login; tiap route mengecek keanggotaan & role space sendiri (src/access.js)
app.use('/api', auth, authedRouter);
app.use('/api', require('./routes/spaces').router);
app.use('/api', require('./routes/accounts').router);
app.use('/api', require('./routes/transactions').router);
app.use('/api', require('./routes/transfers').router);
app.use('/api', require('./routes/pots').router);
app.use('/api', require('./routes/reports').router);
app.use('/api', (req, res, next) => next(bad('Endpoint tidak ditemukan', 404)));

const PUBLIC = path.join(__dirname, '..', 'public');
app.use(['/reset', '/reset.html', '/reset.js'], (req, res, next) => { res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }); next(); });
app.get('/reset', (req, res) => res.sendFile(path.join(PUBLIC, 'reset.html')));
app.use(express.static(PUBLIC));
// halaman undangan /invite/<kode> dilayani SPA yang sama (kode dibaca klien dari path)
app.get('/invite/:code', (req, res) => res.sendFile(path.join(PUBLIC, 'index.html')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON tidak valid' });
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Body terlalu besar' });
  switch (err.code) { // error PostgreSQL
    case '23505': return res.status(409).json({ error: 'Data sudah ada' });
    case '23503': return res.status(409).json({ error: 'Data masih dirujuk data lain / rujukan tidak ada' });
    case '23514': case '22P02': case '22007': case '22003': case '22008': return res.status(400).json({ error: 'Nilai tidak valid' });
    case 'P0001': return res.status(409).json({ error: err.message });
  }
  console.error(new Date().toISOString(), req.method, req.originalUrl, err);
  res.status(500).json({ error: 'Terjadi kesalahan server' });
});

module.exports = app;

if (require.main === module) {
  const port = Number(process.env.PORT) || 8091;
  app.listen(port, '0.0.0.0', () => console.log(`Finora API listening on :${port}`));
}
