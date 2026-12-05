import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateFinanceStats, calculateMonthlyReport, monthValue, reportMonthLabel, reportMonthRange } from '../src/lib/finance-report.mjs';

const now = new Date(2026, 11, 5, 12);
const order = (id, created_at, canal, total_amount, margin, paid_at=created_at) =>
  ({id, created_at, canal, total_amount, margin, status:'Payé', paid_at});
const orders = [
  order('before','2026-10-31','B2C',999,999,'2026-11-02'),
  order('nov-first','2026-11-01','B2C',100,60),
  order('nov-last','2026-11-30','B2B',200,100),
  order('dec-first','2026-12-01','B2C',400,240),
  order('dec-today','2026-12-05','B2B',500,240),
  order('future','2026-12-06','B2B',900,500),
  {...order('cancelled','2026-11-11','B2B',777,555), status:'Annulée'},
];
const sales = orders.map(o=>({order_id:o.id,total_amount:o.total_amount,margin:o.margin}));
const entry = (entry_date, category, amount, paid_at=entry_date, cost_nature='variable') =>
  ({entry_date, category, amount, paid_at, cost_nature, entry_type:'expense', payment_status:'paid'});
const entries = [
  entry('2026-10-31','Achats matières',11,'2026-11-02'),
  entry('2026-11-01','Achats matières',50,'2026-12-03'),
  entry('2026-11-30','Consommables · Emballages',25),
  entry('2026-11-30','Loyer',20,undefined,'fixed'),
  entry('2026-12-01','Achats matières',80),
  entry('2026-12-05','Consommables · Emballages',12),
  entry('2026-12-06','Achats matières',500),
];
const data = { orders, sales, entries, now };

test('default month starts on M day 1 and includes today, excluding tomorrow', () => {
  const current = calculateMonthlyReport({...data,month:monthValue(now)});
  assert.equal(reportMonthLabel(current.month),'décembre 2026');
  assert.deepEqual(current.dates,{from:'2026-12-01',to:'2026-12-05'});
  assert.equal(current.stats.revenue,900);
  assert.equal(current.purchasesTotal,92);
});

test('November on both boundaries and both channels; purchase period differs from payment period', () => {
  const nov = calculateMonthlyReport({...data,month:'2026-11'});
  assert.deepEqual(nov.dates,{from:'2026-11-01',to:'2026-11-30'});
  assert.equal(reportMonthLabel(nov.month),'novembre 2026');
  assert.equal(nov.stats.revenue,300);
  assert.equal(nov.stats.deliveredOrders,2);
  assert.equal(nov.stats.operatingResult,115);
  assert.equal(nov.purchasesTotal,75);
  assert.equal(nov.stats.cashIn,1299);
  assert.equal(nov.stats.cashOut,56);
  assert.equal(nov.stats.netCashFlow,1243);
  assert.equal(calculateFinanceStats({...data,channel:'B2B',dates:nov.dates}).revenue,200);
  assert.equal(calculateFinanceStats({...data,channel:'B2B',dates:nov.dates}).operatingResult,null);
  assert.deepEqual(calculateMonthlyReport({...data,month:'2026-11',dates:{from:'',to:'2026-12-05'},channel:'B2B'}),nov);
});

test('leap year and year boundary use local calendar days', () => {
  assert.deepEqual(reportMonthRange('2024-02',now),{from:'2024-02-01',to:'2024-02-29'});
  const jan=new Date(2027,0,1,1);
  assert.deepEqual(reportMonthRange('2026-12',jan),{from:'2026-12-01',to:'2026-12-31'});
  assert.deepEqual(reportMonthRange('2027-01',jan),{from:'2027-01-01',to:'2027-01-01'});
});
