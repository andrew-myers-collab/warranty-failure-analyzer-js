'use strict';

const IDS = ['JOIN001', 'JOIN002', 'JOIN003', 'DATA001', 'DATA002', 'DATA003', 'DATE001', 'WARR001'];
const EARLY_DAYS = 90;
const MIN_FAILED = 5;
const Z = 1.96;
const SEP = '\u0000';

const pairKey = (a, b) => a + SEP + b;
const add = (map, key, n = 1) => map.set(key, (map.get(key) || 0) + n);

function validQty(text) {
  return /^[0-9]+$/.test(text) && /[1-9]/.test(text);
}

// Apply the rules in order. Each row gets at most one reason.
function runChecks(data, warrantyDays = 365) {
  const hits = Object.fromEntries(IDS.map((id) => [id, []]));
  const ships = new Map();
  for (const s of data.ships) if (!ships.has(s.serial)) ships.set(s.serial, s);
  const listed = new Set(data.modelParts.map((p) => pairKey(p.model, p.part)));

  const seen = new Set();
  const dropped = new Set();
  const days = new Map();
  const bySerial = new Map();
  const keptClaims = [];
  for (const c of data.claims) {
    const key = pairKey(c.serial, c.claimDate);
    if (seen.has(key)) {
      hits.DATA001.push(c.claimId);
      continue;
    }
    seen.add(key);
    const ship = ships.get(c.serial);
    if (!ship) {
      hits.JOIN003.push(c.claimId);
      continue;
    }
    const d = c.claimDate - ship.shipDate;
    days.set(key, d);
    if (!bySerial.has(c.serial)) bySerial.set(c.serial, []);
    bySerial.get(c.serial).push(c); // dropped claims still take part in the join
    if (d < 0) {
      hits.DATE001.push(c.claimId);
      dropped.add(key);
    } else if (d > warrantyDays) {
      hits.WARR001.push(c.claimId);
      dropped.add(key);
    } else {
      keptClaims.push({ claim: c, days: d });
    }
  }
  for (const list of bySerial.values()) list.sort((a, b) => a.claimDate - b.claimDate);

  const matched = new Map();
  const pending = [];
  let droppedWithClaim = 0;
  for (const ln of data.lines) {
    const lkey = `${ln.serial}/${ln.part}/${ln.repairDateText}`;
    if (!ships.has(ln.serial)) {
      hits.JOIN003.push(lkey);
      continue;
    }
    let claim = null;
    for (const c of bySerial.get(ln.serial) || []) {
      if (c.claimDate <= ln.repairDate) claim = c; // sorted, so the last match is the latest
    }
    if (!claim) {
      hits.JOIN001.push(lkey);
      continue;
    }
    const ckey = pairKey(claim.serial, claim.claimDate);
    add(matched, ckey);
    if (dropped.has(ckey)) droppedWithClaim++;
    else pending.push({ ln, claim, lkey });
  }

  for (const { claim } of keptClaims) { // before the DATA002 and DATA003 drops
    if (!matched.get(pairKey(claim.serial, claim.claimDate))) hits.JOIN002.push(claim.claimId);
  }

  const keptLines = [];
  for (const { ln, claim, lkey } of pending) {
    if (!listed.has(pairKey(ships.get(ln.serial).model, ln.part))) hits.DATA002.push(lkey);
    else if (!validQty(ln.qty)) hits.DATA003.push(lkey);
    else keptLines.push({ ln, days: days.get(pairKey(claim.serial, claim.claimDate)) });
  }
  return { hits, keptClaims, keptLines, droppedWithClaim, ships };
}

// Wilson 95% interval [low, high] for x of n. Needs n > 0.
function wilson(x, n) {
  const p = x / n;
  const z2 = Z * Z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (Z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return [Math.max(0.0, center - half), Math.min(1.0, center + half)];
}

// Count exposed and failed units. Only ships on or before asof count.
function tally(data, chk, asof) {
  const exposed = new Set();
  const modelExposed = new Map();
  for (const [serial, sh] of chk.ships) {
    if (sh.shipDate <= asof) {
      exposed.add(serial);
      add(modelExposed, sh.model);
    }
  }
  const partsOf = new Map();
  for (const { model, part } of data.modelParts) {
    if (!partsOf.has(model)) partsOf.set(model, new Set());
    partsOf.get(model).add(part);
  }
  const pmExposed = new Map(); // key -> { part, model, units }
  for (const [model, parts] of partsOf) {
    const units = modelExposed.get(model) || 0;
    if (units > 0) for (const part of parts) pmExposed.set(pairKey(part, model), { part, model, units });
  }
  const failedSerials = new Map(); // model -> Set of serials
  for (const { claim } of chk.keptClaims) {
    if (!exposed.has(claim.serial)) continue;
    const model = chk.ships.get(claim.serial).model;
    if (!failedSerials.has(model)) failedSerials.set(model, new Set());
    failedSerials.get(model).add(claim.serial);
  }
  const modelFailed = new Map([...failedSerials].map(([m, s]) => [m, s.size]));
  const earliest = new Map(); // serial + part -> smallest days in service
  for (const { ln, days } of chk.keptLines) {
    if (!exposed.has(ln.serial)) continue;
    const k = pairKey(ln.serial, ln.part);
    earliest.set(k, Math.min(days, earliest.has(k) ? earliest.get(k) : days));
  }
  const pmFailed = new Map();
  const pmEarly = new Map();
  for (const [k, d] of earliest) {
    const [serial, part] = k.split(SEP);
    const pk = pairKey(part, chk.ships.get(serial).model);
    add(pmFailed, pk);
    if (d <= EARLY_DAYS) add(pmEarly, pk);
  }
  return { modelExposed, modelFailed, pmExposed, pmFailed, pmEarly };
}

const pairLabel = (part, model) => `${part} / ${model}`;

// Return rows { key, failed, exposed }, sorted by rate, then failed units, then key.
function rankRows(t, by = 'part-model') {
  let rows;
  if (by === 'model') {
    rows = [...t.modelExposed].filter(([, e]) => e > 0).map(([m, e]) => ({ key: m, failed: t.modelFailed.get(m) || 0, exposed: e }));
  } else if (by === 'part') {
    const byPart = new Map();
    for (const { part, units } of t.pmExposed.values()) {
      const acc = byPart.get(part) || { key: part, failed: 0, exposed: 0 };
      acc.exposed += units;
      byPart.set(part, acc);
    }
    for (const [k, n] of t.pmFailed) byPart.get(k.split(SEP)[0]).failed += n;
    rows = [...byPart.values()].filter((r) => r.exposed > 0);
  } else {
    rows = [...t.pmExposed].map(([k, { part, model, units }]) => ({
      key: pairLabel(part, model),
      failed: t.pmFailed.get(k) || 0,
      exposed: units,
    }));
  }
  // Exact comparison of failed/exposed by cross-multiplication.
  rows.sort((a, b) => {
    const lhs = BigInt(a.failed) * BigInt(b.exposed);
    const rhs = BigInt(b.failed) * BigInt(a.exposed);
    if (lhs !== rhs) return lhs > rhs ? -1 : 1;
    if (a.failed !== b.failed) return b.failed - a.failed;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });
  return rows;
}

// Return { hits, notes }. Hits are RATE001 and EARLY001 objects.
function findFlags(t) {
  const hits = [];
  const notes = [];
  const pairs = [...t.pmExposed.values()].sort((a, b) =>
    a.part !== b.part ? (a.part < b.part ? -1 : 1) : a.model < b.model ? -1 : a.model > b.model ? 1 : 0);
  for (const { part, model, units: exposed } of pairs) {
    const k = pairKey(part, model);
    const failed = t.pmFailed.get(k) || 0;
    if (failed < MIN_FAILED) continue;
    const key = pairLabel(part, model);
    let refF = 0;
    let refE = 0;
    for (const o of t.pmExposed.values()) {
      if (o.part === part && o.model !== model) {
        refF += t.pmFailed.get(pairKey(o.part, o.model)) || 0;
        refE += o.units;
      }
    }
    if (refE === 0) {
      notes.push({ id: 'RATE002', key });
    } else {
      const ref = refF / refE;
      const [low] = wilson(failed, exposed);
      // rate >= 2 * ref, compared exactly with integers
      const fires = BigInt(failed) * BigInt(refE) >= 2n * BigInt(refF) * BigInt(exposed);
      if (fires && low > ref) hits.push({ id: 'RATE001', key, rate: failed / exposed, refRate: ref, wilsonLow: low });
    }
    const early = t.pmEarly.get(k) || 0;
    if (2 * early > failed) hits.push({ id: 'EARLY001', key, share: early / failed });
  }
  return { hits, notes };
}

module.exports = { IDS, runChecks, wilson, tally, rankRows, findFlags };
