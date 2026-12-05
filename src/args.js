'use strict';

// Usage problem. The command line exits with code 2.
class UsageError extends Error {}

const COMMANDS = ['audit', 'rank', 'flags'];
const OPTIONS = {
  '--dir': 'string',
  '--asof': 'string',
  '--warranty-days': 'int',
  '--by': 'string',
  '--top': 'int',
  '--json': 'string',
};
const ALLOWED = {
  audit: ['--dir', '--asof', '--warranty-days'],
  flags: ['--dir', '--asof', '--warranty-days'],
  rank: ['--dir', '--asof', '--warranty-days', '--by', '--top', '--json'],
};

// Python int() accepts surrounding spaces and a sign.
const INT_RE = /^\s*[+-]?[0-9]+\s*$/;

// Parse argv (without node and script) into { cmd, dir, asof, warrantyDays, by, top, json }.
function parseArgs(argv) {
  const cmd = argv[0];
  if (!COMMANDS.includes(cmd)) throw new UsageError(`unknown or missing command ${cmd === undefined ? '' : cmd}`.trim());
  const opts = { cmd, dir: undefined, asof: undefined, warrantyDays: 365, by: 'part-model', top: undefined, json: undefined };
  for (let i = 1; i < argv.length; i++) {
    let name = argv[i];
    let value;
    const eq = name.indexOf('=');
    if (name.startsWith('--') && eq > 0) {
      value = name.slice(eq + 1);
      name = name.slice(0, eq);
    }
    if (!ALLOWED[cmd].includes(name)) throw new UsageError(`unrecognized argument ${argv[i]}`);
    if (value === undefined) {
      i++;
      if (i >= argv.length) throw new UsageError(`${name} needs a value`);
      value = argv[i];
    }
    if (OPTIONS[name] === 'int') {
      if (!INT_RE.test(value)) throw new UsageError(`${name} needs a whole number, got ${value}`);
      value = Number(value.trim());
    }
    if (name === '--by' && !['part', 'model', 'part-model'].includes(value)) {
      throw new UsageError(`--by must be part, model or part-model, got ${value}`);
    }
    const prop = { '--dir': 'dir', '--asof': 'asof', '--warranty-days': 'warrantyDays', '--by': 'by', '--top': 'top', '--json': 'json' }[name];
    opts[prop] = value;
  }
  if (opts.dir === undefined) throw new UsageError('--dir is required');
  return opts;
}

module.exports = { parseArgs, UsageError };
