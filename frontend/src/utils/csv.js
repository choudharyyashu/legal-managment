import { localDay } from './formatDate';

/** One CSV cell. Text that a spreadsheet would run as a formula is kept as text. */
function cell(value) {
  if (typeof value === 'number') return String(value);
  const text = String(value ?? '');
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
}

/** Saves rows as `<name>_<today>.csv`. */
export function downloadCsv(name, rows) {
  const text = rows.map((row) => row.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}_${localDay()}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
