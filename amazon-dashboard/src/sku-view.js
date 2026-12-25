import { targetImportControls } from './target-import.js';
import { DATA_END } from './mock-data.js';
import { escapeHtml, metrics, formatMetric, periodFor, aggregate } from './core.js';
import { DEFAULT_SKU_THRESHOLDS, SKU_LIGHT_LABELS, defaultSkuCycle, skuTimeProgress, searchSkuModels, summarizeSkuWarnings, visibleSkuModels, evaluateSkuWarning } from './sku-alerts.js';

function skuRatio(value) { return formatMetric('达成率', Number.isFinite(value) ? value * 100 : null); }
function skuPace(value) { return formatMetric('达成率', value); }
function skuLightBadge(item) {
  return `<span class="sku-light sku-light-${item.light}" title="${escapeHtml(item.reason)}"><i aria-hidden="true"></i>${SKU_LIGHT_LABELS[item.light]}</span>`;
}
export function renderSkuSummary(state) {
  const items = searchSkuModels(state.skuModels ?? [], state.query ?? '');
  const totals = summarizeSkuWarnings(items);
  const selected = state.skuLight ?? 'all';
  return `<div class="sku-summary-heading"><h2>红黄绿预警汇总</h2><button type="button" data-sku-light="all" aria-pressed="${selected === 'all'}" class="${selected === 'all' ? 'selected' : ''}">全部 SKU <b>${totals.all}</b></button></div><div class="sku-summary-cards" role="group" aria-label="按 SKU 预警灯色筛选">${['red','yellow','green','unknown'].map(light => `<button type="button" data-sku-light="${light}" aria-pressed="${selected === light}" class="sku-summary-card sku-summary-${light} ${selected === light ? 'selected' : ''}"><span><i aria-hidden="true"></i>${SKU_LIGHT_LABELS[light]}</span><strong>${totals[light]}</strong><small>${light === 'unknown' ? '目标或数据不足' : '点击筛选查看'}</small></button>`).join('')}</div><p class="muted sku-summary-hint">汇总随国家、店铺、品类和搜索变化。点击灯色筛选；各灯色数量不受当前灯色筛选影响。</p>`;
}

export function visitorTargetKey(item,state){const period=item.cycle??periodFor(state.filters??{days:30});return JSON.stringify([item.shop,item.name,period.start,period.end]);}
export function visitorTargetValue(item,state){const value=state.visitorTargets?.[visitorTargetKey(item,state)];return Number.isSafeInteger(value)&&value>=0?value:null;}
function visitorCells(item,state,actual){
  const target=visitorTargetValue(item,state),difference=target===null?null:actual-target;
  return `<td><input class="visitor-target-input" type="number" min="0" step="1" data-visitor-target="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} 访客目标" placeholder="未设置" value="${target??''}" title="按上方预警周期保存，与整周期目标共用"></td><td>${formatMetric('访客总计',actual)}</td><td class="${difference===null?'muted':difference<0?'red':'green'}" title="访客总计减去访客目标">${difference===null?'—':(difference>0?'+':'')+formatMetric('访客总计',difference)}</td>`;
}
function renderSkuFlatResults(state, salesKeys) {
  const childOnly=Boolean(state.selectedParent);
  if(childOnly)salesKeys=salesKeys.map(key=>key==='推广占比'?'TACOS':key);
  const items = visibleSkuModels(state.skuModels ?? [], state.query ?? '', state.skuLight ?? 'all');
  return `<div class="sku-results-meta" role="status">当前显示 <b>${items.length}</b> 个 SKU${state.skuLight && state.skuLight !== 'all' ? ` · ${SKU_LIGHT_LABELS[state.skuLight]}` : ''}<span>先查看预警列，横向滚动可查看销售与访客指标。</span></div><div class="scroll sku-table-wrap" tabindex="0" aria-label="SKU 预警和销售访客明细，可横向滚动"><table class="sku-table"><thead><tr><th scope="col">SKU / 商品</th><th scope="col">预警灯色</th><th scope="col">周期完成率</th><th scope="col">时间进度</th><th scope="col">进度达成比</th><th scope="col">整周期目标</th><th scope="col">周期已完成额</th><th scope="col">单 SKU 判断规则</th>${salesKeys.map(key => key==='净销售额'?'<th scope="col">销售额目标</th><th scope="col">净销售额</th>':key==='销量'?'<th scope="col">销量目标</th><th scope="col">销量</th>':key==='访客总计'&&childOnly?'<th scope="col">访客总计</th>':key==='访客总计'?'<th scope="col">访客目标</th><th scope="col">访客总计</th><th scope="col" title="访客总计 − 访客目标">访客差额</th>':`<th scope="col">${escapeHtml(key)}</th>`).join('')}</tr></thead><tbody>${items.length ? items.map(item => {
    const values = metrics(item.sales);
    return `<tr data-sku-id="${escapeHtml(item.id)}" class="sku-row-${item.light}"><th scope="row"><div class="sku-product-heading"><b>${escapeHtml(item.displaySku??item.name)}</b><button type="button" class="sku-inline-rule" data-sku-rule="${escapeHtml(item.id)}">设置规则</button></div><small>${item.displaySku&&item.displaySku!==item.name?'规划 SKU：'+escapeHtml(item.name)+'<br>':''}${escapeHtml(item.product)} · ${escapeHtml(item.shop)}<br>${escapeHtml(item.asin)}${item.realData&&(!item.displaySku||item.displaySku===item.name)&&!item.raw[0]?.sourceMskus?.length?'<br>产品表现表无对应澳洲 MSKU':''}</small></th><td>${skuLightBadge(item)}${item.light === 'unknown' ? `<small class="sku-cell-note">${escapeHtml(item.reason)}</small>` : ''}</td><td>${skuRatio(item.completion)}</td><td>${skuRatio(item.progress)}<small class="sku-cell-note">${item.elapsedDays} / ${item.totalDays} 天</small></td><td><strong class="sku-pace-${item.light}">${skuPace(item.pace)}</strong></td><td>${formatMetric('目标', item.target)}<small class="sku-cell-note">${item.customRule ? '该 SKU 自定义' : item.importedTarget ? 'CSV 导入目标' : '规划表目标'}</small></td><td>${formatMetric('净销售额', item.actual)}<small class="sku-cell-note">截至 ${escapeHtml(item.cutOff)}</small></td><td><small class="sku-cell-note">绿 ≥${item.greenMin}%<br>黄 ≥${item.yellowMin}% 且 &lt;${item.greenMin}%<br>红 &lt;${item.yellowMin}%</small></td>${salesKeys.map(key => key==='净销售额'?`<td><input class="visitor-target-input" type="number" min="0" step="0.01" data-revenue-target="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} 销售额目标" placeholder="未设置" value="${state.revenueTargets?.[visitorTargetKey(item,state)]??''}" title="AUD，按上方预警周期保存，与整周期目标共用"></td><td>${formatMetric(key,values[key])}</td>`:key==='销量'?`<td><input class="visitor-target-input" type="number" min="0" step="1" data-sales-target="${escapeHtml(item.id)}" aria-label="${escapeHtml(item.name)} 销量目标" placeholder="未设置" value="${state.salesTargets?.[visitorTargetKey(item,state)]??''}" title="按上方预警周期保存，与整周期目标共用"></td><td>${formatMetric(key,values[key])}</td>`:key==='访客总计'&&childOnly?`<td>${Number.isFinite(values[key])?formatMetric('访客总计',values[key]):'缺少日明细'}</td>`:key==='访客总计'?item.realData?`<td>父体考核</td><td>${Number.isFinite(values[key])?formatMetric('访客总计',values[key]):'缺少日明细'}</td><td>—</td>`:visitorCells(item,state,values[key]):`<td title="${key==='TACOS'?'产品表现表 TACOS；多 ASIN 合并按销售额加权':''}">${key==='TACOS'&&!Number.isFinite(values[key])?'缺少日明细':formatMetric(key, values[key])}</td>`).join('')}</tr>`;
  }).join('') : `<tr><td colspan="${salesKeys.length + (childOnly?10:12)}" class="empty"><h3>没有匹配的 SKU</h3><p>可切换“全部 SKU”、清空搜索或调整国家、店铺和品类。</p></td></tr>`}</tbody></table></div>`;
}

export function parentVisitorStatus(children,state){
  const first=children[0],cycle=first.cycle,key=JSON.stringify([first.shop,first.product,cycle.start,cycle.end]);
  const target=state.parentVisitorTargets?.[key];
  const month=first.raw[0]?.sessionsPeriod;
  const available=Boolean(month&&cycle.start===month.start&&cycle.end===month.end&&first.asOf>=month.end&&children.some(item=>Number.isFinite(item.raw[0]?.monthlySessions)));
  const actual=available?children.reduce((sum,item)=>sum+(item.raw[0].monthlySessions??0),0):null;
  return {key,available,...evaluateSkuWarning({actual,target,cycle,asOf:first.asOf,dataComplete:available})};
}
export function renderSkuResults(state,salesKeys){
  const all=state.skuModels??[],visible=visibleSkuModels(all,state.query??'',state.skuLight??'all');
  if(!visible.length)return renderSkuFlatResults(state,salesKeys);
  const parentKey=item=>JSON.stringify([item.shop,item.product]);
  const keys=[...new Set(visible.map(parentKey))];
  const shell=renderSkuFlatResults({...state,skuModels:[],query:'',skuLight:'all'},salesKeys);
  const rows=keys.map(key=>{
    const children=all.filter(item=>parentKey(item)===key),shown=visible.filter(item=>parentKey(item)===key),first=children[0];
    const parentIndex=[...new Set(all.map(parentKey))].indexOf(key)+1;
    const target=children.every(x=>Number.isFinite(x.target))?children.reduce((n,x)=>n+x.target,0):null;
    const actual=children.reduce((n,x)=>n+x.actual,0);
    const assessment=evaluateSkuWarning({actual,target,cycle:first.cycle,asOf:first.asOf,dataComplete:children.every(x=>x.dataComplete)&&!children.some(x=>x.realData)});
    const parent={...first,...assessment,id:'parent-'+key,name:first.realData?first.product:'模拟父体-'+String(parentIndex).padStart(3,'0'),asin:'业务父体（非父 ASIN）',sales:aggregate(children.map(x=>x.sales)),customRule:false,importedTarget:false};
    const parentState={...state,skuModels:[parent],query:'',skuLight:'all',visitorTargets:{},salesTargets:{},revenueTargets:{}};
    for(const [field,lookup] of [['visitorTargets','visitorTargets'],['salesTargets','salesTargets'],['revenueTargets','revenueTargets']]){
      const values=children.map(x=>state[lookup]?.[visitorTargetKey(x,state)]);
      if(values.every(v=>Number.isFinite(v)))parentState[field][visitorTargetKey(parent,state)]=values.reduce((n,v)=>n+v,0);
    }
    let parentRow=renderSkuFlatResults(parentState,salesKeys).split('<tbody>')[1].split('</tbody>')[0];
    const open=Boolean(state.openParents?.[key]);
    parentRow=parentRow.replace(/<th scope="row">[\s\S]*?<\/th>/,`<th scope="row"><button type="button" class="parent-toggle" data-parent-toggle="${escapeHtml(key)}" aria-expanded="${open}">查看子体 → ${escapeHtml(parent.name)}</button><small>${escapeHtml(first.product)} · ${escapeHtml(first.shop)}<br>${children.length} 个子体${shown.length!==children.length?'，筛选匹配 '+shown.length+' 个':''} · 业务品名分组</small></th>`)
      .replace(/<input[^>]*value="([^"]*)"[^>]*>/g,(_,value)=>value||'—').replace('规划表目标','子体目标合计').replace('class="sku-row-','class="sku-parent-row sku-row-');
    const visit=parentVisitorStatus(children,state);
    const visitLabel=!visit.available?'缺少日明细 / 访客数据':visit.light==='unknown'?'访客目标待设置':visit.light==='green'?'访客进度正常':'访客偏慢';
    parentRow=parentRow.replace('</th>',`<small class="parent-visitor-note ${visit.light==='unknown'?'muted':visit.light==='green'?'green':'red'}">${visitLabel}${Number.isFinite(visit.pace)?' · '+skuPace(visit.pace):''}<br>销售决定灯色，访客仅提醒</small></th>`);
    const salesIndex=7+salesKeys.slice(0,salesKeys.indexOf('销量')).reduce((n,k)=>n+(k==='净销售额'?2:1),0);
    const visitorIndex=7+salesKeys.slice(0,salesKeys.indexOf('访客总计')).reduce((n,k)=>n+(k==='净销售额'||k==='销量'?2:1),0);
    let cellIndex=-1;
    parentRow=parentRow.replace(/<td([^>]*)>[\s\S]*?<\/td>/g,(cell)=>{
      cellIndex++;
      if(cellIndex===salesIndex)return `<td><input class="visitor-target-input" data-parent-sales="${escapeHtml(visit.key)}" aria-label="${escapeHtml(parent.name)} 父体销量目标" type="number" min="0" step="1" placeholder="设置父体目标" value="${Number.isSafeInteger(state.parentSalesTargets?.[visit.key])?state.parentSalesTargets[visit.key]:Number.isSafeInteger(parentState.salesTargets[visitorTargetKey(parent,state)])?parentState.salesTargets[visitorTargetKey(parent,state)]:''}"><small class="sku-cell-note">周期目标，仅参考，不参与灯色</small></td>`;
      if(cellIndex===visitorIndex)return `<td><input class="visitor-target-input" data-parent-visitor="${escapeHtml(visit.key)}" aria-label="${escapeHtml(parent.name)} 父体访客目标" type="number" min="0.01" step="any" placeholder="设置父体目标" value="${Number.isFinite(visit.target)?visit.target:''}"><small class="sku-cell-note">预警周期目标</small></td>`;
      if(cellIndex===visitorIndex+1)return `<td>${visit.available?formatMetric('访客总计',visit.actual):'缺少日明细'}<small class="sku-cell-note">周期内已提供子体访客合计，未去重；缺失子体未计入</small></td>`;
      if(cellIndex===visitorIndex+2)return `<td>${visit.available&&Number.isFinite(visit.target)?formatMetric('访客总计',visit.actual-visit.target):'—'}</td>`;
      return cell;
    });
    const childFilter=state.parentChildLights?.[key];const displayed=childFilter?shown.filter(x=>x.light===childFilter):shown;
    parentRow=parentRow.replace('</th>',`<div class="parent-light-counts">${['red','yellow','green','unknown'].map(light=>`<button type="button" data-parent-key="${escapeHtml(key)}" data-parent-light="${light}" class="sku-light sku-light-${light}">${SKU_LIGHT_LABELS[light]} ${children.filter(x=>x.light===light).length}</button>`).join('')}<button type="button" data-parent-key="${escapeHtml(key)}" data-parent-light="">全部子体</button></div></th>`);
    let childRows=false?renderSkuFlatResults({...state,skuModels:displayed,query:'',skuLight:'all'},salesKeys).split('<tbody>')[1].split('</tbody>')[0].replaceAll('class="sku-row-','class="sku-child-row sku-row-'):'';
    childRows=childRows.replace(/<input[^>]*data-visitor-target[^>]*>/g,'<span class="muted">父体考核</span>');
    const missing=['revenueTargets','salesTargets'].map(field=>children.filter(x=>!Number.isFinite(state[field]?.[visitorTargetKey(x,state)])).length);parentRow=parentRow.replace('业务品名分组',`业务品名分组 · 销售额/销量未设：${missing.join('/')} 个子体`);return parentRow+childRows;
  }).join('');
  return shell.replace(/<tbody>[\s\S]*?<\/tbody>/,'<tbody>'+rows+'</tbody>').replace('当前显示 <b>0</b> 个 SKU',`当前显示 <b>${keys.length}</b> 个业务父体 / ${visible.length} 个匹配子体`).replace('先查看预警列，横向滚动可查看销售与访客指标。','点击父体进入独立的子体问题明细；父体汇总全部子体，筛选只控制匹配子体的显示。父体按默认 90% / 70% 阈值重算。');
}

export function renderChildIssues(state,salesKeys){
  const key=state.selectedParent,models=(state.skuModels??[]).filter(item=>JSON.stringify([item.shop,item.product])===key);
  let shop='',product='';try{[shop,product]=JSON.parse(key);}catch{}
  const type=state.childType??'problem';
  const filtered=models.filter(item=>type==='all'||type==='problem'?type==='all'||item.light!=='green':item.light===type);
  const childState={...state,skuModels:filtered,skuLight:'all'};
  const totals=summarizeSkuWarnings(models);
  return `<section class="panel"><div class="panel-heading wrap"><div><h2>子体问题明细 · ${escapeHtml(product)}</h2><p class="muted">${escapeHtml(shop)} · 业务品名父体 · ${models.length} 个子体</p></div><button type="button" data-action="back-to-parents">← 返回父体列表</button></div><div class="child-filters"><label>子体类型<select id="child-issue-type">${[['problem','异常子体（红灯 / 黄灯 / 待判断）'],['red','红灯'],['yellow','黄灯'],['unknown','待判断'],['green','绿灯'],['all','全部子体']].map(([value,label])=>`<option value="${value}" ${type===value?'selected':''}>${label}</option>`).join('')}</select></label><label>搜索子体<input id="search" type="search" placeholder="输入 SKU、ASIN 或商品名称" value="${escapeHtml(state.searchDraft??state.query??'')}"></label><button type="button" class="primary" data-confirm-sku-search>确认搜索</button></div><p class="muted">红灯 ${totals.red} · 黄灯 ${totals.yellow} · 待判断 ${totals.unknown} · 绿灯 ${totals.green}。默认隐藏正常子体，可切换类型查看。</p><div id="products">${renderSkuFlatResults(childState,salesKeys).replace(/<input[^>]*data-visitor-target[^>]*>/g,'<span class="muted">父体考核</span>')}</div></section><dialog id="sku-rule-dialog" class="sku-rule-dialog" aria-label="单个 SKU 判断规则"></dialog>`;
}

export function renderSkuPage(state, salesKeys) {
  if(state.selectedParent)return renderChildIssues(state,salesKeys);
  const cycle = state.skuCycle ?? defaultSkuCycle();
  const time = skuTimeProgress(cycle);
  return `<section class="panel sku-cycle-panel"><div class="panel-heading wrap"><div><h2>SKU 经营进度预警</h2><p class="muted">完成率 ÷ 时间进度 = 进度达成比，按每个 SKU 的规则判定红黄绿。</p></div><span class="sku-asof">数据截止 ${DATA_END}</span></div>${targetImportControls()}<form id="sku-cycle-form" class="sku-cycle-form"><label>周期开始<input type="date" name="start" value="${cycle.start}" required></label><label>周期结束<input type="date" name="end" value="${cycle.end}" required></label><button class="primary" type="submit">应用预警周期</button><div class="sku-time-progress"><span>时间进度 <b>${skuRatio(time.progress)}</b></span><small>已过 ${time.elapsedDays} / ${time.totalDays} 天（含首尾日）</small></div></form><div class="sku-formula"><span>完成率 = 周期内累计净销售额 ÷ 整周期目标</span><span>时间进度 = 已过天数 ÷ 周期总天数</span><b>默认：绿 ≥90%，黄 ≥70% 且 &lt;90%，红 &lt;70%</b></div><p class="muted sku-cycle-note">预警按此处周期独立计算，销售与广告指标仍按顶部时间筛选。默认整周期目标来自规划表目标；销售额、销量、访客目标均按上方预警周期保存；销售额目标与整周期目标共用。右侧销售与访客实际值仍按顶部日期范围显示，比较时请选用相同日期范围。可逐 SKU 修改。目标缺失、周期未开始或已过日期数据不完整时显示“待判断”。</p></section><section class="panel sku-products-panel"><div id="sku-summary">${renderSkuSummary(state)}</div><div class="panel-heading wrap sku-search-heading"><h2>SKU / ASIN 预警明细</h2><label class="search-label">搜索<input id="search" type="search" placeholder="SKU、ASIN、商品名或店铺" value="${escapeHtml(state.searchDraft??state.query??'')}" autocomplete="off"></label><button type="button" class="primary" data-confirm-sku-search>确认搜索</button></div><div id="products">${renderSkuResults(state, salesKeys)}</div></section><dialog id="sku-rule-dialog" class="sku-rule-dialog" aria-label="单个 SKU 判断规则"></dialog>`;
}

export function renderSkuRuleDialog(item) {
  const greenMin = item.greenMin ?? DEFAULT_SKU_THRESHOLDS.greenMin;
  const yellowMin = item.yellowMin ?? DEFAULT_SKU_THRESHOLDS.yellowMin;
  return `<form id="sku-rule-form" data-sku-id="${escapeHtml(item.id)}"><header><div><p class="muted">单个 SKU 判断规则</p><h2>${escapeHtml(item.displaySku??item.name)} · ${escapeHtml(item.product)}</h2><p>${escapeHtml(item.shop)}<br>${item.cycle.start} — ${item.cycle.end}</p></div><button type="button" data-action="close-sku-rule" aria-label="关闭 SKU 规则">×</button></header><div class="note">规则只对这个店铺、SKU 和当前预警周期生效，保存在当前浏览器。${item.defaultTarget > 0 ? `默认计划目标 ${formatMetric('目标', item.defaultTarget)}。` : '当前周期没有完整的模拟目标计划，请输入整周期目标。'}</div><div class="sku-rule-inputs"><label class="wide">整周期净销售额目标（AUD）<input type="number" name="target" min="0.01" step="any" value="${Number.isFinite(item.target) ? item.target : ''}" required autofocus><small>填写整个周期的目标，不按已过天数折算。</small></label><label>绿灯下限（%）<input type="number" name="greenMin" min="0" step="any" value="${greenMin}" required></label><label>黄灯下限（%）<input type="number" name="yellowMin" min="0" step="any" value="${yellowMin}" required></label></div><p class="muted">进度达成比 ≥绿灯下限为绿灯；≥黄灯下限且低于绿灯下限为黄灯；其余为红灯。绿灯下限必须高于黄灯下限。</p><div id="sku-rule-preview" class="sku-rule-preview" role="status">${renderSkuRulePreview(item)}</div><p id="sku-rule-error" class="red" role="alert" hidden></p><div class="form-actions"><button class="primary" type="submit">保存并重算预警</button><button type="button" data-action="reset-sku-rule">恢复该 SKU 默认规则</button><button type="button" data-action="close-sku-rule">取消</button></div></form>`;
}
export function renderSkuRulePreview(item) {
  return `${skuLightBadge(item)}<span>完成率 <b>${skuRatio(item.completion)}</b> ÷ 时间进度 <b>${skuRatio(item.progress)}</b> = <strong>${skuPace(item.pace)}</strong></span><small>${escapeHtml(item.reason)}；按未四舍五入的原值判断。</small>`;
}

