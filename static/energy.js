'use strict';
window.JournalEnergy = (() => {
 const {tr:t}=Journal;
 const number=(v,units='',digits=1)=>v==null?'—':fmt(v,digits)+(units?' '+units:'');
 const value=(v,units='',digits=1)=>v==null?'—':fmt(v,digits)+(units?`<small>${units}</small>`:'');
 const percent=x=>x!=null?fmt(x,1)+'%':'—';
 const date=at=>when(at,true).replace(',','');
 const valid=(x)=>x!==null&&x!==undefined&&Number.isFinite(Number(x));
 const clipped=x=>Math.max(0,Math.min(100,Number(x)||0));
 const delta=(a,b,suffix='',digits=1)=>!valid(a)||!valid(b)?'—':(a>b?'+':'')+number(a-b,suffix,digits);
 const tone=x=>x==null?'':x>=100?'j-good':'j-bad';
 const speedText= t('低速时间','Slow time');
 const coverageText=t('功率覆盖','Power coverage');
 const regenText=t('动能回收','Regenerated');
 const drawText=t('累计放电','Discharged');
 const combinedText=t('综合表显达成率','Combined range achievement');
 const netText=t('净耗电','Net use');
 const per100=t('百公里电耗','Per 100 km');
 const panel=(title,desc,content,action='',cls='')=>`<section class="j-panel ${cls}">
  <div class="j-head"><div><h2>${title}</h2>${desc?`<p>${desc}</p>`:''}</div>${action}</div>${content}</section>`;
 const hint=text=>`<p class="j-muted e-hint">${text}</p>`;
 const card=(label,num,caption='',cls='')=>`<div class="j-stat"><span>${label}</span><strong class="${cls}">${num}</strong>${caption?`<p>${caption}</p>`:''}</div>`;
 const metrics=(...cards)=>`<div class="j-metrics">${cards.join('')}</div>`;
 const link=(view,text)=>`<a class="j-btn" href="#${view}">${text} ↗</a>`;
 const record=(id,kind='drives')=>`<button type="button" class="j-btn" data-open="${kind}" data-id="${Number(id)}">${kind==='drives'?t('行程','Trip'):t('充电','Charge')} #${Number(id)} ↗</button>`;
 const table=(headers,rows)=>`<div class="j-scroll" tabindex="0"><table class="j-table"><thead><tr>${headers.map(h=>`<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((td,i)=>`<td data-heading="${esc(headers[i])}">${td}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
 const emptyText=text=>`<div class="j-empty">${text}</div>`;
 const label=d=>esc(d.name||[d.origin,d.destination].filter(Boolean).join(' → ')||'#'+d.id);
 const method=(title,text)=>`<details class="e-method"><summary>${title}</summary>${text.map(hint).join('')}</details>`;
 const meter=(percent,color='var(--j-blue)')=>`<span class="e-meter"><i style="width:${clipped(percent)}%;background:${color}"></i></span>`;
 const formula=t('只用实际电流帧匹配 90 秒内的电压，相邻电流不超过 45 秒才积分。历史接口功率采样间隔上限为 15 秒。电流过零时分开计算放电和回收。','Each current sample is paired with voltage within 90 s. Current gaps above 45 s and legacy power gaps above 15 s are excluded. Zero crossings split discharge and recovery.');
 const caveat=t('覆盖率是可积分时长占比。低频采样可能漏掉短时峰值，空白时段不外推。每段行程覆盖均达到 90% 时才折算百公里电耗。','Coverage is the fraction of time with usable sample pairs. Brief peaks can be missed. Gaps are never scaled up. Per-100 km values require at least 90% coverage and use the full distance.');
 function rangeCard(rate,cost){
  return `<a class="panel stat-card e-range-card" href="#energy"><div class="stat-top"><span>${combinedText}</span><span class="stat-symbol">↗</span></div><div class="stat-number ${tone(rate)}">${value(rate,'%')}</div><p class="stat-note">${cost==null?t('查看能量账单','View energy ledger'):t('已录入费用 ','Recorded cost ')+number(cost,'CNY',2)}</p></a>`;
 }
 function powerBlock(p){
  const full=p.duration_s>0?p.coverage_pct:null;
  return `<div class="e-power-line">
   <div><span>${drawText}</span><strong>${value(p.discharge_kwh,'kWh',2)}</strong></div>
   <span aria-hidden="true">−</span>
   <div><span>${regenText}</span><strong class="j-good">${value(p.regen_kwh,'kWh',2)}</strong></div>
   <span aria-hidden="true">=</span>
   <div><span>${netText}</span><strong>${value(p.net_kwh,'kWh',2)}</strong></div>
  </div>
  <div class="e-coverage"><span>${coverageText}</span>${meter(full,full>=90?'var(--j-green)':'var(--j-amber)')}<b>${percent(full)}</b></div>`;
 }
 function detail(p,d){
  if(!p)return '';
  const subtitle=p.charging_overlap?t('行程与充电重叠，已跳过功率积分。','Charging overlaps this trip. Power integration was skipped.'):
   p.net_kwh==null?t('缺少连续功率采样，暂时无法估算。','No continuous power readings available.'):
   t('覆盖时段的电池端估算，包含车内设备用电。','Estimated pack flow over sampled intervals, including cabin loads.');
  const row=`<div class="e-footrow"><span>${per100} <b>${number(p.kwh_per_100km,'kWh',2)}</b></span><span>${t('回收 / 放电','Recovery / discharge')} <b>${percent(p.regen_pct)}</b></span>
   <span>${t('功率样本','Power samples')} <b>${fmt(p.samples,0)}</b></span><span>${t('有效间隔中位数','Median interval')} <b>${number(p.median_gap_s,'s')}</b></span></div>`;
  return panel(t('本程能量','Trip energy'),subtitle,powerBlock(p)+row+method(t('如何计算','How this works'),[formula,caveat]),`<span class="j-pill">${t('积分估算','Estimated')}</span>`,'e-detail');
 }
 function daily(days){
  if(!days.length)return emptyText(t('当前时段没有已结束的行程。','No completed trips in this period.'));
  const maximum=key=>days.reduce((v,d)=>valid(d[key])?Math.max(v??0,d[key]):v,null);
  const peak=maximum('discharge_kwh'), low=maximum('regen_kwh');
  const bars=days.map(d=>{
   const label=`${d.date} · ${drawText} ${number(d.discharge_kwh,'kWh',2)} · ${regenText} ${number(d.regen_kwh,'kWh',2)} · ${coverageText} ${percent(d.coverage_pct)}`;
   return `<button type="button" class="e-bar" data-day="${d.date}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="false">
     <span><i style="height:${clipped(d.discharge_kwh/(peak||1)*100)}%"></i></span>
     <span><i style="height:${clipped(d.regen_kwh/(low||1)*100)}%"></i></span>
     <small>${d.date.slice(5).replace('-','/')}</small></button>`;
  }).join('');
  return `<div class="e-legend"><span><i></i>${drawText} · ${number(peak,'kWh',2)}</span><span><i></i>${regenText} · ${number(low,'kWh',2)}</span></div>
   <div class="j-scroll e-day-scroll"><div class="e-bars">${bars}</div></div>
   <div id="e-day-summary" role="status" class="j-muted"></div>`;
 }
 function perTrip(rows){
  if(!rows.length)return emptyText(t('暂无行程','No trips yet'));
  return table([t('出发时间','Departure'),t('行程','Trip'),t('里程','Distance'),drawText,regenText,netText,per100,coverageText,t('详情','Details')],rows.map(d=>{
   const e=d.energy;
   const reason=e.charging_overlap?t('充电重叠','Charge overlap'):d.end_reason==='observation_gap'?t('采集间断','Data gap'):
    !e.covered_s?t('缺少连续功率','No power pairs'):e.coverage_pct<90?t('仅部分时段','Partial coverage'):'';
   return [esc(date(d.at)),`<span class="e-crop" title="${label(d)}">${label(d)}</span>`,number(d.distance,'km'),
    number(e.discharge_kwh,'kWh',2),`<span class="j-good">${number(e.regen_kwh,'kWh',2)}</span>`,
    number(e.net_kwh,'kWh',2),number(e.kwh_per_100km,'kWh',2),
    `<span class="${e.coverage_pct<90?'j-warn':''}">${percent(e.coverage_pct)}</span>${reason?`<small class="e-gap">${reason}</small>`:''}`,record(d.id)];
  }));
 }
 function summaryLine(title,value,foot,view){
  return `<a href="#${view}" class="e-line"><span><b>${title}</b><small>${foot}</small></span><span>${value}<em>↗</em></span></a>`;
 }
 const prices=new Map();
 function costEstimate(ch){
  const manual=prices.get(state.car);
  const price=manual??(ch.unit_cost==null?'':String(+ch.unit_cost.toFixed(4)));
  const foot=ch.priced_charges?t('默认单价按有费用的已完成充电记录加权计算。','The default price uses completed sessions with a recorded cost.'):
    t('缺少已付费充电记录，可输入电价试算。','Enter a unit price to estimate your cost.');
  return `<section class="j-panel e-price">
   <div><h2>${t('每公里电费试算','Estimated cost per km')}</h2>
   <p class="j-muted">${foot} ${t('采用表显折算电耗，不含充电损耗。','Based on rated range consumption. Excludes charging losses.')}</p></div>
   <label><span>${t('电价','Unit price')} · ¥/kWh</span>
   <input type="number" id="e-price" min="0" max="100" step="any" inputmode="decimal" placeholder="${t('输入电价','Enter price')}" value="${esc(price)}"></label>
   <output for="e-price" aria-live="polite" id="e-estimate">—</output></section>`;
 }
 function bill(data,root){
  const p=data.power, r=data.range, park=data.parking, cabin=data.comfort, ch=data.charges;
  const previous=data.previous?.range.combined_pct, diff=valid(previous)&&valid(r.combined_pct)?delta(r.combined_pct,previous,t('个百分点','pp')):null;
  const ring=`<div class="e-ring"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="51"/><circle cx="60" cy="60" r="51" pathLength="100" stroke-dasharray="${clipped(p.coverage_pct)} 100"/></svg>
   <div><b>${p.duration_s>0?percent(p.coverage_pct):'—'}</b><small>${coverageText}</small></div></div>`;
  const ribbon=`<div class="e-hero"><div>
    <span class="e-kicker">PACK ENERGY</span><h2>${t('行驶净耗电估算','Estimated driving energy')}</h2>
    <div class="e-total">${value(p.net_kwh,'kWh',2)}</div>
    <p>${t('按有效采样区间累计','Sampled intervals only')} · ${p.measured_count} / ${p.count} ${t('段行程','trips')} · ${number(p.covered_s/3600,'h')}</p>
    </div>${ring}</div>`;
  const stats=`<div class="e-split">
   <div><span>${drawText}</span><b>${value(p.discharge_kwh,'kWh',2)}</b></div>
   <div><span>${regenText}</span><b class="j-good">${value(p.regen_kwh,'kWh',2)}</b></div>
   <div><span>${t('回收 / 放电','Recovery / draw')}</span><b>${percent(p.regen_pct)}</b></div></div>`;
  const combined=summaryLine(t('行驶表显消耗','Driving range used'),number(r.valid?r.used_km:null,'km'),`${t('有效行程','Valid trips')} ${r.valid} · ${t('折合','≈')} ${number(r.equivalent_kwh,'kWh',2)}`,'drives');
  const parking=summaryLine(t('驻车表显变化','Parking drain'),number(park.total_loss_km,'km'),`${number(park.total_hours,'h')} · ${park.measured_count} / ${park.count} ${t('次可核对','valid stops')}`,'parking');
  const climate=summaryLine(t('舒适设备估算','Cabin estimate'),esc(comfortValue(cabin.energy_kwh,2))+' kWh',t('含行驶、停车和插枪期间','Driving, parked and plugged in'),'comfort');
  const charge=summaryLine(t('充入电量','Energy added'),number(ch.kwh,'kWh',2),`${ch.known_kwh} / ${ch.count} ${t('次有读数','recorded')} · ${ch.known_cost?t('已录入 ','Recorded ')+number(ch.cost,'CNY',2):t('费用未录入','Cost unknown')}`,'charging');
  const notes=[
   formula,caveat,
   t('行程按出发日、停车和充电按开始日归类。驻车项是有符号的表显差，负值代表表显回升。','Trips, stops and charges are assigned to their start day. A negative parking loss means indicated range rose.'),
   t('表显折算只参考表显减少的有效行程。每公里折算系数','Rated conversion uses eligible trips with a drop in rated range. Conversion factor')+' '+number(data.kwh_per_km*1000,'Wh/km',0)+' · '+(data.efficiency_source==='vehicle'?t('本车近期配对数据','Recent paired vehicle readings'):t('参考值','Reference')),
   t('综合达成率按行驶总里程除以表显总消耗计算，单程平均对每段行程等权。','Combined achievement divides total distance by total rated range used. Each trip has equal weight in the trip average.')
  ];
  const heading=t('每日能量变化','Daily energy');
  root.innerHTML=`<div class="j-grid">
    <section class="j-panel e-balance">${ribbon}${stats}</section>
    ${panel(t('分项核对','Compare readings'),t('计量范围有重叠，设备用电不重复相加。','Measurements overlap. Cabin use is already included where supplied by the pack.'),combined+parking+climate+charge,'','e-sources')}
   </div>
   ${metrics(card(combinedText,percent(r.combined_pct),diff?t('较前期 ','vs prior ')+diff:t('有效总里程 ÷ 表显总消耗','Total km ÷ rated km used'),tone(r.combined_pct)),
    card(t('单程平均达成率','Mean trip achievement'),percent(r.average_pct),`${r.valid} ${t('段有效行程','eligible trips')}`),
    card(t('表显折算百公里','Rated basis / 100 km'),value(r.equivalent_per_100,'kWh'),t('按配对电量与额定续航换算','From remaining energy and range')),
    card(t('行驶距离','Distance'),value(p.distance_km,'km'),t('仅已结束的行程','Completed trips only')))}
   ${costEstimate(ch)}
   ${panel(heading,t('分别按放电与回收峰值缩放，点击日期筛选下方行程。','Bars use separate scales. Select a day to filter trips.'),daily(data.days),`<button type="button" id="e-clear" class="j-btn" disabled>${t('全部日期','All dates')}</button>`)}
   ${panel(t('逐程明细','Trip breakdown'),t('单位为 kWh，缺失数据留空。','Energy is in kWh. Missing data is left blank.'),`<div id="e-trips">${perTrip(data.rows)}</div>`,link('routes',t('比较路线','Compare routes')))}
   <section class="j-panel">${method(t('统计口径和采样限制','How estimates are calculated'),notes)}</section>`;
  const input=root.querySelector('#e-price');
  const estimate=()=>{
   const price=input.valueAsNumber;
   root.querySelector('#e-estimate').textContent=valid(r.equivalent_per_100)&&input.validity.valid&&valid(price)?
    '¥'+fmt(price*r.equivalent_per_100/100,3)+' / km':t('待补充数据','Missing data');
  };
  input.oninput=()=>{
   if(input.value===''||!input.validity.valid)prices.delete(state.car);
   else prices.set(state.car,input.value);
   estimate();
  };
  estimate();
  const days=root.querySelector('.e-day-scroll');
  if(days)days.scrollLeft=days.scrollWidth;
  const pick=key=>{
   const row=data.days.find(d=>d.date===key);
   root.querySelector('#e-clear').disabled=!row;
   root.querySelectorAll('[data-day]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.day===key)));
   const info=root.querySelector('#e-day-summary');
   if(info)info.textContent=row?`${key} · ${netText} ${number(row.net_kwh,'kWh',2)} · ${coverageText} ${percent(row.coverage_pct)}`:'';
   root.querySelector('#e-trips').innerHTML=perTrip(row?data.rows.filter(d=>day(new Date(d.at))===key):data.rows);
  };
  root.querySelectorAll('[data-day]').forEach(btn=>btn.onclick=()=>pick(btn.getAttribute('aria-pressed')==='true'?null:btn.dataset.day));
  root.querySelector('#e-clear').onclick=()=>pick(null);
 }
 const sentryNames={
  off:t('观测到关闭','Off observed'),armed:t('观测到警戒','Armed observed'),idle:t('观测到待机','Idle observed'),
  mixed:t('状态有变化','Mixed states')
 };
 function parkingOutlook(p){
  const title=t('长期停放试算','Extended parking estimate');
  const n=p?.count||0, total=number(p?.hours||0,'h',0);
  const rule=t('至少需要 3 次已结束的停车，每次 4 小时以上，共 24 小时以上。','Requires three or more completed stops of at least four hours and 24 hours in total.');
  const sample=`${n} ${t('次长停','long stops')} · ${total}`;
  if(!valid(p?.rate))return panel(title,sample,hint(rule));
  const remaining=(days,rate)=>number(Math.max(0,p.rated_km-rate*days*24),'km',0);
  const rows=[1,3,7,14].map(days=>card(days+t(' 天后',days===1?' day later':' days later'),remaining(days,p.rate),
   remaining(days,p.high)+' – '+remaining(days,p.low)));
  const base=`${date(p.at)} · ${t('表显','Rated')} ${number(p.rated_km,'km')} · ${sample}`;
  return panel(title,esc(base),metrics(...rows)+hint(t('假设持续停车且不补能，按所选时段每小时掉电中位数外推。小字为上下四分位数对应的剩余表显。表显回升按零损耗处理，温度或哨兵状态变化会影响结果。','Assumes no charging. Uses the median hourly drop for the selected period. Smaller figures use the lower and upper quartiles. Range gains count as zero loss. Temperature and Sentry use may change the result.')));
 }
 function stops(data,root){
  const {rows}=data;
  const flagged=rows.filter(s=>s.unusual);
  const reasons={motion:t('存在移车迹象','Motion detected'),charge:t('检测到充电','Charge observed'),
   odometer:t('缺里程表数据','Missing odometer'),range:t('缺表显数据','Missing rated range')};
  const latest=rows.find(r=>!r.reason);
  const groups=key=>{
   const items=data.groups.filter(g=>g.field===key);
   if(!items.length)return emptyText(t('还没有可对比的样本。','No comparable samples yet.'));
   const max=Math.max(...items.map(s=>Math.abs(s.rate)),.01);
   return items.slice(0,10).map(s=>`<div class="e-compare-row">
    <div><span>${esc(key==='sentry'?sentryNames[s.name]:s.name)}</span><b>${number(s.rate,'km/h',2)}</b></div>
    ${meter(100*Math.abs(s.rate)/max,s.rate<0?'var(--j-green)':'#859fca')}
    <small>${s.count} ${t('次停车','stops')} · ${number(s.hours,'h')}</small></div>`).join('');
  };
  const intro=latest?`<div class="e-parking-home">
    <div><span class="e-kicker">PARKING</span><h2>${t('最近一次有效停车','Last measurable stop')}</h2>
     <p class="j-muted">${esc(latest.location||t('未命名地点','Unknown place'))} · ${number(latest.hours,'h')} · ${date(latest.end)}</p></div>
    <div class="e-parking-flow"><b>${number(latest.start_km,'km')}</b><i>→</i><b>${number(latest.end_km,'km')}</b></div>
    <div><b class="${latest.unusual?'j-warn':''}">${t('表显减少 ','Range drop ')}${number(latest.loss_km,'km')}</b>
     <p class="j-muted">${latest.partial?t('截至最后一次有效采样','Through the last valid sample'):sentryNames[latest.sentry]||t('哨兵状态未确认','Sentry unknown')}</p></div>
    </div>`:emptyText(t('尚无可核对的停车记录。','No verifiable parking intervals.'));
  const tableRows=items=>items.length?table([t('停车时间','Start'),t('地点','Place'),t('时长','Time'),t('表显减少','Range drop'),
    t('每小时','Hourly'),t('哨兵 / 空调','Sentry / climate'),t('首次休眠','First sleep'),t('休眠后在线','Online after sleep'),t('核对状态','Check'),t('前一记录','Prior event')],
    items.map(s=>[`<span title="${date(s.start)} → ${date(s.end)}">${when(s.start)}</span>`,
     `<span class="e-crop" title="${esc(s.location)}">${esc(s.location||'—')}</span>`,number(s.hours,'h'),
     `<span class="${s.unusual?'j-warn':s.loss_km<0?'j-good':''}">${number(s.loss_km,'km')}</span>`,
     number(s.km_per_hour,'km',2),(sentryNames[s.sentry]||'—')+(s.hvac?t(' · 空调开过',' · Climate on'):''),
     number(s.first_sleep_min,'min',0),number(s.wakes,'',0),
     s.reason?`<span class="j-muted">${reasons[s.reason]}</span>`:s.unusual?
      `<span class="j-warn">${t('偏高 · 常态 ','High · Typical ')}${number(s.baseline,'km/h',2)}</span>`:
      s.partial?t('截至末次采样','Through latest sample'):t('已计入','Included'),record(s.id,s.kind)])):emptyText(t('没有匹配记录。','No matching stops.'));
  const labels=[['all',t('全部','All')],['measured',t('有效','Included')],['unusual',t('偏高','High')],['missing',t('未计入','Excluded')]];
  root.innerHTML=`<section class="j-panel">${intro}</section>
    ${metrics(card(t('累计表显减少','Range drop'),value(data.total_loss_km,'km'),t('折合 ','Equivalent ')+number(data.equivalent_kwh,'kWh',2)),
     card(t('有效停车时长','Measured time'),value(data.total_hours,'h'),`${data.measured_count} / ${data.count} ${t('次有效','valid stops')}`),
     card(t('平均每小时减少','Mean drop / hour'),value(data.rate,'km',2),t('按停车时长加权','Weighted by duration')),
     card(t('偏高记录','Unusual stops'),value(flagged.length,'',0),t('对比历史相近时长','Compared with similar durations'),flagged.length?'j-warn':''))}
    <div class="j-grid">
    ${panel(t('按停车地点','By location'),t('显示有效停车时间最多的十个地点。','Top ten locations by measured time.'),groups('location'))}
    ${panel(t('按哨兵状态','By observed Sentry state'),t('仅表明停车期间曾观测到该状态，不能用来单独计量哨兵耗电。','Observed states only. These are not Sentry-specific energy readings.'),groups('sentry'))}
    </div>
    ${parkingOutlook(data.projection)}
    ${panel(t('停车明细','Parking records'),t('负数代表表显回升，可能受到温度和车辆估算调整的影响。','A negative drop means rated range rose. Temperature or revised estimates may contribute.'),
      `<div id="e-stops">${tableRows(rows)}</div>`,`<div class="e-actions">${labels.map(([key,label])=>`<button class="j-btn" data-stops="${key}" aria-pressed="${key==='all'}">${label}</button>`).join('')}</div>`)}
    <div class="j-panel">${method(t('哪些停车会计入','Included stops'),[
     t('按停车开始日筛选，时长至少 30 分钟。充电会拆分停车时段。里程表变化超过 0.5 km、位置移动超过 0.4 km 或有明显行驶采样时跳过。','Stops are grouped by start day and must span at least 30 minutes. Charging splits a stop. Odometer changes over 0.5 km, location changes over 0.4 km or observed driving exclude it.'),
     t('以明确的休眠记录为准。离线或没有采样时，休眠和唤醒次数留空。','Sleep and returns online require explicitly recorded sleep. Offline periods alone are insufficient.'),
     t('至少有 4 次历史静置停车（未开空调且未启用哨兵）时长在本次一半至两倍之间时，若本次静置减少至少 4 km 且每小时减少量高于历史中位数加 0.3 km 或 3 倍中位绝对偏差中的较大值，则标为偏高。','With four or more comparable quiet stops (no climate or Sentry use, half to twice the duration), flag a quiet-stop drop of at least 4 km when the hourly rate exceeds the median by more than the greater of 0.3 km/h and three median absolute deviations.')
    ])}</div>`;
  const buttons=root.querySelectorAll('[data-stops]');
  buttons.forEach(b=>b.onclick=()=>{
   const key=b.dataset.stops;
   buttons.forEach(el=>el.setAttribute('aria-pressed',String(el===b)));
   root.querySelector('#e-stops').innerHTML=tableRows(rows.filter(s=>key==='all'||(key==='measured'&&!s.reason)||(key==='unusual'&&s.unusual)||(key==='missing'&&s.reason)));
  });
 }
 function forecast(data,root){
  const s=data.snapshot, recent=data.scenarios[0];
  const keys={recent:t('近期驾驶习惯','Recent driving'),similar:t('相近气温 ±5°C','Temperature ±5°C'),slow:t('市区低速 · 均速 <30','Average speed <30 km/h'),
   fast:t('较快行驶 · 均速 ≥60','Average speed ≥60 km/h'),cold:t('低温 <5°C','Cold <5°C'),mild:t('温和 15–25°C','Mild 15–25°C')};
  const rated=s.rated_battery_range_km, cap=Math.max(1,rated||0,...data.scenarios.map(x=>x.high_km||0),...data.scenarios.map(x=>x.estimate_km||0));
  const rows=data.scenarios.map(scenario=>{
   const range=valid(scenario.estimate_km);
   return `<div class="e-case">
    <div><b>${keys[scenario.key]}</b><span>${scenario.count} ${t('程','trips')} · ${number(scenario.distance_km,'km',0)}</span></div>
    <div>${range?`<div class="e-track"><i style="left:${clipped(100*scenario.low_km/cap)}%;width:${clipped(100*(scenario.high_km-scenario.low_km)/cap)}%"></i><b style="left:${clipped(100*scenario.estimate_km/cap)}%"></b><em style="left:${clipped(100*rated/cap)}%"></em></div>`:''}</div>
    <div>${range?`<b>${number(scenario.estimate_km,'km',0)}</b><span>${fmt(scenario.low_km,0)}–${number(scenario.high_km,'km',0)}</span>`:`<span>${scenario.count<3?t('样本不足','Too few trips'):t('缺少表显数据','No rated range')}</span>`}</div></div>`;
  }).join('');
  const error=valid(data.median_error_pct)?t('历史距离推算的中位相对误差为 ','Median relative trip-distance error ')+percent(data.median_error_pct)+' · '+data.tests+t(' 次回测',' tests'):t('还没有足够历史数据回测。','More history is needed to backtest.');
  root.innerHTML=`<section class="j-panel e-forecast">
    <div><span class="e-kicker">PERSONAL RANGE</span><h2>${t('按近期习惯估算','Based on recent driving')}</h2>
    <div class="e-total">${value(recent.estimate_km,'km',0)}</div>
    <p>${valid(recent.low_km)?t('历史中间一半的表现折合 ','Middle 50% of past trips ')+fmt(recent.low_km,0)+'–'+number(recent.high_km,'km',0):t('至少需要 3 段有效行程和剩余表显。','Requires at least three eligible trips and a current range reading.')}</p></div>
    <div class="e-snapshot"><div><span>${t('最近表显','Last rated range')}</span><b>${number(rated,'km')}</b></div>
    <div><span>${t('电量 / 气温','Level / outside')}</span><b>${number(s.battery_level,'%',0)} · ${number(s.outside_temp,'°C')}</b></div>
    <small>${s.date?date(s.date):'—'}</small></div></section>
    ${panel(t('同一电量，不同路况','Scenarios at this level'),t('白点是估算值，蓝色区间为历史第 25 至 75 百分位，虚线为表显。','White dot is the estimate, blue band is the historical 25th–75th percentile, dashed line is rated range.'),rows)}
    ${panel(t('预测依据与误差','Basis and error'),esc(error),
     hint(t('取所选期间最后 30 段有效行程的综合表显达成率乘以剩余表显。场景按该期间内的匹配行程分别计算。','The latest 30 valid trips in this period determine the overall ratio. Scenarios use matching trips across the period.'))+
     hint(`${t('已采用','Included')} ${data.eligible} · ${t('未采用','Excluded')} ${data.excluded} · ${t('仅统计至少 5 km、无充电重叠和观测中断、达成率在 25% 至 200% 的行程。','Trips must be 5 km or longer with no charging overlap or observed interruption, and achievement of 25–200%.')}`)+
     hint(t('回测只使用更早的行程，根据本程表显减少量推算行驶距离。结果用于用车参考，实际续航还会随路况和气温变化。','Backtests use earlier trips only to infer distance from each observed range drop. Real range varies with route and temperature.')))}
  `;
 }
 function shapeCoords(points){
  if(!points?.length)return [];
  const xs=points.map(p=>p[1]*Math.cos(points[0][0]*Math.PI/180)),ys=points.map(p=>p[0]);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
  const scale=Math.min(86/Math.max(.00001,maxX-minX),42/Math.max(.00001,maxY-minY));
  return points.map((_,i)=>[50+(xs[i]-(minX+maxX)/2)*scale,28-(ys[i]-(minY+maxY)/2)*scale].map(x=>x.toFixed(2)));
 }
 function sparkPath(points){
  const coords=shapeCoords(points);
  if(!coords.length)return '';
  const dot=(p,color)=>`<circle cx="${p[0]}" cy="${p[1]}" r="3.3" fill="${color}" stroke="#1a1d22"/>`;
  return `<svg class="e-path" viewBox="0 0 100 56" aria-hidden="true"><polyline points="${coords.map(p=>p.join(',')).join(' ')}" fill="none" stroke="#96b9eb" stroke-width="2" stroke-linejoin="round"/>${dot(coords[0],'#fff')}${dot(coords.at(-1),'#ff747c')}</svg>`;
 }
 function routeProfile(group){
  const parts=group.sections||[], xy=shapeCoords(group.shape);
  if(!parts.length||xy.length!==33)return '';
  const info=t('按行驶进度等分八段，展示每段百公里净耗电中位数。每次功率覆盖须达 90%，同段至少有两次有效记录。','Eight equal distances, showing median net kWh per 100 km. Each section needs two trips with at least 90% power coverage.');
  const title=t('同路线分段能耗','Energy along this route');
  const active=parts.map((p,i)=>({...p,i})).filter(p=>valid(p.rate)).sort((a,b)=>b.rate-a.rate);
  if(!active.length)return panel(title,info,hint(t('还没有重复且覆盖充分的路段。','No section has enough power readings yet.')));
  const highest=active[0], lowest=active.at(-1);
  const color=p=>!valid(p.rate)?'#626c7c':p.rate<0?'#49cd9c':p.rate<16?'#80bcff':p.rate<25?'#f9bc65':'#ff7379';
  const trace=parts.map((p,i)=>`<polyline data-path="${i}" stroke="${color(p)}" points="${xy.slice(i*4,i*4+5).map(v=>v.join(',')).join(' ')}"/>`).join('');
  const circle=(v,color)=>`<circle cx="${v[0]}" cy="${v[1]}" fill="${color}" stroke="#101419" r="2.3"/>`;
  const picture=`<svg viewBox="0 0 100 56" aria-hidden="true" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round">${trace}${circle(xy[0],'#fff')}${circle(xy.at(-1),'#ff7379')}</svg>`;
  const buttons=parts.map((p,i)=>`<button type="button" data-part="${i}" style="--swatch:${color(p)}">
    <span>${t('第 ','#')}${i+1}${t(' 段','')}</span><strong>${number(p.rate)}</strong></button>`).join('');
  return panel(title,info,`<div class="e-profile"><div class="e-trace">${picture}</div>
    <div><div class="e-section-controls">${buttons}</div>
    <div class="e-section-info" role="status"></div>
    ${hint(t('按图中白点至红点的方向编号，点击数字定位路段。灰色为数据不足，示意图以最近一次轨迹为准。','From white to red. Select a number to locate a section. Grey means insufficient data. Diagram uses the latest trace.'))}</div></div>`,
   active.length>1&&highest.rate-lowest.rate>.1?`<span class="j-pill">${t('最高为第 ','Highest · #')}${highest.i+1}${t(' 段','')}</span>`:'','e-route-energy');
 }
 function bindRouteProfile(group,target){
  const buttons=target.querySelectorAll('[data-part]');
  if(!buttons.length)return;
  const lines=target.querySelectorAll('[data-path]');
  const select=i=>{
   const d=group.sections[i], km=group.typical.distance/group.sections.length;
   buttons.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
   lines.forEach((line,j)=>{line.style.opacity=i===j?'1':'.5';line.style.strokeWidth=i===j?'3.5':'1.8'});
   target.querySelector('.e-section-info').textContent=
    `${t('距起点约 ','From start, approx. ')}${fmt(km*i,1)}–${number(km*(i+1),'km')} · ${d.count} ${t('次有效','valid trips')} · ${number(d.rate,'kWh/100 km')}`;
  };
  const i=group.sections.reduce((best,p,j)=>valid(p.rate)&&(best===null||p.rate>group.sections[best].rate)?j:best,null);
  buttons.forEach((b,j)=>b.onclick=()=>select(j));
  lines.forEach((line,j)=>line.onclick=()=>select(j));
  select(i??0);
 }
 function routes(data,root){
  const title=t('路线分组','Route groups');
  const guide=t('实际轨迹按里程等距取样，比较行驶方向、起终点、路程和沿途位置。只列出走过至少两次的路线。','Routes are matched by direction, endpoints, length and landmarks sampled by distance. Only repeated routes appear.');
  if(!data.groups.length){
   root.innerHTML=panel(title,guide,emptyText(t('当前时段没有可匹配的重复路线，可扩大日期范围。','Try a wider date range to find repeated routes.')));
   return;
  }
  root.innerHTML=`<div class="e-routes">
   <section class="j-panel e-picker"><div class="j-head"><h2>${title} · ${data.groups.length}</h2></div>
    <div class="e-group-list">${data.groups.map((g,i)=>`<button type="button" data-route-pick="${i}" aria-pressed="${i===0}">
     ${sparkPath(g.shape)}<span><b>${label(g)}</b><small>${g.rows.length} ${t('次','trips')} · ${number(g.typical.distance,'km')}</small></span></button>`).join('')}</div>
    ${hint(`${t('已匹配','Matched')} ${data.matched} / ${data.total} · ${t('有效轨迹','Usable tracks')} ${data.usable}`)}
   </section><div class="j-stack" id="e-route-data"></div></div>${hint(guide)}`;
  const target=root.querySelector('#e-route-data');
  const buttons=root.querySelectorAll('[data-route-pick]');
  function select(id){
   const g=data.groups[id], last=g.rows[0], prev=g.history;
   buttons.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===id)));
   const pair=(title,a,b,unit='',digits=1)=>[title,number(a,unit,digits),number(b,unit,digits),delta(a,b,unit==='%'?t('个百分点','pp'):unit,digits)];
   const hours=g.hours.filter(h=>h.count>=3&&h.minutes!=null);
   const best=hours.length>1?[...hours].sort((x,y)=>x.minutes-y.minutes)[0]:null;
   const foot=best?`${t('历史用时较短的出发时段','Shortest typical travel time')} · ${String(best.hour).padStart(2,'0')}:00–${String(best.hour).padStart(2,'0')}:59 · ${number(best.minutes,'min')}`:
    t('至少两个出发时段各积累 3 次后再比较。','Comparisons need at least two departure hours with three trips each.');
   target.innerHTML=`${panel(label(g),esc([g.origin,g.destination].filter(Boolean).join(' → ')),
     metrics(card(t('最近用时','Last duration'),value(last.minutes,'min'),g.rank?t('用时排序 ','Time rank ')+g.rank+' / '+g.rows.length:''),
      card(t('历史最快','Fastest'),value(g.fastest,'min'),t('用时极差 ','Spread ')+number(g.spread,'min')),
      card(t('最近达成率','Last achievement'),percent(last.rate),esc(when(last.at)),tone(last.rate))),record(last.id))}
     ${panel(t('最近一次与历史对比','Latest vs. past trips'),t('历史列排除本次，达成率用综合值，其他指标用中位数。','Prior trips only. Combined achievement and median values for other metrics.'),
      table([t('指标','Metric'),t('本次','Latest'),t('历史','History'),t('差值','Change')],[
       pair(t('实际距离','Distance'),last.distance,prev.distance,'km'),
       pair(t('行驶时长','Duration'),last.minutes,prev.minutes,'min'),
       pair(speedText,last.wait_min,prev.wait_min,'min'),
       pair(t('表显达成率','Achievement'),last.rate,prev.rate,'%'),
       pair(per100,last.energy.kwh_per_100km,prev.power_per_100,'kWh'),
       pair(t('驾驶评分','Score'),last.score,prev.score,'',0)
      ])+hint(t('按间隔不超过 20 秒的新车速估计低于 5 km/h 的时间，车速覆盖不足 50% 时不估计。','Time below 5 km/h uses speed updates no more than 20 s apart, requiring 50% coverage.')))}
     ${routeProfile(g)}
     ${panel(t('按出发时段','By departure hour'),esc(foot),
      table([t('出发','Start'),t('次数','Trips'),t('用时中位数','Median time'),speedText,t('达成率','Achievement')],
       g.hours.map(h=>[String(h.hour).padStart(2,'0')+':00',h.count,number(h.minutes,'min'),number(h.wait_min,'min'),percent(h.rate)])))}
     ${panel(t('路线记录','Matched trips'),t('点击记录查看行程轨迹与扣分详情。','Open a trip for replay and driving evidence.'),
      table([t('行程','Trip'),t('出发','Start'),t('气温','Outside'),t('用时','Time'),t('达成率','Achievement'),t('评分','Score')],
       g.rows.map(row=>[record(row.id),when(row.at),number(row.temperature,'°C'),number(row.minutes,'min'),percent(row.rate),number(row.score,'',0)])))}
   `;
   bindRouteProfile(g,target);
  }
  buttons.forEach((button,i)=>button.onclick=()=>select(i));select(0);
 }
 function render(view,data,root) {
  ({energy:bill,parking:stops,forecast,routes})[view](data,root);
 }

 // Use recorded intervals for map overlays. The playback marker and its
 // animation clock are independent of this static rendering path.
 function lookup(spans,at) {
  let low=0,high=spans.length;
  while (low<high){const mid=(low+high)>>1;if(spans[mid][0]<=at)low=mid+1;else high=mid;}
  const row=spans[low-1];
  return row&&at<=row[1]?row:null;
 }
 function speeds(pts) {
  const out=[];
  let prior=null;
  for(const pt of pts){
   if(!pt.fresh_speed||!valid(pt.speed)||pt.speed<0||pt.speed>300)continue;
   const at=Date.parse(pt.date),v=Number(pt.speed);
   if(prior){
    const gap=(at-prior.at)/1000;
    if(gap>=1&&gap<=15){
     const dv=v-prior.v, acceleration=dv/(3.6*gap);
     out.push([prior.at,at,acceleration,dv,prior.v,v]);
    }
   }
   prior={at,v};
  }
  return out;
 }
 const missing='#77808e', recovery='#32dc9f', blue='#66b7ff', hot='#f46061', amber='#f6b868', normal='#809cb5';
 const modeInfo={
  speed:[t('速度','Speed'),t('车速 · 0 至 120+ km/h','Speed · 0–120+ km/h')],
  power:[t('功率','Power'),t('绿为回收，蓝至红为放电功率升高。','Green indicates recovery. Blue to red shows rising discharge power.')],
  regen:[t('回收','Recovery'),t('绿色为回收路段，深色为未观测到回收。','Green shows recovery, dark segments have no observed recovery.')],
  use:[t('能耗','Energy'),t('各采样区间净电耗，绿为净回收，蓝至红为电耗升高。至少移动 50 米。','Net use per sample interval over at least 50 m. Green shows net recovery. Blue to red shows higher consumption.')],
  motion:[t('平顺度','Smoothness'),t('红色为强减速，橙色为急加速。仅对相邻实测速度计算。','Red shows hard slowing, amber shows rapid acceleration. Based on successive reported speeds.')],
  traffic:[t('低速','Slow traffic'),t('红色低于 5 km/h，橙色低于 20 km/h。低速不一定代表堵车。','Red below 5 km/h, amber below 20 km/h. Slow driving need not indicate congestion.')],
  elevation:[t('海拔','Elevation'),t('蓝色为较低海拔，橙色为较高海拔。','Blue shows lower elevations, amber shows higher elevations.')],
  climate:[t('空调','Climate'),t('蓝色为已观测到空调开启，深色为关闭。','Blue shows observed climate operation. Dark segments indicate off.')]
 };
 function attachMap(entry,replay) {
  if(!entry?.segments.length)return;
  const el=entry.map.getContainer(), wrap=el.closest('.amap-wrap');
  const power=replay.energy?.spans||[], climate=replay.comfort?.hvac_spans||[];
  const motion=speeds(replay.points);
  const heights=entry.points.filter(p=>valid(p.elevation)).map(p=>Number(p.elevation));
  const low=Math.min(...heights), high=Math.max(...heights);
  const present={speed:true,power:power.length,regen:power.length,use:power.length,motion:motion.length,
                 traffic:motion.length,elevation:heights.length>=2,climate:climate.length};
  const box=document.createElement('div');box.className='e-overlay';
  const unknown=t('灰色为采样不足。','Grey indicates gaps.');
  box.innerHTML=`<div class="e-actions">${Object.entries(modeInfo).map(([key,[name]])=>
    `<button type="button" class="j-btn" aria-pressed="${key==='speed'}" data-shade="${key}" ${present[key]?'':'disabled'} title="${present[key]?name:unknown}">${name}</button>`).join('')}</div>
    <div class="j-muted" role="status">${modeInfo.speed[1]}</div>`;
  el.before(box);
  const distance=new Map();
  for(const seg of entry.segments){
   const ta=Date.parse(seg.a.date),tb=Date.parse(seg.b.date);
   const center=(ta+tb)/2;
   const km=geoDistM(seg.a,seg.b)/1000;
   const gap=!(tb>ta&&tb-ta<=45000&&km>=0&&km*3600000/(tb-ta)<240);
   const span=gap?null:lookup(power,center);
   seg.e={span,center,gap,motion:lookup(motion,center),climate:lookup(climate,center)};
   if(span&&km>0)distance.set(span,(distance.get(span)||0)+km);
  }
  function shade(s,mode) {
   const {span,center,motion:mv,climate:hv}=s.e;
   if(mode==='speed')return [speedColor(s.speed),''];
   if(s.e.gap)return [missing,t('采样不足','Sampling gap')];
   if(mode==='elevation'&&valid(s.b.elevation)){
    const height=Number(s.b.elevation);
    return [(height-low)/(high-low||1)<.5?blue:amber,number(height,'m',0)];
   }
   if(mode==='climate'&&hv)return hv[2]?[blue,t('空调开启','Climate on')]:['#485972',t('空调关闭','Climate off')];
   if(mv&&mode==='motion'){
    const rate=mv[2],dv=mv[3];
    return [dv<=-15&&rate<=-2?hot:dv>=15&&rate>=1.8?amber:normal,number(rate,'m/s²',2)];
   }
   if(mv&&mode==='traffic'){
    const v=mv[4]+(mv[5]-mv[4])*(center-mv[0])/(mv[1]-mv[0]);
    return [v<5?hot:v<20?amber:normal,number(v,'km/h')];
   }
   if(span){
    const [start,end,a,b]=span, kw=a+(b-a)*(center-start)/(end-start);
    if(mode==='power')return [kw<0?recovery:kw<15?blue:kw<40?amber:hot,number(kw,'kW')];
    if(mode==='regen')return [kw<0?recovery:'#43516a',number(Math.max(0,-kw),'kW')];
    if(mode==='use'&&distance.get(span)>=.05){
     const rate=(a+b)*(end-start)/7200000*100/distance.get(span);
     return [rate<0?recovery:rate<16?blue:rate<25?amber:hot,number(rate,'kWh/100 km')];
    }
   }
   return [missing,t('采样不足','Sampling gap')];
  }
  const buttons=box.querySelectorAll('button');
  for(const b of buttons)b.onclick=()=>{
   const mode=b.dataset.shade;
   buttons.forEach(el=>el.setAttribute('aria-pressed',String(b===el)));
   const legend=wrap.querySelector('.speed-legend');if(legend)legend.hidden=mode!=='speed';
   box.querySelector('[role=status]').textContent=modeInfo[mode][1]+' '+(mode==='speed'?'':unknown);
   entry.segments.forEach(s=>{
    const [color,tip]=shade(s,mode);s.line.setStyle({color});
    s.line.setTooltipContent(s.base+(tip?' · '+modeInfo[mode][0]+' '+esc(tip):''));
   });
   entry.markers.forEach(({mark})=>{
    if(mode==='speed'){if(!entry.map.hasLayer(mark))mark.addTo(entry.map);}
    else if(entry.map.hasLayer(mark))entry.map.removeLayer(mark);
   });
   entry.map.invalidateSize({animate:false,pan:false});
  };
 }
 function parkingTodo(task){
  const done=!!task.completed_at, e=done?task.completion:task.evidence;
  if(!e)return '';
  const text=done?t('后续两次相近时长停车的表显变化已回到常态范围。','Two subsequent comparable stops returned to the usual range.'):
   t('本次停车 ','Parked for ')+number(e.hours,'h')+t('，表显减少 ',', rated range fell ')+number(e.loss,'km')+
   t('。常态每小时减少 ',' · Usual hourly loss ')+number(e.normal,'km',2);
  return `<li class="vehicle-todo"><div><a href="#parking"><strong>${t('查看驻车掉电','Check parking drain')} ↗</strong></a><p>${esc(text)}</p></div>
   <span class="vehicle-todo-tag ${done?'is-done':''}">${done?t('AI 已确认完成','Verified by AI'):t('待观察','Monitoring')}</span></li>`;
 }
 return {rangeCard,detail,render,attachMap,parkingTodo};
})();
