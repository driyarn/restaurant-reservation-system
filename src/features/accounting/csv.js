function cell(value) {
  let text = value == null ? '' : String(value);
  // Quoting alone does not stop spreadsheet evaluation. Guard leading controls,
  // whitespace-hidden formulas, and headers as well as ordinary string values.
  if (typeof value !== 'number' && (/^[\t\r\n]/u.test(text) || /^[\s\u0000-\u001f]*[=+\-@]/u.test(text))) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function csv(rows, columns) {
  return [columns.map(({ label }) => cell(label)), ...rows.map(row => columns.map(({ key }) => cell(row[key]))) ]
    .map(row => row.join(',')).join('\r\n') + '\r\n';
}
