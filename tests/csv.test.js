import test from 'node:test';
import assert from 'node:assert/strict';
import { csv } from '../src/features/accounting/csv.js';

const columns = [{ key: 'name', label: 'Description' }, { key: 'amount', label: 'Centavos' }];

test('CSV quotes cells and preserves commas, embedded newlines, quotes and nulls', () => {
  assert.equal(csv([{ name: 'Table, "North"\nsecond line', amount: 12500 }, { name: null }], columns),
    '"Description","Centavos"\r\n"Table, ""North""\nsecond line","12500"\r\n"",""\r\n');
});

test('CSV prefixes formula triggers including hidden whitespace and control characters', () => {
  for (const value of ['=1+1', '+SUM(A1)', '-1+2', '@SUM(A1)', '\tformula', '\rformula', '\nformula', '  =1', '\t @SUM(A1)', '\uFEFF=1', '\u0000=1']) {
    const escaped = value.replaceAll('"', '""');
    assert.equal(csv([{ name: value }], [columns[0]]), `"Description"\r\n"'${escaped}"\r\n`);
  }
});

test('CSV treats headers as untrusted cells and emits a valid header for empty results', () => {
  assert.equal(csv([], [{ key: 'name', label: '=unsafe' }]), '"\'=unsafe"\r\n');
  assert.equal(csv([], columns), '"Description","Centavos"\r\n');
});

test('CSV exports numeric negative amounts as numeric values and guards formula-like strings', () => {
  assert.equal(csv([{ name: '-100', amount: -100 }], columns),
    '"Description","Centavos"\r\n"\'-100","-100"\r\n');
});
