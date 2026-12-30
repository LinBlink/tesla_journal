'use strict';
// The report modules are independent of the generated app.en.js bundle.
window.Journal = (() => {
 const en = document.documentElement.lang === 'en';
 const tr = (zh,english) => en ? english : zh;
 const titles = {
  routes: [tr('常用路线','Frequent routes'),tr('按行驶方向和轨迹匹配，看看同一条路哪次更省时、省电。','Compare time and efficiency on repeated paths in the same direction.')],
  energy: [tr('能量账单','Energy ledger'),tr('核对行驶、回收、驻车和补能，查看每项估算的采样覆盖。','Explore pack energy, recovery, parking and charging with sample coverage.')],
  parking: [tr('驻车掉电','Parking drain'),tr('比较停车前后的表显变化，排除补能和明显移车。','Compare rated range between stops, excluding charging and apparent movement.')],
  forecast: [tr('个性化续航','Personal range'),tr('用自己的行程估算剩余里程，并查看历史预测误差。','Estimate remaining distance from your own trips and check historical errors.')],
  battery: [tr('电池趋势','Battery trends'),tr('比较相似温度和电量下的电池状态，追踪长期变化。','Compare battery observations at similar temperatures and levels.')],
  tires: [tr('轮胎健康','Tire health'),tr('跟踪四轮压差、温度和持续变化。','Track relative tire pressure, temperature and persistent changes.')],
  firmware: [tr('版本对比','Version comparison'),tr('按车辆软件版本比较驾驶、补能和驻车表现。','Compare driving, charging and parking by software version.')],
  monitor: [tr('采集健康','Data health'),tr('跟踪车辆遥测、数据入库、接口额度和行程完整性。','Inspect telemetry, storage, request budgets and trip continuity.')],
  calendar: [tr('用车日历','Activity calendar'),tr('按日回看行程和充电记录。','Browse trips and charging sessions by day.')],
  places: [tr('城市足迹','Travel map'),tr('从到访地点、轨迹和历史行程回顾探索范围。','Revisit places and routes from your recorded journeys.')],
  stations: [tr('充电站档案','Charging sites'),tr('对照常用站点的补能表现，回顾两次充电之间的用车情况。','Compare charging sites and review driving between charges.')],
  yearbook: [tr('年度报告','Year in review'),tr('一年的里程、足迹、音乐与难忘时刻。','Mileage, places, music and milestones from your year.')],
  reports: [tr('用车报告','Driving reports'),tr('按日、周、月复盘驾驶与能耗，按需生成 AI 解读。','Review each day, week or month. Request an AI explanation on demand.')]
 };
 const groups = [
  {key:'overview',name:tr('车辆总览','Overview'),views:['overview']},
  {key:'nav',name:tr('快速导航','Quick Nav'),views:['nav']},
  {key:'control',name:tr('远程控制','Controls'),views:['control']},
  {key:'automation',name:tr('自动化','Automation'),views:['automation']},
  {key:'drives',name:tr('行程中心','Trips'),views:['drives','routes','positions'],countKey:'drives'},
  {key:'energy',name:tr('能源中心','Energy'),views:['energy','parking','forecast','comfort','charging','charges','stations']},
  {key:'health',name:tr('车辆健康','Health'),views:['battery','tires','alerts','firmware','updates'],alertCount:true},
  {key:'life',name:tr('用车生活','Journal'),views:['calendar','places','yearbook','listening','payback']},
  {key:'assistant',name:tr('AI 助手','Assistant'),views:['assistant','reports']},
  {key:'data',name:tr('系统与数据','System'),views:['monitor','data','states','geofences']}
 ].map(g=>({...g,href:'#'+g.views[0]}));
 const labels = {
  positions:tr('轨迹与采样','Tracks & samples'),charging:tr('充电记录','Sessions'),
  charges:tr('充电采样','Samples'),comfort:tr('空调与副耗电','Accessories'),
  updates:tr('更新日志','Update log'),data:tr('原始数据','Raw data'),
  forecast:tr('续航预测','Range'),calendar:tr('用车日历','Calendar'),stations:tr('充电站','Sites')
 };
 const groupOf = view => groups.find(g=>g.views.includes(view));
 const has = view => Object.hasOwn(titles,view);
 const noDates = ['nav','control','automation','assistant','reports','alerts','updates','geofences','data','monitor','calendar','yearbook'];
 function setup(sections,icons) {
  for (const [key,[name,description]] of Object.entries(titles)) sections[key]={name,title:name,description};
  icons.nav='M3 11l18-8-8 18-2.5-7.5L3 11z';
  icons.control='M12 3v3 M12 18v3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M3 12h3 M18 12h3 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1 M12 12m-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0';
  icons.automation='M4 6h5 M15 6h5 M9 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M4 18h5 M15 18h5 M9 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M12 8v8 M7 12h10';
  icons.health='M3 12h5l3-8 4 16 2-8h4 M4 7V5h3 M17 19h3v-2';
  icons.life='M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2 M7 2v4 M17 2v4 M3 9h18 M7 13h2 M12 13h2 M7 17h2';
  const first=document.querySelector('#range-select');
  const days = [['1',tr('今天','Today')],['week',tr('本周','This week')],['month',tr('本月','This month')],['year',tr('本年','This year')]];
  for(const [v,l] of days.reverse())first.add(new Option(l,v),0);
  const dock=document.querySelector('.mobile-dock');
  const links = [['overview',tr('车辆','Car')],['drives',tr('行程','Trips')],['energy',tr('能源','Energy')],['assistant',tr('AI 助手','AI')]];
  dock.querySelectorAll(':scope > a').forEach((a,i)=>{
   const [key,name]=links[i];a.href='#'+key;a.dataset.tab=key;a.innerHTML=`<span>${icon(key)}</span>${name}`;
  });
  const sheet=dock.querySelector('.more-sheet'), logout=sheet.querySelector('#mobile-logout');
  sheet.innerHTML=groups.filter(g=>['nav','control','automation','health','life','data'].includes(g.key)).map(g=>`<div>
   <strong>${g.name}</strong><div class="j-mobile-items">${g.views.map(k=>`<a href="#${k}">${labels[k]||sections[k].name}</a>`).join('')}</div></div>`).join('');
  sheet.append(logout);
  document.addEventListener('click',event=>{if(!event.target.closest('#mobile-more'))document.querySelector('#mobile-more').open=false;});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelector('#mobile-more').open=false;});
  const status=document.querySelector('.sidebar-footer a');
  if(status)status.href='#monitor';
 }
 function tabs(view) {
  const g=groupOf(view);
  if(!g || g.views.length<2)return '';
  return `<nav aria-label="${g.name}" class="subtabs">${g.views.map(k=>
   `<a href="#${k}" class="subtab ${view===k?'active':''}" ${view===k?'aria-current="page"':''}>${esc(labels[k]||sections[k].name)}</a>`
  ).join('')}</nav>`;
 }
 function quickRange(value,today) {
  const d=new Date(today+'T00:00:00Z');
  if(value==='week')d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  else if(value==='month')d.setUTCDate(1);
  else if(value==='year')d.setUTCMonth(0,1);
  else d.setUTCDate(d.getUTCDate()-(Number(value)-1));
  return d.toISOString().slice(0,10);
 }
 const options = new Map();
 let previous = null;
 function leave() {
  if(previous?.view==='places')window.JournalLife?.destroy?.();
  previous=null;
 }
 function owner(view) {
  if(['battery','tires','firmware','monitor'].includes(view))return window.JournalHealth;
  if(['calendar','places','stations','yearbook'].includes(view))return window.JournalLife;
  if(view==='reports')return window.JournalInsights;
  return window.JournalEnergy;
 }
 async function load(epoch,quiet) {
  const view=state.view, car=state.car, key=car+'/'+view, slot=$('#view');
  const status=$('#refresh-status'),btn=$('#refresh-button');
  const args={view, ...options.get(key)};
  const params=noDates.includes(view)?new URLSearchParams({car,...args}).toString():query(args);
  const label=tr('正在读取记录…','Loading records…');
  if(!quiet||previous?.view!==view){
   leave();
   slot.innerHTML=tabs(view)+`<div class="loading-panel"><div class="loading-dot"></div>${label}</div>`;
  }
  status.textContent=label;btn.disabled=true;
  try {
   const data=await api('/api/lab?'+params);
   if(epoch!==state.epoch)return;
   const signature=JSON.stringify(data);
   const same=previous?.view===view&&previous.params===params&&previous.signature===signature;
   if(!same || view==='monitor'){
    leave();
    const reload=changes=>{
     if(view!==state.view||car!==state.car)return;
     options.set(key,{...options.get(key),...changes});
     return loadView(true);
    };
    slot.innerHTML=tabs(view)+'<div id="j-content" class="j-stack"></div>';
    const root=slot.querySelector('#j-content');
    previous={view,params,signature};
    await owner(view).render(view,data,root,reload);
    if(epoch!==state.epoch)return;
   }
   notify('');
   status.textContent=tr('检查于 ','Checked ')+when(new Date());
  }catch(error){
   if(epoch!==state.epoch)return;
   notify(error.message,true);
   status.textContent=tr('更新失败','Check failed');
   if(!quiet||!slot.querySelector('#j-content')?.childElementCount){
    leave();
    slot.innerHTML=tabs(view)+empty(tr('暂时无法读取记录','Cannot load records'),tr('请稍后刷新重试。','Try refreshing later.'));
   }
  }finally{if(epoch===state.epoch)btn.disabled=false;}
 }
 function overviewExtras(){
  const element=document.querySelector('#j-pulse');
  if(element)api('/api/lab?'+query({view:'pulse'})).then(data=>{
   if(element.isConnected)window.JournalHealth.pulse(data,element);
  }).catch(()=>{if(element.isConnected)element.innerHTML=`<a class="j-btn" href="#monitor">${tr('检查采集状态','Check data health')} ↗</a>`;});
 }
 const prompts = en?['How far did I drive this year?','Which trip had the best range achievement last month?','How much range did the AC use in the last 30 days?','What was my parking drain last week?','How was my last trip?','How much did I charge this month?']:
  ['今年一共开了多少公里','上个月哪次行程的表显达成率最高','最近30天空调消耗了多少续航','上周驻车掉电多少','最近一次行程的能耗和表现如何','本月充了多少度电'];
 function references(m) {
  const refs=(Array.isArray(m.refs)?m.refs:[]).filter(r=>['drives','charging'].includes(r?.kind)&&Number.isSafeInteger(r.id)&&r.id>0);
  const src=({local:tr('本地统计','Local data'),hybrid:tr('统计与 AI 解读','Data and AI'),openrouter:'OpenRouter'})[m.source];
  if(!refs.length&&!src)return '';
  return `<div class="j-refs">${src?`<span class="j-muted">${esc(src)}</span>`:''}${refs.map(r=>
   `<button class="j-btn" data-open="${r.kind}" data-id="${r.id}">${r.kind==='drives'?tr('行程','Trip'):tr('充电','Charge')} #${r.id} ↗</button>`
  ).join('')}</div>`;
 }
 return {tr,groups,groupOf,tabs,has,noDates,setup,load,leave,quickRange,overviewExtras,prompts,references};
})();
