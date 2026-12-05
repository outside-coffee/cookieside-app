export const formatDate = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
const today = () => formatDate(new Date());

export const inPeriod = (date, dates) => {
  const value = String(date || '').slice(0, 10);
  return value && (!dates.from || value >= dates.from) && (!dates.to || value <= dates.to);
};

export const monthValue = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
export const reportMonthRange = (value, now = new Date()) => {
  const [year,month]=value.split('-').map(Number);
  const first=new Date(year,month-1,1);
  const monthEnd=new Date(year,month,0);
  const current=year===now.getFullYear() && month===now.getMonth()+1;
  return {from:formatDate(first),to:formatDate(current?now:monthEnd)};
};
export const reportMonthLabel = value => {
  const [year,month]=value.split('-').map(Number);
  return new Date(year,month-1,1).toLocaleDateString('fr-FR',{month:'long',year:'numeric'});
};

const isMarketingOrder = order => {
  const label=String(order.promo_label || '').toLowerCase();
  const notes=String(order.notes || '').toLowerCase();
  return label.includes('photo') || label.includes('marketing') || notes.includes('photo image') || notes.includes('opération marketing');
};

export const getReceivedPurchases = entries => entries.filter(entry =>
  entry.entry_type === 'expense' &&
  (entry.category === 'Achats matières' || entry.category.startsWith('Consommables ·'))
);
export const sumReceivedPurchases = purchases => purchases.reduce((sum, entry) => sum + Number(entry.amount || 0), 0);

export function calculateFinanceStats({ sales, orders, entries, dates, channel }) {
  const filteredEntries = entries.filter(entry => inPeriod(entry.entry_date, dates));
  const recognizedOrders = orders.filter(order =>
    order.status !== 'Annulée' &&
    (channel === 'all' || order.canal === channel) &&
    inPeriod(order.created_at, dates)
  );
  const pendingOrders = orders.filter(order =>
    ['Vendu','Prête'].includes(order.status) &&
    (channel === 'all' || order.canal === channel) &&
    inPeriod(order.delivery_date || order.created_at, dates)
  );
  const recognizedOrderIds = new Set(recognizedOrders.map(order=>order.id));
  const recognizedSales = sales.filter(sale => recognizedOrderIds.has(sale.order_id));
  const paidOrders = orders.filter(order =>
    order.status === 'Payé' &&
    (channel === 'all' || order.canal === channel) &&
    inPeriod(order.paid_at || order.delivered_at || order.delivery_date || order.created_at, dates)
  );

  const revenue = recognizedOrders.reduce((sum,row)=>sum+Number(row.total_amount||0),0);
  const discounts = recognizedOrders.reduce((sum,row)=>sum+Number(row.discount_amount||0),0);
  const productRevenue = recognizedSales.reduce((sum,row)=>sum+Number(row.total_amount||0),0);
  const productMargin = recognizedSales.reduce((sum,row)=>sum+Number(row.margin||0),0);
  const materialCost = recognizedSales.reduce((sum,row)=>sum+Math.max(0,Number(row.total_amount||0)-Number(row.margin||0)),0);

  const deliveryRevenue = recognizedOrders.reduce((sum,row)=>sum+Number(row.delivery_fee||0),0);
  const deliveryCost = recognizedOrders.reduce((sum,row)=>sum+Number(row.delivery_cost||0),0);
  const freeDeliveryCost = recognizedOrders.filter(row=>row.free_delivery).reduce((sum,row)=>sum+Number(row.delivery_cost||0),0);
  const deliveryNet = deliveryRevenue-deliveryCost;
  const pendingDeliveryCost = pendingOrders.reduce((sum,row)=>sum+Number(row.delivery_cost||0),0);
  const pendingFreeDeliveryCost = pendingOrders.filter(row=>row.free_delivery).reduce((sum,row)=>sum+Number(row.delivery_cost||0),0);

  const grossMargin = recognizedOrders.reduce((sum,row)=>sum+Number(row.margin||0),0);

  const marketingOrders = recognizedOrders.filter(isMarketingOrder);
  const marketingIds = new Set(marketingOrders.map(row=>row.id));
  const marketingMaterialCost = recognizedSales.filter(row=>marketingIds.has(row.order_id))
    .reduce((sum,row)=>sum+Math.max(0,Number(row.total_amount||0)-Number(row.margin||0)),0);
  const marketingDeliveryCost = marketingOrders.reduce((sum,row)=>sum+Number(row.delivery_cost||0),0);
  const marketingProductCost = marketingMaterialCost+marketingDeliveryCost;

  const operatingEntries = filteredEntries.filter(e => e.entry_type === 'expense' && e.category !== 'Achats matières');
  const fixedEntries = operatingEntries.filter(e => e.cost_nature === 'fixed');
  const fixedExpenses = fixedEntries.reduce((sum,e)=>sum+Number(e.amount||0),0);
  const rentExpenses = fixedEntries.filter(e=>e.category==='Loyer').reduce((sum,e)=>sum+Number(e.amount||0),0);
  const salaryExpenses = fixedEntries.filter(e=>e.category==='Salaires').reduce((sum,e)=>sum+Number(e.amount||0),0);
  const otherFixedExpenses = Math.max(0,fixedExpenses-rentExpenses-salaryExpenses);
  const variableExpenses = operatingEntries.filter(e => e.cost_nature !== 'fixed').reduce((sum,e)=>sum+Number(e.amount||0),0);
  const marketingExpenses = operatingEntries.filter(e=>e.category==='Marketing').reduce((sum,e)=>sum+Number(e.amount||0),0);
  const operatingExpenses = fixedExpenses + variableExpenses;
  const investments = filteredEntries.filter(e => e.entry_type === 'investment').reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const paidEntries = entries.filter(e => e.payment_status === 'paid' && inPeriod(e.paid_at || e.entry_date, dates));
  const cashIn = paidOrders.reduce((sum,row)=>sum+Number(row.total_amount||0),0);
  const cashOut = paidEntries.reduce((sum,e)=>sum+Number(e.amount||0),0);

  const contributionMargin = grossMargin-variableExpenses;
  const contributionRate = revenue>0?contributionMargin/revenue:0;
  const breakEvenRevenue = contributionRate>0?fixedExpenses/contributionRate:0;
  const marginRate = materialCost>0?grossMargin/materialCost*100:0;
  const markupRate = revenue>0?grossMargin/revenue*100:0;
  const days=Math.max(1,Math.round((new Date(`${dates.to||today()}T12:00:00`)-new Date(`${dates.from||dates.to||today()}T12:00:00`))/86400000)+1);
  const breakEvenDays=revenue>0&&breakEvenRevenue>0?Math.ceil(days*breakEvenRevenue/revenue):0;
  const pointMort=breakEvenDays?new Date(new Date(`${dates.from||dates.to||today()}T12:00:00`).getTime()+(breakEvenDays-1)*86400000):null;
  const operatingResult = channel==='all' ? grossMargin-operatingExpenses : null;

  return {
    revenue,discounts,productRevenue,productMargin,materialCost,
    deliveryRevenue,deliveryCost,freeDeliveryCost,deliveryNet,pendingDeliveryCost,pendingFreeDeliveryCost,grossMargin,
    marketingMaterialCost,marketingDeliveryCost,marketingProductCost,marketingExpenses,totalMarketingCost:channel==='all'?marketingProductCost+marketingExpenses:marketingProductCost,
    fixedExpenses,rentExpenses,salaryExpenses,otherFixedExpenses,variableExpenses,operatingExpenses,investments,
    contributionMargin,contributionRate,breakEvenRevenue,marginRate,markupRate,
    breakEvenDays,pointMort,periodDays:days,operatingResult,
    cashIn,cashOut,netCashFlow:channel==='all'?cashIn-cashOut:null,
    deliveredOrders:recognizedOrders.length,freeDeliveryOrders:recognizedOrders.filter(row=>row.free_delivery).length,
    marketingOrders:marketingOrders.length
  };
}

export function calculateMonthlyReport({ sales, orders, entries, month, now }) {
  const dates = reportMonthRange(month, now);
  const stats = calculateFinanceStats({ sales, orders, entries, dates, channel: 'all' });
  const purchases = getReceivedPurchases(entries.filter(entry => inPeriod(entry.entry_date, dates)));
  return { month, dates, stats, purchasesTotal: sumReceivedPurchases(purchases) };
}
