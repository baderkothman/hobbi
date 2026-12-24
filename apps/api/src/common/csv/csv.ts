/**
 * CSV for spreadsheet users (M12). RFC 4180 quoting with CRLF line ends, a UTF-8 byte-order mark
 * so Excel reads accented names correctly, and OWASP formula-injection escaping: a cell starting
 * with `=`, `+`, `-`, `@`, a tab or a carriage return gets a leading `'`, so no spreadsheet runs it
 * as a formula. That includes phone numbers (`+36…` becomes `'+36…`; Excel hides the apostrophe).
 */
export const CSV_BOM = '﻿';
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

export type CsvValue = string | number | null | undefined;

/** One cell: neutralized, then quoted when needed. */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  let text = typeof value === 'number' ? String(value) : value;
  if (typeof value === 'string' && FORMULA_START.test(text)) text = `'${text}`;
  return NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A whole file: the BOM, a header row and the data rows, each ending in CRLF. */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvValue[])[]): string {
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','));
  return CSV_BOM + lines.map((line) => `${line}\r\n`).join('');
}
