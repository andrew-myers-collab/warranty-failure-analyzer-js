'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { cli } = require('./helpers');

const GOLDEN = path.join(__dirname, '..', 'golden');
const lf = (s) => s.replace(/\r\n/g, '\n');
const readJson = (p) => JSON.parse(lf(fs.readFileSync(p, 'utf8')));

// One test per golden case. Each case replays every command of the original.
for (const name of ['sample', 'clean', 'edge', 'empty', 'ties']) {
  test(`golden case ${name}`, () => {
    const input = path.join(GOLDEN, name, 'input');
    const expected = readJson(path.join(GOLDEN, name, 'expected.json'));
    assert.ok(expected.length >= 8);
    for (const e of expected) {
      const label = `${name} ${e.args.join(' ')}`;
      const args = [...e.args, '--dir', input];
      let jsonFile = null;
      if (e.json_text !== undefined) {
        jsonFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wfa-json-')), 'out.json');
        args[args.indexOf('--json') + 1] = jsonFile;
      }
      const got = cli(args);
      assert.equal(got.code, e.exit, `${label}: exit code`);
      assert.equal(got.out, e.stdout, `${label}: stdout`);
      assert.equal(got.err, '', `${label}: stderr`);
      if (jsonFile) {
        const text = lf(fs.readFileSync(jsonFile, 'utf8'));
        assert.equal(text, lf(e.json_text), `${label}: json text`);
        assert.deepEqual(JSON.parse(text), JSON.parse(e.json_text), `${label}: json numbers`);
      }
    }
  });
}

const errors = readJson(path.join(GOLDEN, 'errors.json'));

for (const e of errors.input) {
  test(`input error: ${e.name}`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfa-err-'));
    for (const [file, text] of Object.entries(e.files)) fs.writeFileSync(path.join(dir, file), text);
    const got = cli(e.args.map((a) => (a === '@DIR' ? dir : a)));
    assert.equal(got.code, e.exit);
    assert.equal(got.out, e.stdout);
    assert.equal(got.err.split(dir).join('@DIR'), e.stderr);
  });
}

for (const u of errors.usage) {
  test(`usage error: ${u.name}`, () => {
    assert.equal(cli(u.args).code, u.exit);
  });
}

test('sample files match the planted counts', () => {
  const exp = readJson(path.join(__dirname, '..', 'samples', 'expected.json'));
  const dir = path.join(__dirname, '..', 'samples');
  const audit = cli(['audit', '--dir', dir]).out.split('\n');
  for (const [id, n] of Object.entries(exp.counts)) assert.ok(audit.includes(`${id}  ${n}`), id);
  assert.ok(audit.includes(`lines_dropped_with_claim  ${exp.lines_dropped_with_claim}`));
  const flags = cli(['flags', '--dir', dir]).out;
  for (const [id, keys] of Object.entries(exp.flags)) for (const k of keys) assert.match(flags, new RegExp(`${id}  ${k}`));
  const rank = cli(['rank', '--dir', dir, '--asof', exp.asof, '--top', '3']).out.split('\n').slice(1);
  exp.top_part_model.forEach((r, i) => {
    assert.match(rank[i], new RegExp(`${r.rank}  ${r.key}\\s+${r.failed_units}\\s+${r.exposed_units}`));
  });
});
