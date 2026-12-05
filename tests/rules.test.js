'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { hits, checked, scenario, makeFolder, cli, CLEAN } = require('./helpers');
const { wilson, rankRows, findFlags } = require('../src/analyze');
const { fixed, pyFloat, pct } = require('../src/format');
const { parseCsv } = require('../src/csv');
const { toDate } = require('../src/dates');

test('clean unit fires no check', () => assert.deepEqual(hits(), {}));

test('DATA001 fires on a repeated serial and claim date', () => {
  const h = hits({ claims: [['C1', 'S1', '2026-03-01'], ['C2', 'S1', '2026-03-01']] });
  assert.deepEqual(h, { DATA001: ['C2'] });
});
test('DATA001 does not fire on two dates for one serial', () => {
  assert.deepEqual(hits({ claims: [['C1', 'S1', '2026-03-01'], ['C2', 'S1', '2026-03-02']] }), { JOIN002: ['C1'] });
});

test('JOIN003 fires for a claim and a line with an unknown serial', () => {
  const h = hits({ claims: [['C1', 'S1', '2026-03-01'], ['C9', 'X', '2026-03-01']], lines: [['S1', 'P', '1', '2026-03-05'], ['X', 'P', '1', '2026-03-05']] });
  assert.deepEqual(h, { JOIN003: ['C9', 'X/P/2026-03-05'] });
});
test('JOIN003 does not fire for a known serial', () => assert.equal(hits().JOIN003, undefined));

test('DATE001 fires when the claim is before shipment', () => {
  const h = hits({ claims: [['C1', 'S1', '2025-12-31']], lines: [] });
  assert.deepEqual(h, { DATE001: ['C1'] });
});
test('DATE001 does not fire on the ship date', () => {
  assert.deepEqual(hits({ claims: [['C1', 'S1', '2026-01-01']], lines: [['S1', 'P', '1', '2026-01-02']] }), {});
});

test('WARR001 fires above the warranty days', () => {
  assert.deepEqual(hits({ claims: [['C1', 'S1', '2027-01-02']], lines: [] }), { WARR001: ['C1'] });
});
test('WARR001 does not fire at the limit', () => {
  assert.deepEqual(hits({ claims: [['C1', 'S1', '2027-01-01']], lines: [] }), { JOIN002: ['C1'] });
});
test('WARR001 follows the option', () => {
  assert.deepEqual(hits({}, 10), { WARR001: ['C1'] });
});

test('lines of a dropped claim are counted, not JOIN001', () => {
  const { chk } = checked({ claims: [['C1', 'S1', '2027-06-01']], lines: [['S1', 'P', '1', '2027-06-02']] });
  assert.equal(chk.droppedWithClaim, 1);
  assert.equal(chk.hits.JOIN001.length, 0);
});

test('JOIN001 fires for a line before any claim', () => {
  assert.deepEqual(hits({ lines: [['S1', 'P', '1', '2026-02-01']] }), { JOIN001: ['S1/P/2026-02-01'], JOIN002: ['C1'] });
});
test('JOIN001 does not fire on the claim date', () => {
  assert.deepEqual(hits({ lines: [['S1', 'P', '1', '2026-03-01']] }), {});
});
test('a line joins the latest claim on or before it', () => {
  const { chk } = checked({ claims: [['C1', 'S1', '2026-02-01'], ['C2', 'S1', '2026-03-01']], lines: [['S1', 'P', '1', '2026-03-05']] });
  assert.deepEqual(chk.hits.JOIN002, ['C1']);
  assert.equal(chk.keptLines[0].days, 59);
});

test('JOIN002 fires for a claim without lines', () => {
  assert.deepEqual(hits({ lines: [] }), { JOIN002: ['C1'] });
});
test('JOIN002 ignores lines that DATA002 drops later', () => {
  assert.deepEqual(hits({ lines: [['S1', 'Z', '1', '2026-03-05']] }), { DATA002: ['S1/Z/2026-03-05'] });
});

test('DATA002 fires for a part that the model does not list', () => {
  assert.deepEqual(hits({ lines: [['S1', 'Q', '1', '2026-03-05']] }), { DATA002: ['S1/Q/2026-03-05'] });
});
test('DATA002 does not fire for a listed part', () => assert.equal(hits().DATA002, undefined));

test('DATA003 fires for each bad quantity', () => {
  for (const qty of ['0', '-1', '1.5', 'abc', '', '1e3']) {
    assert.deepEqual(hits({ lines: [['S1', 'P', qty, '2026-03-05']] }), { DATA003: ['S1/P/2026-03-05'] }, `qty ${qty}`);
  }
});
test('DATA003 does not fire for a whole number', () => {
  for (const qty of ['1', '007', '12']) assert.deepEqual(hits({ lines: [['S1', 'P', qty, '2026-03-05']] }), {}, `qty ${qty}`);
});

test('an unknown serial that repeats is DATA001 before JOIN003', () => {
  const h = hits({ claims: [['C1', 'S1', '2026-03-01'], ['A', 'X', '2026-03-01'], ['B', 'X', '2026-03-01']] });
  assert.deepEqual(h.DATA001, ['B']);
  assert.deepEqual(h.JOIN003, ['A']);
});

test('RATE001 fires for a high rate that beats the reference', () => {
  const t = scenario({ A: 100, B: 100 }, { A: ['P'], B: ['P'] }, { 'P|A': Array(5).fill(200), 'P|B': Array(20).fill(200) });
  const { hits: h } = findFlags(t);
  assert.equal(h.length, 1);
  assert.equal(h[0].id, 'RATE001');
  assert.equal(h[0].key, 'P / B');
  assert.equal(h[0].refRate, 0.05);
});
test('RATE001 does not fire below twice the reference', () => {
  const t = scenario({ A: 100, B: 100 }, { A: ['P'], B: ['P'] }, { 'P|A': Array(10).fill(200), 'P|B': Array(19).fill(200) });
  assert.deepEqual(findFlags(t).hits, []);
});
test('RATE001 needs 5 failed units', () => {
  const t = scenario({ A: 1000, B: 1000 }, { A: ['P'], B: ['P'] }, { 'P|B': Array(4).fill(200) });
  assert.deepEqual(findFlags(t).hits, []);
});
test('RATE002 note when no other model lists the part', () => {
  const t = scenario({ A: 100 }, { A: ['P'] }, { 'P|A': Array(6).fill(200) });
  assert.deepEqual(findFlags(t).notes, [{ id: 'RATE002', key: 'P / A' }]);
});

test('EARLY001 fires above half early', () => {
  const t = scenario({ A: 100 }, { A: ['P'] }, { 'P|A': [10, 10, 10, 10, 200, 200, 200] });
  assert.deepEqual(findFlags(t).hits.map((h) => h.id), ['EARLY001']);
});
test('EARLY001 does not fire at exactly half', () => {
  const t = scenario({ A: 100 }, { A: ['P'] }, { 'P|A': [10, 10, 10, 200, 200, 200] });
  assert.deepEqual(findFlags(t).hits, []);
});

test('rank orders by rate, failed units, then key', () => {
  const t = scenario({ A: 10, B: 20, C: 10 }, { A: ['P'], B: ['P'], C: ['Q'] }, { 'P|A': [5], 'P|B': [5, 5], 'Q|C': [5] });
  assert.deepEqual(rankRows(t).map((r) => r.key), ['P / B', 'P / A', 'Q / C']);
  assert.deepEqual(rankRows(t, 'model').map((r) => r.key), ['B', 'A', 'C']);
  assert.deepEqual(rankRows(t, 'part').map((r) => [r.key, r.failed, r.exposed]), [['P', 3, 30], ['Q', 1, 10]]);
});
test('a part that never fails still has a row', () => {
  const t = scenario({ A: 10 }, { A: ['P', 'Q'] }, { 'P|A': [5] });
  assert.deepEqual(rankRows(t).map((r) => r.failed), [1, 0]);
});
test('ships after asof are not exposed', () => {
  const t = scenario({ A: 10 }, { A: ['P'] }, {}, toDate('2025-12-31'));
  assert.deepEqual(rankRows(t), []);
});

test('wilson interval matches known values', () => {
  const [low, high] = wilson(36, 300);
  assert.equal(low.toFixed(3), '0.088');
  assert.equal(high.toFixed(3), '0.162');
  assert.deepEqual(wilson(0, 10).map((x) => x.toFixed(4)), ['0.0000', '0.2775']);
});

test('number format ties round to even like Python', () => {
  assert.equal(pct(0.625, 0), '62%');
  assert.equal(pct(0.875, 0), '88%');
  assert.equal(fixed(2.675, 2), '2.67');
  assert.equal(fixed(0.125, 2), '0.12');
  assert.equal(pyFloat(0), '0.0');
  assert.equal(pyFloat(0.000001), '1e-06');
  assert.equal(pyFloat(25.9), '25.9');
});

test('csv reader handles quotes, CRLF and empty lines', () => {
  assert.deepEqual(parseCsv('a,"b,c"\r\n\r\n"x""y",\nlast'), [['a', 'b,c'], ['x"y', ''], ['last']]);
  assert.deepEqual(parseCsv('"multi\nline",z\n'), [['multi\nline', 'z']]);
});

test('dates accept only real calendar days', () => {
  assert.equal(toDate('1970-01-02'), 1);
  assert.notEqual(toDate('2024-02-29'), null);
  for (const bad of ['2026-02-29', '2026-13-01', '2026-1-01', '0000-01-01', '', '2026-01-01x']) assert.equal(toDate(bad), null, bad);
});

test('missing --dir folder gives exit 2', () => {
  const got = cli(['audit', '--dir', path.join(__dirname, 'no-such-folder')]);
  assert.equal(got.code, 2);
  assert.match(got.err, /^ERROR missing file shipments.csv/);
});

test('invalid UTF-8 gives exit 2', () => {
  const dir = makeFolder({ ...CLEAN });
  require('node:fs').writeFileSync(path.join(dir, 'claims.csv'), Buffer.from([0x63, 0xff, 0xfe, 0x0a]));
  const got = cli(['audit', '--dir', dir]);
  assert.deepEqual([got.code, got.err], [2, 'ERROR claims.csv is not UTF-8\n']);
});

test('--opt=value form works', () => {
  const dir = makeFolder({ ...CLEAN });
  assert.equal(cli(['audit', `--dir=${dir}`, '--warranty-days=10']).code, 1);
});

test('demo exits 0 and prints the summary', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'cli.js'), 'demo'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /RATE001  P-BOARD \/ MDL-B/);
  assert.match(r.stdout, /Summary: audit exit 1, rank exit 0, flags exit 1\./);
});
