'use strict';
const { wilson } = require('./analyze');

// Fixed-point text for x >= 0. Exact ties round to the even digit, as in Python.
function fixed(x, digits) {
  const exact = x.toFixed(100);
  const dot = exact.indexOf('.');
  const rest = exact.slice(dot + 1 + digits);
  if (/^50*$/.test(rest)) {
    const cut = exact.slice(0, dot + 1 + digits).replace(/\.$/, '');
    if ('02468'.includes(cut[cut.length - 1])) return cut;
  }
  return x.toFixed(digits);
}

// Round to `digits` decimals like Python round(x, digits).
const round = (x, digits) => Number(fixed(x, digits));

const pct = (x, digits) => `${fixed(x * 100, digits)}%`;

// Float text like Python repr: 1.0 for whole numbers, 1e-05 for small numbers.
function pyFloat(x) {
  if (x !== 0 && Math.abs(x) < 1e-4) return x.toExponential().replace(/e([+-])(\d)$/, 'e$10$2');
  const s = String(x);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

// Left-align the key column, right-align the others.
function table(rows) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  return rows
    .map((r) => r.map((c, i) => (i === 1 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  '))
    .join('\n');
}

function rankTable(rows) {
  const out = [['rank', 'key', 'failed', 'exposed', 'rate', 'per_1000', 'wilson_low', 'wilson_high']];
  rows.forEach((r, i) => {
    const [low, high] = wilson(r.failed, r.exposed);
    const rate = r.failed / r.exposed;
    out.push([String(i + 1), r.key, String(r.failed), String(r.exposed), pct(rate, 2),
      fixed(1000 * rate, 1), pct(low, 1), pct(high, 1)]);
  });
  return table(out);
}

// JSON text of the rank rows, same layout as Python json.dump(indent=2).
function rankJson(rows) {
  if (rows.length === 0) return '[]';
  const items = rows.map((r, i) => {
    const [low, high] = wilson(r.failed, r.exposed);
    const rate = r.failed / r.exposed;
    return [
      '  {',
      `    "rank": ${i + 1},`,
      `    "key": ${JSON.stringify(r.key)},`,
      `    "failed_units": ${r.failed},`,
      `    "exposed_units": ${r.exposed},`,
      `    "rate": ${pyFloat(round(rate, 6))},`,
      `    "per_1000": ${pyFloat(round(1000 * rate, 3))},`,
      `    "wilson_low": ${pyFloat(round(low, 6))},`,
      `    "wilson_high": ${pyFloat(round(high, 6))}`,
      '  }',
    ].join('\n');
  });
  return `[\n${items.join(',\n')}\n]`;
}

module.exports = { fixed, round, pct, pyFloat, table, rankTable, rankJson };
