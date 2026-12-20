'use strict';

/**
 * Store for saved reports backed by PostgreSQL (saved_reports table).
 * Each record keeps the KPI snapshot (summary + analytics + filters) in the
 * database and the generated Excel file under storage/files/<id>.xlsm.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getPool } = require('./db');

const ROOT = path.join(__dirname, '..', 'storage');
const FILES_DIR = path.join(ROOT, 'files');

function ensureDirs() {
  fs.mkdirSync(FILES_DIR, { recursive: true });
}

function validId(id) {
  return typeof id === 'string' && /^[a-z0-9-]{6,64}$/.test(id);
}

function rowToRecord(row, includeAnalytics) {
  const record = {
    id: row.id,
    name: row.name,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
    filters: row.filters || {},
    filterLabel: row.filter_label || '',
    summary: row.summary || {},
    meta: row.meta || {},
    file: {
      name: row.file_name,
      size: Number(row.file_size) || 0,
    },
  };
  if (includeAnalytics) record.analytics = row.analytics || {};
  return record;
}

/** List saved reports, newest first, without the heavy analytics snapshot. */
async function listReports() {
  const { rows } = await getPool().query(
    `select id, name, created_at, filters, filter_label, summary, meta, file_name, file_size
       from saved_reports
      order by created_at desc`
  );
  return rows.map((row) => rowToRecord(row, false));
}

async function getReport(id) {
  if (!validId(id)) return null;
  const { rows } = await getPool().query(
    `select id, name, created_at, filters, filter_label, summary, analytics, meta, file_name, file_size
       from saved_reports
      where id = $1`,
    [id]
  );
  return rows.length ? rowToRecord(rows[0], true) : null;
}

function reportFilePath(id) {
  if (!validId(id)) return null;
  return path.join(FILES_DIR, `${id}.xlsm`);
}

async function saveReport({ name, filters, filterLabel, meta, summary, analytics, buffer }) {
  ensureDirs();
  const id = `${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  const createdAt = new Date().toISOString();
  const file = reportFilePath(id);
  const record = {
    id,
    name: String(name || '').trim().slice(0, 120) || `รายงาน ${new Date().toLocaleString('th-TH')}`,
    createdAt,
    filters: {
      month: filters.month || 'All',
      day: filters.day || 'All',
      shift: filters.shift || 'All',
      model: filters.model || 'All',
      search: filters.search || '',
    },
    filterLabel: filterLabel || '',
    summary,
    analytics,
    meta,
    file: {
      name: `product03-report-${createdAt.slice(0, 10)}.xlsm`,
      size: buffer.length,
    },
  };
  fs.writeFileSync(file, buffer);
  try {
    const { rows } = await getPool().query(
      `insert into saved_reports
         (id, name, created_at, filters, filter_label, summary, analytics, meta, file_name, file_size)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       returning id, name, created_at, filters, filter_label, summary, analytics, meta, file_name, file_size`,
      [
        record.id,
        record.name,
        record.createdAt,
        JSON.stringify(record.filters),
        record.filterLabel,
        JSON.stringify(record.summary || {}),
        JSON.stringify(record.analytics || {}),
        JSON.stringify(record.meta || {}),
        record.file.name,
        record.file.size,
      ]
    );
    return rowToRecord(rows[0], true);
  } catch (e) {
    try { if (fs.existsSync(file)) fs.unlinkSync(file); } catch (_) { /* ignore */ }
    throw e;
  }
}

async function deleteReport(id) {
  if (!validId(id)) return false;
  const { rowCount } = await getPool().query('delete from saved_reports where id = $1', [id]);
  if (!rowCount) return false;
  const file = reportFilePath(id);
  try { if (file && fs.existsSync(file)) fs.unlinkSync(file); } catch (e) {
    console.error('Delete report file failed:', e);
  }
  return true;
}

module.exports = { listReports, getReport, saveReport, deleteReport, reportFilePath };
