/*
 * CSV and TXT output. Pure logic.
 * Cells starting with = + - @ (or tab / CR) get a leading single quote so
 * spreadsheets do not run them as formulas. Output is prefixed with a UTF-8 BOM.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PinYan = root.PinYan || {};
    root.PinYan.lib = root.PinYan.lib || {};
    root.PinYan.lib.csv = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BOM = '\uFEFF';

  function escapeCell(value) {
    if (value === null || value === undefined) return '';
    let s = String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  /** headers: array of strings; rows: array of arrays (same length as headers). */
  function toCsv(headers, rows) {
    const lines = [headers.map(escapeCell).join(',')];
    for (const row of rows) {
      lines.push(row.map(escapeCell).join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  function withBom(text) {
    return BOM + text;
  }

  /** One value per line. Values that contain line breaks are flattened to spaces. */
  function toTxt(lines) {
    return lines.map((l) => String(l).replace(/[\r\n]+/g, ' ')).join('\n') + '\n';
  }

  return { escapeCell, toCsv, withBom, toTxt, BOM };
});
