import { localSkuLabel } from './views.js';
import { currencyForCountry, setDisplayCurrency, currentCurrency } from './core.js';
import { REAL_AU_DATA } from './real-au-data.js';
import { visitorTargetKey, visitorTargetValue } from './sku-view.js';
import { CATEGORY_CATALOG } from './category-data.js';
import { validateTargetCsv, applyTargetRecords } from './target-import.js';
import { escapeHtml } from './core.js';
import { skuRuleKey } from './sku-alerts.js';
import { DATA_END, STORES, createMockRows, createMockTargetPlan, createHealthyMockRows, createHealthyTargetPlan } from './mock-data.js';
import { DEFAULT_FILTERS, DEFAULT_THRESHOLDS, aggregate, filterRows, filterScopeRows, periodFor, metrics, groupRows, flags, toCsv, validateThresholds } from './core.js';
import { PAGES, DETAIL_KEYS, PRODUCT_KEYS, SKU_DETAIL_KEYS, AD_TYPES, dimensionKey, matchingProducts, renderPage, table } from './views.js';
import { loadThresholds, loadFrequency, readSetting, writeSetting } from './storage.js';
import { DEFAULT_KNOWLEDGE_FILTERS, KNOWLEDGE_COLUMNS, KNOWLEDGE_STRATEGIES, filterKnowledgeStrategies, renderKnowledgeResults } from './knowledge.js';
import { KNOWLEDGE_DATA } from './knowledge-data.js';
import { createSkuModels, normalizeSkuSettings, validSkuCycle, validateSkuRule, evaluateSkuWarning, visibleSkuModels, SKU_LIGHT_LABELS } from './sku-alerts.js';
import { renderSkuSummary, renderSkuResults, renderSkuRuleDialog, renderSkuRulePreview } from './sku-view.js';

const $ = id => document.getElementById(id);
const rows = REAL_AU_DATA.rows;
const skuTargetPlan = REAL_AU_DATA.plans;
let targetRecords = [];
try { const saved=readSetting('amz-au-real-targets-v1',[]);if(Array.isArray(saved)&&saved.length)targetRecords=validateTargetCsv(toCsv([['店铺','SKU','周期开始','周期结束','销售额目标','销量目标','访客目标'],...saved.map(r=>[r.shop,r.sku,r.start,r.end,r.target,r.unitsTarget??'',r.visitsTarget??''])]),rows).records;}catch{}

const savedSkuSettings = normalizeSkuSettings(readSetting('amz-au-real-sku-rules-v1', null));
const state = { page: window.location.hash === '#ad-supervision'?8:window.location.hash === '#advertising-knowledge' ? 7 : window.location.hash === '#sku-details' ? 3 : 0, dimension: '国家', level: 1, query: '', filters: { ...DEFAULT_FILTERS }, thresholds: loadThresholds(), frequency: loadFrequency(), knowledgeTab: 'strategies', knowledgeFilters: { ...DEFAULT_KNOWLEDGE_FILTERS }, skuCycle:savedSkuSettings.cycle,skuRules:savedSkuSettings.rules,skuModels:[],skuLight:'all',remediationRecords:readSetting('amz-draft-remediation-v1',{})??{},parentSalesTargets:readSetting('amz-au-real-parent-sales-v1',{})??{},parentVisitorTargets:readSetting('amz-au-real-parent-visitors-v1',{})??{},revenueTargets:readSetting('amz-au-real-revenue-targets-v1',{})??{},salesTargets:readSetting('amz-au-real-sales-targets-v1',{})??{},visitorTargets:readSetting('amz-au-real-visitor-targets-v1',{})??{} };
// 首次升级时迁移旧目标；已存在的统一记录优先，旧存储保留以便回退。
if(readSetting('amz-au-real-targets-v1',null)===null){
  let migrated=[...targetRecords];
  const legacy=[...Object.entries(state.skuRules).map(([key,value])=>[key,value.target]),...Object.entries(state.revenueTargets)];
  for(const [key,target] of legacy){try{const [shop,sku,start,end]=JSON.parse(key);if(!Number.isFinite(target)||target<=0)continue;
    if(migrated.some(r=>r.shop===shop&&r.sku===sku&&r.start<=end&&r.end>=start))continue;
    const candidate=validateTargetCsv(toCsv([['店铺','SKU','周期开始','周期结束','销售额目标','销量目标','访客目标'],[shop,sku,start,end,target,state.salesTargets[key]??'',state.visitorTargets[key]??'']]),rows,migrated);migrated=candidate.merged;
  }catch{}}
  if(writeSetting('amz-au-real-targets-v1',migrated))targetRecords=migrated;
}
function saveUnifiedTarget(item,patch){
  const cycle=item.cycle,old=targetRecords.find(r=>r.shop===item.shop&&r.sku===item.name&&r.start===cycle.start&&r.end===cycle.end);
  const record={...old,shop:item.shop,sku:item.name,start:cycle.start,end:cycle.end,target:item.target,...patch};
  const result=validateTargetCsv(toCsv([['店铺','SKU','周期开始','周期结束','销售额目标','销量目标','访客目标'],[record.shop,record.sku,record.start,record.end,record.target,record.unitsTarget??'',record.visitsTarget??'']]),rows,targetRecords);
  if(!writeSetting('amz-au-real-targets-v1',result.merged))throw Error('浏览器无法保存目标');
  targetRecords=result.merged;
  if(state.skuRules[item.ruleKey]){state.skuRules[item.ruleKey].target=record.target;persistSkuSettings();}
}
let toastTimer;
function toast(message) {
  clearTimeout(toastTimer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4000);
}
function refreshFilters() {
  const filter = state.filters;
  const currentPeriod=periodFor(filter);
  $('custom-date-form').hidden=filter.days!=='custom';
  $('custom-start').value=currentPeriod.start;
  $('custom-end').value=currentPeriod.end;
  $('custom-date-error').hidden=true;
  if (filter.role !== 'director') filter.country = '美国';
  if (filter.role === 'manager') filter.shop = '北美旗舰店';
  const stores = [{country:'澳大利亚',name:'美亚9-AU'}].filter(store => filter.country === 'all' || store.country === filter.country);
  if (filter.shop !== 'all' && !stores.some(store => store.name === filter.shop)) filter.shop = 'all';
  $('country').replaceChildren(...[{ value: 'all', label: '全部国家' }, ...[{country:'澳大利亚',name:'美亚9-AU'}].map(store => ({ value: store.country, label: store.country }))].map(item => new Option(item.label, item.value)));
  $('shop').replaceChildren(new Option('全部店铺', 'all'), ...stores.map(store => new Option(store.name, store.name)));
  const categoryMatch=(value,name)=>value==='all'||!value?.length||(Array.isArray(value)?value.includes(name):value===name);
  for(const [index,id] of ['category','category2','category3'].entries()){
    const names=[...new Set([...CATEGORY_CATALOG.paths,...REAL_AU_DATA.rows.slice(0).filter((r,i)=>i%30===0).map(r=>[r.category1,r.category2,r.category3])].filter(path=>(index<1||categoryMatch(filter.category,path[0]))&&(index<2||categoryMatch(filter.category2,path[1]))).map(path=>path[index]).filter(Boolean))];
    if(Array.isArray(filter[id])){filter[id]=filter[id].filter(x=>names.includes(x));if(!filter[id].length)filter[id]='all';}else if(filter[id]!=='all'&&!names.includes(filter[id]))filter[id]='all';
    $(id).replaceChildren(new Option(`全部${['一级','二级','三级'][index]}品类`,'all'),...names.map(name=>new Option(name,name)));
  }
  for (const key of Object.keys(DEFAULT_FILTERS)) { if($(key)&&!['category','category2','category3'].includes(key))$(key).value = filter[key]; }
  for(const id of ['category','category2','category3']){
    const select=$(id);select.hidden=true;
    select.parentElement.querySelector('.category-picker')?.remove();
    const picker=document.createElement('details');picker.className='category-picker';
    const summary=document.createElement('summary'),chosen=Array.isArray(filter[id])?filter[id]:filter[id]==='all'?[]:[filter[id]];
    summary.textContent=chosen.length?chosen.join('、'):'全部品类';summary.title=chosen.length?chosen.join('、'):'全部品类';summary.setAttribute('aria-label',chosen.length?'已选品类：'+chosen.join('、'):'全部品类');picker.append(summary);
    const box=document.createElement('div');box.className='category-picker-box';
    const search=document.createElement('input');search.type='search';search.placeholder='搜索品类名称';search.setAttribute('aria-label',id+' 搜索品类');box.append(search);
    const clear=document.createElement('button');clear.type='button';clear.textContent='清空选择';clear.onclick=()=>{state.filters[id]='all';if(id==='category')state.filters.category2='all';if(id!=='category3')state.filters.category3='all';render();};box.append(clear);
    const list=document.createElement('div');list.className='category-picker-list';
    for(const option of [...select.options].filter(o=>o.value!=='all')){
      const label=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.value=option.value;check.checked=chosen.includes(option.value);label.append(check,document.createTextNode(option.text));list.append(label);
      check.onchange=()=>{const listTop=list.scrollTop,pageX=window.scrollX,pageY=window.scrollY,searchText=search.value;const values=[...list.querySelectorAll('input:checked')].map(x=>x.value);state.filters[id]=values.length?values:'all';if(id==='category')state.filters.category2='all';if(id!=='category3')state.filters.category3='all';render();const reopened=$(id).parentElement.querySelector('details');reopened.open=true;const input=reopened.querySelector('input[type=search]');input.value=searchText;input.dispatchEvent(new Event('input'));reopened.querySelector('.category-picker-list').scrollTop=listTop;const focused=[...reopened.querySelectorAll('input[type=checkbox]')].find(element=>element.value===check.value);focused?.focus({preventScroll:true});window.scrollTo({left:pageX,top:pageY,behavior:'instant'});};
    }
    search.oninput=()=>{for(const label of list.children)label.hidden=!label.textContent.toLowerCase().includes(search.value.trim().toLowerCase());};box.append(list);picker.append(box);select.parentElement.append(picker);
  }
  $('country').disabled = filter.role !== 'director';
  $('shop').disabled = filter.role === 'manager';
}
function render() {
  refreshFilters();
  setDisplayCurrency(currencyForCountry(state.filters.country,filterScopeRows(rows,state.filters).map(r=>r.country)));
  const filtered = filterRows(applyTargetRecords(rows,targetRecords), state.filters);
  state.overviewSnapshots=filterScopeRows(REAL_AU_DATA.overviewSnapshots??[],state.filters);
  const period = periodFor(state.filters);
  $('title').textContent = PAGES[state.page];
  $('crumb').textContent = PAGES[state.page];
  const isKnowledge = state.page === 7;
  const isSupervision=state.page===8;
  $('period').textContent = isKnowledge ? '投放策略、经营分类与 AMC 人群手册' : `${period.start} — ${period.end} · ${period.days} 天 · AUD`;
  $('sales-filters').hidden = isKnowledge||isSupervision;
  $('sales-footnote').hidden = isKnowledge||isSupervision;
  $('data-badge').textContent = isKnowledge ? 'Excel 广告知识库' : '● 11月实际数据 · AUD';
  $('nav').innerHTML = PAGES.map((page,index)=>({page,index})).filter(item=>item.index!==2).map(({page,index},navIndex) => `<button type="button" data-page="${index}" ${state.page === index ? 'class="active" aria-current="page"' : ''}><span class="nav-index">0${navIndex + 1}</span>${page}</button>`).join('');
  if (state.page === 3||state.page===8) refreshSkuModels();
  $('content').innerHTML = renderPage(filtered, state, period);
  if(state.page!==7)$('content').innerHTML=$('content').innerHTML.replace(/\b(?:AUD|USD)\b/g,currentCurrency());
  $('period').textContent=$('period').textContent.replace(/\b(?:AUD|USD)\b/g,currentCurrency());
  if(isSupervision){$('period').textContent='广告操作日志：2026-12-14 — 2026-12-16 · 原表 AU 时间';$('data-badge').textContent='整改监督 · 模拟关联';}
  $('export').hidden = state.page > 4;
  $('export').disabled = state.page === 3 ? !visibleSkuModels(state.skuModels,state.query,state.skuLight).length : !filtered.length;
}
function refreshSkuModels() {
  state.skuModels = createSkuModels(filterScopeRows(applyTargetRecords(rows,targetRecords),state.filters),filterRows(applyTargetRecords(rows,targetRecords),state.filters),state.skuCycle,Object.fromEntries(Object.entries(state.skuRules).map(([key,rule])=>{const [shop,sku,start,end]=JSON.parse(key);const record=targetRecords.find(r=>r.shop===shop&&r.sku===sku&&r.start===start&&r.end===end);return [key,record?{...rule,target:record.target}:rule];})),applyTargetRecords(skuTargetPlan,targetRecords),DATA_END);
  state.skuModels.forEach(item=>{item.realData=true;item.monthlyVisitors=metrics(item.sales).访客总计;const parentSalesPlan=REAL_AU_DATA.parentSalesPlan?.[item.product];if(parentSalesPlan&&item.cycle.start===parentSalesPlan.period.start&&item.cycle.end===parentSalesPlan.period.end){const parentKey=JSON.stringify([item.shop,item.product,item.cycle.start,item.cycle.end]);state.parentSalesTargets[parentKey]=parentSalesPlan.target;}const parentVisitorPlan=REAL_AU_DATA.parentVisitorPlan?.[item.product];if(parentVisitorPlan&&item.cycle.start===parentVisitorPlan.period.start&&item.cycle.end===parentVisitorPlan.period.end){const parentKey=JSON.stringify([item.shop,item.product,item.cycle.start,item.cycle.end]);state.parentVisitorTargets[parentKey]=Math.round(parentVisitorPlan.target);}const key=visitorTargetKey(item,state),record=targetRecords.find(r=>r.shop===item.shop&&r.sku===item.name&&r.start===item.cycle.start&&r.end===item.cycle.end);state.revenueTargets[key]=item.target;const planned=REAL_AU_DATA.targets.find(t=>t.sku===item.name);if(item.cycle.start==='2026-11-01'&&item.cycle.end==='2026-11-30'&&planned&&Number.isFinite(planned.units))state.salesTargets[key]=planned.units;if(record){if(record.unitsTarget!==undefined)state.salesTargets[key]=record.unitsTarget;else delete state.salesTargets[key];if(record.visitsTarget!==undefined)state.visitorTargets[key]=record.visitsTarget;else delete state.visitorTargets[key];}item.importedTarget=targetRecords.some(r=>r.shop===item.shop&&r.sku===item.name&&r.start<=item.cycle.end&&r.end>=item.cycle.start);});
}
function refreshSkuDetails() {
  if(state.selectedParent){render();return;}
  refreshSkuModels();
  $('sku-summary').innerHTML = renderSkuSummary(state);
  $('products').innerHTML = renderSkuResults(state,SKU_DETAIL_KEYS);
  $('export').disabled = !visibleSkuModels(state.skuModels,state.query,state.skuLight).length;
}
function persistSkuSettings() {
  return writeSetting('amz-au-real-sku-rules-v1',{version:1,cycle:state.skuCycle,rules:state.skuRules});
}
function resetFilters() {
  // 保留当前预览角色；重置不会扩大店长或副总监的数据范围。
  state.filters = { ...DEFAULT_FILTERS, role: state.filters.role };
  state.query = '';state.searchDraft=undefined;
  state.skuLight = 'all';
  render();
}
for (const key of Object.keys(DEFAULT_FILTERS)) {
  if(!$(key))continue;
  $(key).addEventListener('change', event => {
    if(key==='days'&&event.target.value==='custom'){const period=periodFor(state.filters);state.filters.start=period.start;state.filters.end=period.end;}
    state.filters[key] = event.target.value;
    if(key==='category'){state.filters.category2='all';state.filters.category3='all';}
    if(key==='category2')state.filters.category3='all';
    if (key === 'role') {
      state.filters.country = state.filters.role === 'director' ? 'all' : '美国';
      state.filters.shop = state.filters.role === 'manager' ? '北美旗舰店' : 'all';
    }
    render();
  });
}
$('custom-date-form').addEventListener('submit',event=>{
  event.preventDefault();const start=$('custom-start').value,end=$('custom-end').value;
  if(!start||!end||start>end){$('custom-date-error').hidden=false;return;}
  state.filters={...state.filters,days:'custom',start,end};render();
});
$('reset-filters').addEventListener('click', resetFilters);
$('nav').addEventListener('click', event => {
  const button = event.target.closest('[data-page]');
  if (!button) return;
  state.page = Number(button.dataset.page);
  if (['#advertising-knowledge','#sku-details','#ad-supervision'].includes(window.location.hash) || [3,7,8].includes(state.page)) {
    try { history.replaceState(null, '', state.page===8?'#ad-supervision':state.page === 7 ? '#advertising-knowledge' : state.page === 3 ? '#sku-details' : window.location.pathname + window.location.search); } catch { /* 本地文件浏览器可能限制 history API。 */ }
  }
  render();
  $('title').setAttribute('tabindex', '-1');
  $('title').focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'instant' });
});
$('content').addEventListener('click', event => {
 if(event.target.closest('[data-confirm-sku-search]')){state.query=($('search')?.value??'').trim();state.searchDraft=state.query;refreshSkuDetails();return;}
 const review=event.target.closest('[data-review-sku]');if(review){state.reviewSku=review.dataset.reviewSku;render();document.getElementById('remediation-detail')?.scrollIntoView({block:'start',behavior:'smooth'});return;}
 if(event.target.closest('[data-close-review]')){state.reviewSku=null;render();return;}
 const remediationFilter=event.target.closest('[data-remediation-filter]');if(remediationFilter){state.remediationFilter=remediationFilter.dataset.remediationFilter;render();return;}

  if(event.target.closest('[data-action=back-to-parents]')){state.selectedParent=null;state.query='';state.searchDraft=undefined;render();window.scrollTo({top:0});return;}
  const childLight=event.target.closest('[data-parent-light]');if(childLight){state.selectedParent=childLight.dataset.parentKey;state.childType=childLight.dataset.parentLight||'all';state.query='';state.searchDraft=undefined;render();window.scrollTo({top:0});return;}
  const parentToggle=event.target.closest('[data-parent-toggle]');if(parentToggle){state.selectedParent=parentToggle.dataset.parentToggle;state.childType='problem';state.query='';state.searchDraft=undefined;render();window.scrollTo({top:0});return;}
  const analysisButton=event.target.closest('[data-analysis-type]');if(analysisButton){state.analysisSelection=analysisButton.dataset.analysisType==='close'?null:{type:analysisButton.dataset.analysisType,value:analysisButton.dataset.analysisValue};render();document.getElementById('analysis-drilldown')?.scrollIntoView({block:'start',behavior:'smooth'});return;}
  const targetAction=event.target.closest('[data-action]')?.dataset.action;
  if(targetAction==='import-targets'){openTargetImport();return;}
  if(targetAction==='target-template'){downloadTargetTemplate();return;}
  const skuLight = event.target.closest('[data-sku-light]')?.dataset.skuLight;
  if (skuLight) { state.skuLight=skuLight; refreshSkuDetails(); return; }
  const skuId = event.target.closest('[data-sku-rule]')?.dataset.skuRule;
  if (skuId) {
    const item=state.skuModels.find(model=>model.id===skuId);
    if (item) { $('sku-rule-dialog').innerHTML=renderSkuRuleDialog(item); $('sku-rule-dialog').innerHTML=$('sku-rule-dialog').innerHTML.replace(/\b(?:AUD|USD)\b/g,currentCurrency()); $('sku-rule-dialog').showModal(); }
    return;
  }
  const knowledgeTab = event.target.closest('[data-knowledge-tab]')?.dataset.knowledgeTab;
  if (knowledgeTab) { state.knowledgeTab = knowledgeTab; render(); return; }
  const knowledgePage = event.target.closest('[data-knowledge-page]')?.dataset.knowledgePage;
  if (knowledgePage) {
    state.knowledgeFilters.page = Number(knowledgePage);
    $('knowledge-results').innerHTML = renderKnowledgeResults(state.knowledgeFilters);
    $('knowledge-results').scrollIntoView({ block: 'start' });
    return;
  }
  const copyRow = event.target.closest('[data-copy-strategy]')?.dataset.copyStrategy;
  if (copyRow) {
    const strategy = KNOWLEDGE_STRATEGIES.find(row => row.row === Number(copyRow));
    if (strategy) navigator.clipboard?.writeText(strategy.J).then(() => toast('广告组名已复制')).catch(() => toast('浏览器不允许复制，请选中广告组名手动复制'));
    if (!navigator.clipboard) toast('浏览器不支持复制，请选中广告组名手动复制');
    return;
  }
  const imageId = event.target.closest('[data-knowledge-image]')?.dataset.knowledgeImage;
  if (imageId) {
    const source = imageId === 'naming' ? KNOWLEDGE_DATA.namingImage : KNOWLEDGE_DATA.images[imageId];
    if (source) {
      $('knowledge-zoom-image').src = source;
      $('knowledge-zoom-image').alt = event.target.closest('[data-knowledge-image]').querySelector('img').alt;
      $('knowledge-image-dialog').showModal();
    }
    return;
  }
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'close-sku-rule') { $('sku-rule-dialog').close(); return; }
  if (action === 'reset-sku-rule') {
    const item=state.skuModels.find(model=>model.id===$('sku-rule-form').dataset.skuId);
    if (!item) return;
    delete state.skuRules[item.ruleKey];
    const saved=persistSkuSettings();
    $('sku-rule-dialog').close();
    render();
    toast(saved?'已恢复该 SKU 当前周期的默认规则':'默认规则已恢复；浏览器不允许保存，仅本次有效');
    return;
  }
  if (action === 'close-knowledge-image') { $('knowledge-image-dialog').close(); return; }
  if (action === 'reset-knowledge') { state.knowledgeFilters = { ...DEFAULT_KNOWLEDGE_FILTERS }; render(); return; }
  if (action === 'export-knowledge') { exportKnowledgeCsv(); return; }
  if (action === 'diagnose') { state.page = 4; render(); }
  if (action === 'reset-filters') resetFilters();
  if (action === 'reset-thresholds') {
    state.thresholds = { ...DEFAULT_THRESHOLDS };
    const saved = writeSetting('amz-threshold', state.thresholds);
    render();
    toast(saved ? '已恢复并保存默认标准' : '已恢复默认标准；浏览器不允许保存，仅本次有效');
  }
  const dimension = event.target.closest('[data-dimension]')?.dataset.dimension;
  if (dimension) { state.dimension = dimension; const level=event.target.closest('[data-category-level]')?.dataset.categoryLevel;if(level)state.level=Number(level);render(); }
});
$('content').addEventListener('change', event => {
 if(event.target.id==='ad-log-range'){state.adLogRange=event.target.value;render();return;}
 if(event.target.id==='ad-log-operator'){state.adLogOperator=event.target.value;render();return;}
 if(event.target.id==='ad-log-kind'){state.adLogKind=event.target.value;render();return;}
  if(event.target.id==='child-issue-type'){state.childType=event.target.value;render();return;}
  if(event.target.hasAttribute('data-parent-sales')){
    const raw=event.target.value,value=Number(raw),key=event.target.dataset.parentSales;
    if(raw!==''&&(!/^\d+$/.test(raw)||!Number.isSafeInteger(value))){toast('父体销量目标请输入非负整数');return;}
    const next={...state.parentSalesTargets};if(raw==='')delete next[key];else next[key]=value;
    if(!writeSetting('amz-au-real-parent-sales-v1',next)){toast('保存失败');return;}
    state.parentSalesTargets=next;toast('父体销量目标已保存，不影响红黄绿灯');return;
  }
  if(event.target.hasAttribute('data-parent-visitor')){
    const raw=event.target.value,value=Number(raw),key=event.target.dataset.parentVisitor;
    if(raw!==''&&(!/^\d+$/.test(raw)||!Number.isSafeInteger(value)||value<=0)){toast('父体访客目标请输入正整数');return;}
    const next={...state.parentVisitorTargets};if(raw==='')delete next[key];else next[key]=value;
    if(!writeSetting('amz-au-real-parent-visitors-v1',next)){toast('保存失败');return;}
    state.parentVisitorTargets=next;const scroll=$('products').querySelector('.scroll').scrollLeft;refreshSkuDetails();$('products').querySelector('.scroll').scrollLeft=scroll;toast('父体访客目标已保存；销售灯色不受影响');return;
  }
  const targetInput=event.target.closest('[data-revenue-target],[data-sales-target],[data-visitor-target]');
  if(targetInput){
    const id=targetInput.dataset.revenueTarget??targetInput.dataset.salesTarget??targetInput.dataset.visitorTarget,item=state.skuModels.find(x=>x.id===id);if(!item)return;
    const revenue=targetInput.hasAttribute('data-revenue-target'),field=revenue?'target':targetInput.hasAttribute('data-sales-target')?'unitsTarget':'visitsTarget',raw=targetInput.value,value=Number(raw);
    if(revenue?(!/^\d+(\.\d{1,2})?$/.test(raw)||value<=0):raw!==''&&(!/^\d+$/.test(raw)||!Number.isSafeInteger(value))){toast('销售额须大于 0 且最多两位小数；数量目标须为非负整数');refreshSkuDetails();return;}
    try{saveUnifiedTarget(item,{[field]:raw===''?undefined:value});const scroll=$('products').querySelector('.scroll').scrollLeft;refreshSkuDetails();$('products').querySelector('.scroll').scrollLeft=scroll;toast('统一目标已保存并重算');}catch(error){toast(error.message);refreshSkuDetails();}return;
  }
  if (event.target.id === 'level') { state.level = Number(event.target.value); render(); }
});
$('content').addEventListener('input', event => {
 if(event.target.id==='ad-log-search'){const value=event.target.value,pos=event.target.selectionStart;state.adLogQuery=value;render();const input=$('ad-log-search');input.focus();input.setSelectionRange(pos,pos);return;}
  const skuForm=event.target.closest('#sku-rule-form');
  if (skuForm) {
    const item=state.skuModels.find(model=>model.id===skuForm.dataset.skuId);
    const rule=validateSkuRule(Object.fromEntries(new FormData(skuForm)));
    $('sku-rule-error').hidden=true;
    if (item && rule) {
      const preview=evaluateSkuWarning({actual:item.actual,cycle:item.cycle,asOf:item.asOf,dataComplete:item.dataComplete,...rule});
      $('sku-rule-preview').innerHTML=renderSkuRulePreview({...item,...rule,...preview});
    } else $('sku-rule-preview').textContent='请输入正数目标，且绿灯下限必须高于黄灯下限。';
    return;
  }
  if (event.target.id === 'knowledge-search') {
    state.knowledgeFilters.query = event.target.value;
    state.knowledgeFilters.page = 1;
    $('knowledge-results').innerHTML = renderKnowledgeResults(state.knowledgeFilters);
    return;
  }
  if (event.target.id !== 'search') return;
  state.searchDraft = event.target.value;
});
$('content').addEventListener('submit', event => {
  event.preventDefault();
  if(event.target.id==='remediation-form'){
    const values=Object.fromEntries(new FormData(event.target)),key=event.target.dataset.key;
    for(const k of Object.keys(values))values[k]=values[k].trim();
    if(!values.owner||!values.action||!values.deadline){toast('请填写负责人、具体动作和完成期限');return;}
    if(['review','closed'].includes(values.status)&&(!values.reviewDate||!values.evidence)){toast('待复查或已复查须填写证据说明与复查日期');return;}
    if(values.status==='closed'&&!values.result){toast('关闭前必须填写复查结果');return;}
    const old=state.remediationRecords[key]??{},history=[...(old.history??[]),{...values,time:new Date().toISOString()}];
    const next={...state.remediationRecords,[key]:{...values,history}};
    if(!writeSetting('amz-draft-remediation-v1',next)){toast('保存失败');return;}
    state.remediationRecords=next;render();document.getElementById('remediation-detail')?.scrollIntoView({block:'start'});toast('整改记录已保存；销售灯色保持原判定');return;
  }
  if(event.target.id==='ad-log-date-form'){const dates=Object.fromEntries(new FormData(event.target));if(!validSkuCycle(dates)){toast('请输入有效日期，结束日期不能早于开始日期');return;}state.adLogRange='custom';state.adLogStart=dates.start;state.adLogEnd=dates.end;render();return;}
  if (event.target.id === 'sku-cycle-form') {
    const cycle=Object.fromEntries(new FormData(event.target));
    if (!validSkuCycle(cycle)) { toast('请输入有效周期，结束日期不能早于开始日期'); return; }
    state.skuCycle={start:cycle.start,end:cycle.end};
    const saved=persistSkuSettings();
    render();
    toast(saved?'预警周期已保存，所有 SKU 已重算':'预警周期已应用；浏览器不允许保存，仅本次有效');
    return;
  }
  if (event.target.id === 'sku-rule-form') {
    const item=state.skuModels.find(model=>model.id===event.target.dataset.skuId);
    const rule=validateSkuRule(Object.fromEntries(new FormData(event.target)));
    if (!item || !rule) { $('sku-rule-error').hidden=false; $('sku-rule-error').textContent='保存失败：目标必须大于 0，绿灯下限必须高于黄灯下限，且所有值必须有效。'; return; }
    try{saveUnifiedTarget(item,{target:rule.target});}catch(error){toast(error.message);return;}
    state.skuRules[item.ruleKey]=rule;
    const saved=persistSkuSettings();
    $('sku-rule-dialog').close();
    render();
    toast(saved?`${item.name} 当前周期规则已保存，预警已重算`:'预警已重算；浏览器不允许保存，仅本次有效');
    return;
  }
  if (event.target.id === 'threshold-form') {
    const values = validateThresholds(Object.fromEntries(new FormData(event.target)));
    if (!values) { toast('请输入完整、有效且不小于 0 的标准'); return; }
    state.thresholds = values;
    const saved = writeSetting('amz-threshold', values);
    render();
    toast(saved ? '诊断标准已保存，报告已更新' : '报告已更新；浏览器不允许保存，仅本次有效');
  }
  if (event.target.id === 'frequency-form') {
    state.frequency = new FormData(event.target).get('frequency');
    toast(writeSetting('amz-frequency', state.frequency) ? '演示设置已保存，不会触发实际同步' : '浏览器不允许保存，此设置仅本次有效');
  }
});

function exportCsv() {
  let filtered = filterRows(applyTargetRecords(rows,targetRecords), state.filters);
  if (!filtered.length && state.page !== 3) return;
  let header, body;
  if (state.page === 3) {
    refreshSkuModels();
    let items=visibleSkuModels(state.skuModels,state.query,state.selectedParent?'all':state.skuLight);
    if(state.selectedParent)items=items.filter(item=>JSON.stringify([item.shop,item.product])===state.selectedParent).filter(item=>!state.childType||state.childType==='problem'?item.light!=='green':state.childType==='all'||item.light===state.childType);
    if (!items.length) return;
    header=['规划SKU','澳洲MSKU','商品名','ASIN','店铺','预警灯色','判断说明','周期开始','周期结束','数据截止','周期已完成额 AUD','整周期目标 AUD','周期完成率 %','时间进度 %','进度达成比 %','已过天数','周期总天数','绿灯下限 %','黄灯下限 %','规则来源',...SKU_DETAIL_KEYS.map(key=>state.selectedParent&&key==='推广占比'?'TACOS':key).flatMap(key=>key==='净销售额'?['销售额目标 AUD','净销售额']:key==='销量'?['销量目标','销量']:key==='访客总计'?(state.selectedParent?['访客总计']:['访客目标','访客总计','访客差额']):key)];
    body=items.map(item=>[item.name,item.displaySku??item.name,item.product,item.asin,item.shop,SKU_LIGHT_LABELS[item.light],item.reason,item.cycle.start,item.cycle.end,item.asOf,item.actual,item.target,Number.isFinite(item.completion)?item.completion*100:null,item.progress*100,item.pace,item.elapsedDays,item.totalDays,item.greenMin,item.yellowMin,item.customRule?'该 SKU 自定义':'默认规则与模拟日目标计划',...SKU_DETAIL_KEYS.map(key=>state.selectedParent&&key==='推广占比'?'TACOS':key).flatMap(key=>{const actual=metrics(item.sales)[key];if(key==='净销售额')return [state.revenueTargets[visitorTargetKey(item,state)]??null,actual];if(key==='销量')return [state.salesTargets[visitorTargetKey(item,state)]??null,actual];if(key!=='访客总计')return [actual];if(state.selectedParent)return [actual];const target=visitorTargetValue(item,state);return [target,actual,target===null?null:actual-target];})]);
  } else if (state.page === 2) {
    header = ['广告类型', '类型说明', '花费 AUD', '占比 %'];
    body = AD_TYPES.map(type => [type.name, type.label, aggregate(filtered).adSpend * type.share, type.share * 100]);
  } else {
    const detail = state.page !== 1;
    const keys = detail ? PRODUCT_KEYS : DETAIL_KEYS;
    let groups = detail ? matchingProducts(filtered, state.page === 3 ? state.query : '') : groupRows(filtered, 'country');
    if (state.page === 4) groups = groups.filter(row => flags(row, state.thresholds).length);
    header = ['维度', ...(detail ? ['商品名', 'ASIN', '店铺'] : []), ...keys, ...(detail ? ['异常判断'] : [])];
    body = groups.map(row => [detail?localSkuLabel(row):row.name, ...(detail ? [row.raw[0].category3, row.raw[0].asin, row.raw[0].shop] : []), ...keys.map(key => metrics(row)[key]), ...(detail ? [flags(row, state.thresholds).join('、') || '正常'] : [])]);
  }
  const period = periodFor(state.filters);
  const scope = [`日期=${period.start}至${period.end}`, `国家=${state.filters.country}`, `店铺=${state.filters.shop}`, `一级品类=${state.filters.category}`, `二级品类=${state.filters.category2}`, `三级品类=${state.filters.category3}`, `身份=${state.filters.role}`, '11月实际数据；金额 AUD；比例单位 %'];
  if (state.page === 3) scope.push(`预警周期=${state.skuCycle.start}至${state.skuCycle.end}`,`预警灯色筛选=${state.skuLight}`,`搜索=${state.query}`);
  const blob = new Blob([toCsv([scope, header, ...body]).replace(/\bAUD\b/g,currentCurrency())], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `亚马逊看板-${PAGES[state.page]}-${period.start}-${period.end}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('CSV 已导出，金额为 AUD，比例为百分数');
}

function exportKnowledgeCsv() {
  const strategies = filterKnowledgeStrategies(state.knowledgeFilters);
  if (!strategies.length) return;
  const matrix = [
    ['来源文件', KNOWLEDGE_DATA.source.filename, '工作表', '群爆款列表'],
    [...KNOWLEDGE_COLUMNS.map(([, title]) => title), '原表行号'],
    ...strategies.map(row => [...KNOWLEDGE_COLUMNS.map(([key]) => row[key] ?? ''), row.row]),
  ];
  const url = URL.createObjectURL(new Blob([toCsv(matrix)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `广告知识-投放策略-${strategies.length}条.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`已导出 ${strategies.length} 条策略，包含全部字段和原表行号`);
}
$('export').addEventListener('click', exportCsv);
render();

// 两个看板共享按店铺、SKU 和周期保存的目标计划。
$('sales-footnote').textContent='澳大利亚 2026年11月实际销量和销售额；币种 AUD，不再扣退款。无销售记录的规划 SKU 按零销量计；访客取 Sessions-Total，仅提供11月整月；部分日期缺少日访客明细，广告数据未接入。';
const targetDialog=document.createElement('dialog');
targetDialog.className='target-import-dialog';
targetDialog.setAttribute('aria-label','批量导入经营目标');
document.body.append(targetDialog);
let pendingTargets=null;
function downloadTargetTemplate(){
  const cycle=state.page===3?state.skuCycle:periodFor(state.filters);
  const catalog=[...new Map(filterScopeRows(rows,state.filters).map(r=>[JSON.stringify([r.shop,r.sku]),r])).values()];
  const plan=applyTargetRecords(skuTargetPlan,targetRecords);
  const matrix=[['店铺','SKU','周期开始','周期结束','销售额目标','销量目标','访客目标'],...catalog.map(r=>{
    const total=plan.filter(p=>p.shop===r.shop&&p.sku===r.sku&&p.date>=cycle.start&&p.date<=cycle.end).reduce((sum,p)=>sum+p.target,0);
    const existing=targetRecords.find(x=>x.shop===r.shop&&x.sku===r.sku&&x.start===cycle.start&&x.end===cycle.end);return [r.shop,r.sku,cycle.start,cycle.end,Number(total.toFixed(2))||10000,existing?.unitsTarget??'',existing?.visitsTarget??''];
  })];
  const url=URL.createObjectURL(new Blob([toCsv(matrix)],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download='经营目标导入模板.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function openTargetImport(){
  pendingTargets=null;
  targetReadVersion++;
  targetDialog.innerHTML=`<header><h2>批量导入经营目标</h2><button type="button" data-target-close aria-label="关闭">×</button></header><p>两个看板共用目标。按“店铺 + SKU + 周期”导入整周期目标，金额单位 AUD；业绩总览按周期天数分配到每天，随筛选汇总。单品明细使用所选预警周期的目标。</p><p>相同周期覆盖旧目标；未导入的 SKU 保留原目标。CSV 内与已有导入周期均不可交叉重叠。匹配周期的单 SKU 目标将被覆盖，灯色阈值保留。</p><button type="button" data-target-template>下载目标模板</button> <button type="button" data-target-reset>清除已导入目标</button><label class="target-file-label">选择 CSV 文件<input type="file" accept=".csv,text/csv" id="target-csv-file"></label><p class="muted">支持 UTF-8 / GB18030 编码；请保留模板列名与店铺、SKU，填写销售额目标、销量目标、访客目标；数量留空表示未设置，0 表示零目标。目标只保存在当前浏览器。</p><div id="target-import-preview" role="status"></div><div class="form-actions"><button type="button" class="primary" id="target-import-confirm" disabled>确认导入</button><button type="button" data-target-close>取消</button></div>`;
  targetDialog.innerHTML=targetDialog.innerHTML.replace(/\b(?:AUD|USD)\b/g,currentCurrency());
  targetDialog.showModal();
}
targetDialog.addEventListener('click',event=>{
  if(event.target.closest('[data-target-close]')){targetReadVersion++;targetDialog.close();}
  if(event.target.closest('[data-target-reset]')){if(!writeSetting('amz-au-real-targets-v1',[])){toast('无法保存，清除未应用');return;}for(const r of targetRecords){const key=JSON.stringify([r.shop,r.sku,r.start,r.end]);delete state.salesTargets[key];delete state.visitorTargets[key];delete state.revenueTargets[key];}targetRecords=[];pendingTargets=null;targetReadVersion++;targetDialog.close();render();toast('已清除 CSV 目标，恢复默认日目标计划；单 SKU 手动规则保留');return;}
  if(event.target.closest('[data-target-template]'))downloadTargetTemplate();
  if(event.target.id==='target-import-confirm'&&pendingTargets){
    const nextRules={...state.skuRules};
    for(const r of pendingTargets.records){const key=skuRuleKey(r.shop,r.sku,r);if(nextRules[key])nextRules[key]={...nextRules[key],target:r.target};}
    if(!writeSetting('amz-au-real-targets-v1',pendingTargets.merged)){toast('浏览器无法保存目标，导入未应用');return;}
    targetRecords=pendingTargets.merged;state.skuRules=nextRules;persistSkuSettings();
    const cycles=new Set(pendingTargets.records.map(r=>r.start+'|'+r.end));
    if(state.page===3&&cycles.size===1){const r=pendingTargets.records[0];state.skuCycle={start:r.start,end:r.end};persistSkuSettings();}
    const count=pendingTargets.records.length;targetDialog.close();render();toast(`已导入 ${count} 条目标，两个看板已更新`);
  }
});
let targetReadVersion=0;
targetDialog.addEventListener('change',async event=>{
  if(event.target.id!=='target-csv-file')return;
  const version=++targetReadVersion,file=event.target.files[0];pendingTargets=null;
  const preview=targetDialog.querySelector('#target-import-preview'),confirm=targetDialog.querySelector('#target-import-confirm');confirm.disabled=true;preview.textContent='正在检查 CSV…';
  try{
    if(!file)throw Error('请选择 CSV 文件');if(file.size>5*1024*1024)throw Error('CSV 文件不能超过 5 MB');
    const buffer=await file.arrayBuffer();let text;try{text=new TextDecoder('utf-8',{fatal:true}).decode(buffer);}catch{text=new TextDecoder('gb18030',{fatal:true}).decode(buffer);}
    const result=validateTargetCsv(text,rows,targetRecords);if(version!==targetReadVersion)return;
    pendingTargets=result;
    preview.innerHTML=`<p class="green">检查通过：${result.records.length} 条目标，覆盖 ${result.replaced} 条已有导入目标。确认后生效。</p><p class="muted">${state.page===3?'若所有记录周期一致，将自动切换至该预警周期。':'业绩总览按顶部时间范围汇总目标；请确认日期范围。'}</p><div class="scroll"><table><thead><tr><th>店铺 / SKU</th><th>周期</th><th>销售额目标 AUD</th><th>销量目标</th><th>访客目标</th></tr></thead><tbody>${result.records.slice(0,20).map(r=>`<tr><th>${escapeHtml(r.shop)} / ${escapeHtml(r.sku)}</th><td>${r.start} — ${r.end}</td><td>${r.target.toLocaleString()}</td><td>${r.unitsTarget??'未设置'}</td><td>${r.visitsTarget??'未设置'}</td></tr>`).join('')}</tbody></table></div>${result.records.length>20?'<p>预览前 20 条，确认将导入全部记录。</p>':''}`;confirm.disabled=false;
  }catch(error){if(version!==targetReadVersion)return;preview.textContent=error.message;preview.style.whiteSpace='pre-wrap';}
});

$('content').addEventListener('keydown',event=>{if(event.target.id==='search'&&event.key==='Enter'&&!event.isComposing){event.preventDefault();state.query=event.target.value.trim();state.searchDraft=state.query;refreshSkuDetails();}});
