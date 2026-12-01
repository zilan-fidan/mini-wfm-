type CsvCell = string | number;

function encodeCell(value: CsvCell): string {
  if (typeof value === 'number') return String(value).replace('.', ',');

  // Elektronik tablo uygulamalarının kullanıcı metnini formül olarak çalıştırmasını önler.
  const text = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? `'${value}` : value;
  return `"${text.replaceAll('"', '""')}"`;
}

export function encodeCsv(rows: readonly (readonly CsvCell[])[]): string {
  return '\uFEFF' + rows.map((row) => row.map(encodeCell).join(';')).join('\r\n') + '\r\n';
}

export function downloadCsv(filename: string, rows: readonly (readonly CsvCell[])[]) {
  const url = URL.createObjectURL(new Blob([encodeCsv(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
