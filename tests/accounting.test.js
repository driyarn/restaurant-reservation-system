import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, reportFilters } from '../src/features/accounting/report.js';
test('report keeps refunds separate from receipts and derives event categories',()=>{
  const report=buildReport({totals:{receipts_centavos:10000,refunds_centavos:2500,expenses_centavos:2000,outstanding_centavos:5000,net_revenue_centavos:7500,net_centavos:5500,reconciliation_centavos:0},receipts:[{id:'p1',paid_at:'2026-10-30T18:00:00Z',amount_centavos:10000,package_title:'Private Event',method:'cash'}],refunds:[{id:'r1',created_at:'2026-10-31T01:00:00Z',amount_centavos:2500,reason:'Cancellation'}],expenses:[{id:'e1',incurred_on:'2026-10-31',amount_centavos:2000,category:'Venue',description:'Room'}],reconciliation:[]});
  assert.equal(report.summary.net_centavos,5500);
  assert.equal(report.transactions.length,3);
  assert.equal(report.transactions.find(x=>x.type==='Refund').amount_centavos,-2500);
  assert.deepEqual(report.categories,[{category:'Venue',amount_centavos:2000}]);
  assert.equal(report.series[0].period,'2026-10');
  assert.equal(report.series[0].revenue_centavos,7500);
});
test('empty report produces zero totals rather than NaN or invented figures',()=>{
  const report=buildReport({totals:{},receipts:[],refunds:[],expenses:[]});
  assert.equal(report.summary.net_centavos,0);
  assert.deepEqual(report.transactions,[]);
  assert.deepEqual(report.series,[]);
});
test('invalid calendar date and reversed ranges fail before database access',()=>{
  assert.throws(()=>reportFilters({from:'2026-02-30',to:'2026-03-01'}));
  assert.throws(()=>reportFilters({from:'2026-10-31',to:'2026-10-01'}));
});
test('camelCase filter query maps to database contract without widening scope',()=>{
  assert.deepEqual(reportFilters({from:'2026-10-01',to:'2026-10-31',packageId:'11111111-1111-4111-8111-111111111111'}),{from:'2026-10-01',to:'2026-10-31',package_id:'11111111-1111-4111-8111-111111111111'});
});
