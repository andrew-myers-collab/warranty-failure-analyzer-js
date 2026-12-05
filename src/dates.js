'use strict';
// Dates are whole day numbers (days since 1970-01-01). No time zones.

const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

// Return the day number for strict YYYY-MM-DD text, else null.
function toDate(text) {
  if (!DATE_RE.test(text)) return null;
  const y = Number(text.slice(0, 4));
  const m = Number(text.slice(5, 7));
  const d = Number(text.slice(8, 10));
  if (y < 1 || m < 1 || m > 12) return null;
  const max = DAYS_IN_MONTH[m - 1] + (m === 2 && isLeap(y) ? 1 : 0);
  if (d < 1 || d > max) return null;
  // Days from civil date (proleptic Gregorian).
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

module.exports = { toDate };
