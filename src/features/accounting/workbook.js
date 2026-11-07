import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';

export const transactionColumns = [
  { key: 'id', label: 'ID' },
  { key: 'date', label: 'Date' },
  { key: 'type', label: 'Type' },
  { key: 'description', label: 'Description' },
  { key: 'category', label: 'Category' },
  { key: 'amount_centavos', label: 'Amount (PHP centavos)' },
  { key: 'status', label: 'Status' }
];

const logoPath = new URL('../../../public/assets/155c5.png', import.meta.url);
const manilaTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

function worksheetDate(value) {
  if (value.length === 10) return new Date(value);
  // Excel has no time zone. Store the displayed Manila time as a local serial.
  const parts = Object.fromEntries(manilaTime.formatToParts(new Date(value)).map(({ type, value }) => [type, value]));
  return new Date(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
}

export async function transactionsWorkbook(transactions, exportedAt = new Date()) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('All transactions', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }] });
  const logo = await readFile(logoPath);
  const imageId = workbook.addImage({ buffer: logo, extension: 'png' });
  // The PNG has transparent padding. Align the visible artwork with the export date.
  sheet.addImage(imageId, { tl: { col: 0, row: 0 }, ext: { width: 167, height: 112 }, editAs: 'oneCell' });
  sheet.getRow(1).height = 26;
  sheet.getRow(2).height = 18;
  sheet.getRow(3).height = 17;
  sheet.getRow(4).height = 24;
  sheet.mergeCells('B1:G1');
  sheet.mergeCells('B2:G2');
  sheet.getCell('B1').value = 'Krusty Krab Restaurant';
  sheet.getCell('B1').font = { bold: true, size: 18, color: { argb: 'FF134E43' } };
  sheet.getCell('B2').value = 'All transactions';
  sheet.getCell('B2').font = { bold: true, size: 14 };
  sheet.getCell('B3').value = 'Export date';
  sheet.getCell('C3').value = worksheetDate(exportedAt.toISOString());
  sheet.getCell('C3').numFmt = 'yyyy-mm-dd';
  for (const cell of ['B1', 'B2', 'B3', 'C3']) {
    sheet.getCell(cell).alignment = { horizontal: 'left', vertical: 'bottom' };
  }

  const headers = sheet.getRow(5);
  headers.values = transactionColumns.map(({ label }) => label);
  headers.height = 22;
  headers.eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF134E43' } };
    cell.alignment = { horizontal: 'left', vertical: 'middle' };
  });

  const widths = transactionColumns.map(({ key, label }) => {
    const minWidth = key === 'id' ? 26 : key === 'date' ? 22 : 14;
    let width = Math.max(label.length + 3, minWidth);
    for (const transaction of transactions) {
      for (const line of String(transaction[key] ?? '').split(/\r?\n/)) {
        width = Math.max(width, line.length + 4);
      }
    }
    return Math.min(64, width);
  });
  widths.forEach((width, index) => { sheet.getColumn(index + 1).width = width; });

  for (const transaction of transactions) {
    const row = sheet.addRow(transactionColumns.map(({ key }) => {
      const value = transaction[key];
      if (key === 'date') return worksheetDate(value);
      if (key === 'amount_centavos') return Number(value);
      // String cell types preserve formula-like user text literally.
      return String(value ?? '');
    }));
    row.getCell(2).numFmt = transaction.date.length === 10 ? 'yyyy-mm-dd' : 'yyyy-mm-dd hh:mm:ss';
    row.getCell(6).numFmt = '#,##0';
    let lines = 1;
    row.eachCell((cell, column) => {
      const wrapText = typeof cell.value === 'string';
      cell.alignment = { horizontal: 'left', vertical: 'top', wrapText };
      if (wrapText) {
        const usableWidth = Math.floor(widths[column - 1] * 0.85);
        const wrapped = cell.value.split(/\r?\n/).reduce((total, line) => total + Math.max(1, Math.ceil(line.length / usableWidth)), 0);
        lines = Math.max(lines, wrapped);
      }
    });
    row.height = Math.min(409, lines * 16 + 4);
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
