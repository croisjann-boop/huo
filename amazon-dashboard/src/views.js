import { AD_OPERATION_LOGS } from './ad-log-data.js';
import { targetImportControls } from './target-import.js';
import { aggregate, metrics, formatMetric as fmt, groupRows, flags, escapeHtml as esc, MAX_RULES } from './core.js';
import { dateBefore } from './mock-data.js';
import { renderKnowledgePage } from './knowledge.js';
import { renderSkuPage } from './sku-view.js';
import { createSkuModels, defaultSkuCycle } from './sku-alerts.js';

export const PAGES = ['业绩总览', '业绩详情', '广告构成', '单品明细', 'AI基础分析', '数据源设置', '权限设置', '广告知识', '运营调整监督'];
export const DETAIL_KEYS = ['净销售额', '销量', '访客总计', '花费', '广告展现', '点击', 'CTR', 'CVR', 'CPC', 'ACOS', '目标', '达成率'];
export const PRODUCT_KEYS = ['净销售额', '销量', '访客总计', '退款率', '推广占比', '广告展现', '点击', '花费', 'CTR', 'CVR', 'CPC', 'ACOS', '目标', '达成率'];
export const SKU_DETAIL_KEYS = PRODUCT_KEYS.filter(key => !['广告展现','点击','花费','CTR','CVR','CPC','ACOS','目标','退款率'].includes(key));
export const AD_TYPES = [
  { name: 'SP', label: '商品推广', share: 0.58, color: '#367db1' },
  { name: 'SB', label: '品牌推广', share: 0.18, color: '#eea039' },
  { name: 'SD', label: '展示型推广', share: 0.14, color: '#54a4a5' },
  { name: 'SBV', label: '品牌视频广告', share: 0.1, color: '#919bb6' },
];
export function localSkuLabel(item){
  const raw=item.raw?.[0];
  return item.displaySku&&raw?.sourceMskus?.length?item.displaySku:raw?.sourceMskus?.length?raw.sourceMskus.join(' / '):raw?.realData?'当地 MSKU 未匹配（规划：'+item.name+'）':item.name;
}
export function dimensionKey(state) {
  return state.dimension === '国家' ? 'country' : state.dimension === '店铺' ? 'shop' : `category${state.level}`;
}
export function matchingProducts(rows, query) {
  const needle = query.trim().toLowerCase();
  return groupRows(rows, 'sku').filter(row => `${row.name} ${localSkuLabel(row)} ${row.raw[0].asin} ${row.raw[0].category3}`.toLowerCase().includes(needle));
}
export function table(rows, keys, thresholds, detail = false) {
  return `<div class="scroll" tabindex="0" aria-label="可横向滚动的数据表"><table><thead><tr><th scope="col">维度 / 产品</th>${keys.map(key => `<th scope="col">${esc(key)}</th>`).join('')}${detail ? '<th scope="col">异常判断</th>' : ''}</tr></thead><tbody>${rows.length ? rows.map(row => {
    const values = metrics(row);
    const problems = detail ? flags(row, thresholds) : [];
    return `<tr><th scope="row">${esc(detail?localSkuLabel(row):row.name)}${detail ? `<small>${esc(row.raw[0].category3)}<br>${esc(row.raw[0].asin)} · ${esc(row.raw[0].shop)}</small>` : ''}</th>${keys.map(key => `<td>${fmt(key, values[key])}</td>`).join('')}${detail ? `<td class="flag-cell">${problems.length ? problems.map(key => `<span class="tag red">${esc(key)}</span>`).join('') : '<span class="tag green">正常</span>'}</td>` : ''}</tr>`;
  }).join('') : `<tr><td colspan="${keys.length + (detail ? 2 : 1)}" class="empty">没有匹配的产品，请调整搜索条件。</td></tr>`}</tbody></table></div>`;
}

function trend(rows, period) {
  const totals = new Map(groupRows(rows, 'date').map(row => [row.name, row.revenue]));
  const values = Array.from({ length: period.days }, (_, index) => {
    const date = dateBefore(period.end, period.days - 1 - index);
    return { date, value: totals.get(date) ?? 0 };
  });
  const max = Math.max(...values.map(row => row.value), 1);
  const points = values.map((row, index) => `${60 + index * 620 / Math.max(values.length - 1, 1)},${180 - row.value / max * 145}`);
  return `<svg class="trend" viewBox="0 0 710 220" role="img" aria-label="${esc(period.start)} 至 ${esc(period.end)} 的每日净销售额趋势"><defs><linearGradient id="chart-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#367db1" stop-opacity="0.2"/><stop offset="100%" stop-color="#367db1" stop-opacity="0"/></linearGradient></defs>${[0, 0.5, 1].map(ratio => `<line x1="60" y1="${180 - ratio * 145}" x2="680" y2="${180 - ratio * 145}" stroke="#e7edf4"/><text x="48" y="${184 - ratio * 145}" text-anchor="end">${Math.round(max * ratio / 1000)}k</text>`).join('')}<polygon points="60,180 ${points.join(' ')} 680,180" fill="url(#chart-fill)"/><polyline fill="none" stroke="#367db1" stroke-width="3" stroke-linejoin="round" points="${points.join(' ')}"/>${values.map((row, index) => `<circle cx="${60 + index * 620 / Math.max(values.length - 1, 1)}" cy="${180 - row.value / max * 145}" r="3" fill="#367db1"><title>${row.date}：${fmt('净销售额', row.value)}</title></circle>`).join('')}<text x="60" y="210">${period.start.slice(5)}</text><text x="680" y="210" text-anchor="end">${period.end.slice(5)}</text></svg>`;
}

function overview(rows, period, state={}) {
  const dailyTotal=aggregate(rows);
  const fullMonth=period.start==='2026-11-01'&&period.end==='2026-11-30';
  const total=fullMonth&&state.overviewSnapshots?{...aggregate(state.overviewSnapshots),target:dailyTotal.target}:dailyTotal;
  const values = metrics(total);
  if(!fullMonth){for(const key of ['推广占比','退款率','广告展现','点击','花费','CTR','CVR','CPC','ACOS'])values[key]=null;}
  values.TACOS=values.推广占比;
  const cards = Object.entries(values).filter(([key]) => !['达成率', '目标', '电脑端访客', '手机端访客','推广占比'].includes(key));
  return `<p class="muted">销售金额按已确认口径取原表“销售额”，不再扣退款；11月整月的访客、广告及退款指标取全店产品表现表。比例按汇总分子与分母计算，部分日期缺少明细的指标显示“—”。</p><div class="cards">${cards.map(([key, value], index) => `<section class="card ${index === 0 ? 'featured' : ''}"><span class="metric-label">${esc(key)}</span><strong>${fmt(key, value)}</strong><small>${key==='访客总计'?'Sessions-Total · 仅汇总已提供记录；缺失不填零':(fullMonth?'11月全店原表汇总':'销售按日筛选；广告/退款缺少日明细')}</small></section>`).join('')}</div><div class="split"><section class="panel"><div class="panel-heading"><h2>净销售额趋势</h2><span class="muted">按日</span></div>${trend(rows, period)}<p class="muted">按日期从早到晚展示；悬停数据点查看当日销售额。</p><details><summary>查看每日销售数据</summary>${table(groupRows(rows, 'date').sort((a, b) => a.name.localeCompare(b.name)), ['净销售额', '销量'])}</details></section><section class="panel goal"><h2>经营目标进度</h2>${targetImportControls()}<strong class="goal-value">${fmt('达成率', values.达成率)}</strong><div class="bar" role="img" aria-label="目标达成率 ${fmt('达成率', values.达成率)}"><i style="width:${Math.min(values.达成率 ?? 0, 100)}%"></i></div><p>期间目标 <b>${fmt('目标', total.target)}</b></p><p class="muted">实际净销售额 / 所选期间经营目标；导入周期目标按天分配后汇总</p><button class="primary" data-action="diagnose">查看异常诊断 →</button></section></div>`;
}

function details(rows, state) {
  return `<section class="panel"><div class="panel-heading"><h2>业绩维度分析</h2></div>${table(groupRows(rows, 'country'), DETAIL_KEYS)}</section>`;
}

function analysis(rows,state){
  const groups=[...new Map(rows.map(r=>[JSON.stringify([r.shop,r.sku]),null])).keys()].map(id=>{const [shop,sku]=JSON.parse(id),raw=rows.filter(r=>r.shop===shop&&r.sku===sku);return {id,name:sku,shop,raw,...aggregate(raw)};});
  const bad=groups.filter(r=>flags(r,state.thresholds).length),normal=groups.length-bad.length;
  const counts=Object.keys(state.thresholds).map(key=>({key,count:bad.filter(r=>flags(r,state.thresholds).includes(key)).length})).sort((a,b)=>b.count-a.count);
  const ranked=[...bad].sort((a,b)=>flags(b,state.thresholds).length-flags(a,state.thresholds).length);
  const selection=state.analysisSelection;
  const selected=selection?.type==='metric'?bad.filter(r=>flags(r,state.thresholds).includes(selection.value)):selection?.type==='sku'?bad.filter(r=>r.id===selection.value):selection?.type==='all'?bad:[];
  const max=Math.max(1,...counts.map(x=>x.count)),maxIssues=Math.max(1,...ranked.map(r=>flags(r,state.thresholds).length));
  const config=analysisLegacy([],state).split('</section>')[0].replace('<section class="panel">','<details class="panel analysis-config"><summary>调整诊断标准</summary>')+'</details>';
  return `<section class="panel"><div class="panel-heading"><div><h2>经营问题一览</h2><p class="muted">先看异常集中在哪里，再点击查看原因与建议。</p></div><span class="tag">当前筛选期间 · 规则诊断</span></div><div class="analysis-kpis"><div><small>分析 SKU</small><strong>${groups.length}</strong></div><button type="button" data-analysis-type="all" data-analysis-value=""><small>有异常的 SKU · 点击查看</small><strong class="red">${bad.length}</strong></button><div><small>未触发规则</small><strong class="green">${normal}</strong></div><div><small>异常比例</small><strong>${groups.length?Math.round(bad.length/groups.length*100):0}%</strong></div></div><p class="muted">同一 SKU 可触发多个指标；异常数量不代表问题严重程度。${groups.length?'':'当前范围无销售数据，请调整筛选。'}</p></section><div class="analysis-chart-grid"><section class="panel"><h2>哪些指标有问题</h2><p class="muted">横条表示触发该指标的 SKU 数，点击查看对应商品。</p><div class="analysis-bars">${counts.map(x=>`<button type="button" data-analysis-type="metric" data-analysis-value="${esc(x.key)}" ${x.count?'':'disabled'} aria-label="${esc(x.key)}：${x.count} 个 SKU"><span>${esc(x.key)}</span><i><b style="width:${x.count/max*100}%"></b></i><strong>${x.count}</strong></button>`).join('')}</div></section><section class="panel"><h2>优先查看哪些 SKU</h2><p class="muted">按触发指标数量排序，点击商品查看详细问题。</p><div class="analysis-bars analysis-rank">${ranked.length?ranked.map(r=>`<button type="button" data-analysis-type="sku" data-analysis-value="${esc(r.id)}"><span>${esc(localSkuLabel(r))}<small>${esc(r.shop)}</small></span><i><b style="width:${flags(r,state.thresholds).length/maxIssues*100}%"></b></i><strong>${flags(r,state.thresholds).length} 项</strong></button>`).join(''):'<p class="green">当前没有 SKU 触发诊断规则。</p>'}</div></section></div>${selection?`<section class="panel" id="analysis-drilldown"><div class="panel-heading"><h2>${selection.type==='metric'?esc(selection.value)+' · 问题明细':'SKU 问题明细'}</h2><button type="button" data-analysis-type="close" data-analysis-value="">收起明细</button></div>${selected.length?selected.map(r=>`<article class="diagnosis"><h3>${esc(localSkuLabel(r))} <small>${esc(r.shop)} · ${esc(r.raw[0].category3)}</small></h3>${flags(r,state.thresholds).map(key=>{const actual=metrics(r)[key==='访客'?'访客总计':key==='展现'?'广告展现':key];return `<p><span class="tag red">${esc(key)}</span> 实际 ${fmt(key,actual)}；标准 ${MAX_RULES.has(key)?'≤':'≥'} ${fmt(key,state.thresholds[key])}</p>`;}).join('')}<p class="muted">建议：${flags(r,state.thresholds).map(key=>key==='ACOS'||key==='花费'?'核对广告预算、归因销售与低效投放':key==='退款率'?'排查退货原因、质量与商品描述':key==='访客'||key==='展现'?'检查流量来源、曝光与预算覆盖':'检查价格、商品页面和转化表现').filter((v,i,a)=>a.indexOf(v)===i).join('；')}。以上为规则提示，需结合实际业务核实。</p></article>`).join(''):'<p class="muted">当前筛选下没有匹配的问题。</p>'}</section>`:'<div class="note">点击上方指标横条或 SKU，即可展开问题明细。</div>'}${config}<p class="muted">本页由本地规则计算，不调用外部 AI；数据随顶部筛选和诊断标准即时更新。</p>`;
}

function analysisLegacy(rows, state) {
  const groups = groupRows(rows, 'sku');
  const bad = groups.filter(row => flags(row, state.thresholds).length);
  return `<section class="panel"><h2>诊断标准 · 可配置</h2><p class="muted">按当前筛选期间的累计值判断。金额单位 USD，比例单位 %；规则边界值本身视为达标。</p><form id="threshold-form"><div class="threshold-grid">${Object.entries(state.thresholds).map(([key, value]) => `<label>${esc(key)}<span class="muted">${MAX_RULES.has(key) ? '最高值' : '最低值'}</span><input name="${esc(key)}" type="number" min="0" step="any" required value="${value}"></label>`).join('')}</div><div class="form-actions"><button type="submit" class="primary">应用标准并生成诊断</button><button type="button" data-action="reset-thresholds">恢复默认标准</button></div></form></section><section class="panel"><div class="panel-heading"><h2>基础诊断摘要</h2><span class="tag red">${bad.length} 个产品触发规则</span></div><div class="note">发现 ${bad.length} / ${groups.length} 个产品触发规则。摘要由本地规则生成，原因需人工核实，不调用外部 AI。</div><div class="category-summary">${groupRows(rows, `category${state.level}`).map(row => `<p><b>${esc(row.name)}</b><span>${esc(flags(row, state.thresholds).join('、') || '全部达标')}</span></p>`).join('')}</div>${bad.length ? bad.map(row => `<article class="diagnosis"><div class="panel-heading"><h3>${esc(row.name)} <span class="muted">${esc(row.raw[0].category3)}</span></h3><span class="muted">${esc(row.raw[0].shop)}</span></div><p class="red">触发：${esc(flags(row, state.thresholds).join('、'))}</p><p>期间净销售额 ${fmt('净销售额', row.revenue)}，目标达成 ${fmt('达成率', metrics(row).达成率)}，ACOS ${fmt('ACOS', metrics(row).ACOS)}。</p><p class="muted">建议：核对预算和搜索词质量，检查价格、评价与商品页面转化；核实数据与归因后再调整投放。</p></article>`).join('') : '<div class="empty green">当前筛选范围内的产品均未触发已配置规则。</div>'}</section><div class="note">报告更新预览：每周一 09:00（北京时间）。此项目没有后台调度，报告随筛选和标准即时重算。</div>`;
}

function sources(state) {
  return `<section class="panel"><h2>数据源设置</h2><div class="note">当前使用内置虚构数据。尚未连接真实亚马逊账户，也不会收集密钥。</div><div class="source-grid">${['销售与退款报表', '访客与流量报表', '广告报表', '经营目标'].map((name, index) => `<article class="source-card"><span class="source-icon">0${index + 1}</span><h3>${name}</h3><span class="green">● 内置模拟数据已就绪</span></article>`).join('')}</div><form id="frequency-form"><div class="inline-controls"><label>展示更新频率<select name="frequency"><option value="daily" ${state.frequency === 'daily' ? 'selected' : ''}>每日</option><option value="weekly" ${state.frequency === 'weekly' ? 'selected' : ''}>每周</option></select></label><button type="submit">保存演示设置</button></div><p class="muted">此设置仅保存在当前浏览器，不会触发实际同步。</p></form></section>`;
}

export function renderAdSupervision(state){
 const models=(state.skuModels??[]).filter(r=>r.light==='red');
 const records=state.remediationRecords??{};
 const keyFor=r=>JSON.stringify([r.shop,r.name,r.cycle.start,r.cycle.end]);
 const filtered=models.filter(r=>!state.remediationFilter||state.remediationFilter==='all'||(records[keyFor(r)]?.status??'pending')===state.remediationFilter);
 const selected=models.find(r=>r.id===state.reviewSku);
 const task=selected?records[keyFor(selected)]??{}:{};
 const names=[...new Set(AD_OPERATION_LOGS.map(r=>r.operator))];
 const counts=models.reduce((s,r)=>{s[records[keyFor(r)]?.status??'pending']++;return s;},{pending:0,working:0,review:0,closed:0});
 const statuses=[['pending','待处理'],['working','整改中'],['review','待复查'],['closed','已复查']];
 const exampleLogs=selected&&models.indexOf(selected)%3!==0?AD_OPERATION_LOGS.slice((models.indexOf(selected)*2)%AD_OPERATION_LOGS.length,(models.indexOf(selected)*2)%AD_OPERATION_LOGS.length+2):[];
 return `<section class="panel"><div class="panel-heading"><h2>红灯 ASIN 整改追踪</h2><span class="tag">模拟关联演示 · 未接入 MCP</span></div><p>从红灯商品追溯整改，而不是从日志找商品。销售红灯不随整改状态改变。</p><div class="note">本页将已有操作日志作为演示素材，日志与 ASIN 的关联、建议负责人均为模拟，不代表真实归属。11 月业绩与 12 月日志不构成真实整改前后证据。尚未计算实际改善效果。</div><div class="analysis-kpis">${statuses.map(([value,label])=>`<button type="button" data-remediation-filter="${value}"><small>${label}</small><strong>${counts[value]}</strong></button>`).join('')}</div><button type="button" data-remediation-filter="all">全部红灯（${models.length}）</button></section><section class="panel"><h2>需要跟进的商品</h2><div class="scroll"><table><thead><tr><th>ASIN / SKU</th><th>父体 / 店铺</th><th>销售进度达成比</th><th>负责人</th><th>整改状态</th><th>最近动作 / 期限</th><th>追溯</th></tr></thead><tbody>${filtered.map((r)=>{const t=records[keyFor(r)]??{},status=t.status??'pending';return `<tr><th>${esc(r.asin||'ASIN 未匹配')}<small>${esc(localSkuLabel(r))}</small></th><td>${esc(r.product)}<small>${esc(r.shop)}</small></td><td class="red">${fmt('达成率',r.pace)}</td><td>${esc(t.owner||'未认领')}</td><td>${statuses.find(x=>x[0]===status)?.[1]??'待处理'}</td><td>${esc(t.action||'尚未登记整改动作')}<small>${esc(t.deadline||'未设期限')}</small></td><td><button type="button" data-review-sku="${esc(r.id)}">查看整改过程</button></td></tr>`;}).join('')||'<tr><td colspan="7" class="empty">当前筛选下没有对应红灯商品</td></tr>'}</tbody></table></div></section>${selected?`<section class="panel" id="remediation-detail"><div class="panel-heading"><h2>${esc(localSkuLabel(selected))} · 整改过程</h2><button type="button" data-close-review>收起</button></div><p>${esc(selected.asin||'ASIN 未匹配')} · ${esc(selected.product)} · ${esc(selected.shop)}</p><article class="diagnosis"><h3>① 发现问题</h3><p>考核周期 ${selected.cycle.start} — ${selected.cycle.end}；销售进度达成比 ${fmt('达成率',selected.pace)}，低于红灯线。</p><p class="muted">首次变红日期未知，当前没有每日红灯历史，不能计算真实响应时长。</p></article><article class="diagnosis"><h3>② 关联调整证据（模拟）</h3>${exampleLogs.length?exampleLogs.map(log=>`<p><span class="tag">模拟关联</span>${esc(log.time)} · ${esc(log.operator)} · ${esc(log.object)}</p><p>${esc(log.campaign)} / ${esc(log.group)}</p><p>调整前：${esc(log.before||'空')} → 调整后：${esc(log.after||'空')}</p>`).join(''):'<p>本演示商品未分配关联操作记录；可登记非广告措施，不能直接认定运营未处理。</p>'}</article><h3>③ 认领、整改与复查</h3><form id="remediation-form" data-key="${esc(keyFor(selected))}"><div class="threshold-grid"><label>负责人<input name="owner" required value="${esc(task.owner??'')}" placeholder="填写真实负责人"></label><label>处理状态<select name="status">${statuses.map(([value,label])=>`<option value="${value}" ${(task.status??'pending')===value?'selected':''}>${label}</option>`).join('')}</select></label><label>完成期限<input name="deadline" type="date" value="${esc(task.deadline??'')}" required></label><label>复查日期<input name="reviewDate" type="date" value="${esc(task.reviewDate??'')}"></label><label>原因判断<textarea name="reason" rows="3">${esc(task.reason??'')}</textarea></label><label>具体调整动作<textarea name="action" rows="3" required>${esc(task.action??'')}</textarea></label><label>证据或说明<textarea name="evidence" rows="3" placeholder="填写领星记录、截图说明或非广告措施">${esc(task.evidence??'')}</textarea></label><label>复查结果<textarea name="result" rows="3" placeholder="没有调整后的数据时请写待观察">${esc(task.result??'')}</textarea></label></div><button type="submit" class="primary">保存整改记录</button><p class="muted">记录仅保存在当前浏览器，不随 HTML 文件共享；接入 MCP 与共享存储后再实现多人同步。</p></form><h3>④ 跟进历史</h3>${(task.history??[]).slice().reverse().map(h=>`<article class="diagnosis"><small>${esc(h.time)} · 本地保存</small><p>${esc(h.owner)} · ${esc(h.status)} · ${esc(h.action)}</p><p>${esc(h.result||'尚无复查结论')}</p></article>`).join('')||'<p class="muted">尚无登记记录。保存后保留每次变更快照，不作为身份审计凭证。</p>'}</section>`:''}<details class="panel"><summary>查看原始日志与时间筛选（演示素材）</summary>${renderAdSupervisionLogs(state)}</details>`;
}

export function renderAdSupervisionLogs(state){
 const needle=(state.adLogQuery??'').trim().toLowerCase(),kind=state.adLogKind??'all';
 const range=state.adLogRange??'7';
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const end=range==='custom'?(state.adLogEnd??today):today;
 const start=range==='all'?'':range==='custom'?(state.adLogStart??today):dateBefore(today,range==='30'?29:6);
 const inPeriod=r=>range==='all'||r.time.slice(0,10)>=start&&r.time.slice(0,10)<=end;
 const periodLogs=AD_OPERATION_LOGS.filter(inPeriod);
 const latest=AD_OPERATION_LOGS.map(r=>r.time.slice(0,10)).sort().at(-1);
 const earliest=AD_OPERATION_LOGS.map(r=>r.time.slice(0,10)).sort()[0];
 const coverageWarning=range!=='all'&&(start<earliest||end>latest);
 const logs=periodLogs.filter(r=>(!state.adLogOperator||state.adLogOperator==='all'||r.operator===state.adLogOperator)&&(kind==='all'||(kind==='adjustments'?!r.systemStatus:kind==='system'?r.systemStatus:r.object===kind))&&(!needle||[r.campaign,r.group,r.object,r.details,r.before,r.after].join(' ').toLowerCase().includes(needle)));
 const scoped=periodLogs.filter(r=>!state.adLogOperator||state.adLogOperator==='all'||r.operator===state.adLogOperator);
 const system=scoped.filter(r=>r.systemStatus).length;
 return `<section class="panel"><div class="panel-heading"><h2>运营调整监督 · 广告日志</h2><span class="tag">导入文件 · 非实时</span></div><p>日志时间：${AD_OPERATION_LOGS.map(r=>r.time).sort()[0]} 至 ${AD_OPERATION_LOGS.map(r=>r.time).sort().at(-1)}（原表 AU 时间，具体时区未注明）</p><div class="child-filters"><label>时间范围<select id="ad-log-range">${[['7','最近7天（含今天）'],['30','最近30天（含今天）'],['custom','自定义日期'],['all','全部导入记录']].map(([value,label])=>`<option value="${value}" ${range===value?'selected':''}>${label}</option>`).join('')}</select></label>${range==='custom'?`<form id="ad-log-date-form" class="child-filters"><label>开始日期<input name="start" type="date" value="${esc(start)}" required></label><label>结束日期<input name="end" type="date" value="${esc(end)}" required></label><button type="submit">应用日期</button></form>`:''}</div><p class="muted">当前范围：${range==='all'?'全部导入日期':start+' — '+end}；运营统计随时间和运营筛选变化。最近7天按北京时间今天计算，日志按原表 AU 日期筛选。</p>${coverageWarning?'<div class="note">日志日期未覆盖完整查询时段。无记录仅代表这份文件中未查到，不能判定运营未调整；接入领星后需以同步覆盖时间为准。</div>':''}<div class="note">现有业绩为 2026 年 11 月，当前日志为 12 月。不能据此判断红灯后的响应时效或整改效果；未关联 ASIN 也不代表运营未处理。</div><div class="analysis-kpis"><div><small>当前时段与运营记录</small><strong>${scoped.length}</strong></div><div><small>运营调整类记录</small><strong>${scoped.length-system}</strong></div><div><small>预算运行状态变化 · 不计整改</small><strong>${system}</strong></div><div><small>已核实到具体 ASIN 的记录</small><strong>0</strong></div></div><p class="muted">本次使用带姓名的运营操作日志，显示原表操作员和功能来源；记录成功不代表整改有效。日志中的投放 ASIN 可能是被投放的竞品，需广告商品关联表核实。</p></section><section class="panel"><div class="panel-heading wrap"><h2>操作记录（${logs.length} 条）</h2><div class="child-filters"><label>运营<select id="ad-log-operator"><option value="all">全部运营</option>${[...new Set(AD_OPERATION_LOGS.map(r=>r.operator))].map(name=>`<option value="${esc(name)}" ${state.adLogOperator===name?'selected':''}>${esc(name)} · ${AD_OPERATION_LOGS.filter(r=>r.operator===name).length} 条</option>`).join('')}</select></label><label>记录类型<select id="ad-log-kind">${[['all','全部记录'],['adjustments','调整类记录'],['system','预算运行状态变化'],...[...new Set(AD_OPERATION_LOGS.map(r=>r.object))].map(v=>[v,v])].map(([value,label])=>`<option value="${esc(value)}" ${value===kind?'selected':''}>${esc(label)}</option>`).join('')}</select></label><label>搜索<input id="ad-log-search" type="search" placeholder="广告活动、广告组、关键词" value="${esc(state.adLogQuery??'')}"></label></div></div><div class="scroll ad-supervision-table"><table><thead><tr><th>操作时间 / 分类</th><th>广告活动 / 广告组</th><th>对象</th><th>操作前</th><th>操作后</th><th>结果 / 操作人</th><th>监督结论</th></tr></thead><tbody>${logs.map(r=>`<tr><th>${esc(r.time)}<small>${r.systemStatus?'运行状态变化':'调整类记录'} · 原表第 ${r.sourceRow} 行</small></th><td>${esc(r.campaign)}<small>${esc(r.group)}</small></td><td>${esc(r.object)}<small>${esc(r.details)}</small></td><td>${esc(r.before)}</td><td>${esc(r.after)}</td><td>${esc(r.status)}<small>${esc(r.operator)}<br>${esc(r.source)}</small></td><td>${r.systemStatus?'不计作整改动作':'操作员：'+esc(r.operator)}<small>被推广 ASIN 待关联<br>整改效果待复查</small></td></tr>`).join('')||'<tr><td colspan="7" class="empty">当前时段未查到符合条件的日志；请确认文件日期覆盖范围。</td></tr>'}</tbody></table></div><p class="muted">来源：美亚9-AU-AU-操作日志-1214-1216-汇总-2133113990151671809.xlsx。下一步需要广告活动 / 广告组 / 被推广 ASIN 对应关系，以及同期红灯与调整后表现数据。</p></section>`;
}

function permissions() {
  return `<section class="panel"><h2>权限设置 · 角色预览</h2><div class="note">顶部“查看身份”只用于前端角色演示，不能代替真实身份认证和服务端访问控制。</div><div class="scroll"><table><thead><tr><th scope="col">角色</th><th scope="col">数据范围</th><th scope="col">能力预览</th></tr></thead><tbody><tr><th scope="row">总监</th><td>全部国家与店铺</td><td>经营查看、规则配置</td></tr><tr><th scope="row">副总监</th><td>美国业务</td><td>所辖业务分析、规则配置预览</td></tr><tr><th scope="row">店长</th><td>北美旗舰店</td><td>所辖单品查看、规则配置预览</td></tr></tbody></table></div><p class="muted">演示仅限制数据展示范围，各角色均可试用配置页面。真实授权需要在后端实现。</p></section>`;
}

export function renderPage(rows, state, period) {
  if (!rows.length && [0,1,2,4].includes(state.page)) return '<section class="panel empty"><h2>当前筛选没有数据</h2><p>请调整国家、店铺或品类后重试。</p><button data-action="reset-filters">重置筛选</button></section>';
  switch (state.page) {
    case 0: return overview(rows, period, state);
    case 1: return details(rows, state);
    case 2: return overview(rows, period, state);
    case 3: return renderSkuPage({ ...state, skuModels: state.skuModels ?? createSkuModels(rows, rows, state.skuCycle ?? defaultSkuCycle(), state.skuRules) }, SKU_DETAIL_KEYS);
    case 4: return analysis(rows, state);
    case 5: return sources(state);
    case 6: return permissions();
    case 7: return renderKnowledgePage(state);
    case 8: return renderAdSupervision(state);
    default: return overview(rows, period, state);
  }
}
