const crypto = require('crypto');
const SECRET = process.env.SESSION_SECRET || 'dev';
// normalisasi: huruf besar, buang spasi/strip -> hash HMAC (teks asli tidak disimpan)
const hashCode = c => crypto.createHmac('sha256', SECRET + ':finora-signup').update(String(c).toUpperCase().replace(/[\s-]/g, '')).digest('hex');
module.exports = { hashCode };
