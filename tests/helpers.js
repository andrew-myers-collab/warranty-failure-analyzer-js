'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { main } = require('../src/cli');
const { loadData } = require('../src/load');
const { runChecks, tally } = require('../src/analyze');
const { toDate } = require('../src/dates');

const HEADERS = {
  'shipments.csv': 'serial,model,ship_date',
  'model_parts.csv': 'model,part',
  'claims.csv': 'claim_id,serial,claim_date',
  'repair_lines.csv': 'serial,part,qty,repair_date',
};
// One clean unit: a claim at day 59 and one line.
const CLEAN = {
  ships: [['S1', 'M', '2026-01-01']],
  parts: [['M', 'P']],
  claims: [['C1', 'S1', '2026-03-01']],
  lines: [['S1', 'P', '1', '2026-03-05']],
};
const ASOF = toDate('2026-12-31');

// Write the four files to a new temp folder. `raw` replaces file text by name.
function makeFolder({ ships = [], parts = [], claims = [], lines = [], raw = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfa-'));
  const rows = { 'shipments.csv': ships, 'model_parts.csv': parts, 'claims.csv': claims, 'repair_lines.csv': lines };
  for (const [name, data] of Object.entries(rows)) {
    const text = [HEADERS[name], ...data.map((r) => r.join(','))].join('\n') + '\n';
    fs.writeFileSync(path.join(dir, name), raw[name] !== undefined ? raw[name] : text);
  }
  return dir;
}

// Run the command line in process. Return { code, out, err }.
function cli(args) {
  let out = '';
  let err = '';
  const code = main(args, (s) => { out += s; }, (s) => { err += s; });
  return { code, out, err };
}

// Return { data, chk } for the given rows. Defaults to the clean unit.
function checked(over = {}, warrantyDays = 365) {
  const dir = makeFolder({ ...CLEAN, ...over });
  const data = loadData(dir);
  return { data, chk: runChecks(data, warrantyDays) };
}

function hits(over = {}, warrantyDays = 365) {
  const { chk } = checked(over, warrantyDays);
  return Object.fromEntries(Object.entries(chk.hits).filter(([, v]) => v.length));
}

// Build many units. `failures` maps "part|model" to a list of days in service.
// Each failure has its own serial, ships 2026-01-01, and has one claim and one line.
function scenario(units, parts, failures, asof = ASOF) {
  const ships = [];
  const claims = [];
  const lines = [];
  let n = 0;
  for (const [model, count] of Object.entries(units)) {
    for (let i = 0; i < count; i++) ships.push([`U${++n}`, model, '2026-01-01']);
  }
  const used = Object.fromEntries(Object.keys(units).map((m) => [m, 0]));
  const base = toDate('2026-01-01');
  const iso = (day) => new Date((base + day) * 86400000).toISOString().slice(0, 10);
  for (const [k, daysList] of Object.entries(failures)) {
    const [part, model] = k.split('|');
    for (const days of daysList) {
      const serial = ships.filter((s) => s[1] === model)[used[model]++][0];
      claims.push([`C${claims.length}`, serial, iso(days)]);
      lines.push([serial, part, '1', iso(days + 1)]);
    }
  }
  const modelParts = Object.entries(parts).flatMap(([m, ps]) => ps.map((p) => [m, p]));
  const data = loadData(makeFolder({ ships, parts: modelParts, claims, lines }));
  return tally(data, runChecks(data), asof);
}

module.exports = { makeFolder, cli, checked, hits, scenario, CLEAN, ASOF };
