import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

test('admin can download a branded, readable transaction workbook with the current filters', async () => {
  const description = '=1+2 '.repeat(30).trim();
  const from = '2026-11-01';
  const to = '2026-11-07';
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'test-admin' } } }) },
    from() {
      return {
        select() { return this; },
        eq() { return this; },
        async maybeSingle() { return { data: { role: 'admin', active: true } }; }
      };
    },
    async rpc(name, args) {
      assert.equal(name, 'app_read');
      assert.deepEqual(args, { p_action: 'accounting', p_payload: { from, to } });
      return { data: { expenses: [{ id: 'test-expense', incurred_on: to, amount_centavos: 4500, category: 'Venue', description }] } };
    }
  };
  const app = createApp({ config: loadConfig({}), clients: { forToken: () => db } });
  const endpoint = `/api/accounting/export?from=${from}&to=${to}`;
  const response = await request(app).get(endpoint + '&format=xlsx').set('Authorization', 'Bearer test')
    .buffer(true).parse((res, done) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
      res.on('error', done);
    }).expect(200);
  assert.match(response.headers['content-type'], /^application\/vnd\.openxmlformats-officedocument\.spreadsheetml\.sheet\b/);
  assert.match(response.headers['content-disposition'], /\.xlsx"?$/);
  assert.equal(response.headers['cache-control'], 'private, no-store');

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(response.body);
  const sheet = workbook.getWorksheet('All transactions');
  assert.equal(sheet.getCell('B1').value, 'Krusty Krab Restaurant');
  assert.equal(sheet.getCell('B2').value, 'All transactions');
  const exportDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', dateStyle: 'short' }).format(new Date());
  assert.ok(sheet.getCell('C3').value instanceof Date);
  assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', dateStyle: 'short' }).format(sheet.getCell('C3').value), exportDate);
  const [logo] = sheet.getImages();
  assert.ok(logo);
  assert.deepEqual(Buffer.from(workbook.getImage(logo.imageId).buffer), await readFile(new URL('../public/assets/155c5.png', import.meta.url)));
  assert.ok(logo.range.ext.width > 120);
  // The visible logo ends at pixel 260 of the 370px PNG, above transparent padding.
  const logoBottom = logo.range.ext.height * 260 / 370;
  const exportDateBottom = [1, 2, 3].reduce((height, row) => height + sheet.getRow(row).height, 0) * 96 / 72;
  assert.ok(Math.abs(logoBottom - exportDateBottom) <= 4);
  assert.equal(sheet.getCell('B3').alignment.vertical, 'bottom');
  assert.equal(sheet.getCell('C3').alignment.horizontal, 'left');
  assert.deepEqual(sheet.getRow(5).values.slice(1), ['ID', 'Date', 'Type', 'Description', 'Category', 'Amount (PHP centavos)', 'Status']);
  for (const row of [5, 6]) {
    sheet.getRow(row).eachCell(cell => assert.equal(cell.alignment.horizontal, 'left'));
  }
  assert.equal(sheet.getCell('D6').value, description);
  assert.equal(sheet.getCell('D6').type, ExcelJS.ValueType.String);
  assert.equal(sheet.getCell('F6').value, -4500);
  assert.ok(sheet.getColumn('D').width >= 40);
  assert.ok(sheet.getCell('D6').alignment.wrapText);
  assert.ok(sheet.getRow(6).height > 18);

  const csv = await request(app).get(endpoint).set('Authorization', 'Bearer test').expect(200);
  assert.match(csv.headers['content-type'], /^text\/csv\b/);
  assert.match(csv.text, /^"ID","Date","Type","Description","Category","Amount \(PHP centavos\)","Status"\r\n/);
  assert.ok(csv.text.includes(`"'${description}"`));
});
