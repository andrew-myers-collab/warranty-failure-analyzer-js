'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { parseCsv } = require('./csv');
const { toDate } = require('./dates');

// Input problem. The message starts with SCHEMA001, SCHEMA002 or ERROR.
class SchemaError extends Error {}

const COLUMNS = {
  'shipments.csv': ['serial', 'model', 'ship_date'],
  'model_parts.csv': ['model', 'part'],
  'claims.csv': ['claim_id', 'serial', 'claim_date'],
  'repair_lines.csv': ['serial', 'part', 'qty', 'repair_date'],
};

// Python repr of a string, for error messages.
function pyRepr(s) {
  const q = s.includes("'") && !s.includes('"') ? '"' : "'";
  let out = q;
  for (const ch of s) {
    if (ch === q || ch === '\\') out += '\\' + ch;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (ch < ' ' || ch === '\x7f') out += '\\x' + ch.charCodeAt(0).toString(16).padStart(2, '0');
    else out += ch;
  }
  return out + q;
}

// Return [{ n: row number, row: { column: text } }]. Extra columns are ignored.
function readRows(folder, name) {
  const file = path.join(folder, name);
  let stat = null;
  try {
    stat = fs.statSync(file);
  } catch {
    // fall through to the missing-file error
  }
  if (!stat || !stat.isFile()) throw new SchemaError(`ERROR missing file ${name}`);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(fs.readFileSync(file));
  } catch {
    throw new SchemaError(`ERROR ${name} is not UTF-8`);
  }
  const records = parseCsv(text);
  const header = (records.length ? records[0] : []).map((h) => h.trim());
  const cols = COLUMNS[name];
  for (const col of cols) {
    if (!header.includes(col)) throw new SchemaError(`SCHEMA001 ${name} ${col}`);
  }
  return records.slice(1).map((rec, i) => {
    const row = {};
    for (const col of cols) {
      const at = header.lastIndexOf(col);
      row[col] = (rec[at] || '').trim();
    }
    return { n: i + 2, row };
  });
}

function dateField(name, n, row, col) {
  const value = toDate(row[col]);
  if (value === null) throw new SchemaError(`SCHEMA002 ${name} row ${n} ${col} ${pyRepr(row[col])}`);
  return value;
}

// Load the four files. Each date is a day number; each date text is kept as `*Text`.
function loadData(folder) {
  const ships = readRows(folder, 'shipments.csv').map(({ n, row }) => ({
    serial: row.serial,
    model: row.model,
    shipDate: dateField('shipments.csv', n, row, 'ship_date'),
  }));
  const modelParts = readRows(folder, 'model_parts.csv').map(({ row }) => ({ model: row.model, part: row.part }));
  const claims = readRows(folder, 'claims.csv').map(({ n, row }) => ({
    claimId: row.claim_id,
    serial: row.serial,
    claimDate: dateField('claims.csv', n, row, 'claim_date'),
  }));
  const lines = readRows(folder, 'repair_lines.csv').map(({ n, row }) => ({
    serial: row.serial,
    part: row.part,
    qty: row.qty, // raw text; the DATA003 check validates it
    repairDate: dateField('repair_lines.csv', n, row, 'repair_date'),
    repairDateText: row.repair_date,
  }));
  return { ships, modelParts, claims, lines };
}

module.exports = { SchemaError, loadData, pyRepr };
