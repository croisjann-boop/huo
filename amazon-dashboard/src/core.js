import { DATA_END, dateBefore } from './mock-data.js';

export const FIELDS = ['revenue', 'units', 'adSpend', 'clicks', 'impressions', 'adRevenue', 'adOrders', 'desktopVisits', 'mobileVisits', 'refunds', 'target'];
export const DEFAULT_FILTERS = { days: '30', country: 'all', shop: 'all', category: 'all', category2: 'all', category3: 'all', role: 'director' };
export const DEFAULT_THRESHOLDS = { 达成率: 90, ACOS: 30, 退款率: 5, CTR: 0.3, CPC: 2, 推广占比: 18, 净销售额: 500, 销量: 5, 访客: 50, 展现: 1000, 花费: 300, 点击: 10 };
export const MAX_RULES = new Set(['ACOS', '退款率', 'CPC', '推广占比', '花费']);
export const PERCENT_METRICS = new Set(['TACOS','推广占比', '退款率', 'CTR', 'CVR', 'ACOS', '达成率']);
const MONEY_METRICS = new Set(['净销售额', '花费', 'CPC', '目标']);
const divide = (numerator, denominator, multiplier = 1) => denominator > 0 ? numerator / denominator * multiplier : null;

export function aggregate(rows) {
  const result=rows.reduce((result, row) => {
    for (const field of FIELDS) result[field] += row[field] ?? 0;
    return result;
  }, Object.fromEntries(FIELDS.map(field => [field, 0])));
  result.visitorsMissing=rows.length>0&&rows.every(r=>r.visitorsMissing||(r.desktopVisits==null&&r.mobileVisits==null));
  const monthly=rows.filter(r=>r.sessionsPeriod);
  if(monthly.length){
    const groups=new Map();for(const r of monthly){const key=JSON.stringify([r.shop,r.sku]);if(!groups.has(key))groups.set(key,{row:r,dates:new Set()});groups.get(key).dates.add(r.date);}
    let total=0,complete=true,known=0,missing=0;
    for(const {row,dates} of groups.values()){const period=row.sessionsPeriod,days=Math.round((Date.parse(period.end)-Date.parse(period.start))/86400000)+1;
      if(dates.size!==days||!dates.has(period.start)||!dates.has(period.end))complete=false;
      if(!Number.isFinite(row.monthlySessions)){missing++;continue;}known++;total+=row.monthlySessions;
    }
    result.visitorsMissing=!complete||known===0;result.visitorsIncomplete=missing;result.desktopVisits=complete&&known?total:null;result.mobileVisits=complete&&known?0:null;
  }
  if(monthly.length){
    const bySku=new Map();for(const r of monthly){const key=JSON.stringify([r.shop,r.sku]);if(!bySku.has(key))bySku.set(key,{r,dates:new Set()});bySku.get(key).dates.add(r.date);}
    let weighted=0,revenue=0,valid=true,known=0,zero=true,solo=null;
    for(const {r,dates} of bySku.values()){
      if(dates.size!==30||!dates.has('2026-11-01')||!dates.has('2026-11-30'))valid=false;
      if(!Number.isFinite(r.monthlyTacos))continue;known++;solo=r.monthlyTacos;weighted+=r.monthlyTacos*r.monthlyTacosRevenue;revenue+=r.monthlyTacosRevenue;zero=zero&&r.monthlyTacos===0;
    }
    result.sourceTacos=valid&&known?(known===1?solo:revenue>0?weighted/revenue:zero?0:null):null;
  }
  return result;
}

export function metrics(row) {
  return {
    净销售额: row.revenue, 销量: row.units,
    TACOS: row.sourceTacos??null,
    推广占比: divide(row.adSpend, row.revenue, 100),
    退款率: divide(row.refunds, row.units, 100),
    电脑端访客: row.desktopVisits, 手机端访客: row.mobileVisits,
    访客总计: row.visitorsMissing?null:row.desktopVisits + row.mobileVisits,
    广告展现: row.impressions, 点击: row.clicks, 花费: row.adSpend,
    CTR: divide(row.clicks, row.impressions, 100),
    CVR: divide(row.adOrders, row.clicks, 100),
    CPC: divide(row.adSpend, row.clicks),
    ACOS: divide(row.adSpend, row.adRevenue, 100),
    目标: row.target, 达成率: divide(row.revenue, row.target, 100),
  };
}

export const COUNTRY_CURRENCIES={'澳大利亚':'AUD','澳洲':'AUD','美国':'USD','加拿大':'CAD','英国':'GBP','德国':'EUR','法国':'EUR','意大利':'EUR','西班牙':'EUR','日本':'JPY','墨西哥':'MXN','阿联酋':'AED','沙特阿拉伯':'SAR'};
let displayCurrency='AUD';
export function currencyForCountry(country,countries=[]){
  if(country&&country!=='all')return COUNTRY_CURRENCIES[country]??'原币';
  const codes=[...new Set(countries.map(value=>COUNTRY_CURRENCIES[value]??'原币'))];
  return codes.length===1?codes[0]:codes.length>1?'多币种（未换算）':'原币';
}
export function setDisplayCurrency(value){displayCurrency=value;}
export function currentCurrency(){return displayCurrency;}
export function formatMetric(key, value) {
  if (!Number.isFinite(value)) return '—';
  return `${''}${value.toLocaleString('en-US', {
    maximumFractionDigits: PERCENT_METRICS.has(key) || MONEY_METRICS.has(key) ? 2 : 0,
  })}${PERCENT_METRICS.has(key) ? '%' : ''}`;
}

export function periodFor(filters, endDate = DATA_END) {
  if(filters.days==='custom'){
    const valid=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
    if(valid(filters.start)&&valid(filters.end)&&filters.start<=filters.end)return {start:filters.start,end:filters.end,days:Math.round((Date.parse(filters.end+'T00:00:00Z')-Date.parse(filters.start+'T00:00:00Z'))/86400000)+1};
  }
  const days = filters.days === 'month' ? Number(endDate.slice(-2)) : filters.days==='custom'?30:Number(filters.days);
  return { start: dateBefore(endDate, days - 1), end: endDate, days };
}

// 角色限制必须在数据筛选中生效，不能只依赖下拉框的禁用状态。
// 这里只提供前端角色预览；生产环境仍须由服务端鉴权。
export function filterRows(rows, filters, endDate = DATA_END) {
  const period = periodFor(filters, endDate);
  return filterScopeRows(rows, filters).filter(row => row.date >= period.start && row.date <= period.end);
}
export function filterScopeRows(rows, filters) {
  const match=(value,actual)=>!value||value==='all'||(Array.isArray(value)?!value.length||value.includes(actual):value===actual);
  return rows.filter(row => (filters.role === 'director' || row.country === '美国')
    && (filters.role !== 'manager' || row.shop === '北美旗舰店')
    && (filters.country === 'all' || row.country === filters.country)
    && (filters.shop === 'all' || row.shop === filters.shop)
    && match(filters.category,row.category1)
    && match(filters.category2,row.category2)
    && match(filters.category3,row.category3));
}

export function groupRows(rows, key) {
  const groups = new Map();
  for (const row of rows) {
    const name = row[key];
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row);
  }
  return [...groups].map(([name, raw]) => ({ name, ...aggregate(raw), raw }));
}

export function validateThresholds(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const result = {};
  for (const key of Object.keys(DEFAULT_THRESHOLDS)) {
    const value = input[key];
    if (value === '' || value === null || typeof value === 'boolean' || !Number.isFinite(Number(value)) || Number(value) < 0) return null;
    result[key] = Number(value);
  }
  return result;
}

export function flags(row, thresholds) {
  const values = metrics(row);
  return Object.entries(thresholds).filter(([key, threshold]) => {
    const value = values[key === '访客' ? '访客总计' : key === '展现' ? '广告展现' : key];
    if (!Number.isFinite(value)) return false;
    return MAX_RULES.has(key) ? value > threshold : value < threshold;
  }).map(([key]) => key);
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

export function csvCell(value) {
  let text = String(value ?? '');
  // 导出维度文本时，阻止电子表格将其作为公式执行。
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function toCsv(rows) {
  return '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
}
