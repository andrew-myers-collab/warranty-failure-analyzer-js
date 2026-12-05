'use strict';
// Small CSV reader. It follows the rules of the Python csv module that matter here:
// quoted fields, "" escapes, CRLF or LF or CR line ends, empty lines skipped.

// Return an array of records. Each record is an array of strings.
function parseCsv(text) {
  const records = [];
  let rec = [];
  let field = '';
  let inQuotes = false;
  let started = false; // true when the current record has any character
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      inQuotes = true;
      started = true;
    } else if (ch === ',') {
      rec.push(field);
      field = '';
      started = true;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      if (started) {
        rec.push(field);
        records.push(rec);
      }
      rec = [];
      field = '';
      started = false;
    } else {
      field += ch;
      started = true;
    }
  }
  if (started) {
    rec.push(field);
    records.push(rec);
  }
  return records;
}

module.exports = { parseCsv };
