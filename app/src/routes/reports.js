// Laporan (ringkasan per periode, breakdown kategori, tren bulanan) dan export Excel/CSV
const express = require('express');
const ExcelJS = require('exceljs');
const pool = require('../db');
const { requireRole } = require('../access');
const { bad, wrap, todayJkt, isDate } = require('../util');
const { getPeriodRange, PERIODS } = require('../period');
const { txFilter, TX_SELECT, ORDER } = require('./transactions');

const router = express.Router();
const r2 = n => Math.round(n * 100) / 100;

// Transfer yang ditandai counted_as_expense dihitung sebagai pengeluaran space PENGIRIM (024)
async function expenseTransfers(spaceId, start, end) {
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(amount),0) AS total FROM transfers
     WHERE from_space_id=$1 AND counted_as_expense AND deleted_at IS NULL AND transfer_date BETWEEN $2 AND $3`, [spaceId, start, end]);
  return rows[0].total;
}

router.get('/spaces/:sid/reports/summary', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const period = req.query.period === undefined ? 'month' : req.query.period;
  if (!PERIODS.includes(period)) throw bad('period harus salah satu dari: ' + PERIODS.join(', '));
  if (req.query.date !== undefined && !isDate(req.query.date)) throw bad('date tidak valid (YYYY-MM-DD)');
  const range = getPeriodRange(period, req.query.date || todayJkt());
  const [cats, transfers] = await Promise.all([
    pool.query(
      `SELECT t.type, t.category_id, c.name AS category_name, SUM(t.amount) AS amount, count(*) AS n
       FROM transactions t LEFT JOIN categories c ON c.id=t.category_id
       WHERE t.space_id=$1 AND t.deleted_at IS NULL AND t.type IN ('income','expense') AND t.transaction_date BETWEEN $2 AND $3
       GROUP BY t.type, t.category_id, c.name ORDER BY SUM(t.amount) DESC`, [req.params.sid, range.start, range.end]),
    expenseTransfers(req.params.sid, range.start, range.end)
  ]);
  const build = type => {
    const rows = cats.rows.filter(r => r.type === type).map(r => ({
      category_id: r.category_id, name: r.category_name || 'Tanpa kategori', amount: r.amount, count: r.n, is_transfer: false
    }));
    if (type === 'expense' && transfers > 0) rows.push({ category_id: null, name: 'Transfer', amount: transfers, count: null, is_transfer: true });
    rows.sort((a, b) => b.amount - a.amount);
    const total = r2(rows.reduce((s, r) => s + r.amount, 0));
    rows.forEach(r => { r.share_pct = total > 0 ? Math.round(r.amount / total * 100) : 0; });
    return { total, rows };
  };
  const income = build('income'), expense = build('expense');
  res.json({
    period, ...range,
    total_income: income.total, total_expense: expense.total, net: r2(income.total - expense.total),
    transfers_as_expense: transfers,
    income_by_category: income.rows, expense_by_category: expense.rows
  });
}));

router.get('/spaces/:sid/reports/trend', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const months = req.query.months === undefined ? 6 : Number(req.query.months);
  if (!Number.isInteger(months) || months < 1 || months > 36) throw bad('months harus bilangan bulat 1-36');
  if (req.query.date !== undefined && !isDate(req.query.date)) throw bad('date tidak valid (YYYY-MM-DD)');
  const endMonth = getPeriodRange('month', req.query.date || todayJkt());
  const { rows } = await pool.query(
    `WITH m AS (SELECT to_char(d,'YYYY-MM') AS month, d::date AS s, (d + interval '1 month - 1 day')::date AS e
                FROM generate_series(date_trunc('month', $2::date) - (($3::int - 1) || ' months')::interval, date_trunc('month', $2::date), interval '1 month') d)
     SELECT m.month,
       COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.space_id=$1 AND t.deleted_at IS NULL AND t.type='income' AND t.transaction_date BETWEEN m.s AND m.e),0) AS income,
       COALESCE((SELECT SUM(t.amount) FROM transactions t WHERE t.space_id=$1 AND t.deleted_at IS NULL AND t.type='expense' AND t.transaction_date BETWEEN m.s AND m.e),0)
       + COALESCE((SELECT SUM(x.amount) FROM transfers x WHERE x.from_space_id=$1 AND x.counted_as_expense AND x.deleted_at IS NULL AND x.transfer_date BETWEEN m.s AND m.e),0) AS expense
     FROM m ORDER BY m.month`, [req.params.sid, endMonth.start, months]);
  res.json({ months: rows.map(r => ({ month: r.month, income: r.income, expense: r.expense, net: r2(r.income - r.expense) })) });
}));

// ---------- export ----------
const csvCell = v => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // cegah formula injection saat dibuka di Excel
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const CURRENCY = '#,##0.00';

router.get('/spaces/:sid/export', wrap(async (req, res) => {
  await requireRole(req, req.params.sid);
  const format = req.query.format === undefined ? 'xlsx' : req.query.format;
  if (!['xlsx', 'csv'].includes(format)) throw bad('format harus xlsx atau csv');
  const scope = req.query.scope === 'filtered' ? 'filtered' : 'all';
  const f = txFilter(req.params.sid, scope === 'filtered' ? req.query : {});
  const { rows } = await pool.query(`${TX_SELECT} WHERE ${f.where} ${ORDER}`, f.vals);
  const stamp = todayJkt();

  if (format === 'csv') {
    const head = ['Date', 'Type', 'Account', 'Category', 'Pot', 'Amount', 'Note', 'Created by'];
    const lines = [head.join(',')].concat(rows.map(t =>
      [t.transaction_date, t.type, t.account_name, t.category_name, t.pot_name, t.amount.toFixed(2), t.note, t.created_by_name].map(csvCell).join(',')));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="finora-transactions-${stamp}.csv"`);
    return res.send('﻿' + lines.join('\r\n') + '\r\n');
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Finora'; wb.created = new Date();
  const sh = wb.addWorksheet('Transactions');
  sh.columns = [
    { header: 'Date', key: 'date', width: 14 }, { header: 'Type', key: 'type', width: 14 }, { header: 'Account', key: 'account', width: 20 },
    { header: 'Category', key: 'category', width: 20 }, { header: 'Pot', key: 'pot', width: 16 }, { header: 'Amount', key: 'amount', width: 16 },
    { header: 'Note', key: 'note', width: 30 }, { header: 'Created by', key: 'by', width: 18 }
  ];
  sh.getRow(1).font = { bold: true };
  for (const t of rows) sh.addRow({ date: t.transaction_date, type: t.type, account: t.account_name, category: t.category_name || '', pot: t.pot_name || '', amount: t.amount, note: t.note || '', by: t.created_by_name });
  sh.getColumn('amount').numFmt = CURRENCY;
  if (scope === 'all') {
    const [accs, pots] = await Promise.all([
      pool.query(`SELECT a.name, a.type, a.provider, a.is_active, a.include_in_total_balance, b.balance FROM accounts a JOIN account_balances b ON b.account_id=a.id
                  WHERE a.space_id=$1 AND a.deleted_at IS NULL ORDER BY a.created_at`, [req.params.sid]),
      pool.query('SELECT p.name, b.balance FROM pots p JOIN pot_balances b ON b.pot_id=p.id WHERE p.space_id=$1 ORDER BY p.created_at', [req.params.sid])
    ]);
    const as = wb.addWorksheet('Accounts');
    as.columns = [{ header: 'Name', key: 'name', width: 20 }, { header: 'Type', key: 'type', width: 14 }, { header: 'Provider', key: 'provider', width: 18 },
      { header: 'Balance', key: 'balance', width: 16 }, { header: 'Included in Total', key: 'inc', width: 16 }, { header: 'Active', key: 'active', width: 10 }];
    as.getRow(1).font = { bold: true };
    for (const a of accs.rows) as.addRow({ name: a.name, type: a.type, provider: a.provider || '', balance: a.balance, inc: a.include_in_total_balance ? 'Yes' : 'No', active: a.is_active ? 'Yes' : 'No' });
    as.getColumn('balance').numFmt = CURRENCY;
    const ps = wb.addWorksheet('Budgeting');
    ps.columns = [{ header: 'Name', key: 'name', width: 20 }, { header: 'Balance', key: 'balance', width: 16 }];
    ps.getRow(1).font = { bold: true };
    for (const p of pots.rows) ps.addRow(p);
    ps.getColumn('balance').numFmt = CURRENCY;
  }
  const buf = await wb.xlsx.writeBuffer();
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="finora-${scope === 'filtered' ? 'transactions' : 'export'}-${stamp}.xlsx"`);
  res.send(Buffer.from(buf));
}));

module.exports = { router };
