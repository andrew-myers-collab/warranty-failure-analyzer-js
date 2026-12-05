'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { IDS, runChecks, tally, rankRows, findFlags } = require('./analyze');
const { loadData, SchemaError, pyRepr } = require('./load');
const { toDate } = require('./dates');
const { parseArgs, UsageError } = require('./args');
const { pct, rankTable, rankJson } = require('./format');

const USAGE = 'usage: cli.js {audit,rank,flags,demo} --dir D [--asof YYYY-MM-DD] [--warranty-days N] [--by part|model|part-model] [--top N] [--json OUT]';

function defaultAsof(data) {
  const dates = data.claims.map((c) => c.claimDate);
  const all = dates.length ? dates : data.ships.map((s) => s.shipDate);
  return all.length ? all.reduce((a, b) => Math.max(a, b)) : toDate('0001-01-01');
}

// Run one command. Return { code, out } where out is the text for stdout.
function run(opts) {
  const data = loadData(opts.dir);
  let asof;
  if (opts.asof === undefined) {
    asof = defaultAsof(data);
  } else {
    asof = toDate(opts.asof);
    if (asof === null) throw new SchemaError(`SCHEMA002 --asof ${pyRepr(opts.asof)}`);
  }
  const chk = runChecks(data, opts.warrantyDays);
  const lines = [];

  if (opts.cmd === 'audit') {
    for (const id of IDS) lines.push(`${id}  ${chk.hits[id].length}`);
    lines.push(`lines_dropped_with_claim  ${chk.droppedWithClaim}`);
    for (const id of IDS) if (chk.hits[id].length) lines.push(`examples ${id}: ${chk.hits[id].slice(0, 3).join(', ')}`);
    return { code: IDS.some((id) => chk.hits[id].length) ? 1 : 0, out: lines.join('\n') };
  }

  const t = tally(data, chk, asof);
  if (opts.cmd === 'rank') {
    let rows = rankRows(t, opts.by);
    if (opts.top !== undefined) rows = rows.slice(0, opts.top); // negative values cut from the end, as in the original
    if (opts.json) fs.writeFileSync(opts.json, rankJson(rows), 'utf8');
    return { code: 0, out: rankTable(rows) };
  }

  const { hits, notes } = findFlags(t);
  for (const h of hits) {
    if (h.id === 'RATE001') {
      lines.push(`RATE001  ${h.key}  rate ${pct(h.rate, 2)}  ref ${pct(h.refRate, 2)}  wilson low ${pct(h.wilsonLow, 1)}`);
    } else {
      lines.push(`EARLY001  ${h.key}  share ${pct(h.share, 0)}`);
    }
  }
  for (const n of notes) lines.push(`RATE002  ${n.key}  note: no other model lists this part`);
  if (!hits.length) lines.push('No RATE001 or EARLY001 hits.');
  return { code: hits.length ? 1 : 0, out: lines.join('\n') };
}

// Run the three commands on the sample data and print a short summary. Exit code is 0.
function demo(write) {
  const dir = path.join(__dirname, '..', 'samples');
  const steps = [
    ['audit --dir samples', { cmd: 'audit' }],
    ['rank --dir samples --by part-model --top 5', { cmd: 'rank', by: 'part-model', top: 5 }],
    ['flags --dir samples', { cmd: 'flags' }],
  ];
  const codes = [];
  for (const [label, extra] of steps) {
    const opts = { dir, asof: undefined, warrantyDays: 365, by: 'part-model', top: undefined, json: undefined, ...extra };
    const { code, out } = run(opts);
    write(`$ ${label}\n${out}\n\n`);
    codes.push(code);
  }
  write(`Summary: audit exit ${codes[0]}, rank exit ${codes[1]}, flags exit ${codes[2]}.\n`);
  return 0;
}

// Entry point. Return the exit code.
function main(argv, write = (s) => process.stdout.write(s), writeErr = (s) => process.stderr.write(s)) {
  try {
    if (argv[0] === 'demo' && argv.length === 1) return demo(write);
    const { code, out } = run(parseArgs(argv));
    write(out + '\n');
    return code;
  } catch (e) {
    if (e instanceof SchemaError) {
      writeErr(e.message + '\n');
      return 2;
    }
    if (e instanceof UsageError) {
      writeErr(`${USAGE}\nerror: ${e.message}\n`);
      return 2;
    }
    throw e;
  }
}

module.exports = { main, run };
