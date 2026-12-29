/** Makes a value safe to place in a print window's HTML: it shows as text and can never run. */
export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Opens the print window (which can also save as PDF) with one or more tables.
 * sections: [{ heading, columns: [text], rows: [[value]] }]. Returns false when the browser blocked the window.
 */
export function printList({ title, lines = [], sections }) {
  const win = window.open('', '_blank');
  if (!win) return false;
  const table = (s) => `<h2>${escapeHtml(s.heading)}</h2>${
    s.rows.length === 0
      ? '<p>No entries.</p>'
      : `<table><thead><tr>${s.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead><tbody>${s.rows
          .map((r) => `<tr>${r.map((v) => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`
  }`;
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    body{font:12px Arial,sans-serif;margin:32px;color:#202A35}h1{font-size:18px}h2{font-size:14px;margin-top:20px}
    table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:5px;text-align:left;vertical-align:top}tr{page-break-inside:avoid}
    </style></head><body><h1>${escapeHtml(title)}</h1>${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('')}${sections.map(table).join('')}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}
