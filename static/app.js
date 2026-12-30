'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:1});
const nf2 = new Intl.NumberFormat('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const integer = new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0});
const dt = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const fullDt = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const fmt = (v,d=1) => v == null || !Number.isFinite(Number(v)) ? '—' : (d===0?integer:d===2?nf2:nf).format(v);
const when = (v,full=false) => v ? (full?fullDt:dt).format(new Date(v)) : '—';
const day = date => new Date(date.getTime()+8*3600000).toISOString().slice(0,10);
const stateNames={online:'在线',asleep:'休眠中',offline:'离线',driving:'行驶中',charging:'充电中',suspended:'暂停采集',updating:'更新中'};
const icons={overview:'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M15 15h6v6h-6z',control:'M12 3v3 M12 18v3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M3 12h3 M18 12h3 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1 M12 12m-3.2 0a3.2 3.2 0 1 0 6.4 0a3.2 3.2 0 1 0-6.4 0',automation:'M4 6h5 M15 6h5 M9 6a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M4 18h5 M15 18h5 M9 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M12 8v8 M7 12h10',assistant:'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9z',alerts:'M12 3L2 20h20L12 3z M12 9v5 M12 17v.1',drives:'M4 17h16l-1-7H5z M6 10l2-5h8l2 5 M7 17v3 M17 17v3 M7 13h1 M16 13h1',charging:'M13 2L5 14h6l-1 8 9-13h-6z',positions:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',states:'M3 12h4l3-7 4 14 3-7h4',updates:'M4 11a8 8 0 0 1 14-5l2 2 M20 3v5h-5 M20 13a8 8 0 0 1-14 5l-2-2 M4 21v-5h5',geofences:'M4 4h16v16H4z M4 12h16 M12 4v16',charges:'M4 4h10v16H4z M7 8h4 M7 12h4 M14 9h3l3 3v5a2 2 0 0 1-4 0v-3h-2',clock:'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',energy:'M13 2L5 14h6l-1 8 9-13h-6z',distance:'M3 19l6-14 6 14 6-14 M6 12h6',info:'M12 11v6 M12 7v.1 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',download:'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',arrow:'M4 12h16 M14 6l6 6-6 6'};
const icon=name=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]||icons.info}"/></svg>`;
const sections={
 overview:{name:'车辆总览',title:'车辆总览',description:'车辆状态、能量与行程，一目了然。'},
 nav:{name:'快速导航',title:'车机快速导航',description:'无需人脸解锁，快速搜索地点发送至车机导航，管理收藏目的地并获取 AI 行程推荐。'},
 control:{name:'远程控制',title:'远程控制中心',description:'需人脸识别解锁，集中管理门锁、空调、充电、影音、导航与系统设置。'},
 automation:{name:'自动化',title:'AI 自动化中心',description:'需人脸识别解锁，用自然语言让 AI 设计触发条件与控车流程，人工复核后定时自动执行。'},
 assistant:{name:'AI 助手',title:'AI 车务助手',description:'定时分析车辆状态、历史、行程与充电，支持随时提问。'},
 alerts:{name:'车辆告警',title:'车辆告警提示',description:'集中查看车辆上报的故障提示、驾驶事件与安全提醒。'},
 drives:{name:'行程记录',title:'行程记录',description:'回看每段行程的距离、时长、速度与沿途采样。',empty:'尚无行程记录',hint:'完成一次行驶后，这里会展示行程详情。',columns:[['id','编号'],['custom_name','行程名称'],['drive_score','AI 评分'],['start_date','出发时间'],['start_location','出发地点'],['end_location','到达地点'],['distance','距离'],['rated_range_achievement','表显达成率'],['duration_min','时长'],['speed_max','最高车速'],['end_date','状态']]},
 charging:{name:'充电记录',title:'充电记录',description:'完整保留充电会话、电量变化、充入电量和费用。',empty:'尚无充电记录',hint:'开始充电后，这里会逐步记录充电会话。',columns:[['id','编号'],['start_date','开始时间'],['location','充电地点'],['battery_change','电量变化'],['charge_energy_added','充入电量'],['duration_min','时长'],['cost','费用'],['end_date','状态']]},
 comfort:{name:'空调与副耗电',title:'空调与副耗电',description:'查看空调、座椅和其他舒适设备的使用记录与估算能耗。'},
 positions:{name:'历史采样',title:'历史采样',description:'逐次查看电量、位置、里程、温度、胎压等全部已保存字段。',empty:'尚无采样记录',hint:'TeslaMate 取得车辆数据后，采样记录会自动出现。',columns:[['id','编号'],['date','采样时间'],['battery_level','电量'],['odometer','累计里程'],['speed','车速'],['power','功率'],['outside_temp','车外温度'],['latitude','坐标']]},
 charges:{name:'充电采样',title:'充电采样',description:'逐次查看充电功率、电压、电流、电量和充电桩信息。',empty:'尚无充电采样',hint:'车辆充电时，TeslaMate 会在此保存过程采样。',columns:[['id','编号'],['date','采样时间'],['charging_process_id','充电会话'],['battery_level','电量'],['charge_energy_added','累计充入'],['charger_power','充电功率'],['charger_voltage','电压'],['charger_actual_current','电流']]},
 states:{name:'状态时间线',title:'车辆状态',description:'查看车辆在线、休眠、离线等状态的起止时间。',empty:'尚无状态记录',hint:'车辆状态发生变化后，会在这里留下记录。',columns:[['id','编号'],['state','车辆状态'],['start_date','开始时间'],['end_date','结束时间'],['state_duration','持续时长']]},
 updates:{name:'软件更新',title:'软件更新',description:'查看 TeslaMate 观察到的软件版本和更新时间。',empty:'尚无更新记录',hint:'接入后的软件更新被检测到时，将显示在这里。',columns:[['id','编号'],['version','软件版本'],['start_date','开始时间'],['end_date','结束时间']]},
 geofences:{name:'地理围栏',title:'地理围栏',description:'查看 TeslaMate 中已设置的地理围栏和充电计费信息。',empty:'尚未设置地理围栏',hint:'在 TeslaMate 中设置家、公司等地点后，会自动显示在这里。',columns:[['id','编号'],['name','围栏名称'],['radius','半径'],['latitude','中心坐标'],['cost_per_unit','单位电价'],['session_fee','服务费']]},
 payback:{name:'回本测算',title:'车辆回本测算',description:'以 35 万元总成本、每公里 1.5 元折算的回本进度与明细。'},
 listening:{name:'听歌历史',title:'车机听歌历史',description:'回看车机播放曲目、歌手、音源与轨迹关联记录。'}
};
const state={cars:[],labels:{},car:null,view:'overview',drivingHoursPeriod:'day',page:1,size:25,q:'',from:'',to:'',metric:'battery_level',mapMode:'dark',routeDrive:'latest',routeView:'track',heatmap:null,batteryHealth:null,listeningData:null,listeningQuery:'',alertsExpanded:true,alertsFilter:'all',alertsQuery:'',demoDoors:false,hide2dLabels:false,controlUnlocked:false,controlData:null,controlTab:'security',controlSeat:0,controlLastResult:null,controlOAuthState:'',controlOAuthUrl:'',navData:null,navQuery:'',navCandidates:[],navAiRecs:[],navAiMeta:null,navShowNew:false,navEditingId:null,navFilterFav:false,navResolving:false,navRecommending:false,navPreview:null,autoData:null,autoDraft:null,autoDraftId:null,autoPrompt:'',autoDesigner:'',autoModel:'',autoDryRun:null,autoDesigning:false,tpmsVisible:{tpms_pressure_fl:true,tpms_pressure_fr:true,tpms_pressure_rl:true,tpms_pressure_rr:true,outside_temp:true},summary:null,series:{points:[],total:0},records:null,epoch:0,detailEpoch:0};
let searchTimeout;
const NAV_GROUPS=Journal.groups;
const renderSubTabs=Journal.tabs;
const metricDefs={battery_level:{name:'电量',unit:'%',color:'#e82127'},rated_battery_range_km:{name:'额定续航',unit:'km',color:'#686d74'},outside_temp:{name:'车外温度',unit:'°C',color:'#9a9ea4'},inside_temp:{name:'车内温度',unit:'°C',color:'#9a9ea4'},speed:{name:'车速',unit:'km/h',color:'#363b43'},power:{name:'功率',unit:'kW',color:'#b2b5ba'},odometer:{name:'累计里程',unit:'km',color:'#363b43'},charger_power:{name:'充电功率',unit:'kW',color:'#e82127',decimals:1},charge_energy_added:{name:'累计充入',unit:'kWh',color:'#34d399',decimals:2},charger_voltage:{name:'充电电压',unit:'V',color:'#38bdf8',decimals:0},charger_actual_current:{name:'充电电流',unit:'A',color:'#f59e0b',decimals:1}};

async function api(path,options={}){
 const r=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});
 let data;try{data=await r.json();}catch{throw new Error('服务响应异常，请稍后重试');}
 if(!r.ok){if(r.status===401 && !path.endsWith('/login'))showLogin();throw new Error(data.message||data.error||'数据读取失败');}return data;
}
function showLogin(){stopFaceCamera();state.epoch++;$('#application').hidden=true;$('#login-screen').hidden=false;}
function query(extra={}){const p=new URLSearchParams({car:String(state.car),...extra});if(state.from)p.set('from',state.from);if(state.to)p.set('to',state.to);return p.toString();}
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;setTimeout(()=>$('#toast').hidden=true,3500);}
function notify(text,error=false){const n=$('#notice');n.textContent=text;n.classList.toggle('error',error);n.hidden=!text;}
function empty(title,hint,kind='info'){return `<div class="empty-state"><div class="empty-icon">${icon(kind)}</div><h3>${esc(title)}</h3><p>${esc(hint)}</p></div>`;}
function currentCar(){return state.cars.find(c=>c.id===state.car)||{};}
function carTitle(car){return car.name||car.marketing_name||`Model ${car.model||'Tesla'}`;}
function modelName(car){return car.marketing_name||`Model ${car.model||'Tesla'}`;}
function duration(v){if(v==null)return '—';const h=Math.floor(v/60),m=Math.round(v%60);return h?`${h} 小时 ${m} 分`:`${m} 分钟`;}
function stateBadge(v){return `<span class="table-tag ${['online','charging','driving'].includes(v)?'':'gray'}">${esc(stateNames[v]||v||'未知')}</span>`;}
function updateNav(){
 document.querySelectorAll('[data-tab]').forEach(a=>{
  const t=a.dataset.tab;
  const active=Journal.groupOf(state.view)?.key===t;
  a.classList.toggle('active',active);
  if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 });
 $('#mobile-more').classList.toggle('active',['control','automation','health','life','data'].includes(Journal.groupOf(state.view)?.key));
 const df=$('.date-filter');if(df)df.hidden=Journal.noDates.includes(state.view);
 $('#navigation').innerHTML=NAV_GROUPS.map(g=>{
  const active=g.views.includes(state.view);
  const count=g.alertCount?state.summary?.alerts_total:(g.countKey?state.summary?.counts?.[g.countKey]:null);
  return `<a href="${g.href}" class="${active?'active':''}" ${active?'aria-current="page"':''}><span class="nav-icon">${icon(g.key)}</span><span>${g.name}</span>${count!=null?`<span class="nav-count">${fmt(count,0)}</span>`:''}</a>`;
 }).join('');
}
function setRange(){
 const range=$('#range-select').value;$('#custom-dates').hidden=range!=='custom';
 if(range==='custom'){state.from=$('#date-from').value;state.to=$('#date-to').value;}
 else if(range==='all'){state.from='';state.to='';}
 else{const now=new Date();state.to=day(now);state.from=Journal.quickRange(range,state.to);}
 state.page=1;
}
const chartPlots=new Map();
const tpmsTires=[
 {key:'tpms_pressure_fl',label:'左前 FL',short:'左前',color:'#e82127'},
 {key:'tpms_pressure_fr',label:'右前 FR',short:'右前',color:'#38bdf8'},
 {key:'tpms_pressure_rl',label:'左后 RL',short:'左后',color:'#34d399'},
 {key:'tpms_pressure_rr',label:'右后 RR',short:'右后',color:'#f59e0b'}
];
function chartMetrics(){
 const compact=typeof window.matchMedia==='function'&&window.matchMedia('(max-width: 760px)').matches;
 return {w:compact?360:740,h:220,pad:{l:48,r:23,t:23,b:32},ticks:compact?3:5};
}
function niceStepAxis(minVal,maxVal,{steps=[20],minFloor=0,minIntervals=2,maxIntervals=8,decimals=0}={}){
 let step=steps[0];
 for(const candidate of steps){
  step=candidate;
  const loTest=Math.max(minFloor,Math.floor(minVal/step+1e-9)*step);
  const hiTest=Math.ceil(maxVal/step-1e-9)*step;
  if(Math.round((hiTest-loTest)/step)<=maxIntervals)break;
 }
 let lo=Math.max(minFloor,Math.floor(minVal/step+1e-9)*step);
 let hi=Math.ceil(maxVal/step-1e-9)*step;
 if(hi<=lo)hi=lo+step;
 while(Math.round((hi-lo)/step)<minIntervals){
  if(lo-step>=minFloor-1e-9)lo=Math.max(minFloor,lo-step);
  else hi+=step;
 }
 const count=Math.round((hi-lo)/step),scale=10**Math.max(decimals,2);
 lo=Math.round(lo*scale)/scale;
 hi=Math.round((lo+count*step)*scale)/scale;
 const ticks=[];
 for(let i=count;i>=0;i--)ticks.push(Math.round((lo+i*step)*scale)/scale);
 return {lo,hi,yTicks:ticks,tickDec:decimals};
}
function chartAxis(metric,values,dec){
 const minVal=Math.min(...values),maxVal=Math.max(...values);
 if(metric==='speed')return niceStepAxis(minVal,maxVal,{steps:[20,40,50,100],minFloor:0,minIntervals:2,maxIntervals:8,decimals:0});
 let lo=minVal,hi=maxVal;
 if(metric==='battery_level'){lo=Math.max(0,Math.floor(lo/10)*10-10);hi=Math.min(100,Math.ceil(hi/10)*10+10);}
 else{const delta=Math.max((hi-lo)*.2,metric.includes('temp')?2:1);lo-=delta;hi+=delta;}
 if(hi===lo)hi=lo+1;
 return {lo,hi,yTicks:Array.from({length:5},(_,i)=>hi-(hi-lo)*i/4),tickDec:dec};
}
function chart(points,metric,container='main-chart'){
 const def=metricDefs[metric]||metricDefs.battery_level;
 const data=points.filter(p=>p[metric]!=null && Number.isFinite(Number(p[metric]))).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
 if(!data.length){chartPlots.delete(container);return empty('尚无可绘制的数据','采集到这项数据后，趋势会自动出现。','states');}
 const {w,h,pad,ticks}=chartMetrics(),dec=def.decimals??1;
 const values=data.map(p=>Number(p[metric]));
 const {lo,hi,yTicks,tickDec}=chartAxis(metric,values,dec);
 const times=data.map(p=>new Date(p.date).getTime());let minT=times[0],maxT=times.at(-1);if(maxT===minT){minT-=1800000;maxT+=1800000;}
 const x=i=>pad.l+(times[i]-minT)/(maxT-minT)*(w-pad.l-pad.r);
 const y=i=>pad.t+(hi-values[i])/(hi-lo)*(h-pad.t-pad.b);
 const plotPts=data.map((p,i)=>({cx:x(i),cy:y(i),date:p.date,value:values[i]}));
 chartPlots.set(container,{w,h,pad,metric,unit:def.unit,decimals:dec,points:plotPts});
 const line=plotPts.map((pt,i)=>`${i?'L':'M'}${pt.cx.toFixed(2)},${pt.cy.toFixed(2)}`).join(' ');
 const area=`${line} L${plotPts.at(-1).cx.toFixed(2)},${h-pad.b} L${plotPts[0].cx.toFixed(2)},${h-pad.b} Z`;
 let grid='';for(const val of yTicks){const yy=pad.t+(hi-val)/(hi-lo)*(h-pad.t-pad.b);grid+=`<line class="grid-line" x1="${pad.l}" y1="${yy.toFixed(2)}" x2="${w-pad.r}" y2="${yy.toFixed(2)}"/><text x="${pad.l-10}" y="${(yy+3).toFixed(2)}" text-anchor="end">${fmt(val,tickDec)}</text>`;}
 for(let i=0;i<ticks;i++){const xx=pad.l+(w-pad.l-pad.r)*i/(ticks-1);grid+=`<text x="${xx}" y="${h-8}" text-anchor="${i===0?'start':i===ticks-1?'end':'middle'}">${esc(when(new Date(minT+(maxT-minT)*i/(ticks-1))))}</text>`;}
 return `<div class="chart-wrap" id="${container}" data-metric="${esc(metric)}"><svg class="line-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${def.name}随时间变化，共 ${data.length} 个展示点"><defs><linearGradient id="gradient-${container}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${def.color}" stop-opacity=".19"/><stop offset="1" stop-color="${def.color}" stop-opacity=".01"/></linearGradient></defs>${grid}<path d="${area}" fill="url(#gradient-${container})"/><path d="${line}" fill="none" stroke="${def.color}" stroke-width="2.2" stroke-linejoin="round"/><line class="chart-crosshair" x1="0" y1="${pad.t}" x2="0" y2="${h-pad.b}" style="display:none" hidden/>${plotPts.map((pt,i)=>`<circle cx="${pt.cx.toFixed(2)}" cy="${pt.cy.toFixed(2)}" r="${data.length<30?3:1.5}" fill="${def.color}"><title>${esc(when(pt.date,true))} · ${esc(fmt(pt.value,dec))} ${def.unit}</title></circle>`).join('')}<circle class="chart-focus" cx="0" cy="0" r="4.5" fill="${def.color}" stroke="#fff" stroke-width="2" style="display:none" hidden/></svg><div class="chart-tooltip" hidden></div></div>`;
}
function activeTpmsTires(){
 const vis=state.tpmsVisible||{};
 const sel=tpmsTires.filter(t=>vis[t.key]!==false);
 return sel.length?sel:tpmsTires;
}
function tpmsChart(points,container='tpms-chart'){
 const tires=activeTpmsTires(),showTemp=state.tpmsVisible?.outside_temp!==false;
 const data=(points||[]).filter(p=>tires.some(t=>p[t.key]!=null&&Number.isFinite(Number(p[t.key])))).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
 if(!data.length){chartPlots.delete(container);return empty('尚无胎压历史数据','采集到四轮胎压采样后，历史曲线会自动出现。','states');}
 const base=chartMetrics(),compact=base.w===360;
 const tempVals=[];
 if(showTemp)for(const p of data)if(p.outside_temp!=null&&Number.isFinite(Number(p.outside_temp)))tempVals.push(Number(p.outside_temp));
 const hasTemp=showTemp&&tempVals.length>0;
 const w=base.w,h=base.h,ticks=base.ticks,pad={l:base.pad.l,r:hasTemp?(compact?40:46):base.pad.r,t:base.pad.t,b:base.pad.b};
 const allVals=[];
 for(const p of data)for(const t of tires)if(p[t.key]!=null&&Number.isFinite(Number(p[t.key])))allVals.push(Number(p[t.key]));
 const {lo,hi,yTicks,tickDec}=niceStepAxis(Math.min(...allVals),Math.max(...allVals),{steps:[0.1,0.2,0.5,1],minFloor:0,minIntervals:3,maxIntervals:8,decimals:1});
 let loT=0,hiT=10;
 if(hasTemp){loT=Math.min(...tempVals);hiT=Math.max(...tempVals);const dt=Math.max((hiT-loT)*0.25,2);loT-=dt;hiT+=dt;if(hiT===loT)hiT=loT+2;}
 const times=data.map(p=>new Date(p.date).getTime());let minT=times[0],maxT=times.at(-1);if(maxT===minT){minT-=1800000;maxT+=1800000;}
 const x=i=>pad.l+(times[i]-minT)/(maxT-minT)*(w-pad.l-pad.r);
 const yVal=v=>pad.t+(hi-v)/(hi-lo)*(h-pad.t-pad.b);
 const yTemp=v=>pad.t+(hiT-v)/(hiT-loT)*(h-pad.t-pad.b);
 const plotPts=data.map((p,i)=>{
  const cx=x(i),ys={},vals={};
  for(const t of tires){const raw=p[t.key];if(raw!=null&&Number.isFinite(Number(raw))){const v=Number(raw);vals[t.key]=v;ys[t.key]=yVal(v);}else{vals[t.key]=null;ys[t.key]=null;}}
  if(hasTemp&&p.outside_temp!=null&&Number.isFinite(Number(p.outside_temp))){const tv=Number(p.outside_temp);vals.outside_temp=tv;ys.outside_temp=yTemp(tv);}else{vals.outside_temp=null;ys.outside_temp=null;}
  return {cx,date:p.date,ys,vals};
 });
 chartPlots.set(container,{w,h,pad,hasTemp,tires,points:plotPts});
 let grid='';for(const val of yTicks){const yy=yVal(val);grid+=`<line class="grid-line" x1="${pad.l}" y1="${yy.toFixed(2)}" x2="${w-pad.r}" y2="${yy.toFixed(2)}"/><text x="${pad.l-10}" y="${(yy+3).toFixed(2)}" text-anchor="end">${fmt(val,tickDec)}</text>${hasTemp?`<text class="temp-axis-label" x="${w-pad.r+8}" y="${(yy+3).toFixed(2)}" text-anchor="start">${fmt(hiT-(hiT-loT)*(hi-val)/(hi-lo),1)}°</text>`:''}`;}
 for(let i=0;i<ticks;i++){const xx=pad.l+(w-pad.l-pad.r)*i/(ticks-1);grid+=`<text x="${xx}" y="${h-8}" text-anchor="${i===0?'start':i===ticks-1?'end':'middle'}">${esc(when(new Date(minT+(maxT-minT)*i/(ticks-1))))}</text>`;}
 const rcp=state.summary?.telemetry?.safety?.tpms_rcp_front||2.9;
 const refLine=(rcp>=lo&&rcp<=hi)?`<line class="tpms-ref-line" x1="${pad.l}" y1="${yVal(rcp).toFixed(2)}" x2="${w-pad.r}" y2="${yVal(rcp).toFixed(2)}"/><text class="tpms-ref-label" x="${w-pad.r-4}" y="${(yVal(rcp)-4).toFixed(2)}" text-anchor="end">建议 ${fmt(rcp,2)}</text>`:'';
 let tempPath='';
 if(hasTemp){
  let d='',pen=false;
  for(const pt of plotPts){const yy=pt.ys.outside_temp;if(yy==null){pen=false;continue;}d+=`${pen?' L':'M'}${pt.cx.toFixed(2)},${yy.toFixed(2)}`;pen=true;}
  if(d)tempPath=`<path d="${d}" fill="none" stroke="#a78bfa" stroke-width="1.75" stroke-dasharray="4 3" stroke-linejoin="round" stroke-linecap="round" opacity="0.9"/>`;
 }
 const paths=tires.map(t=>{
  let d='',pen=false;
  for(const pt of plotPts){
   const yy=pt.ys[t.key];
   if(yy==null){pen=false;continue;}
   d+=`${pen?' L':'M'}${pt.cx.toFixed(2)},${yy.toFixed(2)}`;pen=true;
  }
  const dots=data.length<30?plotPts.filter(pt=>pt.ys[t.key]!=null).map(pt=>`<circle cx="${pt.cx.toFixed(2)}" cy="${pt.ys[t.key].toFixed(2)}" r="2.2" fill="${t.color}"><title>${esc(when(pt.date,true))} · ${t.short} ${fmt(pt.vals[t.key],2)} bar</title></circle>`).join(''):'';
  return (d?`<path d="${d}" fill="none" stroke="${t.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`:'')+dots;
 }).join('');
 const focusDots=tires.map(t=>`<circle class="chart-focus" data-tire="${t.key}" cx="0" cy="0" r="4" fill="${t.color}" stroke="#fff" stroke-width="1.8" style="display:none" hidden/>`).join('')+(hasTemp?`<circle class="chart-focus" data-tire="outside_temp" cx="0" cy="0" r="4" fill="#a78bfa" stroke="#fff" stroke-width="1.8" style="display:none" hidden/>`:'');
 return `<div class="chart-wrap" id="${container}"><svg class="line-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="四轮胎压与车外温度历史曲线，共 ${data.length} 个展示点">${grid}${refLine}${tempPath}${paths}<line class="chart-crosshair" x1="0" y1="${pad.t}" x2="0" y2="${h-pad.b}" style="display:none" hidden/>${focusDots}</svg><div class="chart-tooltip" hidden></div></div>`;
}
function chartTabs(metric=state.metric){return `<div class="chart-tabs" role="group" aria-label="选择图表指标">${['battery_level','rated_battery_range_km','outside_temp','speed'].map(k=>`<button type="button" data-metric="${k}" class="${metric===k?'active':''}">${metricDefs[k].name}</button>`).join('')}</div>`;}
function renderChartPanel(){return `<section class="panel chart-panel"><div class="panel-head"><div><h2>车辆数据趋势</h2><p>所选时间范围内的历史采样</p></div>${chartTabs()}</div><div id="trend-content">${chart(state.series.points,state.metric)}</div><div class="chart-caption"><span class="chart-legend"><i class="legend-dot"></i><span id="chart-label">${metricDefs[state.metric].name} · ${metricDefs[state.metric].unit}</span></span><span>共 ${fmt(state.series.total,0)} 条采样${state.series.total>600?' · 图表抽样展示，表格保留全部':''}</span></div></section>`;}
function renderTpmsChartPanel(){
 const pts=state.series.tpms_points||state.series.points||[];
 const total=state.series.tpms_total??pts.filter(p=>tpmsTires.some(t=>p[t.key]!=null)).length;
 const rcp=state.summary?.telemetry?.safety?.tpms_rcp_front||2.9;
 const vis=state.tpmsVisible||{},activeCount=tpmsTires.filter(t=>vis[t.key]!==false).length,tempOn=vis.outside_temp!==false;
 return `<section class="panel chart-panel tpms-chart-panel"><div class="panel-head"><div><h2>四轮胎压与温度对照曲线</h2><p>点击标签可分别筛选显示的轮胎与温度</p></div><div class="tpms-legend" role="group" aria-label="选择显示轮胎">${tpmsTires.map(t=>{const on=vis[t.key]!==false;return `<button type="button" class="tpms-legend-btn ${on?'is-on':'is-off'}" data-tpms-toggle="${t.key}" aria-pressed="${on?'true':'false'}"><i style="background:${t.color}"></i>${t.label}</button>`;}).join('')}<button type="button" class="tpms-legend-btn is-temp ${tempOn?'is-on':'is-off'}" data-tpms-toggle="outside_temp" aria-pressed="${tempOn?'true':'false'}"><i style="background:#a78bfa"></i>车外温度</button>${activeCount<tpmsTires.length?`<button type="button" class="tpms-legend-reset" data-tpms-reset="all">全部四轮</button>`:''}</div></div><div id="tpms-trend-content">${tpmsChart(pts,'tpms-chart')}</div><div class="chart-caption"><span class="chart-legend"><i class="legend-dot tpms-dot"></i><span>冷态建议 ${fmt(rcp,2)} bar</span></span><span>共 ${fmt(total,0)} 条胎压采样${total>800?' · 图表抽样展示，表格保留全部':''}</span></div></section>`;
}
function renderVehicle2D(s,p,car){
 const badge=esc(car?.journal_badge||'MODEL 3');
 const t=s.telemetry||{},vstate=s.state?.state,doors=t.doors||{},wins=t.windows||{},media=t.media||{},safety=t.safety||{};
 const demo=!!state.demoDoors;
 const tFL=!!doors.df,tFR=!!doors.pf,tRL=!!doors.dr,tRR=!!doors.pr,tFT=!!doors.ft,tRT=!!doors.rt;
 const dFL=tFL||demo,dFR=tFR||demo,dRL=tRL||demo,dRR=tRR||demo,dFT=tFT||demo,dRT=tRT||demo;
 const wFL=!!wins.fd,wFR=!!wins.fp,wRL=!!wins.rd,wRR=!!wins.rp;
 const hvacOn=t.hvac_on??p.is_climate_on,isCharging=vstate==='charging'||t.charging_state==='Charging'||(p.power!=null&&Number(p.power)<0&&!t.gear);
 const isDriving=vstate==='driving'||t.gear==='D'||t.gear==='R'||Number(p.speed||0)>0;
 const tLocked=t.locked===true,locked=tLocked&&!demo;
 const fl=t.tpms_fl??p.tpms_pressure_fl,fr=t.tpms_fr??p.tpms_pressure_fr,rl=t.tpms_rl??p.tpms_pressure_rl,rr=t.tpms_rr??p.tpms_pressure_rr;
 const rcp=safety.tpms_rcp_front||2.9;
 const tpmsTone=v=>v!=null&&Math.abs(Number(v)-rcp)>=0.25?'#f59e0b':'#34d399';
 const openCount=[doors.df,doors.pf,doors.dr,doors.pr,doors.ft,doors.rt].filter(Boolean).length;
 const winCount=[wFL,wFR,wRL,wRR].filter(Boolean).length;
 const closedDoorSummary=openCount?`${openCount} 处门盖开`:winCount?`${winCount} 扇窗未关`:'门窗全闭';
 const doorSummary=demo?'演示开启中':closedDoorSummary;
 const hvacShort=hvacOn===true?(t.driver_temp!=null?`空调 ${fmt(t.driver_temp)}°C`:'空调已开启'):hvacOn===false?(p.inside_temp!=null?`车内 ${fmt(p.inside_temp)}°C`:'空调关闭'):'座舱待机';
 const packSub=t.brick_diff_mv!=null?`压差 ${fmt(t.brick_diff_mv,1)} mV`:t.sentry_mode?'哨兵守护中':(stateNames[vstate]||'待机');
 const rrSub=media.title?`♪ ${String(media.title).slice(0,9)}`:(t.gear?`${t.gear} 挡`:(stateNames[vstate]||'待机'));
 const rlSub=t.charge_port_open||isCharging?'充电口已开':locked?'已锁车':'未锁车';
 const auraStroke=isCharging?'#34d399':t.sentry_mode?'#e82127':hvacOn?'#38bdf8':'#475569';
 const hvacTint=Number(t.driver_temp||22)>24?'#f59e0b':'#38bdf8';
 const stageCls=['model3-stage','is-2d',state.hide2dLabels?'hide-labels':'',demo?'is-demo':'',isDriving?'is-driving':'',isCharging?'is-charging':'',hvacOn?'is-hvac':'',t.sentry_mode?'is-sentry':''].filter(Boolean).join(' ');
 const calloutLeader=(ax,ay,cx,cy,stroke)=>`<g class="m2d-leader-group"><line class="m2d-leader" x1="${cx}" y1="${cy}" x2="${ax}" y2="${ay}"/><circle cx="${ax}" cy="${ay}" r="6.5" fill="${stroke}" fill-opacity="0.18" class="m2d-anchor"/><circle cx="${ax}" cy="${ay}" r="3.4" fill="#fff" stroke="${stroke}" stroke-width="2"/></g>`;
 const calloutHtml=(slot,kicker,title,sub,stroke,subAttr='')=>`<article class="m2d-callout is-${slot}" data-slot="${slot}" style="--m2d-tone:${stroke}"><div class="m2d-kicker">${esc(kicker)}</div><div class="m2d-title">${esc(title)}</div><div class="m2d-sub"${subAttr}>${esc(sub)}</div></article>`;
 const doorEl=(id,tOpen,open,x,y,h,ox,oy,deg)=>`<g class="m2d-door m2d-door-${id}${open?' is-open':''}" data-door="${id}" data-telemetry-open="${tOpen?1:0}" data-deg="${deg}" style="transform-origin:${ox}px ${oy}px;transform:${open?`rotate(${deg}deg)`:'rotate(0deg)'}"><rect x="${x}" y="${y}" width="7" height="${h}" rx="3" fill="${open?'#f59e0b':'#2b323d'}" stroke="${open?'#fbbf24':'#647084'}" stroke-width="1.1"/><rect x="${x+(id.endsWith('l')?1:4)}" y="${y+Math.round(h*0.58)}" width="2" height="10" rx="1" fill="#94a3b8" opacity="0.8"/></g>`;
 const mirrorL=locked?'translate(2px,4px) rotate(22deg)':'translate(0px,0px) rotate(0deg)';
 const mirrorR=locked?'translate(-2px,4px) rotate(-22deg)':'translate(0px,0px) rotate(0deg)';
 return `<figure class="vehicle-photo"><div class="${stageCls}" id="model3-stage" data-locked-telemetry="${tLocked?1:0}" data-door-closed="${esc(closedDoorSummary)}"><div class="model3-hud"><span class="model3-badge">2D · ${badge}</span><button type="button" class="model3-reset${demo?' is-active':''}" data-model-demo>${demo?'关闭车门':'演示开门'}</button><button type="button" class="model3-reset${state.hide2dLabels?'':' is-active'}" data-model-labels>${state.hide2dLabels?'标注关':'标注开'}</button></div><div class="model2d-viewport"><svg class="model2d-svg" viewBox="0 0 560 390" role="img" aria-label="Model 3 黑色 2D 俯视车辆状态图"><defs><linearGradient id="m2d-body" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3c4452"/><stop offset="35%" stop-color="#1c2029"/><stop offset="72%" stop-color="#101319"/><stop offset="100%" stop-color="#07090d"/></linearGradient><linearGradient id="m2d-body-edge" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#94a3b8" stop-opacity="0.7"/><stop offset="50%" stop-color="#475569" stop-opacity="0.35"/><stop offset="100%" stop-color="#64748b" stop-opacity="0.6"/></linearGradient><linearGradient id="m2d-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#223142"/><stop offset="50%" stop-color="#0c131d"/><stop offset="100%" stop-color="#1b2838"/></linearGradient><linearGradient id="m2d-seat" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2c3340"/><stop offset="100%" stop-color="#151922"/></linearGradient><linearGradient id="m2d-ev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#eefcf4"/><stop offset="100%" stop-color="#34c759"/></linearGradient><radialGradient id="m2d-floor" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="${auraStroke}" stop-opacity="0.28"/><stop offset="65%" stop-color="${auraStroke}" stop-opacity="0.08"/><stop offset="100%" stop-color="${auraStroke}" stop-opacity="0"/></radialGradient><linearGradient id="m2d-headbeam" x1="0" y1="1" x2="0" y2="0"><stop offset="0%" stop-color="#e0f2fe" stop-opacity="0.45"/><stop offset="100%" stop-color="#e0f2fe" stop-opacity="0"/></linearGradient><linearGradient id="m2d-tailbeam" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ef4444" stop-opacity="0.42"/><stop offset="100%" stop-color="#ef4444" stop-opacity="0"/></linearGradient><linearGradient id="m2d-sheen-grad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffffff" stop-opacity="0"/><stop offset="48%" stop-color="#ffffff" stop-opacity="0.13"/><stop offset="54%" stop-color="#ffffff" stop-opacity="0"/><stop offset="100%" stop-color="#ffffff" stop-opacity="0"/></linearGradient><clipPath id="m2d-sheen-clip"><path d="M 232 48 C 254 41, 306 41, 328 48 C 340 54, 346 72, 346 95 C 349 108, 349 124, 345 135 L 345 244 C 349 258, 350 278, 345 296 C 343 320, 336 336, 324 341 C 304 347, 256 347, 236 341 C 224 336, 217 320, 215 296 C 210 278, 211 258, 215 244 L 215 135 C 211 124, 211 108, 214 95 C 214 72, 220 54, 232 48 Z"/></clipPath></defs>
 <ellipse cx="280" cy="196" rx="116" ry="174" fill="url(#m2d-floor)" class="m2d-aura-glow"/>
 <ellipse cx="280" cy="196" rx="94" ry="160" fill="none" stroke="${auraStroke}" stroke-opacity="${isCharging||t.sentry_mode||hvacOn?0.52:0.18}" stroke-width="1.5" stroke-dasharray="8 6" class="m2d-orbit-ring"/>
 <g opacity="0.2" stroke="#475569" stroke-width="0.6"><line x1="170" y1="36" x2="170" y2="356"/><line x1="390" y1="36" x2="390" y2="356"/><line x1="170" y1="196" x2="390" y2="196"/></g>
 ${isDriving?`<g class="m2d-road-flow" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="1.6" stroke-linecap="round"><line x1="186" y1="26" x2="186" y2="366" stroke-dasharray="18 22"/><line x1="374" y1="26" x2="374" y2="366" stroke-dasharray="18 22"/></g>`:''}
 ${(isCharging||t.charge_port_open)?`<g><path d="M 164 334 C 184 334, 194 310, 211 301" fill="none" stroke="#10b981" stroke-width="3" stroke-linecap="round" opacity="0.45"/><path d="M 164 334 C 184 334, 194 310, 211 301" fill="none" stroke="#6ee7b7" stroke-width="2" stroke-linecap="round" stroke-dasharray="6 8" class="m2d-charge-cable"/><circle cx="164" cy="334" r="3.5" fill="#34d399"/></g>`:''}
 ${(isDriving||!locked)?`<g><polygon points="225,58 247,50 256,8 212,8" fill="url(#m2d-headbeam)"/><polygon points="335,58 313,50 304,8 348,8" fill="url(#m2d-headbeam)"/></g>`:''}
 ${(isDriving||isCharging)?`<g><polygon points="224,334 252,340 258,380 214,380" fill="url(#m2d-tailbeam)"/><polygon points="336,334 308,340 302,380 346,380" fill="url(#m2d-tailbeam)"/></g>`:''}
 <g class="m2d-wheels">
  <rect x="205" y="90" width="14" height="40" rx="5" fill="#0d1015" stroke="#475569" stroke-width="1"/><rect x="207" y="95" width="4" height="30" rx="2" fill="#1e2430"/><rect x="215" y="102" width="3.5" height="16" rx="1.2" fill="#e82127"/>
  <rect x="341" y="90" width="14" height="40" rx="5" fill="#0d1015" stroke="#475569" stroke-width="1"/><rect x="349" y="95" width="4" height="30" rx="2" fill="#1e2430"/><rect x="341.5" y="102" width="3.5" height="16" rx="1.2" fill="#e82127"/>
  <rect x="205" y="253" width="14" height="42" rx="5" fill="#0d1015" stroke="#475569" stroke-width="1"/><rect x="207" y="258" width="4" height="32" rx="2" fill="#1e2430"/><rect x="215" y="266" width="3.5" height="16" rx="1.2" fill="#e82127"/>
  <rect x="341" y="253" width="14" height="42" rx="5" fill="#0d1015" stroke="#475569" stroke-width="1"/><rect x="349" y="258" width="4" height="32" rx="2" fill="#1e2430"/><rect x="341.5" y="266" width="3.5" height="16" rx="1.2" fill="#e82127"/>
 </g>
 <path class="m2d-door-arc${dFL?' is-open':''}" data-door-arc="fl" data-telemetry-open="${tFL?1:0}" d="M 216 136 L 170 183 A 65 65 0 0 0 216 202 Z" fill="rgba(245,158,11,0.18)"/>
 <path class="m2d-door-arc${dFR?' is-open':''}" data-door-arc="fr" data-telemetry-open="${tFR?1:0}" d="M 344 136 L 390 183 A 65 65 0 0 1 344 202 Z" fill="rgba(245,158,11,0.18)"/>
 <path class="m2d-door-arc${dRL?' is-open':''}" data-door-arc="rl" data-telemetry-open="${tRL?1:0}" d="M 216 208 L 175 253 A 60 60 0 0 0 216 268 Z" fill="rgba(245,158,11,0.18)"/>
 <path class="m2d-door-arc${dRR?' is-open':''}" data-door-arc="rr" data-telemetry-open="${tRR?1:0}" d="M 344 208 L 385 253 A 60 60 0 0 1 344 268 Z" fill="rgba(245,158,11,0.18)"/>
 <path d="M 232 48 C 254 41, 306 41, 328 48 C 340 54, 346 72, 346 95 C 349 108, 349 124, 345 135 L 345 244 C 349 258, 350 278, 345 296 C 343 320, 336 336, 324 341 C 304 347, 256 347, 236 341 C 224 336, 217 320, 215 296 C 210 278, 211 258, 215 244 L 215 135 C 211 124, 211 108, 214 95 C 214 72, 220 54, 232 48 Z" fill="url(#m2d-body)" stroke="url(#m2d-body-edge)" stroke-width="1.5"/>
 <path d="M 244 45 Q 280 41 316 45" fill="none" stroke="#64748b" stroke-width="1" opacity="0.65"/>
 <path d="M 240 56 C 244 74, 249 88, 252 103 M 320 56 C 316 74, 311 88, 308 103 M 224 114 L 222 292 M 336 114 L 338 292" stroke="#525b6b" stroke-width="1" fill="none" opacity="0.65"/>
 <path d="M 238 331 Q 280 338 322 331" fill="none" stroke="#64748b" stroke-width="1.4" opacity="0.8"/>
 <g clip-path="url(#m2d-sheen-clip)"><rect x="150" y="20" width="90" height="360" fill="url(#m2d-sheen-grad)" class="m2d-sheen"/></g>
 <path class="m2d-hood${dFT?' is-open':''}" data-telemetry-open="${tFT?1:0}" d="M 234 53 C 254 46, 306 46, 326 53 L 320 99 L 240 99 Z" fill="rgba(245,158,11,0.22)" stroke="#f59e0b" stroke-width="1.6"/>
 <path class="m2d-trunk${dRT?' is-open':''}" data-telemetry-open="${tRT?1:0}" d="M 236 297 L 324 297 L 320 336 C 300 341, 260 341, 240 336 Z" fill="rgba(245,158,11,0.22)" stroke="#f59e0b" stroke-width="1.6"/>
 <path d="M 236 104 C 258 97, 302 97, 324 104 L 330 144 C 300 138, 260 138, 230 144 Z" fill="url(#m2d-glass)" stroke="#3e4b5c" stroke-width="1"/>
 <rect x="232" y="147" width="96" height="98" rx="14" fill="url(#m2d-glass)" stroke="#364252" stroke-width="1"/>
 <path d="M 234 249 L 326 249 L 318 294 C 296 300, 264 300, 242 294 Z" fill="url(#m2d-glass)" stroke="#3e4b5c" stroke-width="1"/>
 <g class="m2d-cabin-interior" opacity="0.82">
  <path d="M 235 144 Q 280 138 325 144" fill="none" stroke="#475569" stroke-width="1.5"/>
  <circle cx="254" cy="147" r="7.5" fill="none" stroke="#94a3b8" stroke-width="1.6"/>
  <rect x="272" y="146" width="16" height="10" rx="2" fill="#0f172a" stroke="#38bdf8" stroke-opacity="0.75" stroke-width="0.9"/>
  <rect x="273" y="160" width="14" height="36" rx="4" fill="#171b24" stroke="#2d3544" stroke-width="0.8"/>
  <rect x="242" y="159" width="24" height="33" rx="6" fill="url(#m2d-seat)" stroke="#cbd5e1" stroke-width="0.5" opacity="0.7"/>
  <rect x="294" y="159" width="24" height="33" rx="6" fill="url(#m2d-seat)" stroke="#cbd5e1" stroke-width="0.5" opacity="0.7"/>
  <rect x="241" y="205" width="78" height="32" rx="8" fill="url(#m2d-seat)" stroke="#cbd5e1" stroke-width="0.5" opacity="0.65"/>
  <line x1="232" y1="199" x2="328" y2="199" stroke="#232a36" stroke-width="2.4"/>
 </g>
 <path d="M 244 152 L 266 152 L 246 238 L 236 238 Z" fill="#ffffff" opacity="0.06"/>
 ${hvacOn?`<g class="m2d-hvac-flow"><ellipse cx="280" cy="196" rx="30" ry="42" fill="${hvacTint}" opacity="0.16"/><path d="M 264 154 C 258 176, 260 202, 266 226 M 296 154 C 302 176, 300 202, 294 226" fill="none" stroke="${hvacTint}" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="5 6" opacity="0.65"/></g>`:''}
 <line x1="228" y1="149" x2="228" y2="197" stroke="${wFL?'#38bdf8':'#455061'}" stroke-width="${wFL?3:1.4}" stroke-linecap="round"/>
 <line x1="332" y1="149" x2="332" y2="197" stroke="${wFR?'#38bdf8':'#455061'}" stroke-width="${wFR?3:1.4}" stroke-linecap="round"/>
 <line x1="228" y1="205" x2="228" y2="253" stroke="${wRL?'#38bdf8':'#455061'}" stroke-width="${wRL?3:1.4}" stroke-linecap="round"/>
 <line x1="332" y1="205" x2="332" y2="253" stroke="${wRR?'#38bdf8':'#455061'}" stroke-width="${wRR?3:1.4}" stroke-linecap="round"/>
 ${doorEl('fl',tFL,dFL,214,136,66,216,136,42)}
 ${doorEl('fr',tFR,dFR,339,136,66,344,136,-42)}
 ${doorEl('rl',tRL,dRL,214,208,60,216,208,38)}
 ${doorEl('rr',tRR,dRR,339,208,60,344,208,-38)}
 <g class="m2d-mirror${locked?' is-folded':''}" data-side="l" style="transform-origin:214px 131px;transform:${mirrorL}"><path d="M 216 125 L 198 130 L 200 137 L 216 134 Z" fill="#232934" stroke="#647084" stroke-width="1"/></g>
 <g class="m2d-mirror${locked?' is-folded':''}" data-side="r" style="transform-origin:346px 131px;transform:${mirrorR}"><path d="M 344 125 L 362 130 L 360 137 L 344 134 Z" fill="#232934" stroke="#647084" stroke-width="1"/></g>
 <path d="M 224 64 C 228 54, 238 49, 249 49" fill="none" stroke="${isDriving||!locked?'#f8fafc':'#64748b'}" stroke-width="2.8" stroke-linecap="round"/>
 <path d="M 336 64 C 332 54, 322 49, 311 49" fill="none" stroke="${isDriving||!locked?'#f8fafc':'#64748b'}" stroke-width="2.8" stroke-linecap="round"/>
 <path d="M 223 327 C 227 336, 238 340, 251 340" fill="none" stroke="${isDriving||!locked||isCharging?'#ef4444':'#7f1d1d'}" stroke-width="3" stroke-linecap="round"/>
 <path d="M 337 327 C 333 336, 322 340, 309 340" fill="none" stroke="${isDriving||!locked||isCharging?'#ef4444':'#7f1d1d'}" stroke-width="3" stroke-linecap="round"/>
 <rect x="266" y="297" width="28" height="2.4" rx="1.2" fill="${isDriving?'#ef4444':'#7f1d1d'}"/>
 <rect x="210" y="293" width="6" height="15" rx="2" fill="${t.charge_port_open||isCharging?'#34d399':'#2b313b'}" stroke="${t.charge_port_open||isCharging?'#6ee7b7':'#4b5563'}"/>
 ${t.sentry_mode?`<circle cx="280" cy="126" r="4" fill="#e82127"/><circle cx="280" cy="126" r="9" fill="none" stroke="#e82127" stroke-opacity="0.6" stroke-width="1.3" class="m2d-pulse"/>`:''}
 <g transform="translate(251,347)"><rect width="58" height="15" rx="3" fill="url(#m2d-ev)" stroke="#166534" stroke-width="0.8"/><text x="29" y="10.5" text-anchor="middle" font-size="8.2" font-weight="700" fill="#0f172a" font-family="ui-monospace,monospace">${badge}</text></g>
 <g class="model2d-leaders">
  ${calloutLeader(206,110,156,82,tpmsTone(fl))}
  ${calloutLeader(238,195,156,195,hvacOn?'#38bdf8':'#94a3b8')}
  ${calloutLeader(206,275,156,308,tpmsTone(rl))}
  ${calloutLeader(354,110,404,82,tpmsTone(fr))}
  ${calloutLeader(322,195,404,195,isCharging?'#34d399':'#e82127')}
  ${calloutLeader(354,275,404,308,tpmsTone(rr))}
 </g>
 </svg></div><div class="model2d-labels">
  ${calloutHtml('l1','FL TPMS',`${fmt(fl,2)} bar`,`左前轮 · 建议 ${fmt(rcp,2)}`,tpmsTone(fl))}
  ${calloutHtml('r1','FR TPMS',`${fmt(fr,2)} bar`,`右前轮 · 建议 ${fmt(rcp,2)}`,tpmsTone(fr))}
  ${calloutHtml('l2','CABIN',hvacShort,doorSummary,hvacOn?'#38bdf8':'#94a3b8',' data-cabin-doors')}
  ${calloutHtml('r2','PACK',`${fmt(p.battery_level,0)}% · ${fmt(p.rated_battery_range_km,0)} km`,packSub,isCharging?'#34d399':'#e82127')}
  ${calloutHtml('l3','RL TPMS',`${fmt(rl,2)} bar`,`左后轮 · ${rlSub}`,tpmsTone(rl))}
  ${calloutHtml('r3','RR TPMS',`${fmt(rr,2)} bar`,`右后轮 · ${rrSub}`,tpmsTone(rr))}
 </div></div><figcaption>Model 3 黑色 2D 俯视状态图 · 实时同步门窗 / 胎压 / 空调与充电状态${car?.journal_badge?" · "+badge:""}</figcaption></figure>`;
}
function toggleModel2dDemo(btn){
 state.demoDoors=!state.demoDoors;
 const demo=!!state.demoDoors;
 const stage=document.getElementById('model3-stage');
 if(!stage){if(state.view==='overview'&&state.summary)overview();return;}
 stage.classList.toggle('is-demo',demo);
 if(btn){btn.classList.toggle('is-active',demo);btn.textContent=demo?'关闭车门':'演示开门';}
 stage.querySelectorAll('.m2d-door').forEach(el=>{
  const open=el.dataset.telemetryOpen==='1'||demo;
  const deg=Number(el.dataset.deg||0);
  el.classList.toggle('is-open',open);
  el.style.transform=open?`rotate(${deg}deg)`:'rotate(0deg)';
 });
 stage.querySelectorAll('.m2d-door-arc,.m2d-hood,.m2d-trunk').forEach(el=>{
  el.classList.toggle('is-open',el.dataset.telemetryOpen==='1'||demo);
 });
 const locked=stage.dataset.lockedTelemetry==='1'&&!demo;
 stage.querySelectorAll('.m2d-mirror').forEach(el=>{
  el.classList.toggle('is-folded',locked);
  if(el.dataset.side==='l')el.style.transform=locked?'translate(2px,4px) rotate(22deg)':'translate(0px,0px) rotate(0deg)';
  else el.style.transform=locked?'translate(-2px,4px) rotate(-22deg)':'translate(0px,0px) rotate(0deg)';
 });
 const cabinSub=stage.querySelector('[data-cabin-doors]');
 if(cabinSub)cabinSub.textContent=demo?'演示开启中':(stage.dataset.doorClosed||'门窗全闭');
}
function renderLatestVehiclePanel(s,p){
 const t=s.telemetry||{},vstate=s.state?.state,doors=t.doors||{},wins=t.windows||{},comfort=t.comfort||{},media=t.media||{},safety=t.safety||{};
 const openList=[['df','主驾门'],['pf','副驾门'],['dr','左后门'],['pr','右后门'],['ft','前备箱'],['rt','后备箱']].filter(([k])=>doors[k]).map(([,label])=>label);
 const winList=[['fd','主驾窗'],['fp','副驾窗'],['rd','左后窗'],['rp','右后窗']].filter(([k])=>wins[k]).map(([,label])=>label);
 const doorLabel=openList.length?`开启 (${openList.join(', ')})`:'全关闭';
 const winLabel=winList.length?`未关 (${winList.join(', ')})`:'全关闭';
 const lockLabel=t.locked===true?'已锁车':t.locked===false?'未锁车':(stateNames[vstate]||'待机');
 const sentryDash=[t.sentry_mode?'哨兵开':'哨兵关',safety.dashcam_state==='Recording'?'记录仪录制中':(safety.dashcam_state||'未录制')].join(' · ');
 const hvacOn=t.hvac_on??p.is_climate_on;
 const seatParts=[];
 if((comfort.fan_fl||0)>0||(comfort.fan_fr||0)>0)seatParts.push(`座椅通风`);
 if((comfort.seat_fl||0)>0||(comfort.seat_fr||0)>0||(comfort.seat_rl||0)>0||(comfort.seat_rr||0)>0)seatParts.push(`座椅加热`);
 if(comfort.wheel_heater)seatParts.push(`方向盘加热`);
 const hvacLabel=hvacOn===true?`空调开${t.driver_temp!=null?` · ${fmt(t.driver_temp)}°C`:''}${seatParts.length?' · '+seatParts.join('/'):''}`:hvacOn===false?`空调关${t.driver_temp!=null?` · 设定 ${fmt(t.driver_temp)}°C`:''}`:'未记录';
 const portLabel=t.charge_port_open?'充电口开启':`已关闭${t.charge_limit_soc!=null?` · 上限 ${fmt(t.charge_limit_soc,0)}%`:''}`;
 const gearLabel=t.gear?`${t.gear} 挡`:(stateNames[vstate]||'待机');
 const fl=t.tpms_fl??p.tpms_pressure_fl,fr=t.tpms_fr??p.tpms_pressure_fr,rl=t.tpms_rl??p.tpms_pressure_rl,rr=t.tpms_rr??p.tpms_pressure_rr;
 const rcp=safety.tpms_rcp_front||2.9;
 const tpmsOff=v=>v!=null&&Math.abs(Number(v)-rcp)>=0.25;
 const alertCount=s.alerts_total||0,topAlert=(s.alerts&&s.alerts[0])?(s.alerts[0].user_text||s.alerts[0].name):'';
 const energyLine=t.energy_remaining!=null?`${fmt(t.energy_remaining)} kWh${t.pack_voltage!=null?` · ${fmt(t.pack_voltage,0)} V`:''}`:`${fmt(p.battery_level,0)}%`;
 const mediaPct=media.duration_ms>0?Math.min(100,Math.max(0,Math.round((media.elapsed_ms||0)/media.duration_ms*100))):0;
 const mediaHtml=media.title?`<div class="media-bar"><div class="media-meta"><span class="media-icon" aria-hidden="true">♪</span><div class="media-text"><strong>${esc(media.title)}${media.artist?` · ${esc(media.artist)}`:''}</strong><small>${esc(mediaSourceLabel(media.source))} · ${media.status==='Playing'?'播放中':'已暂停'}${media.bluetooth?` · ${esc(media.bluetooth)}`:''}</small></div></div><div class="media-progress"><span style="width:${mediaPct}%"></span></div></div>`:'';
 const cellMeta=[t.brick_diff_mv!=null?`电芯压差 ${fmt(t.brick_diff_mv,1)} mV`:null,t.module_temp_min!=null?`模组 ${fmt(t.module_temp_min,0)}°C`:null,t.version?`OS ${t.version}`:null].filter(Boolean).join(' · ')||'胎压单位 bar';
 return `<section class="panel latest-panel"><div class="latest-title"><h2>最近一次车辆快照 · 详细状态</h2><span class="live-label"><i class="status-dot"></i>${t.updated_at?'实时遥测':'已保存数据'}</span></div><div class="latest-metrics">${[['累计里程',p.odometer??s.lifetime?.odometer,'km'],['车速 / 功率',p.speed!=null||p.power!=null?`${fmt(p.speed,0)} / ${fmt(p.power,0)}`:null,'km/h · kW'],['车外 / 车内温度',p.outside_temp!=null||p.inside_temp!=null?`${fmt(p.outside_temp)} / ${fmt(p.inside_temp)}`:null,'°C'],['电池储能',energyLine,'']].map(([name,value,unit])=>`<div><div class="metric-name">${name}</div><div class="metric-value">${typeof value==='string'?esc(value):fmt(value)}${unit?`<small>${unit}</small>`:''}</div></div>`).join('')}</div><div class="status-chips"><div class="status-chip"><span>挡位与锁</span><strong>${esc(gearLabel)} · ${esc(lockLabel)}</strong></div><div class="status-chip ${openList.length||winList.length?'is-warn':''}"><span>门盖 / 车窗</span><strong>${esc(doorLabel)} / ${esc(winLabel)}</strong></div><div class="status-chip ${hvacOn?'is-active':''}"><span>空调座椅</span><strong>${esc(hvacLabel)}</strong></div><div class="status-chip ${t.sentry_mode||safety.dashcam_state==='Recording'?'is-active':''}"><span>哨兵 / 记录仪</span><strong>${esc(sentryDash)}</strong></div><div class="status-chip ${t.charge_port_open?'is-active':''}"><span>充电口</span><strong>${esc(portLabel)}</strong></div><div class="status-chip"><span>驾驶硬件</span><strong>${esc(t.driver_assist||'Model 3')}${t.total_keys?` · ${fmt(t.total_keys,0)} 把钥匙`:''}</strong></div></div>${mediaHtml}<div class="tpms-strip"><div class="tpms-head"><span>四轮胎压 (建议 ${fmt(rcp,2)} bar)</span><span>${esc(cellMeta)}</span></div><div class="tpms-grid"><div class="tpms-cell ${tpmsOff(fl)?'is-warn':''}"><span>左前</span><strong>${fmt(fl,2)} <small>bar</small></strong></div><div class="tpms-cell ${tpmsOff(fr)?'is-warn':''}"><span>右前</span><strong>${fmt(fr,2)} <small>bar</small></strong></div><div class="tpms-cell ${tpmsOff(rl)?'is-warn':''}"><span>左后</span><strong>${fmt(rl,2)} <small>bar</small></strong></div><div class="tpms-cell ${tpmsOff(rr)?'is-warn':''}"><span>右后</span><strong>${fmt(rr,2)} <small>bar</small></strong></div></div></div>${topAlert?`<a class="latest-alert-line" href="#alerts"><span>最新告警 (${fmt(alertCount,0)})</span><strong>${esc(topAlert)} ↗</strong></a>`:''}<div class="latest-time"><span>采样于 ${esc(when(t.updated_at||p.date,true))}</span><a href="#positions">查看全部字段 ↗</a></div></section>`;
}
function stat(name,value,unit,note,symbol){return `<section class="panel stat-card"><div class="stat-top"><span>${name}</span><span class="stat-symbol">${icon(symbol)}</span></div><div class="stat-number">${fmt(value)}<small>${unit}</small></div><p class="stat-note">${note}</p></section>`;}
function renderAlertsCharts(items,needsService){
 if(!items.length)return '';
 const byDay=new Map(),byCode=new Map(),bySys=new Map();
 for(const a of items){
  const isWarn=needsService(a)||!!a.active;
  const t=a.time?new Date(a.time):null;
  if(t&&Number.isFinite(t.getTime())){
   const dKey=day(t);
   const cur=byDay.get(dKey)||{day:dKey,warn:0,info:0,total:0};
   if(isWarn)cur.warn++;else cur.info++;
   cur.total++;
   byDay.set(dKey,cur);
  }
  const code=a.name||'unknown',label=a.user_text||code;
  const cCur=byCode.get(code)||{code,label,count:0,warn:0};
  cCur.count++;if(isWarn)cCur.warn++;
  byCode.set(code,cCur);
  const sys=(code.split('_')[0]||'OTHER').toUpperCase();
  bySys.set(sys,(bySys.get(sys)||0)+1);
 }
 const days=[...byDay.values()].sort((a,b)=>a.day.localeCompare(b.day));
 const maxDay=Math.max(1,...days.map(d=>d.total));
 const w=520,h=190,pad={l:36,r:14,t:16,b:28},plotW=w-pad.l-pad.r,plotH=h-pad.t-pad.b;
 const slot=days.length?plotW/days.length:plotW,barW=Math.min(34,Math.max(6,slot*0.58));
 let grid='';
 for(let i=0;i<4;i++){
  const yy=pad.t+plotH*i/3,val=Math.round(maxDay*(3-i)/3);
  grid+=`<line class="grid-line" x1="${pad.l}" y1="${yy.toFixed(1)}" x2="${w-pad.r}" y2="${yy.toFixed(1)}"/><text x="${pad.l-8}" y="${(yy+3).toFixed(1)}" text-anchor="end">${val}</text>`;
 }
 const stepLabel=Math.max(1,Math.ceil(days.length/6));
 const bars=days.map((d,i)=>{
  const cx=pad.l+slot*(i+0.5),bx=cx-barW/2;
  const totalH=d.total/maxDay*plotH,warnH=d.warn/maxDay*plotH,infoH=Math.max(0,totalH-warnH);
  const yInfo=pad.t+plotH-totalH,yWarn=pad.t+plotH-warnH;
  const lbl=(i===0||i===days.length-1||i%stepLabel===0)?`<text x="${cx.toFixed(1)}" y="${h-8}" text-anchor="middle">${esc(d.day.slice(5))}</text>`:'';
  return `${infoH>0?`<rect x="${bx.toFixed(1)}" y="${yInfo.toFixed(1)}" width="${barW.toFixed(1)}" height="${infoH.toFixed(1)}" rx="2" fill="#38bdf8" opacity="0.82"/>`:''}${warnH>0?`<rect x="${bx.toFixed(1)}" y="${yWarn.toFixed(1)}" width="${barW.toFixed(1)}" height="${warnH.toFixed(1)}" rx="2" fill="#e82127"/>`:''}<rect class="alert-bar-hit" data-day-idx="${i}" x="${(pad.l+slot*i).toFixed(1)}" y="${pad.t}" width="${slot.toFixed(1)}" height="${plotH}" fill="transparent"/>${lbl}`;
 }).join('');
 chartPlots.set('alerts-daily-chart',{w,h,pad,days,slot});
 const topCodes=[...byCode.values()].sort((a,b)=>b.count-a.count).slice(0,6);
 const topMax=Math.max(1,...topCodes.map(c=>c.count));
 const sysColors={APP:'#e82127',DI:'#f59e0b',UI:'#38bdf8',GTW:'#34d399'};
 const sysLabels={APP:'APP 辅助驾驶',DI:'DI 驱动',UI:'UI 中控',GTW:'GTW 网关',BMS:'BMS 电池',CP:'CP 充电',VCFRONT:'前车身',VCLEFT:'左车身',VCRIGHT:'右车身',VCSEC:'安防',ADSP:'音频'};
 const sysList=[...bySys.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5);
 const sysTotal=items.length||1;
 return `<div class="alerts-charts-grid">
  <section class="panel alerts-chart-card">
   <div class="panel-head"><div><h2>每日告警趋势</h2><p>按日期统计（共 ${fmt(days.length,0)} 天）</p></div><div class="tpms-legend"><span class="tpms-legend-item"><i style="background:#e82127"></i>需关注</span><span class="tpms-legend-item"><i style="background:#38bdf8"></i>一般提示</span></div></div>
   <div class="chart-wrap alerts-bar-wrap" id="alerts-daily-chart"><svg class="line-chart alerts-bar-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="每日告警数量统计图">${grid}${bars}</svg><div class="chart-tooltip" hidden></div></div>
  </section>
  <section class="panel alerts-chart-card">
   <div class="panel-head"><div><h2>高频告警 Top ${topCodes.length}</h2><p>按累计出现次数排序（点击可筛选）</p></div></div>
   <div class="alerts-rank-list">${topCodes.map(c=>`<button type="button" class="alerts-rank-row" data-alert-code="${esc(c.code)}"><div class="alerts-rank-meta"><span class="alerts-rank-label" title="${esc(c.label)}">${esc(c.label)}</span><strong>${fmt(c.count,0)} <small>次</small></strong></div><div class="alerts-rank-track"><span class="${c.warn?'is-warn':'is-info'}" style="width:${(c.count/topMax*100).toFixed(1)}%"></span></div></button>`).join('')}</div>
   <div class="alerts-sys-strip"><span class="alerts-sys-title">系统模块分布</span><div class="alerts-sys-bar">${sysList.map(([k,n])=>`<span style="flex:${n};background:${sysColors[k]||'#a78bfa'}" title="${esc(sysLabels[k]||k)}: ${n}"></span>`).join('')}</div><div class="alerts-sys-legend">${sysList.map(([k,n])=>`<span><i style="background:${sysColors[k]||'#a78bfa'}"></i>${esc(sysLabels[k]||k)} ${fmt(n/sysTotal*100,0)}% (${fmt(n,0)})</span>`).join('')}</div></div>
  </section>
 </div>`;
}
function attachAlertsChartHover(container){
 const plot=chartPlots.get('alerts-daily-chart');
 if(!container||!plot||!plot.days.length)return;
 const svg=container.querySelector('svg.line-chart'),tip=container.querySelector('.chart-tooltip');
 if(!svg||!tip)return;
 const hide=()=>{tip.hidden=true;};
 const update=e=>{
  const pt=clientToSvg(svg,e.clientX,e.clientY,plot.w,plot.h);
  if(!pt||pt.x<plot.pad.l||pt.x>plot.w-plot.pad.r||pt.y<0||pt.y>plot.h){hide();return;}
  const idx=Math.max(0,Math.min(plot.days.length-1,Math.floor((pt.x-plot.pad.l)/plot.slot)));
  const d=plot.days[idx];
  tip.innerHTML=`<div class="chart-tip-time">${esc(d.day)}</div><div class="chart-tip-grid"><span><i style="background:#e82127"></i>需关注 <b>${fmt(d.warn,0)}</b></span><span><i style="background:#38bdf8"></i>提示 <b>${fmt(d.info,0)}</b></span></div>`;
  tip.hidden=false;
  const cx=plot.pad.l+plot.slot*(idx+0.5);
  const px=svgToContainerPx(container,svg,cx,plot.pad.t+10,plot.w,plot.h);
  const tipW=tip.offsetWidth||145;
  tip.style.left=Math.min(Math.max(px.x-tipW/2,6),Math.max(6,px.width-tipW-6))+'px';
  tip.style.top='10px';
 };
 container.addEventListener('pointermove',update);
 container.addEventListener('pointerdown',update);
 container.addEventListener('pointerleave',hide);
 container.addEventListener('pointercancel',hide);
}
function renderAlertsView(){
 const s=state.summary||{};
 const all=Array.isArray(s.alerts)?s.alerts:[];
 const critCodes=new Set(['APP_w009_aebFault','RCM2_a002_airbagsUnArmed','DI_a222_vdcDisabled','DI_a223_tractionControlDisabled','APP_w264_lssFault','EPBL_a245_serviceModeActive','EPBR_a245_serviceModeActive','CP_a004_proximityRationality','CP_a054_cableNotSecured','BMS_a063_SW_ChargePort_Fault','BMS_a167_SW_FC_Partial_Weld','CP_a164_latchRedisengageRequested','VCFRONT_a004_adaptiveHeadlightsUnavailable']);
 const needsService=a=>(a.audiences||[]).some(x=>String(x).toLowerCase().includes('service'))||critCodes.has(a.name||'');
 const audLabels={'service-fix':'需维修检查',servicefix:'需维修检查',service:'售后关注',customer:'车主提示'};
 const formatAud=a=>(a.audiences||[]).map(x=>audLabels[String(x).toLowerCase()]||x);
 const formatDur=a=>a.active?'当前触发中':a.duration_sec!=null?(a.duration_sec<60?`持续 ${fmt(a.duration_sec,0)} 秒`:`持续 ${duration(a.duration_sec/60)}`):(a.ended_at?'已恢复':'');
 const warnCount=all.filter(needsService).length;
 const infoCount=all.length-warnCount;
 const q=state.alertsQuery.trim().toLowerCase();
 const items=all.filter(a=>{
  if(state.alertsFilter==='warn'&&!needsService(a))return false;
  if(state.alertsFilter==='info'&&needsService(a))return false;
  if(!q)return true;
  return `${a.user_text||''} ${a.user_text_en||''} ${a.name||''} ${(a.audiences||[]).join(' ')} ${when(a.time,true)}`.toLowerCase().includes(q);
 });
 $('#view').innerHTML=renderSubTabs('alerts')+`<div class="summary-pills"><div class="summary-pill">全部告警<strong>${fmt(all.length,0)} 条</strong></div><div class="summary-pill">需关注提示<strong>${fmt(warnCount,0)} 条</strong></div><div class="summary-pill">一般提醒<strong>${fmt(infoCount,0)} 条</strong></div></div>${renderAlertsCharts(items,needsService)}<section class="panel alerts-panel"><div class="panel-head"><div><h2>车辆告警提示</h2><p>${items.length?`显示 ${fmt(items.length,0)} / ${fmt(all.length,0)} 条去重后的真实告警记录`:'车辆上报的提示与故障记录'}</p></div><div class="alerts-toolbar"><div class="chart-tabs" role="group" aria-label="筛选告警级别">${[['all','全部'],['warn','需关注'],['info','仅提示']].map(([k,lbl])=>`<button type="button" data-alert-filter="${k}" class="${state.alertsFilter===k?'active':''}">${lbl}</button>`).join('')}</div><input class="search-input" id="alerts-search" type="search" placeholder="搜索告警内容或代码…" value="${esc(state.alertsQuery)}"></div></div>${items.length?`<div class="alert-list">${items.map(a=>{const dur=formatDur(a),auds=formatAud(a);return `<div class="alert-row ${needsService(a)||a.active?'is-warn':''}"><span class="alert-dot" aria-hidden="true"></span><div class="alert-main"><div class="alert-text">${esc(a.user_text||a.name)}</div><div class="alert-meta"><code>${esc(a.name)}</code><span>${esc(when(a.time,true))}</span>${dur?`<span>${esc(dur)}</span>`:''}${auds.length?`<span>${esc(auds.join(' / '))}</span>`:''}</div></div><span class="alert-tag ${needsService(a)||a.active?'warn':''}">${a.active?'触发中':needsService(a)?'需关注':'提示'}</span></div>`;}).join('')}</div>`:empty('当前无告警提示','车辆暂无符合筛选条件的告警或提示消息。','info')}</section>`;
 attachAlertsChartHover($('#alerts-daily-chart'));
}
const MEDIA_SOURCE_MAP={NetEaseMusicWeb:'网易云音乐',QQMusic:'QQ 音乐',Bluetooth:'蓝牙音频',Spotify:'Spotify'};
function mediaSourceLabel(src){return MEDIA_SOURCE_MAP[src]||src||'车载媒体';}
function mediaStatusLabel(st){return st==='Playing'?'播放中':st==='Paused'?'已暂停':st==='Stopped'?'已停止':(st||'已播放');}
function recent(kind,rows){const isDrive=kind==='drives',s=sections[kind];return `<section class="panel"><div class="panel-head"><div><h2>${isDrive?'最近行程':'最近充电'}</h2><p>${isDrive?'近期行驶记录':'近期充电记录'}</p></div><a class="panel-link" href="#${kind}">全部记录 ↗</a></div>${rows.length?`<div class="recent-list">${rows.map(r=>{const title=isDrive?(r.custom_name||r.end_location||'未命名目的地'):(r.location||'未命名充电地点');const sub=isDrive?(r.custom_name?`${when(r.start_date)} · ${r.start_location||'未命名起点'} → ${r.end_location||'未命名终点'}`:`${when(r.start_date)} · ${r.start_location||'未命名起点'}`):`${when(r.start_date)} · ${r.end_date?'充电已结束':'充电进行中'}`;return `<div class="recent-row" data-kind="${kind}" data-id="${r.id}" tabindex="0" role="button" aria-label="查看记录 ${r.id}"><span class="recent-icon">${icon(kind)}</span><div><div class="recent-main">${esc(title)}${isDrive&&r.custom_name&&(r.name_source==='auto'||r.name_source==='ai_auto')?' <span class="table-tag auto-name-tag">自动</span>':''}</div><div class="recent-sub">${esc(sub)}</div></div><div class="recent-value">${fmt(isDrive?r.distance:r.charge_energy_added)} <small>${isDrive?'km':'kWh'}</small><p>${esc(duration(r.duration_min))}</p></div></div>`;}).join('')}</div>`:empty(s.empty,s.hint,kind)}</section>`;}
function renderPaybackPanel(s,p={}){
 const costTotal=350000,ratePerKm=1.5,targetKm=costTotal/ratePerKm;
 const rawOdo=p?.odometer??s.lifetime?.odometer;
 const odo=rawOdo!=null&&Number.isFinite(Number(rawOdo))?Number(rawOdo):null;
 const recoveredOdo=odo!=null?odo*ratePerKm:null;
 const pct=recoveredOdo!=null?(recoveredOdo/costTotal)*100:null;
 const barPct=pct!=null?Math.min(100,Math.max(pct>0?0.6:0,pct)):0;
 const remainCny=recoveredOdo!=null?Math.max(0,costTotal-recoveredOdo):null;
 const remainKm=odo!=null?Math.max(0,targetKm-odo):null;
 const ltDrive=s.lifetime?.drive_distance!=null&&Number.isFinite(Number(s.lifetime.drive_distance))?Number(s.lifetime.drive_distance):(s.drive?.distance!=null&&Number.isFinite(Number(s.drive.distance))?Number(s.drive.distance):null);
 const ltCount=s.lifetime?.drives_count??s.counts?.drives??0;
 const ltCny=ltDrive!=null?ltDrive*ratePerKm:null;
 const rangeKm=s.drive?.distance!=null&&Number.isFinite(Number(s.drive.distance))?Number(s.drive.distance):null;
 const rangeCny=rangeKm!=null?rangeKm*ratePerKm:null;
 const firstMs=s.history?.first?new Date(s.history.first).getTime():NaN;
 const latestMs=s.history?.latest?new Date(s.history.latest).getTime():Date.now();
 const spanDays=Number.isFinite(firstMs)&&Number.isFinite(latestMs)&&latestMs>firstMs?Math.max(1,(latestMs-firstMs)/86400000):null;
 const dailyKm=spanDays&&ltDrive!=null&&ltDrive>0?ltDrive/spanDays:null;
 const dailyCny=dailyKm!=null?dailyKm*ratePerKm:null;
 const estYears=dailyKm&&remainKm!=null&&dailyKm>0?remainKm/(dailyKm*365):null;
 const ltChargeCost=s.lifetime?.charge_cost!=null&&Number.isFinite(Number(s.lifetime.charge_cost))?Number(s.lifetime.charge_cost):(s.charging?.cost!=null&&Number.isFinite(Number(s.charging.cost))?Number(s.charging.cost):null);
 const ltChargeKwh=s.lifetime?.charge_energy!=null&&Number.isFinite(Number(s.lifetime.charge_energy))?Number(s.lifetime.charge_energy):(s.charging?.energy!=null&&Number.isFinite(Number(s.charging.energy))?Number(s.charging.energy):null);
 const pctLabel=pct!=null?(pct>=100?'已回本':`回本进度 ${fmt(pct,2)}%`):'等待里程数据';
 return `<section class="panel payback-panel">
  <div class="panel-head">
   <div><h2>车辆回本测算 · 35 万成本模型</h2><p>按车辆总成本 ¥350,000、每公里 ¥1.50 折算（回本目标里程 ${fmt(targetKm,1)} km）</p></div>
   <div class="payback-badge ${pct>=100?'is-done':''}"><span>${esc(pctLabel)}</span><strong>${pct!=null?`${fmt(pct,2)}%`:'—'}</strong></div>
  </div>
  <div class="payback-progress-wrap">
   <div class="payback-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct!=null?Math.min(100,Number(pct.toFixed(2))):0}"><span style="width:${barPct.toFixed(2)}%"></span></div>
   <div class="payback-progress-meta"><span>已折算回本 <strong>${recoveredOdo!=null?`¥${fmt(recoveredOdo,2)}`:'—'}</strong>（表显 ${fmt(odo)} km）</span><span>总成本 <strong>¥${fmt(costTotal,0)}</strong></span></div>
  </div>
  <div class="payback-grid">
   <div class="payback-item"><span>总里程折算回本</span><strong>${recoveredOdo!=null?`¥${fmt(recoveredOdo,2)}`:'—'}</strong><small>表显总里程 ${fmt(odo)} km × 1.50 元</small></div>
   <div class="payback-item"><span>距离回本还差</span><strong>${remainCny!=null?`¥${fmt(remainCny,2)}`:'—'}</strong><small>还需行驶 ${fmt(remainKm)} km</small></div>
   <div class="payback-item"><span>已记录行程折算</span><strong>${ltCny!=null?`¥${fmt(ltCny,2)}`:'—'}</strong><small>全历史 ${fmt(ltCount,0)} 段 · ${fmt(ltDrive)} km</small></div>
   <div class="payback-item"><span>所选范围行程折算</span><strong>${rangeCny!=null?`¥${fmt(rangeCny,2)}`:'—'}</strong><small>所选范围 ${fmt(s.counts?.drives,0)} 段 · ${fmt(rangeKm)} km</small></div>
   <div class="payback-item"><span>日均折算速率</span><strong>${dailyCny!=null?`¥${fmt(dailyCny,2)}`:'—'}<small>/天</small></strong><small>${dailyKm!=null?`日均 ${fmt(dailyKm,1)} km${estYears!=null?` · 约 ${fmt(estYears,1)} 年回本`:''}`:'等待更多连续行驶记录'}</small></div>
   <div class="payback-item"><span>补能电费与净收益</span><strong>${ltChargeCost!=null?`¥${fmt(ltChargeCost,2)}`:'—'}</strong><small>${ltChargeCost!=null&&recoveredOdo!=null?`扣电费净折算 ¥${fmt(recoveredOdo-ltChargeCost,2)}`:`已记录充电 ${fmt(ltChargeKwh)} kWh · 暂未录入电费`}</small></div>
  </div>
 </section>`;
}
async function loadPaybackView(epoch,quiet){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='正在读取记录…';
 if(!quiet)$('#view').innerHTML='<div class="loading-panel">正在计算回本数据…</div>';
 try{
  const summaryData=await api('/api/summary?'+query());
  if(epoch!==state.epoch)return;
  state.summary=summaryData;notify('');updateNav();
  $('#view').innerHTML=renderSubTabs('payback')+renderPaybackPanel(summaryData,summaryData.latest||{});
  $('#refresh-status').textContent='检查于 '+new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='更新失败';if(!quiet)$('#view').innerHTML=empty('暂时无法读取记录','请稍后点击右上角刷新重试。');}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
function mountListeningMap(rows){
 destroyRouteMap('listening-map');
 const el=document.querySelector('#listening-map');if(!el||typeof L==='undefined')return;
 const pts=(rows||[]).filter(r=>r.latitude!=null&&r.longitude!=null);if(!pts.length)return;
 const map=L.map(el,{zoomControl:true,attributionControl:true,preferCanvas:true});
 const layers=amapLayers(state.mapMode);for(const l of layers)l.addTo(map);
 const coords=[];
 for(const r of pts){
  const g=wgs84ToGcj02(r.latitude,r.longitude);coords.push(g);
  const pin=L.divIcon({className:'media-map-pin-wrap',html:'<div class="media-map-pin" title="听歌点位">♪</div>',iconSize:[24,24],iconAnchor:[12,12]});
  L.marker(g,{icon:pin,zIndexOffset:450}).bindTooltip(`♪ ${esc(r.title)}${r.artist?` · ${esc(r.artist)}`:''}<br>${esc(mediaSourceLabel(r.source))} · ${esc(when(r.date,true))}`).addTo(map);
 }
 const bounds=L.latLngBounds(coords);
 const entry={map,layers,coords,bounds,single:coords.length===1,points:[]};
 routeMaps.set('listening-map',entry);fitRouteMap(entry);requestAnimationFrame(()=>fitRouteMap(entry));
}
function renderListeningView(data){
 const all=Array.isArray(data?.rows)?data.rows:[];
 const q=state.listeningQuery.trim().toLowerCase();
 const items=q?all.filter(r=>`${r.title||''} ${r.artist||''} ${r.album||''} ${mediaSourceLabel(r.source)} ${r.drive_label||''}`.toLowerCase().includes(q)):all;
 const geoCount=items.filter(r=>r.latitude!=null&&r.longitude!=null).length;
 const cards=items.length?items.map(r=>{
  const pct=r.duration_ms>0?Math.min(100,Math.max(0,Math.round((r.elapsed_ms||0)/r.duration_ms*100))):0;
  return `<article class="listening-row"><div class="listening-icon" aria-hidden="true">♪</div><div class="listening-main"><div class="listening-title"><strong>${esc(r.title)}</strong>${r.artist?`<span>${esc(r.artist)}</span>`:''}</div><div class="listening-meta"><span class="table-tag">${esc(mediaSourceLabel(r.source))}</span><span class="table-tag gray">${esc(mediaStatusLabel(r.status))}</span>${r.album?`<span>专辑：${esc(r.album)}</span>`:''}${r.bluetooth?`<span>设备：${esc(r.bluetooth)}</span>`:''}<span>${esc(when(r.date,true))}</span>${r.drive_id?`<a class="link-accent" href="#drives" data-open-drive="${r.drive_id}">行程 #${r.drive_id}${r.drive_label?` · ${esc(r.drive_label)}`:''} ↗</a>`:''}</div>${r.duration_ms>0?`<div class="listening-progress"><span style="width:${pct}%"></span></div>`:''}</div></article>`;
 }).join(''):empty(all.length?'未找到匹配的听歌记录':'尚无听歌记录',all.length?'尝试更换关键词或清空搜索。':'在车机播放音乐且采集到媒体信息后，会自动显示在这里。','info');
 $('#view').innerHTML=`${renderSubTabs('listening')}<div class="summary-pills"><div class="summary-pill">播放记录<strong>${fmt(data?.total||0,0)} 条</strong></div><div class="summary-pill">曲目数（去重）<strong>${fmt(data?.unique_tracks||0,0)} 首</strong></div><div class="summary-pill">常用音源<strong>${esc(data?.top_source?mediaSourceLabel(data.top_source):'—')}</strong></div></div>${geoCount?`<section class="panel listening-map-panel"><div class="panel-head"><div><h2>听歌足迹分布</h2><p>共 ${fmt(geoCount,0)} 处带坐标的听歌点位（鼠标悬浮可查看曲目）</p></div></div><div class="route-wrap amap-wrap"><div id="listening-map" class="amap-box listening-amap" role="region" aria-label="听歌足迹地图"></div></div></section>`:''}<section class="panel listening-panel"><div class="panel-head"><div><h2>听歌播放历史</h2><p>显示 ${fmt(items.length,0)} / ${fmt(all.length,0)} 条播放记录</p></div><input class="search-input" id="listening-search" type="search" placeholder="搜索歌名、歌手、专辑或音源…" value="${esc(state.listeningQuery)}"></div><div class="listening-list">${cards}</div></section>`;
 if(geoCount)mountListeningMap(items);
}
async function loadListeningView(epoch,quiet){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='正在读取记录…';
 if(!quiet)$('#view').innerHTML='<div class="loading-panel">正在整理听歌记录…</div>';
 try{
  const [summaryData,lData]=await Promise.all([state.summary?Promise.resolve(state.summary):api('/api/summary?'+query()),api('/api/listening?'+query())]);
  if(epoch!==state.epoch)return;
  state.summary=summaryData;state.listeningData=lData;notify('');updateNav();
  renderListeningView(lData);
  $('#refresh-status').textContent='检查于 '+new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='更新失败';if(!quiet)$('#view').innerHTML=empty('暂时无法读取记录','请稍后点击右上角刷新重试。');}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
const drivingHourPeriods={day:'今天',week:'本周',month:'本月',year:'本年'};

function renderDrivingHoursPanel(){
 return `<section class="panel driving-hours" id="driving-hours" aria-labelledby="driving-hours-title">
  <div class="panel-head"><h2 id="driving-hours-title">驾驶时长热力图</h2>
   <div class="chart-tabs" role="group" aria-label="驾驶时长统计范围">${Object.entries(drivingHourPeriods).map(([key,label])=>`<button type="button" data-driving-period="${key}" aria-pressed="${key===state.drivingHoursPeriod}">${label}</button>`).join('')}</div>
  </div>
  <div class="driving-hours-body" data-driving-hours-body></div>
 </section>`;
}

function drivingHourDuration(seconds){
 if(seconds===0)return '0 分钟';
 if(seconds<60)return '不足 1 分钟';
 const minutes=Math.floor(seconds/60), hours=Math.floor(minutes/60);
 return hours?`${fmt(hours,0)} 小时 ${fmt(minutes%60,0)} 分`:`${fmt(minutes,0)} 分钟`;
}

function drivingHourNotice(data){
 const note={
  extended:['warn','疲劳驾驶风险提醒',`截至今天，相隔不足 20 分钟的行程累计最长 ${drivingHourDuration(data.longest_seconds)}。如仍在路上，请尽快在安全地点停车休息至少 20 分钟。`],
  rest:['warn','建议安排休息',`截至今天，相隔不足 20 分钟的行程累计最长 ${drivingHourDuration(data.longest_seconds)}。有困倦时请及时在安全地点休息。`],
  incomplete:['muted','部分驾驶采样中断','图表仅汇总已有记录，今日驾驶情况可能记录不全。'],
  empty:['muted','今天暂无驾驶记录','有出行计划，可以出去溜溜车。'],
  light:['muted','今天行驶不多','有出行计划，可以出去溜溜车。'],
  normal:['ok','今日驾驶时长正常','按已记录的行程，尚未达到休息提醒的时长。'],
 }[data.notice];
 return note?`<p class="driving-hours-notice is-${note[0]}"><strong>${note[1]}</strong> <span>${note[2]}</span></p>`:'';
}

function renderDrivingHourGrid(data){
 const year=data.period==='year';
 const dateFormat=new Intl.DateTimeFormat('zh-CN',{timeZone:'UTC',month:'short',...(year?{}:{day:'numeric'})});
 const peak=Math.max(0,...data.rows.flatMap(row=>row.hours.map(value=>value??0)));
 const hourText=h=>String(h).padStart(2,'0')+':00';
 const header=Array.from({length:24},(_,i)=>`<th scope="col">${i%3===0?hourText(i):''}</th>`).join('');
 function renderCell(dateLabel,value,h){
  if(value===null)return '<span class="driving-hour-cell is-future"></span>';
  const label=`${dateLabel} ${hourText(h)}–${hourText(h+1)} · ${drivingHourDuration(value)}`;
  const level=value>0?Math.ceil(value/peak*5):0;
  return `<button type="button" class="driving-hour-cell level-${level}" ${value===0?'tabindex="-1"':''} data-driving-hour="${esc(label)}" title="${esc(label)}" aria-label="${esc(label)}"></button>`;
 }
 const rows=data.rows.map(row=>{
  const dateLabel=dateFormat.format(new Date(row.date+'T00:00:00Z'));
  const hours=row.hours.map((value,h)=>`<td>${renderCell(dateLabel,value,h)}</td>`).join('');
  return `<tr><th scope="row">${esc(dateLabel)}</th>${hours}</tr>`;
 }).join('');
 const day=data.period==='day', first=data.rows[0];
 const firstLabel=first?dateFormat.format(new Date(first.date+'T00:00:00Z')):'';
 const mobileDay=day&&first?`<div class="driving-hours-mobile-day">${first.hours.map((v,h)=>
  `<div><time>${hourText(h)}</time>${renderCell(firstLabel,v,h)}</div>`).join('')}</div>`:'';
 return `<div class="driving-hours-meta"><strong>${drivingHourDuration(data.total_seconds)}</strong><span>累计驾驶时长</span>${year?'<span class="muted">按月累计同一小时的驾驶时长</span>':''}</div>
  <div class="driving-hours-plot" data-driving-layout="${data.period}">
   ${mobileDay}<div class="driving-hours-scroll" tabindex="0" role="region" aria-label="按小时查看驾驶时长"><table><thead><tr><th scope="col"></th>${header}</tr></thead><tbody>${rows}</tbody></table></div>
  </div>
  <div class="driving-hours-footer"><span data-driving-hour-inspector>查看色块可显示具体时长</span><span class="driving-hours-legend">较短 ${Array.from({length:6},(_,i)=>`<i class="driving-hour-cell level-${i}"></i>`).join('')} 较长</span></div>
  ${drivingHourNotice(data)}`;
}

function mountDrivingHours(){
 const card=$('#driving-hours'), body=card.querySelector('[data-driving-hours-body]'), car=state.car;
 const tabs=document.querySelectorAll('#driving-hours [data-driving-period]');
 let version=0;
 async function load(period){
  state.drivingHoursPeriod=period;
  const request=++version;
  for(const tab of tabs){
   const selected=period===tab.dataset.drivingPeriod;
   tab.setAttribute('aria-pressed',String(selected));
   tab.classList.toggle('active',selected);
  }
  body.innerHTML='<p class="small muted" role="status">正在读取驾驶时长…</p>';
  try{
   const report=await api('/api/driving-hours?'+new URLSearchParams({car,period}));
   if(card.isConnected&&request===version)body.innerHTML=renderDrivingHourGrid(report);
  }catch{
   if(card.isConnected&&request===version)body.innerHTML='<p class="small muted" role="status">暂时无法读取驾驶时长。</p>';
  }
 }
 function inspect(event){
  const cell=event.target.closest('[data-driving-hour]');
  if(cell)body.querySelector('[data-driving-hour-inspector]').textContent=cell.dataset.drivingHour;
 }
 card.addEventListener('click',event=>{
  const tab=event.target.closest('[data-driving-period]');
  if(tab){load(tab.dataset.drivingPeriod);return;}
  inspect(event);
 });
 body.addEventListener('pointerover',inspect);
 body.addEventListener('focusin',inspect);
 load(state.drivingHoursPeriod);
}

function renderVehicleTodoPanel(){
 return `<section class="panel vehicle-todos" id="vehicle-todos" aria-labelledby="vehicle-todos-title">
  <div class="panel-head"><h2 id="vehicle-todos-title">AI 车辆待办</h2></div>
  <div class="vehicle-todos-body" data-vehicle-todos role="status"><small class="muted">正在读取车辆待办…</small></div>
 </section>`;
}

function renderVehicleTodo(task){
 if(task.task_key==='parking_loss')return JournalEnergy.parkingTodo(task);
 if(task.task_key?.startsWith('pressure_trend_'))return window.JournalHealth.todo(task);
 const titles={charge:'完成充电',tire_fl:'补充左前轮胎压',tire_fr:'补充右前轮胎压',tire_rl:'补充左后轮胎压',tire_rr:'补充右后轮胎压',software:'安装软件更新'};
 const done=Boolean(task.completed_at);
 const data=done?task.completion:task.evidence;
 if(!titles[task.task_key]||!data)return '';
 let details;
 if(task.task_key==='charge'){
  details=`${done?'确认电量':'采样电量'} ${fmt(data.value,0)}%${data.target==null?'':` · 充电上限 ${fmt(data.target,0)}%`}`;
 }else if(task.task_key==='software'){
  details=done?`已安装版本 ${esc(data.value)}`:`当前版本 ${esc(data.value)} · 待更新至 ${esc(data.target)}`;
 }else{
  details=`${done?'复测胎压':'采样胎压'} ${fmt(data.value,2)} bar · 车辆参考 ${fmt(data.target,2)} bar`;
 }
 return `<li class="vehicle-todo">
  <div><strong>${titles[task.task_key]}</strong><p>${details}</p></div>
  <span class="vehicle-todo-tag ${done?'is-done':''}">${done?'AI 已确认完成':'待处理'}</span>
 </li>`;
}

async function mountVehicleTodos(showCompleted){
 const body=$('[data-vehicle-todos]');
 try{
  const result=await api('/api/ai/todos?'+new URLSearchParams({car:state.car}));
  if(!body.isConnected)return;
  const pending=result.tasks.filter(task=>!task.completed_at);
  const done=result.tasks.filter(task=>task.completed_at);
  body.innerHTML=`${result.paused?'<p class="small muted">AI 待办暂缓更新。</p>':''}
   ${pending.length?`<ul>${pending.map(renderVehicleTodo).join('')}</ul>`:'<p class="small muted">暂无待处理事项。</p>'}
   ${done.length?`<details class="vehicle-todos-done" ${showCompleted?'open':''}><summary>最近 AI 已完成（${fmt(done.length,0)}）</summary><ul>${done.map(renderVehicleTodo).join('')}</ul></details>`:''}`;
 }catch{
  if(body.isConnected)body.textContent='暂时无法读取车辆待办。';
 }
}

function overview(){
 if(typeof window.disposeModel3Viewer==='function')window.disposeModel3Viewer();
 const s=state.summary,p=s.latest||{},car=currentCar(),vstate=s.state?.state;
 const showCompleted=$('.vehicle-todos-done')?.open;
 $('#view').innerHTML=`<div id="j-pulse" aria-live="polite"></div><div class="hero-grid"><section class="vehicle-hero"><div class="hero-meta"><span class="eyebrow">YOUR TESLA / ${esc(modelName(car).toUpperCase())}</span><span class="state-badge ${vstate==='online'?'':'offline'}">● ${esc(stateNames[vstate]||'等待状态')}</span></div><h2 class="hero-title">${esc(carTitle(car))}</h2><p class="hero-subtitle">${esc(modelName(car))}${car.trim_badging?' · '+esc(car.trim_badging):''}${car.vin_suffix?' · VIN …'+esc(car.vin_suffix):''}</p>${renderVehicle2D(s,p,car)}<div class="hero-bottom"><div><p class="hero-bottom-label">最近采样电量</p><div class="battery-reading"><div class="battery-icon"><span style="width:${Math.max(0,Math.min(100,p.battery_level||0))}%"></span></div><strong>${fmt(p.battery_level,0)}<small>%</small></strong></div></div><div class="hero-range"><p class="hero-bottom-label">额定续航</p><strong>${fmt(p.rated_battery_range_km)}</strong> km</div></div></section>${renderLatestVehiclePanel(s,p)}</div><div class="stat-grid">${stat('行驶里程',s.drive.distance,'km',`所选范围 · ${fmt(s.counts.drives,0)} 段行程`,'distance')}${stat('行驶时间',s.drive.duration_min/60,'小时',`最高车速 ${fmt(s.drive.max_speed)} km/h`,'clock')}${stat('充入电量',s.charging.energy,'kWh',`所选范围 · ${fmt(s.counts.charging,0)} 次充电`,'energy')}${JournalEnergy.rangeCard(s.drive.combined_rated_range_achievement,s.charging.cost)}</div>${renderVehicleTodoPanel()}${renderDrivingHoursPanel()}<div class="overview-chart-wrap">${renderChartPanel()}</div><div class="overview-chart-wrap">${renderTpmsChartPanel()}</div><div class="recent-grid">${recent('drives',s.recent_drives)}${recent('charging',s.recent_charging)}</div>`;
 attachChartHover($('#main-chart'),state.series.points,state.metric);
 attachTpmsChartHover($('#tpms-chart'));
 mountDrivingHours();
 mountVehicleTodos(showCompleted);
 Journal.overviewExtras();
}
function clientToSvg(svg,clientX,clientY,w,h){
 if(typeof svg.getScreenCTM==='function'&&typeof svg.createSVGPoint==='function'){
  const ctm=svg.getScreenCTM();
  if(ctm){
   const pt=svg.createSVGPoint();pt.x=clientX;pt.y=clientY;
   const p=pt.matrixTransform(ctm.inverse());
   return {x:p.x,y:p.y};
  }
 }
 const rect=svg.getBoundingClientRect();
 if(!rect.width||!rect.height)return null;
 const scale=Math.min(rect.width/w,rect.height/h);
 return {x:(clientX-(rect.left+(rect.width-w*scale)/2))/scale,y:(clientY-(rect.top+(rect.height-h*scale)/2))/scale};
}
function svgToContainerPx(container,svg,sx,sy,w,h){
 const cRect=container.getBoundingClientRect();
 if(typeof svg.getScreenCTM==='function'&&typeof svg.createSVGPoint==='function'){
  const ctm=svg.getScreenCTM();
  if(ctm){
   const pt=svg.createSVGPoint();pt.x=sx;pt.y=sy;
   const p=pt.matrixTransform(ctm);
   return {x:p.x-cRect.left,y:p.y-cRect.top,width:cRect.width,height:cRect.height};
  }
 }
 const rect=svg.getBoundingClientRect();
 const scale=Math.min(rect.width/w,rect.height/h);
 return {x:rect.left+(rect.width-w*scale)/2+sx*scale-cRect.left,y:rect.top+(rect.height-h*scale)/2+sy*scale-cRect.top,width:cRect.width,height:cRect.height};
}
function findNearestPlotPoint(plotPts,svgX,svgY){
 let nearest=plotPts[0],bestDx=Infinity,bestDy=Infinity;
 for(const p of plotPts){
  const dx=Math.abs(p.cx-svgX),dy=p.cy!=null?Math.abs(p.cy-svgY):0;
  if(dx<bestDx-0.25||(Math.abs(dx-bestDx)<=0.25&&dy<bestDy)){nearest=p;bestDx=dx;bestDy=dy;}
 }
 return nearest;
}
function bindChartHover(container,plot,renderTip){
 if(!container||!plot||!plot.points.length)return;
 const svg=container.querySelector('svg.line-chart'),tip=container.querySelector('.chart-tooltip');
 if(!svg||!tip)return;
 const crosshair=svg.querySelector('.chart-crosshair');
 const hide=()=>{
  tip.hidden=true;
  if(crosshair){crosshair.setAttribute('hidden','');if(crosshair.style)crosshair.style.display='none';}
  if(typeof svg.querySelectorAll==='function')svg.querySelectorAll('.chart-focus').forEach(el=>{el.setAttribute('hidden','');if(el.style)el.style.display='none';});
 };
 const update=e=>{
  const svgPt=clientToSvg(svg,e.clientX,e.clientY,plot.w,plot.h);
  if(!svgPt)return;
  if(svgPt.x<plot.pad.l-16||svgPt.x>plot.w-plot.pad.r+16||svgPt.y<0||svgPt.y>plot.h){hide();return;}
  const nearest=findNearestPlotPoint(plot.points,svgPt.x,svgPt.y);
  if(crosshair){
   crosshair.setAttribute('x1',nearest.cx.toFixed(2));
   crosshair.setAttribute('x2',nearest.cx.toFixed(2));
   crosshair.removeAttribute('hidden');
   if(crosshair.style)crosshair.style.display='';
  }
  const anchorY=renderTip(nearest,svg,tip);
  tip.hidden=false;
  const tipW=tip.offsetWidth||165,tipH=tip.offsetHeight||44;
  const px=svgToContainerPx(container,svg,nearest.cx,anchorY,plot.w,plot.h);
  tip.style.left=Math.min(Math.max(px.x-tipW/2,6),Math.max(6,px.width-tipW-6))+'px';
  tip.style.top=(px.y>tipH+18?Math.max(6,px.y-tipH-12):Math.min(Math.max(6,px.height-tipH-6),px.y+14))+'px';
 };
 container.addEventListener('pointermove',update);
 container.addEventListener('pointerdown',update);
 container.addEventListener('pointerleave',hide);
 container.addEventListener('pointercancel',hide);
}
function attachChartHover(container,points,metric){
 if(!container)return;
 let plot=chartPlots.get(container.id);
 if(!plot||plot.metric!==metric){
  const def=metricDefs[metric]||metricDefs.battery_level;
  const data=(points||[]).filter(p=>p[metric]!=null && Number.isFinite(Number(p[metric]))).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
  if(!data.length)return;
  const {w,h,pad}=chartMetrics(),values=data.map(p=>Number(p[metric])),dec=def.decimals??1;
  const {lo,hi}=chartAxis(metric,values,dec);
  const times=data.map(p=>new Date(p.date).getTime());let minT=times[0],maxT=times.at(-1);if(maxT===minT){minT-=1800000;maxT+=1800000;}
  plot={w,h,pad,metric,unit:def.unit,decimals:dec,points:data.map((p,i)=>({cx:pad.l+(times[i]-minT)/(maxT-minT)*(w-pad.l-pad.r),cy:pad.t+(hi-values[i])/(hi-lo)*(h-pad.t-pad.b),date:p.date,value:values[i]}))};
 }
 bindChartHover(container,plot,(nearest,svg,tip)=>{
  const focus=svg.querySelector('.chart-focus');
  if(focus){focus.setAttribute('cx',nearest.cx.toFixed(2));focus.setAttribute('cy',nearest.cy.toFixed(2));focus.removeAttribute('hidden');if(focus.style)focus.style.display='';}
  tip.innerHTML=`<strong>${esc(fmt(nearest.value,plot.decimals))} ${plot.unit}</strong>${esc(when(nearest.date,true))}`;
  return nearest.cy;
 });
}
function attachTpmsChartHover(container){
 if(!container)return;
 const plot=chartPlots.get(container.id);
 if(!plot)return;
 const tires=plot.tires||tpmsTires;
 bindChartHover(container,plot,(nearest,svg,tip)=>{
  let minY=plot.h/2,hasY=false;
  const keys=[...tires.map(t=>t.key)];
  if(plot.hasTemp)keys.push('outside_temp');
  for(const k of keys){
   const dot=svg.querySelector(`.chart-focus[data-tire="${k}"]`);
   const yy=nearest.ys[k];
   if(dot){
    if(yy!=null){dot.setAttribute('cx',nearest.cx.toFixed(2));dot.setAttribute('cy',yy.toFixed(2));dot.removeAttribute('hidden');if(dot.style)dot.style.display='';if(!hasY||yy<minY){minY=yy;hasY=true;}}
    else{dot.setAttribute('hidden','');if(dot.style)dot.style.display='none';}
   }
  }
  const tempRow=plot.hasTemp&&nearest.vals.outside_temp!=null?`<div class="chart-tip-temp"><i style="background:#a78bfa"></i>车外温度 <b>${esc(fmt(nearest.vals.outside_temp,1))} °C</b></div>`:'';
  tip.innerHTML=`<div class="chart-tip-time">${esc(when(nearest.date,true))}</div><div class="chart-tip-grid">${tires.map(t=>`<span><i style="background:${t.color}"></i>${t.short} <b>${esc(fmt(nearest.vals[t.key],2))}</b></span>`).join('')}</div>${tempRow}`;
  return minY;
 });
}
function chargeComboChart(points,container='charge-detail-chart'){
 const data=(points||[]).filter(p=>(p.charger_power!=null&&Number.isFinite(Number(p.charger_power)))||(p.battery_level!=null&&Number.isFinite(Number(p.battery_level)))).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
 if(!data.length){chartPlots.delete(container);return empty('尚无充电曲线数据','数据保存后会自动出现。','charges');}
 const base=chartMetrics(),compact=base.w===360;
 const pwrVals=data.filter(p=>p.charger_power!=null&&Number.isFinite(Number(p.charger_power))).map(p=>Number(p.charger_power));
 const socVals=data.filter(p=>p.battery_level!=null&&Number.isFinite(Number(p.battery_level))).map(p=>Number(p.battery_level));
 const hasPwr=pwrVals.length>0,hasSoc=socVals.length>0;
 const w=base.w,h=base.h,ticks=base.ticks,pad={l:base.pad.l,r:hasSoc?(compact?40:44):base.pad.r,t:base.pad.t,b:base.pad.b};
 let loP=hasPwr?Math.min(0,...pwrVals):0,hiP=hasPwr?Math.max(...pwrVals):10;
 const dp=Math.max((hiP-loP)*0.15,2);if(loP>0)loP=0;hiP+=dp;if(hiP===loP)hiP=loP+5;
 let loS=hasSoc?Math.max(0,Math.floor(Math.min(...socVals)/10)*10-5):0,hiS=hasSoc?Math.min(100,Math.ceil(Math.max(...socVals)/10)*10+5):100;
 if(hiS===loS)hiS=Math.min(100,loS+10);
 const times=data.map(p=>new Date(p.date).getTime());let minT=times[0],maxT=times.at(-1);if(maxT===minT){minT-=1800000;maxT+=1800000;}
 const x=i=>pad.l+(times[i]-minT)/(maxT-minT)*(w-pad.l-pad.r);
 const yP=v=>pad.t+(hiP-v)/(hiP-loP)*(h-pad.t-pad.b);
 const yS=v=>pad.t+(hiS-v)/(hiS-loS)*(h-pad.t-pad.b);
 const plotPts=data.map((p,i)=>{
  const pv=p.charger_power!=null&&Number.isFinite(Number(p.charger_power))?Number(p.charger_power):null;
  const sv=p.battery_level!=null&&Number.isFinite(Number(p.battery_level))?Number(p.battery_level):null;
  const ev=p.charge_energy_added!=null&&Number.isFinite(Number(p.charge_energy_added))?Number(p.charge_energy_added):null;
  return {cx:x(i),date:p.date,pwr:pv,soc:sv,energy:ev,yp:pv!=null?yP(pv):null,ys:sv!=null?yS(sv):null};
 });
 chartPlots.set(container,{w,h,pad,hasPwr,hasSoc,points:plotPts});
 let grid='';for(let i=0;i<5;i++){const yy=pad.t+(h-pad.t-pad.b)*i/4;grid+=`<line class="grid-line" x1="${pad.l}" y1="${yy}" x2="${w-pad.r}" y2="${yy}"/><text x="${pad.l-10}" y="${yy+3}" text-anchor="end">${fmt(hiP-(hiP-loP)*i/4,0)}</text>${hasSoc?`<text class="soc-axis-label" x="${w-pad.r+8}" y="${yy+3}" text-anchor="start">${fmt(hiS-(hiS-loS)*i/4,0)}%</text>`:''}`;}
 for(let i=0;i<ticks;i++){const xx=pad.l+(w-pad.l-pad.r)*i/(ticks-1);grid+=`<text x="${xx}" y="${h-8}" text-anchor="${i===0?'start':i===ticks-1?'end':'middle'}">${esc(when(new Date(minT+(maxT-minT)*i/(ticks-1))))}</text>`;}
 const buildPath=key=>{let d='',pen=false,first=null,last=null;for(const pt of plotPts){const yy=pt[key];if(yy==null){pen=false;continue;}if(!first)first=pt;last=pt;d+=`${pen?' L':'M'}${pt.cx.toFixed(2)},${yy.toFixed(2)}`;pen=true;}return {d,first,last};};
 const pwrLine=buildPath('yp'),socLine=buildPath('ys');
 const pwrArea=pwrLine.d&&pwrLine.first&&pwrLine.last?`<path d="${pwrLine.d} L${pwrLine.last.cx.toFixed(2)},${h-pad.b} L${pwrLine.first.cx.toFixed(2)},${h-pad.b} Z" fill="url(#gradient-${container})"/>`:'';
 const pwrSvg=pwrLine.d?`${pwrArea}<path d="${pwrLine.d}" fill="none" stroke="#e82127" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`:'';
 const socSvg=socLine.d?`<path d="${socLine.d}" fill="none" stroke="#34d399" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`:'';
 return `<div class="chart-wrap" id="${container}"><svg class="line-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="充电功率与电量变化曲线，共 ${data.length} 个展示点"><defs><linearGradient id="gradient-${container}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e82127" stop-opacity=".20"/><stop offset="1" stop-color="#e82127" stop-opacity=".01"/></linearGradient></defs>${grid}${pwrSvg}${socSvg}<line class="chart-crosshair" x1="0" y1="${pad.t}" x2="0" y2="${h-pad.b}" style="display:none" hidden/><circle class="chart-focus" data-series="charger_power" cx="0" cy="0" r="4.2" fill="#e82127" stroke="#fff" stroke-width="1.8" style="display:none" hidden/><circle class="chart-focus" data-series="battery_level" cx="0" cy="0" r="4.2" fill="#34d399" stroke="#fff" stroke-width="1.8" style="display:none" hidden/></svg><div class="chart-tooltip" hidden></div></div>`;
}
function attachChargeComboHover(container){
 if(!container)return;
 const plot=chartPlots.get(container.id);
 if(!plot)return;
 bindChartHover(container,plot,(nearest,svg,tip)=>{
  const pDot=svg.querySelector('.chart-focus[data-series="charger_power"]');
  const sDot=svg.querySelector('.chart-focus[data-series="battery_level"]');
  if(pDot){if(nearest.yp!=null){pDot.setAttribute('cx',nearest.cx.toFixed(2));pDot.setAttribute('cy',nearest.yp.toFixed(2));pDot.removeAttribute('hidden');if(pDot.style)pDot.style.display='';}else{pDot.setAttribute('hidden','');if(pDot.style)pDot.style.display='none';}}
  if(sDot){if(nearest.ys!=null){sDot.setAttribute('cx',nearest.cx.toFixed(2));sDot.setAttribute('cy',nearest.ys.toFixed(2));sDot.removeAttribute('hidden');if(sDot.style)sDot.style.display='';}else{sDot.setAttribute('hidden','');if(sDot.style)sDot.style.display='none';}}
  const items=[];
  if(nearest.pwr!=null)items.push(`<span><i style="background:#e82127"></i>功率 <b>${esc(fmt(nearest.pwr,1))} kW</b></span>`);
  if(nearest.soc!=null)items.push(`<span><i style="background:#34d399"></i>电量 <b>${esc(fmt(nearest.soc,0))}%</b></span>`);
  if(nearest.energy!=null)items.push(`<span><i style="background:#38bdf8"></i>充入 <b>${esc(fmt(nearest.energy,2))} kWh</b></span>`);
  tip.innerHTML=`<div class="chart-tip-time">${esc(when(nearest.date,true))}</div><div class="chart-tip-grid charge-tip-grid">${items.join('')}</div>`;
  return nearest.yp??nearest.ys??plot.h/2;
 });
}
function renderChargeChartPanel(pts,total,metric='combo'){
 const tabs=[['combo','功率与电量'],['charger_power','充电功率'],['battery_level','电量'],['charge_energy_added','累计充入'],['charger_voltage','电压'],['charger_actual_current','电流']];
 const pwrMax=pts.reduce((m,p)=>p.charger_power!=null&&Number(p.charger_power)>m?Number(p.charger_power):m,0);
 const svgHtml=metric==='combo'?chargeComboChart(pts,'charge-detail-chart'):chart(pts,metric,'charge-detail-chart');
 const legendHtml=metric==='combo'
  ?`<span class="tpms-legend-item"><i style="background:#e82127"></i>充电功率 (kW)</span><span class="tpms-legend-item"><i style="background:#34d399"></i>电量 (%)</span>`
  :`<span class="chart-legend"><i class="legend-dot" style="background:${(metricDefs[metric]||{}).color||'#e82127'}"></i><span>${metricDefs[metric].name} · ${metricDefs[metric].unit}</span></span>`;
 return `<section class="panel chart-panel charge-detail-panel" id="charge-detail-panel"><div class="panel-head"><div><h2>充电过程曲线</h2><p>左轴充电功率（kW）· 右轴电量（%）</p></div><div class="chart-tabs" role="group" aria-label="切换充电曲线指标">${tabs.map(([k,lbl])=>`<button type="button" data-charge-metric="${k}" class="${metric===k?'active':''}">${lbl}</button>`).join('')}</div></div><div id="charge-chart-slot">${svgHtml}</div><div class="chart-caption"><span class="charge-legend-group">${legendHtml}</span><span>峰值功率 ${fmt(pwrMax,1)} kW · 共 ${fmt(total,0)} 条采样${total>600?' · 曲线抽样展示':''}</span></div></section>`;
}
const routeMaps=new Map();
function outOfChina(lat,lon){return lon<72.004||lon>137.8347||lat<0.8293||lat>55.8271;}
function transformLat(x,y){let r=-100+2*x+3*y+.2*y*y+.1*x*y+.2*Math.sqrt(Math.abs(x));r+=(20*Math.sin(6*x*Math.PI)+20*Math.sin(2*x*Math.PI))*2/3;r+=(20*Math.sin(y*Math.PI)+40*Math.sin(y/3*Math.PI))*2/3;r+=(160*Math.sin(y/12*Math.PI)+320*Math.sin(y*Math.PI/30))*2/3;return r;}
function transformLon(x,y){let r=300+x+2*y+.1*x*x+.1*x*y+.1*Math.sqrt(Math.abs(x));r+=(20*Math.sin(6*x*Math.PI)+20*Math.sin(2*x*Math.PI))*2/3;r+=(20*Math.sin(x*Math.PI)+40*Math.sin(x/3*Math.PI))*2/3;r+=(150*Math.sin(x/12*Math.PI)+300*Math.sin(x/30*Math.PI))*2/3;return r;}
function wgs84ToGcj02(lat,lon){
 lat=Number(lat);lon=Number(lon);if(outOfChina(lat,lon))return [lat,lon];
 const a=6378245,ee=.00669342162296594323,dLat=transformLat(lon-105,lat-35),dLon=transformLon(lon-105,lat-35),radLat=lat/180*Math.PI;
 let magic=Math.sin(radLat);magic=1-ee*magic*magic;const sqrtMagic=Math.sqrt(magic);
 return [lat+(dLat*180)/((a*(1-ee))/(magic*sqrtMagic)*Math.PI),lon+(dLon*180)/(a/sqrtMagic*Math.cos(radLat)*Math.PI)];
}
function gcj02ToWgs84(lat,lon){
 lat=Number(lat);lon=Number(lon);if(outOfChina(lat,lon))return [lat,lon];
 const g=wgs84ToGcj02(lat,lon);
 return [Number((2*lat-g[0]).toFixed(6)),Number((2*lon-g[1]).toFixed(6))];
}
function destroyRouteMap(id){
 const entry=routeMaps.get(id);
 if(entry){try{entry.map.remove();}catch{}routeMaps.delete(id);}
}
function amapLayers(mode){
 const lang=document.documentElement.lang==='en'?'en':'zh_cn';
 if(mode==='sat'){
  return [
   L.tileLayer('https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',{subdomains:['1','2','3','4'],maxZoom:18,attribution:'&copy; 高德地图'}),
   L.tileLayer('https://webst0{s}.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}',{subdomains:['1','2','3','4'],maxZoom:18})
  ];
 }
 return [L.tileLayer(`https://webrd0{s}.is.autonavi.com/appmaptile?lang=${lang}&size=1&scale=1&style=8&x={x}&y={y}&z={z}`,{subdomains:['1','2','3','4'],maxZoom:18,className:mode==='dark'?'amap-tile-dark':'',attribution:'&copy; 高德地图'})];
}
function fitRouteMap(entry){
 if(!entry||!entry.map.getContainer()?.isConnected||!entry.map.hasLayer(entry.layers[0]))return;
 entry.map.invalidateSize(false);
 if(entry.single)entry.map.setView(entry.coords[0],16);
 else entry.map.fitBounds(entry.bounds,{padding:[28,28],maxZoom:17});
}
function setRouteMapMode(id,mode){
 state.mapMode=mode;
 document.querySelectorAll(`.amap-modes[data-map-id="${id}"] button[data-map-mode]`).forEach(b=>b.classList.toggle('active',b.dataset.mapMode===mode));
 const entry=routeMaps.get(id);if(!entry)return;
 for(const l of entry.layers)entry.map.removeLayer(l);
 entry.layers=amapLayers(mode);
 for(const l of entry.layers)l.addTo(entry.map);
}
function speedColor(v){
 if(v==null||!Number.isFinite(Number(v)))return '#8b929c';
 const s=Math.max(0,Math.min(120,Number(v)));
 const stops=[[0,[56,189,248]],[30,[34,197,94]],[60,[245,158,11]],[90,[249,115,22]],[120,[232,33,39]]];
 for(let i=1;i<stops.length;i++){
  const [s1,c1]=stops[i-1],[s2,c2]=stops[i];
  if(s<=s2){const t=(s-s1)/(s2-s1);return `rgb(${c1.map((a,j)=>Math.round(a+(c2[j]-a)*t)).join(',')})`;}
 }
 return '#e82127';
}
function geoDistM(a,b){
 const r=Math.PI/180,la1=Number(a.latitude)*r,lo1=Number(a.longitude)*r,la2=Number(b.latitude)*r,lo2=Number(b.longitude)*r;
 const dl=la2-la1,dg=lo2-lo1,h=Math.sin(dl/2)**2+Math.cos(la1)*Math.cos(la2)*Math.sin(dg/2)**2;
 return 12742000*Math.asin(Math.sqrt(Math.min(1,h)));
}
function splitTracks(data){
 const tracks=[];let cur=[];
 for(const p of data){
  if(cur.length){
   const prev=cur.at(-1);
   const sameDrive=p.drive_id!=null&&p.drive_id===prev.drive_id;
   const diffDrive=(p.drive_id!=null||prev.drive_id!=null)&&p.drive_id!==prev.drive_id;
   const gapMs=Math.abs(new Date(p.date)-new Date(prev.date));
   const jumpM=geoDistM(prev,p);
   if(diffDrive||gapMs>900000||(!sameDrive&&jumpM>2500)){tracks.push(cur);cur=[];}
  }
  cur.push(p);
 }
 if(cur.length)tracks.push(cur);
 return tracks;
}
function mountRouteMap(id,points,mediaEvents=[]){
 destroyRouteMap(id);
 const el=document.querySelector('#'+id);if(!el)return;
 const data=points.filter(p=>p.latitude!=null&&p.longitude!=null);if(!data.length)return;
 if(typeof L==='undefined'){
  const w=700,h=240,cos=Math.cos(Number(data[0].latitude)*Math.PI/180),xs=data.map(p=>Number(p.longitude)*cos),ys=data.map(p=>Number(p.latitude));let minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);const spanX=Math.max(maxX-minX,.0008),spanY=Math.max(maxY-minY,.0008),scale=Math.min((w-95)/spanX,(h-65)/spanY),cx=(maxX+minX)/2,cy=(maxY+minY)/2;
  const x=i=>w/2+(xs[i]-cx)*scale,y=i=>h/2-(ys[i]-cy)*scale,path=data.map((_,i)=>`${i?'L':'M'}${x(i).toFixed(2)},${y(i).toFixed(2)}`).join(' ');
  el.innerHTML=`<svg class="route-chart" viewBox="0 0 ${w} ${h}"><path d="${path}" stroke="#e82127" stroke-width="2.5" fill="none"/><circle cx="${x(data.length-1)}" cy="${y(data.length-1)}" r="5" fill="#e82127"/></svg>`;
  return;
 }
 const coords=data.map(p=>wgs84ToGcj02(p.latitude,p.longitude));
 const coordinatesByPoint=new Map(data.map((p,i)=>[p,coords[i]]));
 const map=L.map(el,{zoomControl:true,attributionControl:true,preferCanvas:true});
 const layers=amapLayers(state.mapMode);
 for(const l of layers)l.addTo(map);
 const tip=p=>`${esc(when(p.date,true))}${p.speed!=null?` · ${fmt(p.speed)} km/h`:''}${p.battery_level!=null?` · ${fmt(p.battery_level,0)}%`:''}`;
 const tracks=splitTracks(data),segments=[],markers=[];
 for(const seg of tracks){
  const segCoords=seg.map(p=>coordinatesByPoint.get(p));
  if(segCoords.length>1){
   L.polyline(segCoords,{color:'#0f1116',weight:7,opacity:.55,lineCap:'round',lineJoin:'round'}).addTo(map);
   for(let i=1;i<segCoords.length;i++){
    const s1=seg[i-1].speed,s2=seg[i].speed;
    const segSpeed=s1!=null&&s2!=null?(Number(s1)+Number(s2))/2:(s2??s1);
    const line=L.polyline([segCoords[i-1],segCoords[i]],{color:speedColor(segSpeed),weight:4,opacity:.96,lineCap:'round',lineJoin:'round'}).bindTooltip(tip(seg[i]),{sticky:true}).addTo(map);
    segments.push({line,a:seg[i-1],b:seg[i],base:tip(seg[i]),speed:segSpeed});
   }
  }
  const step=Math.max(1,Math.ceil(seg.length/40));
  for(let i=step;i<seg.length-1;i+=step){
   const mark=L.circleMarker(segCoords[i],{radius:3,color:'#ffffff',weight:1,fillColor:speedColor(seg[i].speed),fillOpacity:.9}).bindTooltip(tip(seg[i]),{direction:'top'}).addTo(map);
   markers.push({mark,point:seg[i]});
  }
  if(segCoords.length>1){
   L.circleMarker(segCoords[0],{radius:5.5,color:'#7c8188',weight:2,fillColor:'#ffffff',fillOpacity:1}).bindTooltip('起点 · '+tip(seg[0]),{direction:'top'}).addTo(map);
  }
 }
 const last=coords.at(-1),lastPt=data.at(-1);
 L.circleMarker(last,{radius:13,stroke:false,fillColor:'#e82127',fillOpacity:.2}).addTo(map);
 L.circleMarker(last,{radius:6,color:'#ffffff',weight:2,fillColor:'#e82127',fillOpacity:1}).bindTooltip((coords.length>1?'终点':'当前采样位置')+' · '+tip(lastPt),{direction:'top'}).addTo(map);
 if(Array.isArray(mediaEvents)&&mediaEvents.length){
  const nearestPt=ts=>{
   if(!data.length)return null;
   const t=ts?new Date(ts).getTime():NaN;
   if(!Number.isFinite(t))return data[0];
   let best=data[0],bestDiff=Infinity;
   for(const p of data){const dt=Math.abs(new Date(p.date).getTime()-t);if(dt<bestDiff){bestDiff=dt;best=p;}}
   return best;
  };
  for(const m of mediaEvents){
   const pt=(m.latitude!=null&&m.longitude!=null)?m:nearestPt(m.date);
   if(!pt||pt.latitude==null||pt.longitude==null)continue;
   const g=wgs84ToGcj02(pt.latitude,pt.longitude);
   coords.push(g);
   const pin=L.divIcon({className:'media-map-pin-wrap',html:'<div class="media-map-pin" title="听歌点位">♪</div>',iconSize:[24,24],iconAnchor:[12,12]});
   const sub=[m.source?mediaSourceLabel(m.source):'',m.status?mediaStatusLabel(m.status):'',when(m.date,true)].filter(Boolean).join(' · ');
   L.marker(g,{icon:pin,zIndexOffset:450}).bindTooltip(`♪ ${esc(m.title||'未知曲目')}${m.artist?` · ${esc(m.artist)}`:''}${sub?`<br>${esc(sub)}`:''}`,{direction:'top'}).addTo(map);
  }
 }
 const bounds=L.latLngBounds(coords),single=coords.length===1||(Math.abs(bounds.getNorth()-bounds.getSouth())<.00015&&Math.abs(bounds.getEast()-bounds.getWest())<.00015);
 const entry={map,layers,coords,bounds,single,points:data,coordinatesByPoint,segments,markers};
 routeMaps.set(id,entry);
 fitRouteMap(entry);
 requestAnimationFrame(()=>fitRouteMap(entry));
 setTimeout(()=>fitRouteMap(entry),120);
}
function routeFullscreenInfo(id){
 const rm=routeMaps.get(id),pts=rm?.points||[];
 const curPt=(id==='detail-route'&&replayState.points.length)?replayState.points[replayState.idx]:pts.at(-1);
 const gcj=curPt&&curPt.latitude!=null?wgs84ToGcj02(curPt.latitude,curPt.longitude):null;
 if(id==='detail-route'&&replayState.drive){
  const d=replayState.drive,avgSpd=d.duration_min>0&&d.distance!=null?d.distance/(d.duration_min/60):null,rng=d.start_rated_range_km!=null&&d.end_rated_range_km!=null?d.start_rated_range_km-d.end_rated_range_km:null;
  return `<div class="fs-head"><strong>行程 #${esc(d.id)} · 详细行程信息</strong><span>${esc(when(d.start_date,true))} → ${esc(when(d.end_date,true))}</span></div>
  <div class="fs-places"><span>出发：${esc(d.start_location||'未记录地址')}</span><span>到达：${esc(d.end_location||'未记录地址')}</span></div>
  <div class="fs-grid">${[['距离',fmt(d.distance),'km'],['时长',duration(d.duration_min),''],['最高车速',fmt(d.speed_max),'km/h'],['平均车速',fmt(avgSpd),'km/h'],['峰值输出/回收',drivePowerPeaks(d),'kW'],['续航变化',d.start_rated_range_km!=null?`${fmt(d.start_rated_range_km)} → ${fmt(d.end_rated_range_km)} (${fmt(rng)})`:'—','km'],['海拔升降',`${fmt(d.ascent,0)} / ${fmt(d.descent,0)}`,'m'],['车外/内均温',`${fmt(d.outside_temp_avg)} / ${fmt(d.inside_temp_avg)}`,'°C']].map(([n,v,u])=>`<div><span>${n}</span><strong>${esc(v)}${u?` <small>${u}</small>`:''}</strong></div>`).join('')}<div><span>表显达成率</span>${ratedRangeBadge(d)}</div></div>
  ${curPt?replayFullscreenLive(curPt):''}`;
 }
 return `<div class="fs-head"><strong>全屏轨迹详情</strong><span>共 ${fmt(pts.length,0)} 个位置采样</span></div>${curPt?`<div class="fs-live"><span>最近采样：${esc(when(curPt.date,true))}</span><span>车速：<strong>${fmt(curPt.speed)} km/h</strong></span><span>电量：<strong>${fmt(curPt.battery_level,0)}%</strong></span><span>温度：<strong>${fmt(curPt.outside_temp)}°C</strong></span>${gcj?`<span>WGS-84: ${Number(curPt.latitude).toFixed(5)}, ${Number(curPt.longitude).toFixed(5)} · GCJ-02: ${gcj[0].toFixed(5)}, ${gcj[1].toFixed(5)}</span>`:''}</div>`:''}`;
}
function updateFullscreenOverlay(id){
 const box=document.querySelector(`#${id}-fs-info`);
 if(!box)return;
 const wrap=box.closest('.amap-wrap');
 if(wrap&&wrap.classList.contains('is-fullscreen')){box.hidden=false;box.innerHTML=routeFullscreenInfo(id);}
 else box.hidden=true;
}
function replayFullscreenLive(p){
 const [at,power,battery,elevation,coords]=replayFullscreenValues(p);
 return `<div class="fs-live"><span>当前时刻：<b data-replay-live-value>${esc(at)}</b></span><span>车速：<strong><b data-replay-live-speed>${fmt(replayVehicleSpeed())}</b> km/h</strong></span><span>功率：<strong><b data-replay-live-value>${power}</b> kW</strong></span><span>电量：<strong><b data-replay-live-value>${battery}</b>%</strong></span><span>海拔：<strong><b data-replay-live-value>${elevation}</b> m</strong></span><span data-replay-live-value ${coords?'':'hidden'}>${esc(coords)}</span></div>`;
}
function replayFullscreenValues(p){
 const gcj=p.latitude!=null&&p.longitude!=null?wgs84ToGcj02(p.latitude,p.longitude):null;
 return [when(p.date,true),fmt(p.power,0),fmt(p.battery_level,0),fmt(p.elevation,0),
  gcj?`WGS-84: ${Number(p.latitude).toFixed(5)}, ${Number(p.longitude).toFixed(5)} · GCJ-02: ${gcj[0].toFixed(5)}, ${gcj[1].toFixed(5)}`:''];
}
function syncReplayFullscreen(box,p){
 if(!box||box.hidden)return;
 const values=replayFullscreenValues(p);
 box.querySelectorAll('[data-replay-live-value]').forEach((node,i)=>{
  if(node.textContent!==values[i])node.textContent=values[i];
  if(i===4)node.hidden=!values[i];
 });
}
function toggleMapFullscreen(id){
 const el=document.querySelector('#'+id),wrap=el?.closest('.amap-wrap');
 if(!wrap)return;
 const active=wrap.classList.toggle('is-fullscreen');
 const btn=wrap.querySelector('[data-map-fs]');
 if(btn)btn.textContent=active?'退出全屏':'全屏查看';
 if(active&&!wrap.closest('dialog')&&wrap.requestFullscreen){wrap.requestFullscreen().catch(()=>{});}
 else if(!active&&document.fullscreenElement===wrap&&document.exitFullscreen){document.exitFullscreen().catch(()=>{});}
 updateFullscreenOverlay(id);
 const entry=routeMaps.get(id);
 if(entry){requestAnimationFrame(()=>fitRouteMap(entry));setTimeout(()=>fitRouteMap(entry),120);}
}
function calcBearing(a,b){
 if(!a||!b||a.latitude==null||b.latitude==null)return 0;
 const r=Math.PI/180,la1=Number(a.latitude)*r,la2=Number(b.latitude)*r,dl=(Number(b.longitude)-Number(a.longitude))*r;
 const y=Math.sin(dl)*Math.cos(la2),x=Math.cos(la1)*Math.sin(la2)-Math.sin(la1)*Math.cos(la2)*Math.cos(dl);
 return (Math.atan2(y,x)*180/Math.PI+360)%360;
}
function renderBatteryHealthPanel(data,s){
 const pts=data?.points||[],t=s?.telemetry||{},latestPt=pts.at(-1)||{};
 const diffVal=latestPt.brick_diff_mv??t.brick_diff_mv,bmin=latestPt.brick_v_min??t.brick_v_min,bmax=latestPt.brick_v_max??t.brick_v_max;
 const tmin=latestPt.module_temp_min??t.module_temp_min,tmax=latestPt.module_temp_max??t.module_temp_max;
 const pv=latestPt.pack_voltage??t.pack_voltage,er=latestPt.energy_remaining??t.energy_remaining;
 const diffPts=pts.filter(p=>p.brick_diff_mv!=null);
 let svgHtml='';
 if(diffPts.length>1){
  const w=720,h=150,pad={l:42,r:18,t:14,b:24},vals=diffPts.map(p=>Number(p.brick_diff_mv));
  let lo=0,hi=Math.max(20,...vals)*1.15;
  const x=i=>pad.l+i/(diffPts.length-1)*(w-pad.l-pad.r),y=v=>pad.t+(hi-v)/(hi-lo)*(h-pad.t-pad.b);
  const path=vals.map((v,i)=>`${i?'L':'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  svgHtml=`<svg class="line-chart health-svg" viewBox="0 0 ${w} ${h}"><line class="grid-line" x1="${pad.l}" y1="${pad.t}" x2="${w-pad.r}" y2="${pad.t}"/><line class="grid-line" x1="${pad.l}" y1="${h-pad.b}" x2="${w-pad.r}" y2="${h-pad.b}"/><text x="${pad.l-6}" y="${pad.t+5}" text-anchor="end">${fmt(hi,0)}</text><text x="${pad.l-6}" y="${h-pad.b}" text-anchor="end">0</text><path d="${path}" fill="none" stroke="#34d399" stroke-width="2.2" stroke-linejoin="round"/><text x="${pad.l}" y="${h-6}" text-anchor="start">${esc(when(diffPts[0].date))}</text><text x="${w-pad.r}" y="${h-6}" text-anchor="end">${esc(when(diffPts.at(-1).date))}</text></svg>`;
 }
 return `<section class="panel battery-health-panel"><div class="panel-head"><div><h2>高压电池与电芯体检</h2><p>基于 Fleet Telemetry 高频推送的电芯电压一致性与模组热状态</p></div></div><div class="health-grid"><div><span>电芯压差</span><strong>${fmt(diffVal,1)} <small>mV</small></strong></div><div><span>单体电压区间</span><strong>${bmin!=null?`${Number(bmin).toFixed(3)} ~ ${Number(bmax).toFixed(3)}`:'—'} <small>V</small></strong></div><div><span>模组温度</span><strong>${tmin!=null?`${fmt(tmin,1)} ~ ${fmt(tmax,1)}`:'—'} <small>°C</small></strong></div><div><span>包电压 / 剩余储能</span><strong>${pv!=null?`${fmt(pv,0)} V`:'—'} · ${er!=null?`${fmt(er,1)} kWh`:'—'}</strong></div></div>${svgHtml?`<div class="health-chart-wrap">${svgHtml}<p class="small muted">最近 ${fmt(diffPts.length,0)} 次 Telemetry 电芯压差趋势（mV，越平稳越健康）</p></div>`:''}</section>`;
}
async function loadBatteryHealth(epoch){
 const slot=$('#battery-health-slot');if(!slot)return;
 try{
  const data=await api('/api/battery-health?'+query());
  if(epoch!==state.epoch||!$('#battery-health-slot'))return;
  state.batteryHealth=data;
  $('#battery-health-slot').innerHTML=renderBatteryHealthPanel(data,state.summary);
 }catch{}
}
function renderOtaSection(s){
 const ota=s?.telemetry?.ota||{};
 const notes=Array.isArray(ota.release_notes)?ota.release_notes:[];
 const safeImg=u=>/^https:\/\/[^"'\s]+\.tesla\.cn\//i.test(String(u||''))?String(u):'';
 const progressHtml=(ota.pending_version||ota.staged_version)?`<div class="ota-progress"><span>发现更新：<strong>${esc(ota.pending_version||ota.staged_version)}</strong></span><span>下载 ${fmt(ota.download_perc||0,0)}% · 安装 ${fmt(ota.install_perc||0,0)}%</span></div>`:'';
 return `<section class="panel ota-panel"><div class="panel-head"><div><h2>OTA 系统版本与官方更新日志</h2><p>当前已部署版本：${esc(ota.deployed_version||s?.telemetry?.version||'未知')}</p></div></div>${progressHtml}${notes.length?`<div class="ota-notes-grid">${notes.map(n=>{const img=safeImg(n.image_url);return `<article class="ota-note-card">${img?`<img src="${esc(img)}" alt="${esc(n.title||'OTA 更新配图')}" loading="lazy">`:''}<div class="ota-note-body"><h3>${esc(n.title||'系统改进')}</h3>${n.subtitle?`<p class="ota-sub">${esc(n.subtitle)}</p>`:''}${n.description?`<p class="ota-desc">${esc(n.description)}</p>`:''}</div></article>`;}).join('')}</div>`:'<div class="ota-empty muted small">暂无官方发行说明详情，将在车辆下一次推送更新说明后展示。</div>'}</section>`;
}
function renderVehicleProfileCard(s){
 const t=s?.telemetry||{},car=currentCar(),colorMap={positions:'#e82127',drives:'#363b43',charging:'#7c8188',states:'#adb0b5',updates:'#d3d5d8'},total=Object.values(s?.counts||{}).reduce((a,b)=>a+b,0);
 return `<div class="data-top-grid"><section class="panel profile-panel"><div class="panel-head"><div><h2>车辆出厂硬件与协议档案</h2><p>来自 Tesla Fleet API 配置与硬件指纹</p></div></div><div class="profile-grid"><div><span>车型与配置</span><strong>${esc(modelName(car))}${car.trim_badging?' · '+esc(car.trim_badging):''}</strong></div><div><span>辅助驾驶硬件</span><strong>${esc(t.driver_assist||'—')}</strong></div><div><span>后驱动单元</span><strong>${esc(t.rear_drive_unit||'—')}</strong></div><div><span>外观与轮毂</span><strong>${esc(t.exterior_color||'DiamondBlack')} · ${esc(t.wheel_type||'Nova19Dark')}</strong></div><div><span>座椅配置 / 钥匙数</span><strong>${t.has_seat_cooling?'前排通风+加热':'标准座椅'}${t.total_keys!=null?` · ${fmt(t.total_keys,0)} 把钥匙`:''}</strong></div><div><span>Telemetry 协议</span><strong>${esc(t.fleet_telemetry_version||'v1.3.0')} · OS ${esc(t.version||'—')}</strong></div></div></section><section class="panel"><div class="panel-head"><div><h2>数据记录分布</h2><p>所选范围内的数据库记录统计</p></div></div><div class="record-composition"><div class="composition-total"><strong>${fmt(total,0)}</strong><span>条记录</span></div><div class="composition-bar">${Object.entries(colorMap).map(([k,color])=>s?.counts?.[k]?`<span style="background:${color};flex:${s.counts[k]}"></span>`:'').join('')}</div><div class="composition-list">${Object.entries(colorMap).map(([k,color])=>`<a class="composition-item" href="#${k}"><span><i style="background:${color}"></i>${sections[k].name}</span><strong>${fmt(s?.counts?.[k],0)}</strong></a>`).join('')}</div></div></section></div>`;
}
function renderHeatmapMilestones(hm){
 const m=hm?.milestones||{};
 return `<div class="heatmap-milestones">${[['行程总计',m.drives_count,'段'],['累计里程',m.total_km,'km'],['单程最远',m.max_trip_km,'km'],['历史极速',m.max_speed,'km/h'],['最高海拔',m.max_elevation,'m'],['累计爬升',m.total_ascent,'m']].map(([n,v,u])=>`<div><span>${n}</span><strong>${fmt(v,n==='行程总计'||n==='最高海拔'||n==='累计爬升'?0:1)}<small> ${u}</small></strong></div>`).join('')}</div>`;
}
async function mountHeatmapInto(epoch){
 const box=$('#route-plot');if(!box)return;
 try{
  const hm=await api('/api/heatmap?'+query());
  if(epoch!==state.epoch||state.routeView!=='heatmap'||!$('#route-plot'))return;
  state.heatmap=hm;
  const pts=(hm.points||[]).filter(p=>p[0]!=null&&p[1]!=null);
  if($('#heatmap-milestones'))$('#heatmap-milestones').innerHTML=renderHeatmapMilestones(hm);
  if(!pts.length||typeof L==='undefined')return;
  destroyRouteMap('route-plot');
  const el=document.querySelector('#route-plot');if(!el)return;
  const map=L.map(el,{zoomControl:true,attributionControl:true,preferCanvas:true});
  const layers=amapLayers(state.mapMode);for(const l of layers)l.addTo(map);
  const coords=pts.map(p=>wgs84ToGcj02(p[0],p[1]));
  const segs=[];let cur=[];
  for(let i=0;i<pts.length;i++){
   if(cur.length&&geoDistM({latitude:pts[i-1][0],longitude:pts[i-1][1]},{latitude:pts[i][0],longitude:pts[i][1]})>2500){segs.push(cur);cur=[];}
   cur.push(coords[i]);
  }
  if(cur.length)segs.push(cur);
  for(const s of segs){
   if(s.length>1){
    L.polyline(s,{color:'#f97316',weight:10,opacity:.14,lineCap:'round',lineJoin:'round'}).addTo(map);
    L.polyline(s,{color:'#e82127',weight:4.5,opacity:.45,lineCap:'round',lineJoin:'round'}).addTo(map);
    L.polyline(s,{color:'#fde047',weight:1.8,opacity:.75,lineCap:'round',lineJoin:'round'}).addTo(map);
   }
  }
  const nc=state.summary?.telemetry?.nearby_chargers?.superchargers||[];
  for(const sc of nc){
   const loc=sc.location;if(!loc||loc.lat==null)continue;
   const g=wgs84ToGcj02(loc.lat,loc.long);
   L.circleMarker(g,{radius:6,color:'#fff',weight:1.5,fillColor:'#22c55e',fillOpacity:.9}).bindTooltip(`⚡ ${esc(sc.name||'超充站')} · 空闲 ${sc.available_stalls??'—'}/${sc.total_stalls??'—'}`).addTo(map);
  }
  const bounds=L.latLngBounds(coords);
  const entry={map,layers,coords,bounds,single:coords.length===1,points:[]};
  routeMaps.set('route-plot',entry);
  fitRouteMap(entry);requestAnimationFrame(()=>fitRouteMap(entry));
 }catch{}
}
function route(points,id='route-plot',mediaCount=0){
 const data=points.filter(p=>p.latitude!=null&&p.longitude!=null);if(!data.length)return empty('尚无位置采样','获得位置数据后，将在这里显示轨迹。','positions');
 const lats=data.map(p=>Number(p.latitude)),lons=data.map(p=>Number(p.longitude)),same=(Math.max(...lons)-Math.min(...lons))<.0001&&(Math.max(...lats)-Math.min(...lats))<.0001;
 const last=data.at(-1),gcj=wgs84ToGcj02(last.latitude,last.longitude);
 const modes=[['dark','高德暗色'],['light','高德标准'],['sat','高德卫星']];
 return `<div class="route-wrap amap-wrap"><div class="amap-toolbar"><div class="amap-modes" data-map-id="${id}">${modes.map(([m,label])=>`<button type="button" data-map-mode="${m}" class="${state.mapMode===m?'active':''}">${label}</button>`).join('')}</div><div class="amap-actions"><button type="button" class="amap-fit" data-map-fit="${id}">适应轨迹</button><button type="button" class="amap-fs" data-map-fs="${id}">全屏查看</button></div></div><div id="${id}" class="amap-box" role="region" aria-label="高德地图轨迹"></div><div id="${id}-fs-info" class="amap-fs-info" hidden></div><div class="route-note"><span>${same?'当前采样集中在同一位置':`按时间顺序连接 ${fmt(data.length,0)} 个位置采样`} · 高德地图</span>${same?'':'<span class="speed-legend" aria-label="车速颜色图例"><span>0</span><i class="speed-bar"></i><span>120+ km/h</span></span>'}${mediaCount>0?`<span class="media-legend-chip">♪ 听歌点位 (${fmt(mediaCount,0)})</span>`:''}<a target="_blank" rel="noreferrer" href="https://uri.amap.com/marker?position=${gcj[1].toFixed(6)},${gcj[0].toFixed(6)}&name=${encodeURIComponent(same?'当前采样位置':'行程终点')}">打开高德地图查看坐标 ↗</a></div></div>`;
}
function driveScoreEligible(d){return !!d.end_date&&Number(d.distance)>=5;}
function ratedRangeAchievement(d){
 if(d.charging_overlap||d.distance==null||d.start_rated_range_km==null||d.end_rated_range_km==null)return null;
 const distance=Number(d.distance),used=Number(d.start_rated_range_km)-Number(d.end_rated_range_km);
 const value=100*distance/used;
 return distance>=0&&used>0&&Number.isFinite(value)?value:null;
}
function rangeAchievementBadge(value){
 return Number.isFinite(value)?`<strong class="range-achievement ${value>=100?'is-high':'is-low'}">${fmt(value,Number.isInteger(value)?0:1)}%</strong>`:'<span class="muted">—</span>';
}
function ratedRangeBadge(d){return rangeAchievementBadge(ratedRangeAchievement(d));}
function drivePowerPeaks(d){
 const output=d.power_max>0?fmt(d.power_max,0):'—';
 const regen=d.power_min<0?fmt(Math.abs(d.power_min),0):'—';
 return output==='—'&&regen==='—'?'—':`${output} / ${regen}`;
}
function cell(kind,key,r){
 const v=r[key];if(key==='id')return `<span class="row-index">#${esc(v)}</span>`;
 if(key==='drive_score')return `<span data-drive-score="${esc(r.id)}" class="${Number.isInteger(v)&&driveScoreEligible(r)?'cell-primary':'muted small'}">${!driveScoreEligible(r)?'不评分':Number.isInteger(v)?`${v} / 100`:r.drive_score_unavailable?Journal.tr('有效数据不足，暂无法评分','Not enough data'):'待评分'}</span>`;
 if(key==='rated_range_achievement')return ratedRangeBadge(r);
 if(key==='custom_name')return v?`<span class="cell-primary">${esc(v)}</span>${(r.name_source==='auto'||r.name_source==='ai_auto')?' <span class="auto-name-tag">自动</span>':''}`:'<span class="muted small">未命名</span>';
 if(key==='date'||key==='start_date')return `<span class="cell-primary table-date">${esc(when(v))}</span>`;
 if(key==='end_date'){
  if(kind==='drives'&&v&&r.end_reason==='observation_gap')return `<span class="table-tag gray" title="${esc(when(v,true))}">采样中断</span>`;
  return v?`<span class="table-date">${esc(when(v))}</span>`:`<span class="table-tag">${kind==='drives'?'行驶中':kind==='charging'?'充电中':'持续中'}</span>`;
 }
 if(key==='state')return stateBadge(v);
 if(key==='state_duration'){const end=r.end_date?new Date(r.end_date):new Date();return esc(duration((end-new Date(r.start_date))/60000));}
 if(key==='battery_change')return `<span class="cell-primary">${fmt(r.start_battery_level,0)}% → ${fmt(r.end_battery_level,0)}%</span>`;
 if(key.includes('location'))return `<div class="table-location" title="${esc(v||'未记录地址')}">${esc(v||'未记录地址')}</div>`;
 if(key==='latitude')return r.latitude!=null?`<span class="table-date">${Number(r.latitude).toFixed(5)}, ${Number(r.longitude).toFixed(5)}</span>`:'—';
 if(key==='duration_min')return esc(duration(v));
 if(key==='version'||key==='name')return `<span class="cell-primary">${esc(v||'—')}</span>`;
 const units={distance:'km',battery_level:'%',odometer:'km',speed:'km/h',speed_max:'km/h',power:'kW',charge_energy_added:'kWh',charger_power:'kW',charger_voltage:'V',charger_actual_current:'A',outside_temp:'°C',cost:'元',radius:'m',cost_per_unit:'元/kWh',session_fee:'元'};
 if(v==null)return '—';return `${fmt(v)}${units[key]?` <span class="muted small">${units[key]}</span>`:''}`;
}
function recordTable(kind,records){const s=sections[kind];return `<section class="panel"><div class="record-header"><div><h2>${s.name}</h2><p>共 ${fmt(records.total,0)} 条 · 点击任意一行查看全部字段</p></div><div class="table-actions"><label class="sr-only" for="record-search">搜索记录</label><input class="search-input" id="record-search" type="search" placeholder="搜索地点、时间或字段值…" value="${esc(state.q)}"><a class="button small-button" href="/api/export?${esc(query({kind,q:state.q}))}">${icon('download')} 导出 CSV</a></div></div><div class="table-wrap">${records.rows.length?`<table><thead><tr>${s.columns.map(([_,label])=>`<th scope="col">${label}</th>`).join('')}<th scope="col"><span class="sr-only">详情</span></th></tr></thead><tbody>${records.rows.map(r=>`<tr data-kind="${kind}" data-id="${r.id}" data-record="true" tabindex="0" role="button" aria-label="查看记录 ${r.id}">${s.columns.map(([key,label])=>`<td data-label="${esc(label)}">${cell(kind,key,r)}</td>`).join('')}<td class="muted">↗</td></tr>`).join('')}</tbody></table>`:empty(state.q?'未找到匹配的记录':s.empty,state.q?'可以尝试其他关键词，或清空搜索。':s.hint,kind)}</div><div class="table-footer"><span>${records.total?`显示 ${(records.page-1)*records.size+1}–${Math.min(records.page*records.size,records.total)} 条，共 ${fmt(records.total,0)} 条`:'暂无记录'}</span><div class="pagination"><button id="previous-page" aria-label="上一页" ${state.page<=1?'disabled':''}>‹</button><span>第 ${state.page} / ${Math.max(1,Math.ceil(records.total/records.size))} 页</span><button id="next-page" aria-label="下一页" ${state.page*state.size>=records.total?'disabled':''}>›</button><select id="page-size" aria-label="每页记录条数">${[25,50,100].map(n=>`<option value="${n}" ${state.size===n?'selected':''}>${n} 条/页</option>`).join('')}</select></div></div></section>`;}
function positionsRoutePoints(){
 const drives=state.summary?.recent_drives||[];
 const pts=state.series.points||[];
 if(state.routeDrive==='all'||!drives.length)return pts;
 const targetId=state.routeDrive==='latest'?drives[0]?.id:Number(state.routeDrive);
 const filtered=pts.filter(p=>p.drive_id===targetId);
 return filtered.length?filtered:pts;
}
function positionsMediaPoints(){
 const drives=state.summary?.recent_drives||[],pts=state.series?.points||[],media=state.series?.media_events||[];
 if(!media.length)return [];
 if(state.routeDrive==='all'||!drives.length)return media;
 const targetId=state.routeDrive==='latest'?drives[0]?.id:Number(state.routeDrive);
 return pts.some(p=>p.drive_id===targetId)?media.filter(m=>m.drive_id===targetId):media;
}
function renderRecords(){
 const kind=state.view,s=state.summary;
 let before=renderSubTabs(kind);
 if(kind==='positions'){
  const drives=s.recent_drives||[],routePts=positionsRoutePoints(),mediaPts=positionsMediaPoints(),isHeat=state.routeView==='heatmap';
  const driveOpts=(!isHeat&&drives.length)?`<select id="route-drive-select" class="route-drive-select" aria-label="选择轨迹范围"><option value="latest" ${state.routeDrive==='latest'?'selected':''}>最近行程 (#${drives[0].id}${drives[0].custom_name?' · '+esc(drives[0].custom_name):''})</option>${drives.map(d=>`<option value="${d.id}" ${String(state.routeDrive)===String(d.id)?'selected':''}>${d.custom_name?esc(d.custom_name)+' · ':''}行程 #${d.id} · ${fmt(d.distance)} km</option>`).join('')}<option value="all" ${state.routeDrive==='all'?'selected':''}>全部行程（分段显示）</option></select>`:'';
  const viewSwitch=`<div class="route-controls"><div class="chart-tabs" role="group" aria-label="切换轨迹视图"><button type="button" data-route-view="track" class="${!isHeat?'active':''}">速度轨迹</button><button type="button" data-route-view="heatmap" class="${isHeat?'active':''}">足迹热力图</button></div>${driveOpts}</div>`;
  before+=`<div class="summary-pills"><div class="summary-pill">历史采样<strong>${fmt(s.counts.positions,0)} 条</strong></div><div class="summary-pill">最早采样<strong>${esc(when(s.history.first))}</strong></div><div class="summary-pill">最近采样<strong>${esc(when(s.history.latest))}</strong></div></div><div class="chart-grid"><section class="panel chart-panel"><div class="panel-head"><div><h2>历史采样趋势</h2><p>移动指针可查看采样值</p></div>${chartTabs()}</div><div id="trend-content">${chart(state.series.points,state.metric)}</div></section><section class="panel route-panel"><div class="panel-head"><div><h2>位置与轨迹</h2><p>${isHeat?'驾驶足迹热力叠加与极值里程碑':(state.routeDrive==='all'?'全部位置分段连接 · 不跨行程连线':'单次行驶轨迹 · 不跨行程连成环')}</p></div>${viewSwitch}</div>${isHeat?'<div id="heatmap-milestones"></div>':''}<div id="positions-route-slot">${route(routePts,'route-plot',mediaPts.length)}</div></section></div><div class="positions-tpms-wrap">${renderTpmsChartPanel()}</div>`;
 }
 if(kind==='drives')before+=`<div class="summary-pills"><div class="summary-pill">行程数<strong>${fmt(s.counts.drives,0)} 段</strong></div><div class="summary-pill">累计距离<strong>${fmt(s.drive.distance)} km</strong></div><div class="summary-pill">累计时长<strong>${esc(duration(s.drive.duration_min))}</strong></div><div class="summary-pill">${Journal.tr('综合表显达成率','Combined achievement')} ${rangeAchievementBadge(s.drive.combined_rated_range_achievement)}</div><div class="summary-pill">平均表显达成率 ${rangeAchievementBadge(s.drive.avg_rated_range_achievement)}</div></div>`;
 if(kind==='charging')before+=`<div class="summary-pills"><div class="summary-pill">充电次数<strong>${fmt(s.counts.charging,0)} 次</strong></div><div class="summary-pill">充入电量<strong>${fmt(s.charging.energy)} kWh</strong></div><div class="summary-pill">已录入费用<strong>${fmt(s.charging.cost)} 元</strong></div></div><div id="battery-health-slot">${state.batteryHealth?renderBatteryHealthPanel(state.batteryHealth,s):''}</div>`;
 if(kind==='updates')before+=renderOtaSection(s);
 if(kind==='geofences')before+=`<div class="record-guide">${icon('info')}<span>围栏为所有车辆共用，不受车辆和日期筛选影响。可在 <a class="link-accent" href="http://192.168.2.11:4000/geo-fences" target="_blank" rel="noreferrer">TeslaMate 地理围栏</a> 中管理。</span></div>`;
 $('#view').innerHTML=before+recordTable(kind,state.records);attachChartHover($('#main-chart'),state.series.points,state.metric);attachTpmsChartHover($('#tpms-chart'));
 if(kind==='positions'){
  if(state.routeView==='heatmap')mountHeatmapInto(state.epoch);
  else mountRouteMap('route-plot',positionsRoutePoints(),positionsMediaPoints());
 }else destroyRouteMap('route-plot');
 if(kind==='charging')loadBatteryHealth(state.epoch);
}
const comfortNames={
 hvac:'空调系统',seat_fl:'左前座椅加热',seat_fr:'右前座椅加热',seat_rl:'左后座椅加热',
 seat_rc:'后排中央座椅加热',seat_rr:'右后座椅加热',fan_fl:'左前座椅通风',fan_fr:'右前座椅通风',
 wheel:'方向盘加热',front_defrost:'前挡除雾',rear_defrost:'后挡除雾',battery_heat:'电池加热'
};
const comfortLevelDevices=new Set(['seat_fl','seat_fr','seat_rl','seat_rc','seat_rr','fan_fl','fan_fr','wheel']);
function comfortEventLabel(e){
 const labels={
  already_on:'时段开始时已开启',observed:'首次观测为开启',
  on:e.source==='snapshot'?'采样发现开启':'上报开启',
  off:e.source==='snapshot'?'采样发现关闭':'上报关闭',
  level:e.source==='snapshot'?'采样发现档位变化':'档位调整'
 };
 return `${comfortNames[e.key]||e.key} · ${labels[e.mode]}${e.level&&comfortLevelDevices.has(e.key)?` · 档位 ${fmt(e.level,0)}`:''}`;
}
function comfortValue(range,digits){
 if(!range)return '—';
 const [low,high]=range.map(v=>fmt(v,digits));
 if(low===high&&range[1]>0&&high===fmt(0,digits))return digits===2?'< 0.01':'< 0.1';
 return low===high?low:`${low}–${high}`;
}
function comfortDuration(seconds){
 return seconds>0&&seconds<60?'不足 1 分钟':duration(seconds/60);
}
function renderComfortEvents(report){
 return `<section class="panel comfort-panel"><div class="panel-head"><div><h2>舒适设备事件</h2>
  ${report.event_count>report.events.length?`<p>最近事件 · ${fmt(report.events.length,0)} / ${fmt(report.event_count,0)}</p>`:''}</div></div>
  ${report.events.length?`<ul class="comfort-events">${[...report.events].reverse().map(e=>`<li><time datetime="${esc(e.at)}">${esc(when(e.at,true))}</time><span>${esc(comfortEventLabel(e))}</span></li>`).join('')}</ul>`:'<p class="comfort-note muted">该时段没有观测到设备开启或状态变化。</p>'}</section>`;
}
function renderComfortPanel(report,isDrive=false){
 if(!report)return '';
 const enough=report.equipment.length>0;
 return `<section class="panel comfort-panel"><div class="panel-head"><div><h2>${isDrive?'本程副耗电估算':'副耗电估算'}</h2>
  <p>按已覆盖的设备使用时段估算</p></div></div>
  ${enough?`<div class="comfort-body"><div class="summary-pills">
    <div class="summary-pill">估算用电<strong>${esc(comfortValue(report.energy_kwh,2))} kWh</strong></div>
    <div class="summary-pill">折合额定续航<strong>${esc(comfortValue(report.range_km,1))} km</strong></div>
   </div><ul class="comfort-devices">${report.equipment.map(d=>`<li>
    <div><strong>${esc(comfortNames[d.key]||d.key)}</strong>
      <small>${d.observed_seconds&&d.active_seconds!=null?`覆盖 ${comfortDuration(d.observed_seconds)} · 开启 ${comfortDuration(d.active_seconds)}`:'已观测 · 时长未知'}</small></div>
    <span>${d.energy_kwh?`${esc(comfortValue(d.energy_kwh,2))} kWh`:
     d.key==='front_defrost'?'计入空调':d.key==='battery_heat'?'仅记录状态':'时长不足以估算'}</span>
   </li>`).join('')}</ul>
   <details class="comfort-method"><summary>估算依据</summary>
    <p>按设备开启时长和参考功率区间计算。空调系统按 0.2–4 kW 估算，座椅和方向盘按档位计算。车端未提供设备分项电表。</p>
    <p>${report.efficiency_source==='vehicle'?'按本车电量与额定续航采样换算':'按参考能耗换算'} · ${fmt(report.kwh_per_km*1000,0)} Wh/km。未覆盖时段未计入。${isDrive?'':' 已插枪时，部分用电可能来自充电桩。'}</p>
   </details></div>`:'<p class="comfort-note muted">该时段缺少可用的舒适设备采样。</p>'}
 </section>`;
}
async function loadComfortView(epoch,quiet){
 $('#refresh-button').disabled=true;
 if(!quiet)$('#view').innerHTML=renderSubTabs('comfort')+'<div class="loading-panel">正在读取舒适设备记录…</div>';
 $('#refresh-status').textContent='正在读取记录…';
 try{
  const report=await api('/api/comfort?'+query());
  if(epoch!==state.epoch)return;
  const methodOpen=$('.comfort-method')?.open;
  $('#view').innerHTML=renderSubTabs('comfort')+renderComfortPanel(report)+JournalClimate.render(report.context)+renderComfortEvents(report);
  if(methodOpen&&$('.comfort-method'))$('.comfort-method').open=true;
  $('#refresh-status').textContent='检查于 '+when(new Date());
  notify('');
 }catch(e){
  if(epoch!==state.epoch)return;
  $('#refresh-status').textContent='更新失败';
  notify(e.message,true);
  if(!quiet)$('#view').innerHTML=renderSubTabs('comfort')+empty('暂时无法读取舒适设备记录','请稍后点击右上角刷新重试。','energy');
 }finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
async function loadView(quiet=false){
 if(!state.car){$('#view').innerHTML=empty('尚未发现车辆','请先在 TeslaMate 中授权并接入车辆。','drives');return;}
 const epoch=++state.epoch;
 if(!Journal.has(state.view))Journal.leave();
 $('#refresh-button').disabled=false;
 const section=sections[state.view];$('#page-title').textContent=section.title;$('#page-description').textContent=section.description;$('#breadcrumb-title').textContent=section.name;updateNav();
 if(state.view!=='positions')destroyRouteMap('route-plot');
 if(state.view!=='listening')destroyRouteMap('listening-map');
 if(state.view!=='nav')destroyRouteMap('nav-map');
 if(state.view!=='overview'&&typeof window.disposeModel3Viewer==='function')window.disposeModel3Viewer();
 if(Journal.has(state.view)){await Journal.load(epoch,quiet);return;}
 if(state.view==='data'){await loadDataView(epoch,quiet);return;}
 if(state.view==='nav'){await loadNavView(epoch,quiet);return;}
 if(state.view==='assistant'){await loadAssistantView(epoch,quiet);return;}
 if(state.view==='control'){await loadControlView(epoch,quiet);return;}
 if(state.view==='automation'){await loadAutomationView(epoch,quiet);return;}
 if(state.view==='payback'){await loadPaybackView(epoch,quiet);return;}
 if(state.view==='listening'){await loadListeningView(epoch,quiet);return;}
 if(state.view==='comfort'){await loadComfortView(epoch,quiet);return;}
 if(!quiet)$('#view').innerHTML='<div class="loading-panel"><div class="loading-dot"></div>正在整理你的车辆记录…</div>';
 $('#refresh-status').textContent='正在读取记录…';$('#refresh-button').disabled=true;
 try{
  const needsSeries=state.view==='overview'||state.view==='positions';
  const needsRecords=!['overview','alerts'].includes(state.view);
  const [summaryData,seriesData,records]=await Promise.all([api('/api/summary?'+query()),needsSeries?api('/api/series?'+query()):Promise.resolve({points:[],total:0}),needsRecords?api('/api/records?'+query({kind:state.view,page:state.page,size:state.size,q:state.q})):Promise.resolve(null)]);
  if(epoch!==state.epoch)return;
  state.summary=summaryData;state.series=seriesData;state.records=records;
  if(records && state.page>1 && !records.rows.length){state.page=1;loadView();return;}
  notify('');updateNav();
  if(state.view==='overview')overview();
  else if(state.view==='alerts')renderAlertsView();
  else renderRecords();
  $('#refresh-status').textContent='检查于 '+new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
 }catch(e){if(epoch!==state.epoch)return;notify(e.message,true);$('#refresh-status').textContent='更新失败';if(!quiet)$('#view').innerHTML=empty('暂时无法读取记录','请稍后点击右上角刷新重试。');}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
const driveNameSourceLabels={manual:'手动命名',auto:'起止点自动匹配',auto_no_match:'暂无匹配路线',manual_cleared:'已手动清除',ai_auto:'起止点自动匹配',ai_no_match:'暂无匹配路线'};
function renderDriveRenameBar(row){
 const presets=(state.summary?.trip_names||[]).filter(n=>n&&n!==row.custom_name).slice(0,8);
 const isAuto=row.name_source==='auto'||row.name_source==='ai_auto';
 const noMatch=row.name_source==='auto_no_match'||row.name_source==='ai_no_match';
 const srcText=row.custom_name?(isAuto?'来源：起止点自动匹配':'来源：手动命名'):(row.name_source==='manual_cleared'?'已手动清除名称 · 可重新手动命名或点击起止点匹配':noMatch?'暂未匹配到相似起止点，可手动命名作为参考':'未命名 · 可手动命名，后续相同起止点行程将自动匹配');
 return `<section class="panel drive-rename-bar" data-drive-id="${row.id}"><div class="drive-rename-row"><input id="drive-name-input" class="search-input" type="text" maxlength="80" placeholder="为本次行程命名（如：上下班、接送家人）…" value="${esc(row.custom_name||'')}"><button type="button" class="button primary small-button" id="drive-name-save">保存名称</button><button type="button" class="button small-button" id="drive-name-auto">起止点匹配</button><button type="button" class="button small-button" id="drive-name-clear" ${row.custom_name?'':'hidden'}>清除</button></div>${presets.length?`<div class="drive-rename-presets"><span class="muted small">常用名称：</span>${presets.map(n=>`<button type="button" class="drive-preset-btn" data-drive-preset="${esc(n)}">${esc(n)}</button>`).join('')}</div>`:''}<p id="drive-name-status" class="small muted">${esc(srcText)}</p></section>`;
}
async function saveDriveName(driveId,action,name=''){
 const bar=$(`.drive-rename-bar[data-drive-id="${driveId}"]`),st=$('#drive-name-status'),saveBtn=$('#drive-name-save'),autoBtn=$('#drive-name-auto'),clrBtn=$('#drive-name-clear'),inp=$('#drive-name-input');
 if(!bar)return;
 const activeBtn=action==='auto'?autoBtn:(name?saveBtn:clrBtn);
 if(activeBtn)activeBtn.classList.add('is-task-busy');
 [saveBtn,autoBtn,clrBtn].forEach(b=>{if(b)b.disabled=true;});
 if(st)st.textContent=action==='auto'?'正在比对历史起止地点…':'正在保存行程名称…';
 try{
  const data=await fetchAi('/api/drive-name',{method:'POST',body:JSON.stringify({car:state.car,drive_id:driveId,action,name})});
  if(action==='auto'&&!data.matched){
   const msg=data.reason||'暂未匹配到相似起止点，可手动命名作为参考';
   if(st)st.textContent=msg;
   for(const list of [state.records?.rows,state.summary?.recent_drives]){
    const hit=list?.find(r=>r.id===driveId);if(hit)hit.name_source='auto_no_match';
   }
   toast(msg);return;
  }
  const newName=data.custom_name||null,newSrc=data.name_source||null;
  for(const list of [state.records?.rows,state.summary?.recent_drives]){
   const hit=list?.find(r=>r.id===driveId);
   if(hit){hit.custom_name=newName;hit.name_source=newSrc;}
  }
  if(state.listeningData?.rows){
   for(const r of state.listeningData.rows){if(r.drive_id===driveId)r.drive_label=newName;}
  }
  if(newName&&state.summary){
   const tn=Array.isArray(state.summary.trip_names)?state.summary.trip_names:[];
   state.summary.trip_names=[newName,...tn.filter(x=>x!==newName)].slice(0,20);
  }
  if(inp)inp.value=newName||'';
  if(clrBtn)clrBtn.hidden=!newName;
  if($('#detail-title'))$('#detail-title').textContent=newName?`${newName} · #${driveId}`:`${sections.drives.name} #${driveId}`;
  const extra=data.reconciled_count?`（同步匹配 ${data.reconciled_count} 条历史相似行程）`:'';
  if(st)st.textContent=newName?(newSrc==='auto'||newSrc==='ai_auto'?`匹配成功：${newName}${data.reason?'（'+data.reason+'）':''}`:`已保存手动名称：${newName}${extra}`):'已清除行程名称';
  if(data.reconciled_count&&state.view==='drives')loadView(true);
  else if(state.view==='overview'&&state.summary)overview();
  else if(state.view==='drives'||state.view==='positions')renderRecords();
  else if(state.view==='listening'&&state.listeningData)renderListeningView(state.listeningData);
 }catch(err){
  if(st)st.textContent=err.message;toast(err.message);
 }finally{
  if(activeBtn)activeBtn.classList.remove('is-task-busy');
  [saveBtn,autoBtn,clrBtn].forEach(b=>{if(b)b.disabled=false;});
 }
}
function fieldValue(key,value){
 if(value==null)return '<span class="null">未记录</span>';
 if(typeof value==='boolean')return value?'是':'否';
 if(key==='state')return esc(stateNames[value]||value);
 if(key==='name_source')return esc(driveNameSourceLabels[value]||value);
 if(key.endsWith('_date')||key==='date'||key.endsWith('_at'))return esc(when(value,true));
 if(key==='latitude'||key==='longitude')return Number(value).toFixed(6);
 if(typeof value==='object')return `<pre class="details-raw">${esc(JSON.stringify(value,null,2))}</pre>`;
 if(typeof value==='number'){const dec=(key==='id'||key.endsWith('_id'))?0:(key.startsWith('tpms_pressure')||key.includes('tpms_rcp'))?2:1;return esc(fmt(value,dec));}
 return esc(value);
}
function fields(row){return `<dl class="detail-grid">${Object.entries(row).map(([key,value])=>`<div class="detail-field"><dt>${esc(state.labels[key]||key)}</dt><dd class="${value==null?'null':''}">${fieldValue(key,value)}</dd></div>`).join('')}</dl>`;}
async function openRecord(kind,id){
 if(kind==='raw'){await openRawRecord(id);return;}
 stopDriveReplay();
 let row=(state.records?.rows||[]).find(r=>r.id===id&&kind===state.view)||(kind==='drives'?state.summary?.recent_drives:state.summary?.recent_charging)?.find(r=>r.id===id);
 if(!row&&!['drives','charging'].includes(kind))return;
 const epoch=++state.detailEpoch;
 let preloadedReplay=null;
 if(!row){
  const isDrive=kind==='drives';
  $('#detail-title').textContent=`${sections[kind].name} #${id}`;$('#detail-eyebrow').textContent='RECORD DETAILS';
  $('#detail-body').innerHTML='<div class="loading-panel">正在读取记录…</div>';$('#detail-dialog').showModal();
  const url=isDrive?'/api/drive-replay?':'/api/charge-replay?';
  try{preloadedReplay=await api(url+new URLSearchParams({car:state.car,[isDrive?'drive':'session']:id}));}
  catch(e){if(epoch===state.detailEpoch)$('#detail-body').innerHTML=empty('详情读取失败',e.message);return;}
  if(epoch!==state.detailEpoch)return;
  row=isDrive?preloadedReplay?.drive:preloadedReplay?.session;if(!row)return;
 }
 const avgSpd=kind==='drives'&&row.duration_min>0&&row.distance!=null?row.distance/(row.duration_min/60):null;
 const rangeDelta=kind==='drives'&&row.start_rated_range_km!=null&&row.end_rated_range_km!=null?row.start_rated_range_km-row.end_rated_range_km:null;
 $('#detail-title').textContent=kind==='drives'&&row.custom_name?`${row.custom_name} · #${id}`:`${sections[kind].name} #${id}`;$('#detail-eyebrow').textContent='RECORD DETAILS';$('#detail-body').innerHTML=`${kind==='drives'?`<div class="detail-overview detail-overview-six">${[['行驶距离',row.distance,'km'],['行驶时长',row.duration_min,'分钟'],['最高车速',row.speed_max,'km/h'],['平均车速',avgSpd,'km/h'],['峰值输出 / 回收',drivePowerPeaks(row),'kW'],['续航消耗',rangeDelta,'km']].map(([n,v,u])=>`<div class="detail-metric"><div class="metric-name">${n}</div><div class="metric-value">${typeof v==='string'?esc(v):fmt(v)}<small>${u}</small></div></div>`).join('')}<div class="detail-metric"><div class="metric-name">表显达成率</div><div class="metric-value">${ratedRangeBadge(row)}</div></div></div><div class="drive-places"><span><strong>出发：</strong>${esc(row.start_location||'未记录地址')}</span><span><strong>到达：</strong>${esc(row.end_location||'未记录地址')}</span></div>${renderDriveRenameBar(row)}<div id="detail-extra"><div class="loading-panel">正在读取详细行程与事件…</div></div>`:kind==='charging'?`<div class="detail-overview">${[['充入电量',row.charge_energy_added,'kWh'],['充电时长',row.duration_min,'分钟'],['充电费用',row.cost,'元']].map(([n,v,u])=>`<div class="detail-metric"><div class="metric-name">${n}</div><div class="metric-value">${fmt(v)}<small>${u}</small></div></div>`).join('')}</div><div id="detail-extra"></div>`:kind==='positions'?`<div id="detail-extra">${route([row],'detail-route')}</div>`:''}<h3 class="detail-section-title">全部已保存字段 <span class="muted">· ${Object.keys(row).length} 项</span></h3>${fields(row)}`;
 if(!preloadedReplay)$('#detail-dialog').showModal();
 if(kind==='drives')mountDriveAnalysis(state.car,row);
 if(kind==='positions')mountRouteMap('detail-route',[row]);else destroyRouteMap('detail-route');
 try{
  if(kind==='drives'){
   const replay=preloadedReplay||await api('/api/drive-replay?'+new URLSearchParams({car:state.car,drive:id}));if(epoch!==state.detailEpoch)return;
   const pts=replay.points||[],media=replay.media_events||[];
   const events=buildDriveEvents(replay);
   $('#detail-extra').innerHTML=`${JournalEnergy.detail(replay.energy,replay.drive)}${renderComfortPanel(replay.comfort,true)}<h3 class="detail-section-title">行程轨迹与车速</h3>${route(pts,'detail-route',media.length)}${renderReplayPanel(pts,events)}${!pts.length&&replay.comfort?renderComfortEvents(replay.comfort):''}<h3 class="detail-section-title">车速变化</h3>${chart(pts,'speed','detail-chart')}<p class="small muted">共 ${fmt(replay.total,0)} 条位置采样 · <a class="link-accent" href="/api/export?${esc(new URLSearchParams({car:state.car,kind:'positions',drive:id}))}">导出全部行程采样 ↗</a></p>`;
   mountRouteMap('detail-route',pts,media);JournalEnergy.attachMap(routeMaps.get('detail-route'),replay);attachChartHover($('#detail-chart'),pts,'speed');mountDriveReplay(pts,events,replay.drive);
  }else if(kind==='charging'){
   $('#detail-extra').innerHTML='<div class="loading-panel">正在读取充电曲线与采样…</div>';
   const data=preloadedReplay||await api('/api/charge-replay?'+new URLSearchParams({car:state.car,session:id}));if(epoch!==state.detailEpoch)return;
   const pts=data.points||[],rows=data.rows||[];
   state.chargeDetail={points:pts,total:data.total||rows.length,metric:'combo'};
   const exportUrl=`/api/export?${esc(new URLSearchParams({car:state.car,kind:'charges',session:id}))}`;
   $('#detail-extra').innerHTML=(pts.length||rows.length)
    ?`${renderChargeChartPanel(pts,state.chargeDetail.total,'combo')}<p class="small muted">共 ${fmt(state.chargeDetail.total,0)} 条充电采样 · <a class="link-accent" href="${exportUrl}">导出本次全部充电采样 ↗</a></p><details class="panel detail-collapse"><summary class="detail-collapse-summary"><span><strong>充电过程采样</strong><small>共 ${fmt(state.chargeDetail.total,0)} 条明细 · 点击展开</small></span><span class="detail-collapse-chevron" aria-hidden="true">▾</span></summary><div class="detail-collapse-body">${rows.length?`<div class="table-wrap detail-samples"><table><thead><tr><th>采样时间</th><th>电量</th><th>功率</th><th>电压</th><th>电流</th><th>累计充入</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(when(r.date))}</td><td>${fmt(r.battery_level)}%</td><td>${fmt(r.charger_power)} kW</td><td>${fmt(r.charger_voltage)} V</td><td>${fmt(r.charger_actual_current)} A</td><td>${fmt(r.charge_energy_added)} kWh</td></tr>`).join('')}</tbody></table></div><p class="small muted detail-collapse-foot">显示最近 ${fmt(rows.length,0)} 条 · <a class="link-accent" href="${exportUrl}">导出本次全部充电采样 ↗</a></p>`:''}</div></details>`
    :empty('尚无充电过程采样','数据保存后会自动出现。','charges');
   if(pts.length)attachChargeComboHover($('#charge-detail-chart'));
  }
 }catch(e){if(epoch===state.detailEpoch&&$('#detail-extra'))$('#detail-extra').innerHTML=empty('详情读取失败',e.message);}
}
async function init(){
 try{const session=await api('/api/session');if(!session.authenticated){showLogin();return;}await start();}catch(e){showLogin();$('#login-error').textContent=e.message;}
}
async function start(){
 Journal.leave();state.records=null;state.summary=null;
 const data=await api('/api/bootstrap');state.cars=data.cars;state.labels=data.labels;state.car=state.cars[0]?.id||null;
 $('#car-select').innerHTML=state.cars.map(c=>`<option value="${c.id}">${esc(carTitle(c))}</option>`).join('')||'<option>尚无车辆</option>';
 $('#login-screen').hidden=true;$('#application').hidden=false;state.view=Object.hasOwn(sections,location.hash.slice(1))?location.hash.slice(1):'overview';setRange();await loadView();
}
$('#login-form').addEventListener('submit',async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;$('#login-error').textContent='';try{await api('/api/login',{method:'POST',body:JSON.stringify({username:$('#username').value,password:$('#password').value})});$('#password').value='';await start();}catch(e){$('#login-error').textContent=e.message;}finally{button.disabled=false;}});
$('#logout-button').addEventListener('click',async()=>{try{await api('/api/logout',{method:'POST',body:'{}'});}finally{showLogin();}});
$('#car-select').addEventListener('change',()=>{state.car=Number($('#car-select').value);state.page=1;state.summary=null;state.records=null;state.batteryHealth=null;state.routeDrive='latest';state.q='';loadView();});
$('#range-select').addEventListener('change',()=>{if($('#range-select').value==='custom'){$('#custom-dates').hidden=false;$('#date-from').value=state.from;$('#date-to').value=state.to;return;}setRange();loadView();});
$('#apply-dates').addEventListener('click',()=>{if($('#date-from').value&&$('#date-to').value&&$('#date-from').value>$('#date-to').value){toast('开始日期不能晚于结束日期');return;}setRange();loadView();});
$('#refresh-button').addEventListener('click',()=>loadView(true));
$('#mobile-logout').addEventListener('click',()=>$('#logout-button').click());
$('.mobile-dock').addEventListener('click',e=>{if(e.target.closest('a'))$('#mobile-more').open=false;});
$('#menu-button').addEventListener('click',()=>$('#sidebar').classList.toggle('open'));
$('#navigation').addEventListener('click',()=>$('#sidebar').classList.remove('open'));
window.addEventListener('hashchange',()=>{stopFaceCamera();const view=location.hash.slice(1);if(!Object.hasOwn(sections,view))return;if($('#detail-dialog').open)$('#detail-dialog').close();state.view=view;state.page=1;state.q='';$('#mobile-more').open=false;window.scrollTo({top:0,behavior:'instant'});loadView();});
$('#close-detail').addEventListener('click',()=>$('#detail-dialog').close());
$('#detail-dialog').addEventListener('close',()=>{
 if($('#detail-dialog').open)return;
 stopFaceCamera();stopDriveReplay();destroyRouteMap('detail-route');state.detailEpoch++;
});
$('#detail-dialog').addEventListener('click',e=>{if(e.target===$('#detail-dialog')){const box=e.target.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)e.target.close();}});
document.addEventListener('click',e=>{
 const modeBtn=e.target.closest('.amap-modes button[data-map-mode]');
 if(modeBtn){const wrap=modeBtn.closest('.amap-modes');if(wrap)setRouteMapMode(wrap.dataset.mapId,modeBtn.dataset.mapMode);return;}
 const fitBtn=e.target.closest('button[data-map-fit]');
 if(fitBtn){fitRouteMap(routeMaps.get(fitBtn.dataset.mapFit));return;}
 const fsBtn=e.target.closest('button[data-map-fs]');
 if(fsBtn){toggleMapFullscreen(fsBtn.dataset.mapFs);return;}
});
$('#view').addEventListener('click',e=>{
 const rv=e.target.closest('button[data-route-view]');if(rv){state.routeView=rv.dataset.routeView;renderRecords();return;}
 const af=e.target.closest('button[data-alert-filter]');if(af){state.alertsFilter=af.dataset.alertFilter;renderAlertsView();return;}
 const ac=e.target.closest('button[data-alert-code]');if(ac){const code=ac.dataset.alertCode;state.alertsQuery=state.alertsQuery===code?'':code;renderAlertsView();return;}
 const tpmsToggle=e.target.closest('button[data-tpms-toggle]'),tpmsReset=e.target.closest('button[data-tpms-reset]');
 if(tpmsToggle||tpmsReset){
  const vis=state.tpmsVisible;
  if(tpmsReset){for(const t of tpmsTires)vis[t.key]=true;}
  else{
   const key=tpmsToggle.dataset.tpmsToggle;
   if(key==='outside_temp')vis.outside_temp=vis.outside_temp===false;
   else{
    if(vis[key]!==false&&tpmsTires.filter(t=>vis[t.key]!==false).length<=1)return;
    vis[key]=vis[key]===false;
   }
  }
  const panel=(tpmsToggle||tpmsReset).closest('.tpms-chart-panel');
  if(panel){panel.outerHTML=renderTpmsChartPanel();attachTpmsChartHover($('#tpms-chart'));}
  return;
 }
 const metric=e.target.closest('button[data-metric]');if(metric){state.metric=metric.dataset.metric;$('#trend-content').innerHTML=chart(state.series.points,state.metric);document.querySelectorAll('button[data-metric]').forEach(b=>b.classList.toggle('active',b.dataset.metric===state.metric));if($('#chart-label'))$('#chart-label').textContent=metricDefs[state.metric].name+' · '+metricDefs[state.metric].unit;attachChartHover($('#main-chart'),state.series.points,state.metric);return;}
 if(e.target.closest('#previous-page')){state.page=Math.max(1,state.page-1);loadView();return;}
 if(e.target.closest('#next-page')){state.page++;loadView();return;}
 const link=e.target.closest('[data-open][data-id]');
 if(link&&['drives','charging'].includes(link.dataset.open)){e.preventDefault();openRecord(link.dataset.open,Number(link.dataset.id));return;}
 const openDrive=e.target.closest('[data-open-drive]');if(openDrive){e.preventDefault();openRecord('drives',Number(openDrive.dataset.openDrive));return;}
 const row=e.target.closest('[data-kind][data-id]');if(row)openRecord(row.dataset.kind,Number(row.dataset.id));
});
$('#view').addEventListener('keydown',e=>{const row=e.target.closest('[data-kind][data-id]');if(row&&(e.key==='Enter'||e.key===' ')){e.preventDefault();openRecord(row.dataset.kind,Number(row.dataset.id));}});
$('#view').addEventListener('input',e=>{
 if(e.target.id==='listening-search'){const caret=e.target.selectionStart;state.listeningQuery=e.target.value;renderListeningView(state.listeningData);const input=$('#listening-search');if(input){input.focus();if(input.type!=='search')input.setSelectionRange(caret,caret);}return;}
 if(e.target.id==='alerts-search'){const caret=e.target.selectionStart;state.alertsQuery=e.target.value;renderAlertsView();const input=$('#alerts-search');if(input){input.focus();if(input.type!=='search')input.setSelectionRange(caret,caret);}return;}
 if(e.target.id==='record-search'){state.q=e.target.value;state.page=1;clearTimeout(searchTimeout);searchTimeout=setTimeout(async()=>{const caret=e.target.selectionStart;await loadView(true);const input=$('#record-search');if(input){input.focus();if(input.type!=='search')input.setSelectionRange(caret,caret);}},600);}
});
$('#view').addEventListener('change',e=>{if(e.target.id==='route-drive-select'){state.routeDrive=e.target.value;const slot=$('#positions-route-slot');if(slot){const pts=positionsRoutePoints(),media=positionsMediaPoints();slot.innerHTML=route(pts,'route-plot',media.length);mountRouteMap('route-plot',pts,media);}return;}if(e.target.id==='source-select'){state.endpoint=e.target.value;state.page=1;loadView();return;}if(e.target.id==='page-size'){state.size=Number(e.target.value);state.page=1;loadView();}});
setInterval(()=>{if(!$('#application').hidden&&document.visibilityState==='visible'&&!$('#detail-dialog').open&&!$('#refresh-button').disabled&&!$('#chat-send')?.disabled&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))loadView(true);},30000);
document.addEventListener('visibilitychange',()=>{
 replayState.lastTick=null;
 if(document.visibilityState==='visible'&&!$('#application').hidden&&!$('#detail-dialog').open)loadView(true);
});

sections.data={name:'全部数据',title:'官方接口数据',description:'完整原始记录、字段来源与采集运行状态。'};
icons.data='M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5';
const collectorNames={running:'采集中',paused_budget:'等待免费额度确认',daily_limit:'已达本地请求上限',tesla_budget_limit:'已达官方额度',rate_limited:'限流等待',authorization_required:'需要重新授权',key_required:'需要添加虚拟钥匙',ok:'可用',missing_scope:'缺少授权权限',not_available:'接口暂无数据',not_supported:'车辆不支持',forbidden:'访问受限',vehicle_asleep:'车辆休眠',sleep_preserved:'保留车辆休眠',network_error:'网络连接异常',api_error:'接口错误',conditional:'有条件可用',error:'运行异常',waiting:'等待验证'};
function collectorLabel(s){return collectorNames[s]||s||'等待验证';}
async function loadDataView(epoch,quiet){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='正在读取记录…';
 if(!quiet)$('#view').innerHTML='<div class="loading-panel">正在读取记录…</div>';
 try{
  const params=query({endpoint:state.endpoint||'',q:state.q,page:state.page,size:state.size});
  const [summaryData,status,fields,raw]=await Promise.all([state.summary?Promise.resolve(state.summary):api('/api/summary?'+query()),api('/api/collector?'+query()),api('/api/fields?'+params),api('/api/raw?'+query({endpoint:state.endpoint||'',q:state.q,size:20}))]);
  if(epoch!==state.epoch)return;
  if(summaryData)state.summary=summaryData;
  const policy=status.policy.settings,health=status.health.find(h=>h.component==='collector'),used=status.usage.requests;
  const registered=new Map(status.endpoints.map(e=>[e.endpoint,e]));
  $('#view').innerHTML=renderSubTabs('data')+renderVehicleProfileCard(state.summary)+`<div class="collection-health panel"><div><span class="eyebrow">FLEET API · CHINA</span><h2>${esc(collectorLabel(health?.state||policy.mode))}</h2><p>独立数据库 · 零元付费上限 · 不主动唤醒车辆</p></div><div class="collection-totals"><span><strong>${fmt(used,0)} / ${fmt(policy.daily_request_limit,0)}</strong>滚动二十四小时请求数</span><span><strong>${fmt(status.archive.responses,0)}</strong>原始响应已保存</span><span><strong>${fmt(fields.total,0)}</strong>已观察字段</span></div><p class="small muted">最近接收：${esc(when(status.archive.last_received,true))} · 服务心跳：${esc(when(health?.heartbeat,true))}</p>${!policy.budget_verified?'<div class="record-guide">免费额度尚未核实，持续采集保持暂停。已有历史和验证数据可正常查看。</div>':''}<p class="small muted">配置与授权决定可用范围；目录中的字段不代表车辆一定支持。车型示例图片与车辆实际配置无关。</p></div>
  <section class="panel all-fields"><div class="record-header"><div><h2>全部已观察字段</h2><p>原始字段值与各自更新时间；空值不会替换成零。</p></div><div class="data-filters"><select id="source-select" aria-label="选择数据来源"><option value="">全部接口</option>${status.catalog.map(e=>`<option value="${esc(e.name)}" ${state.endpoint===e.name?'selected':''}>${esc(e.name)}</option>`).join('')}</select><input id="record-search" class="search-input" type="search" value="${esc(state.q)}" placeholder="搜索字段或值"><a class="button" href="/api/raw-export?${esc(query({endpoint:state.endpoint||'',q:state.q}))}">导出原始数据</a></div></div>
  <div class="field-list">${fields.rows.length?fields.rows.map(f=>`<button class="field-card" data-kind="raw" data-id="${f.raw_id}" type="button"><span class="field-path">${esc(f.path)}</span><span class="field-value">${esc(f.value===null?'未记录':typeof f.value==='object'?JSON.stringify(f.value):String(f.value))}</span><span class="field-meta">${esc(f.endpoint)} · ${esc(when(f.source_time||f.received_at,true))}${!f.valid?' · 无效值':''}</span></button>`).join(''):empty('暂无字段','等待获得接口数据后，字段将自动出现。','data')}</div>
  <div class="table-footer"><span>共 ${fmt(fields.total,0)} 项</span><div class="pagination"><button id="previous-page" aria-label="上一页" ${state.page<=1?'disabled':''}>‹</button><span>第 ${state.page} / ${Math.max(1,Math.ceil(fields.total/state.size))} 页</span><button id="next-page" aria-label="下一页" ${state.page*state.size>=fields.total?'disabled':''}>›</button><select id="page-size" aria-label="每页记录条数">${[25,50,100].map(n=>`<option value="${n}" ${n===state.size?'selected':''}>${n}</option>`).join('')}</select></div></div></section>
  <section class="panel endpoint-panel"><div class="panel-head"><div><h2>接口可用情况</h2><p>权限缺失、不支持或未验证会明确显示。</p></div></div><div class="endpoint-list">${status.catalog.map(e=>{const s=registered.get(e.name);return `<div><code>${esc(e.name)}</code><span class="table-tag gray">${esc(collectorLabel(s?.state))}</span><small>${esc(s?.message||e.scope||'')} · ${esc(when(s?.last_success))}</small></div>`;}).join('')}</div></section>
  <section class="panel raw-panel"><div class="panel-head"><div><h2>最近原始响应</h2><p>显示最近二十条；导出包含当前筛选范围内的全部原始数据。</p></div></div><div class="raw-list">${raw.rows.map(r=>`<button type="button" data-kind="raw" data-id="${r.id}"><span><strong>${esc(r.endpoint)}</strong><small>${esc(when(r.received_at,true))}</small></span><span>HTTP ${r.status} · ${fmt(r.bytes/1024)} KB ↗</span></button>`).join('')||empty('暂无记录','等待获得接口数据后，记录将自动出现。','data')}</div></section>`;
  state.records=fields;notify('');$('#refresh-status').textContent='检查于 '+when(new Date());
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='更新失败';}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
async function openRawRecord(id){
 const epoch=++state.detailEpoch;$('#detail-title').textContent='原始响应 #'+id;$('#detail-eyebrow').textContent='RAW DATA';$('#detail-body').innerHTML='<div class="loading-panel">正在读取记录…</div>';$('#detail-dialog').showModal();
 try{const data=await api('/api/raw-detail?'+query({id}));if(epoch!==state.detailEpoch)return;$('#detail-body').innerHTML=`<div class="raw-heading">${esc(data.endpoint)} · ${esc(when(data.received_at,true))}</div><pre class="raw-json">${esc(JSON.stringify(data,null,2))}</pre>`;}catch(e){if(epoch===state.detailEpoch)$('#detail-body').innerHTML=empty('详情读取失败',e.message);}
}

function mdInline(s){
 return esc(s)
  .replace(/`([^`]+)`/g,'<code>$1</code>')
  .replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>')
  .replace(/\*([^*]+)\*/g,'<em>$1</em>')
  .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,'<a href="$2" target="_blank" rel="noreferrer">$1</a>');
}
function classifyRec(raw,inRecSection){
 const rules=[
  {cls:'rec-urgent',tag:'优先处理',re:/^\s*(?:\*{0,2})\[(\u4f18\u5148\u5904\u7406|\u7d27\u6025\u5173\u6ce8|\u5b89\u5168\u68c0\u67e5|\u544a\u8b66\u5904\u7406|\u91cd\u8981|Priority|Urgent)\](?:\*{0,2})[:：]?\s*(.+)$/i},
  {cls:'rec-opt',tag:'优化建议',re:/^\s*(?:\*{0,2})\[(\u4f18\u5316\u5efa\u8bae|\u9a7e\u9a76\u4f18\u5316|\u8865\u80fd\u4f18\u5316|\u6539\u8fdb\u5efa\u8bae|Optimize)\](?:\*{0,2})[:：]?\s*(.+)$/i},
  {cls:'rec-care',tag:'养护建议',re:/^\s*(?:\*{0,2})\[(\u517b\u62a4\u5efa\u8bae|\u7535\u6c60\u517b\u62a4|\u826f\u597d\u4fdd\u6301|Care)\](?:\*{0,2})[:：]?\s*(.+)$/i},
  {cls:'rec-info',tag:'参考策略',re:/^\s*(?:\*{0,2})\[(\u53c2\u8003\u7b56\u7565|\u5e38\u89c4\u89c2\u5bdf|\u53c2\u8003\u5efa\u8bae|\u5efa\u8bae|Advisory|Info)\](?:\*{0,2})[:：]?\s*(.+)$/i}
 ];
 for(const r of rules){const m=raw.match(r.re);if(m)return {cls:r.cls,tag:r.tag,body:m[2]};}
 if(!inRecSection)return null;
 if(/\u544a\u8b66|\u6545\u969c|\u80ce\u538b|\u5b89\u5168|\u68c0\u67e5|\u5f02\u5e38|\u504f\u4f4e|alert|fault|tire|safety/i.test(raw))return {cls:'rec-urgent',tag:'优先处理',body:raw};
 if(/\u5145\u7535|\u4e0a\u9650|\u7535\u82af|\u7535\u6c60|\u6e29\u5ea6|\u9884\u70ed|\u4fdd\u517b|\u517b\u62a4|charg|battery|cell|temp/i.test(raw))return {cls:'rec-care',tag:'养护建议',body:raw};
 if(/\u9a7e\u9a76|\u901f\u5ea6|\u80fd\u8017|\u56de\u6536|\u4f18\u5316|speed|regen|efficiency/i.test(raw))return {cls:'rec-opt',tag:'优化建议',body:raw};
 return {cls:'rec-info',tag:'参考策略',body:raw};
}
function aiText(text){
 const lines=String(text||'').replace(/\r\n/g,'\n').split('\n');
 const out=[];let listType=null,listItems=[],listHasRec=false,inCode=false,codeBuf=[],inRecSection=false;
 const closeList=()=>{if(listType){out.push(`<${listType} class="md-list${listHasRec?' ai-rec-list':''}">${listItems.join('')}</${listType}>`);listType=null;listItems=[];listHasRec=false;}};
 for(let i=0;i<lines.length;i++){
  const line=lines[i],trim=line.trim();
  if(trim.startsWith('```')){
   closeList();
   if(!inCode){inCode=true;codeBuf=[];}
   else{inCode=false;out.push(`<pre class="md-pre"><code>${esc(codeBuf.join('\n'))}</code></pre>`);}
   continue;
  }
  if(inCode){codeBuf.push(line);continue;}
  if(!trim){closeList();continue;}
  if(/^---+$/.test(trim)){closeList();out.push('<hr class="md-hr">');continue;}
  const h=trim.match(/^(#{1,4})\s+(.+)$/);
  if(h){closeList();inRecSection=/\u5efa\u8bae|\u63a8\u8350|\u884c\u52a8|Advice|Recommend|Action/i.test(h[2]);const lvl=Math.min(4,Math.max(3,h[1].length+1));out.push(`<h${lvl} class="md-h">${mdInline(h[2])}</h${lvl}>`);continue;}
  if(trim.startsWith('> ')){closeList();out.push(`<blockquote class="md-quote">${mdInline(trim.slice(2))}</blockquote>`);continue;}
  if(trim.startsWith('|')&&i+1<lines.length&&/^\s*\|?[\s:-]+\|/.test(lines[i+1])){
   closeList();
   const parseRow=r=>r.trim().replace(/^\|/,'').replace(/\|$/,'').split('|').map(c=>c.trim());
   const headers=parseRow(trim);i+=2;const rows=[];
   while(i<lines.length&&lines[i].trim().startsWith('|')){rows.push(parseRow(lines[i]));i++;}
   i--;
   out.push(`<div class="md-table-wrap"><table class="md-table"><thead><tr>${headers.map(c=>`<th>${mdInline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${mdInline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
   continue;
  }
  const ul=trim.match(/^[-*•]\s+(.+)$/),ol=trim.match(/^\d+\.\s+(.+)$/);
  if(ul||ol){
   const next=ul?'ul':'ol';
   if(listType!==next){closeList();listType=next;}
   const raw=(ul||ol)[1],rec=classifyRec(raw,inRecSection);
   if(rec){listHasRec=true;listItems.push(`<li class="ai-rec ${rec.cls}"><span class="rec-tag">${esc(rec.tag)}</span><span class="rec-text">${mdInline(rec.body)}</span></li>`);}
   else listItems.push(`<li>${mdInline(raw)}</li>`);
   continue;
  }
  closeList();
  out.push(`<p>${mdInline(trim)}</p>`);
 }
 if(inCode)out.push(`<pre class="md-pre"><code>${esc(codeBuf.join('\n'))}</code></pre>`);
 closeList();
 return out.join('');
}
function quotaBanner(q){
 if(!q||!q.quota_exceeded)return '';
 return `<div class="ai-quota-warn" role="alert"><strong>OpenRouter 暂停生成</strong><span>${esc(q.reason||'OpenRouter 暂时不可用')} · ${esc(quotaMeta(q)||'请稍后重试')}</span></div>`;
}
function quotaMeta(q){
 return q?.quota_exceeded&&q.recovery_at?`可重试时间 ${when(q.recovery_at,true)}`:'';
}
function renderAiCard(scope,title,insight,quota,compact=false){
 const body=insight?`<div class="ai-body">${aiText(insight.content)}</div>`:quota?.quota_exceeded?quotaBanner(quota):'<p class="small muted">尚未生成分析，点击右上角生成。</p>';
 return `<section class="panel ai-card ${compact?'is-compact':''}" data-ai-card="${esc(scope)}"><div class="panel-head"><div><h2>${esc(title)}</h2><p>${insight?`更新于 ${esc(insight.updated_bj||when(insight.updated_at,true))} · ${esc(insight.model||'openrouter/free')}`:'OpenRouter 行程与车辆分析'}</p></div><div class="ai-card-actions"><button type="button" class="button small-button" data-ai-refresh="${esc(scope)}">刷新分析</button></div></div>${body}</section>`;
}
async function fetchAi(path,options={}){
 const r=await fetch(path,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});
 let data;try{data=await r.json();}catch{throw new Error('服务响应异常，请稍后重试');}
 if(r.status===401){showLogin();throw new Error(data.error||'请先登录');}
 if(!r.ok&&!data.quota_exceeded)throw new Error(data.error||'AI 服务暂时不可用');
 return data;
}
async function mountDriveAnalysis(car,drive){
 const {id}=drive,eligible=driveScoreEligible(drive);
 $('#detail-extra').insertAdjacentHTML('beforebegin',`<section class="panel ai-card drive-analysis" id="drive-analysis" aria-labelledby="drive-analysis-title">
  <div class="panel-head"><div><h2 id="drive-analysis-title">行程 AI 分析与评分</h2><p class="drive-analysis-meta">驾驶平顺度与表显达成率</p></div>
  ${eligible?'<button class="button small-button" type="button" disabled>生成分析</button>':''}</div>
  <p class="drive-analysis-score" hidden></p>
  <div class="drive-analysis-status small muted" role="status">${eligible?'正在读取已保存的分析…':'仅为已结束且至少 5 公里的行程评分'}</div><div class="ai-body" hidden></div>
 </section>`);
 if(!eligible)return;
 const panel=$('#drive-analysis'),button=panel.querySelector('button');
 const status=panel.querySelector('[role="status"]'),body=panel.querySelector('.ai-body'),meta=panel.querySelector('.drive-analysis-meta');
 const score=panel.querySelector('.drive-analysis-score');
 const scope=`drive:${id}`;
 const endpoint='/api/ai/insight';
 const active=()=>panel.isConnected&&$('#detail-dialog').open;
 let insight=null;
 function display(result){
  insight=result;
  body.innerHTML=aiText(insight.content);
  body.hidden=false;
  const value=insight.drive_score;
  const reasons=insight.drive_deductions?.trim();
  const scored=Number.isInteger(value)&&(value===100||!!reasons);
  const source=insight.route_source;
  score.hidden=false;
  if(scored){
   score.innerHTML=`<strong>${value} / 100</strong> <span>${source==='amap'?'参考高德路线':'依据车辆记录'}</span>`;
   if(value<100)body.insertAdjacentHTML('afterbegin',`<div class="drive-deductions"><strong>扣分依据</strong><p>${esc(reasons)}</p></div>`);
  }else{
   score.textContent=Number.isInteger(value)?'重新生成以查看扣分依据':'有效数据不足，暂无法评分';
  }
  const row=state.view==='drives'&&state.records?.rows.find(r=>r.id===id);
  if(row){
   row.drive_score=scored?value:null;
   row.drive_score_unavailable=!scored;
   const badge=document.querySelector(`[data-drive-score="${Number(id)}"]`);
   if(badge)badge.outerHTML=cell('drives','drive_score',row);
  }
  meta.textContent=`驾驶平顺度与表显达成率 · 更新于 ${insight.updated_bj||when(insight.updated_at,true)} · ${insight.model||'OpenRouter'}`;
  status.textContent='';
 }
 button.addEventListener('click',async()=>{
  button.disabled=true;button.textContent='生成中…';
  status.textContent='正在分析本次行程…';
  try{
   const result=await fetchAi(endpoint,{method:'POST',body:JSON.stringify({car,scope,force:!!insight})});
   if(!active())return;
   if(result.quota_exceeded){status.innerHTML=quotaBanner(result.quota);return;}
   if(!result.insight)throw new Error('AI 服务暂时不可用');
   display(result.insight);
  }catch(error){if(active())status.textContent=error.message;}
  finally{button.disabled=false;button.textContent=insight?'重新生成':'生成分析';}
 });
 try{
  const saved=await fetchAi(endpoint+'?'+new URLSearchParams({car,scope,cached_only:1}));
  if(!active())return;
  if(saved.insight)display(saved.insight);
  else status.textContent='尚无本次行程的分析。';
 }catch(error){if(active())status.textContent=error.message;}
 finally{button.disabled=false;button.textContent=insight?'重新生成':'生成分析';}
}
const replayState={frame:null,hudTimer:null,lastTick:null,lastHud:-Infinity,time:0,idx:0,hudIdx:-1,activeEvent:-1,playing:false,speed:2,targetSpeed:2,points:[],events:[],drive:null,path:null,ui:null,marker:null};
function pauseDriveReplay(label='▶ 播放回放'){
 const r=replayState;
 if(r.frame!==null)cancelAnimationFrame(r.frame);
 if(r.hudTimer!==null)clearInterval(r.hudTimer);
 r.frame=null;r.hudTimer=null;r.lastTick=null;r.playing=false;
 if(r.ui?.play)r.ui.play.textContent=label;
}
function stopDriveReplay(){
 pauseDriveReplay();
 const r=replayState;
 if(r.marker){r.marker.map.off('zoom viewreset',paintReplayMarker);r.marker.element.remove();}
 Object.assign(r,{time:0,idx:0,hudIdx:-1,lastHud:-Infinity,activeEvent:-1,points:[],events:[],drive:null,path:null,ui:null,marker:null});
}
function prepareReplayPath(points,events,coordinatesByPoint){
 const timestamps=points.map(p=>Date.parse(p.date));
 const gaps=timestamps.slice(1).map((time,i)=>time-timestamps[i]);
 const positive=gaps.filter(gap=>gap>0).sort((a,b)=>a-b);
 const cadence=positive[positive.length>>1]||1000;
 const times=new Float64Array(points.length),angles=new Float64Array(points.length),connected=new Uint8Array(points.length);
 const coords=points.map(p=>p.latitude!=null&&p.longitude!=null&&Number.isFinite(Number(p.latitude))&&Number.isFinite(Number(p.longitude))
  ?coordinatesByPoint?.get(p)??wgs84ToGcj02(p.latitude,p.longitude):null);
 for(let i=0;i<points.length-1;i++){
  const gap=gaps[i];
  times[i+1]=times[i]+(gap>0?Math.max(48,Math.min(1200,320*gap/cadence)):320);
  if(coords[i]&&coords[i+1]&&!(gap>Math.max(15000,8*cadence)))connected[i]=1;
 }
 bridgeReplayCoordinates(points,coords,connected,times);
 for(let i=0;i<points.length-1;i++){
  if(connected[i]&&sameReplayCoordinates(coords[i],coords[i+1])&&Number(points[i].speed)>2&&Number(points[i+1].speed)>2)connected[i]=0;
 }
 const motion=buildReplayMotion(coords,connected);
 const motionSpeeds=paceReplayMovement(points,motion.segments,times);
 let heading=null;
 for(let i=0;i<points.length-1;i++){
  angles[i]=heading??0;
  if(!connected[i]||sameReplayCoordinates(coords[i],coords[i+1]))continue;
  const [latitude,longitude]=coords[i],[nextLat,nextLon]=coords[i+1];
  const bearing=calcBearing({latitude,longitude},{latitude:nextLat,longitude:nextLon});
  if(heading===null)angles.fill(bearing,0,i);
  heading=heading===null?bearing:heading+((bearing-heading)%360+540)%360-180;
  angles[i]=heading;
 }
 if(angles.length)angles[angles.length-1]=heading??0;
 const eventAt=new Int32Array(points.length).fill(-1);
 events.forEach((event,i)=>{if(event.idx>=0&&event.idx<eventAt.length)eventAt[event.idx]=i;});
 for(let i=1;i<eventAt.length;i++)eventAt[i]=Math.max(eventAt[i],eventAt[i-1]);
 const powers=new Array(points.length);
 let lastPower=null;
 for(let i=0;i<points.length;i++){
  const raw=points[i]?.power;
  if(raw!=null&&raw!==''&&Number.isFinite(Number(raw)))lastPower=Number(raw);
  powers[i]=lastPower;
 }
 return {times,angles,connected,coords,eventAt,motionSpeeds,motion,powers};
}
function sameReplayCoordinates(a,b){return a?.[0]===b?.[0]&&a?.[1]===b?.[1];}
function bridgeReplayCoordinates(points,coords,connected,times){
 for(let first=0;first<points.length-1;){
  let last=first;
  while(connected[last]&&sameReplayCoordinates(coords[first],coords[last+1]))last++;
  if(last>first&&connected[last]){
   let anchor=first;
   for(let i=first;i<=last;i++){
    if(points[i].speed!=null&&Number(points[i].speed)<=1)anchor=i;
   }
   const moving=points.slice(anchor,last+2).some(p=>Number(p.speed)>2);
   if(moving){
    const a=coords[anchor],b=coords[last+1],span=times[last+1]-times[anchor];
    for(let i=anchor+1;i<=last;i++){
     const u=(times[i]-times[anchor])/span;
     coords[i]=[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u];
    }
   }
  }
  first=last+1;
 }
}
function replayDistance(a,b){
 const lonScale=Math.cos((a[0]+b[0])*Math.PI/360);
 return Math.hypot(b[0]-a[0],(b[1]-a[1])*lonScale);
}
function replayCorner(a,b,c){
 const incoming=replayDistance(a,b),outgoing=replayDistance(b,c);
 if(!incoming||!outgoing||replayDistance(a,c)>(incoming+outgoing)*.997)return null;
 const trim=Math.min(incoming*.25,outgoing*.25,8/111320);
 const entry=b.map((value,i)=>value+(a[i]-value)*trim/incoming);
 const exit=b.map((value,i)=>value+(c[i]-value)*trim/outgoing);
 return Array.from({length:9},(_,i)=>{
  const u=i/8,v=1-u;
  return [v*v*entry[0]+2*u*v*b[0]+u*u*exit[0],v*v*entry[1]+2*u*v*b[1]+u*u*exit[1]];
 });
}
function buildReplayMotion(coords,connected){
 const corners=coords.map((p,i)=>connected[i-1]&&connected[i]?replayCorner(coords[i-1],p,coords[i+1]):null);
 const nodes=coords.map((p,i)=>corners[i]?.[4]??p);
 const segments=coords.map((_,i)=>{
  if(!connected[i])return null;
  const vertices=[...(corners[i]?.slice(4)??[nodes[i]]),...(corners[i+1]?.slice(0,5)??[nodes[i+1]])];
  const offsets=new Float64Array(vertices.length);
  for(let j=1;j<vertices.length;j++)offsets[j]=offsets[j-1]+replayDistance(vertices[j-1],vertices[j]);
  return {vertices,offsets,length:offsets[offsets.length-1]};
 });
 return {nodes,segments};
}
function paceReplayMovement(points,segments,times){
 let totalSpeed=0,count=0;
 for(const point of points){
  const speed=Number(point.speed);
  if(Number.isFinite(speed)&&speed>0){totalSpeed+=speed;count++;}
 }
 const fallback=count?totalSpeed/count:30;
 const speeds=Float64Array.from(points,p=>Math.max(4,p.speed!=null&&Number.isFinite(Number(p.speed))?Number(p.speed):fallback));
 const weights=Float64Array.from(segments,(segment,i)=>segment?2*segment.length/(speeds[i]+speeds[i+1]):0);
 for(let first=0;first<weights.length-1;){
  if(!weights[first]){first++;continue;}
  let end=first,total=0;
  while(weights[end]>0)total+=weights[end++];
  const start=times[first],span=times[end]-start;
  let elapsed=0;
  for(let i=first;i<end-1;i++){
   elapsed+=weights[i];
   times[i+1]=start+span*elapsed/total;
  }
  first=end;
 }
 return speeds;
}
function buildDriveEvents(replay){
 const d=replay.drive||{},pts=replay.points||[],states=replay.states||[],alerts=replay.alerts||[],media=replay.media_events||[];
 const evs=[],samples=pts.map((p,i)=>({time:Date.parse(p.date),i})).filter(p=>Number.isFinite(p.time));
 const findIdx=ts=>{
  const t=Date.parse(ts);
  if(!samples.length||!Number.isFinite(t))return 0;
  let lo=0,hi=samples.length-1;
  while(lo<hi){const mid=(lo+hi)>>1;if(samples[mid].time<t)lo=mid+1;else hi=mid;}
  const a=samples[Math.max(0,lo-1)],b=samples[lo];
  return Math.abs(t-a.time)<=Math.abs(t-b.time)?a.i:b.i;
 };
 evs.push({type:'start',tag:'出发',title:`从 ${d.start_location||'未记录起点'} 出发`,time:d.start_date,idx:0});
 for(const st of states){
  evs.push({type:'state',tag:'状态变化',title:`车辆状态切换为：${stateNames[st.state]||st.state}`,time:st.start_date,idx:findIdx(st.start_date)});
 }
 if(pts.length){
  let maxSpd=pts[0],maxSpdI=0,maxPwr=pts[0],maxPwrI=0,minPwr=pts[0],minPwrI=0;
  pts.forEach((p,i)=>{
   if((p.speed||0)>(maxSpd.speed||0)){maxSpd=p;maxSpdI=i;}
   if((p.power||0)>(maxPwr.power||0)){maxPwr=p;maxPwrI=i;}
   if((p.power||0)<(minPwr.power||0)){minPwr=p;minPwrI=i;}
  });
  if((maxSpd.speed||0)>0)evs.push({type:'speed',tag:'最高车速',title:`车速达到本程峰值 ${fmt(maxSpd.speed)} km/h`,time:maxSpd.date,idx:maxSpdI});
  if((maxPwr.power||0)>=25)evs.push({type:'power',tag:'强加速',title:`驱动功率峰值 ${fmt(maxPwr.power,0)} kW`,time:maxPwr.date,idx:maxPwrI});
  if((minPwr.power||0)<=-15)evs.push({type:'regen',tag:'强动能回收',title:`动能回收峰值 ${fmt(minPwr.power,0)} kW`,time:minPwr.date,idx:minPwrI});
 }
 for(const a of alerts){
  evs.push({type:'alert',tag:'车辆告警',title:`${a.user_text||a.name} (${a.name})`,time:a.time,idx:findIdx(a.time)});
 }
 for(const m of media){
  const who=m.artist?` · ${m.artist}`:'';
  const src=m.source?`（${mediaSourceLabel(m.source)}）`:'';
  evs.push({type:'media',tag:'车机听歌',title:`♪ ${m.title||'未知曲目'}${who}${src}`,time:m.date,idx:findIdx(m.date)});
 }
 for(const e of replay.comfort?.events||[]){
  evs.push({type:'comfort',tag:'舒适设备',title:comfortEventLabel(e),time:e.at,idx:findIdx(e.at)});
 }
 if(d.end_date)evs.push({type:'end',tag:'到达终点',title:`到达 ${d.end_location||'未记录终点'}（共 ${fmt(d.distance)} km）`,time:d.end_date,idx:Math.max(0,pts.length-1)});
 evs.sort((a,b)=>new Date(a.time)-new Date(b.time));
 return evs;
}
function renderReplayPanel(pts,events){
 if(!pts.length)return '';
 const p0=pts[0];
 return `<section class="panel replay-card"><div class="panel-head"><div><h2>行程事件动画回放</h2><p>按采样时间回放车速、功率、状态变化与告警事件</p></div><div class="replay-controls"><button type="button" class="button primary small-button" id="replay-play">▶ 播放回放</button><button type="button" class="button small-button" id="replay-restart">↺</button><select id="replay-speed" aria-label="回放倍速"><option value="1">1×</option><option value="2" selected>2×</option><option value="5">5×</option><option value="10">10×</option></select></div></div>
 <div class="replay-scrub"><input id="replay-slider" type="range" min="0" max="${Math.max(0,pts.length-1)}" value="0" aria-label="行程回放进度"><span id="replay-progress" class="small muted">1 / ${pts.length}</span></div>
 <div class="replay-hud" id="replay-hud">${replayHudHtml(p0)}</div>
 <div id="replay-event-banner" class="replay-event-banner" hidden></div>
 <h4 class="detail-section-title">行程事件时间线 <span class="muted">· ${events.length} 个节点（点击跳转到对应时刻）</span></h4>
 <div class="drive-timeline" id="drive-timeline">${events.map((ev,i)=>`<button type="button" class="timeline-row type-${ev.type}" data-replay-idx="${ev.idx}" data-ev-idx="${i}"><span class="timeline-time">${esc(when(ev.time,true))}</span><span class="timeline-tag">${esc(ev.tag)}</span><span class="timeline-title">${esc(ev.title)}</span></button>`).join('')}</div></section>`;
}
function replayHudValues(p){
 return [when(p.date,true),fmt(p.speed),fmt(p.power,0),fmt(p.battery_level,0),fmt(p.rated_battery_range_km),fmt(p.elevation,0)];
}
function replayHudHtml(p){
 const values=replayHudValues(p);
 return [['时刻',''],['车速','km/h'],['功率','kW'],['电量','%'],['续航','km'],['海拔','m']].map(([name,unit],i)=>`<div><span>${name}</span><strong data-replay-value>${esc(values[i])}${unit?`<small> ${unit}</small>`:''}</strong></div>`).join('')+`<div class="replay-power-meter"><span></span><div class="power-bar-track"><i></i></div></div>`;
}
function replayFraction(path,idx,time){
 return path.connected[idx]?(time-path.times[idx])/(path.times[idx+1]-path.times[idx]):0;
}
function replayMotionFraction(path,idx,time){
 const u=replayFraction(path,idx,time),a=path.motionSpeeds[idx],b=path.motionSpeeds[idx+1];
 // Integrate the interpolated speed so the marker crosses sample boundaries continuously.
 return u*(2*a+(b-a)*u)/(a+b);
}
function replayVehicleSpeed(){
 const {points,path,idx,time}=replayState,a=points[idx]?.speed,b=points[idx+1]?.speed;
 if(a==null||b==null)return a;
 return Number(a)+(Number(b)-Number(a))*replayFraction(path,idx,time);
}
function paintReplayMarker(elapsed){
 const {marker,path,idx,time}=replayState;
 if(!marker)return;
 const {map,element,arrow}=marker,{motion,times,angles}=path;
 const coord=motion.nodes[idx],segment=motion.segments[idx];
 const visible=!!coord&&(segment||time===times[idx]);
 if(element.hidden!==!visible)element.hidden=!visible;
 if(!visible)return;
 const zoom=map.getZoom(),origin=map.getPixelOrigin();
 if(marker.zoom!==zoom){marker.zoom=zoom;marker.pixels=new Map();}
 const project=point=>{
  let pixel=marker.pixels.get(point);
  if(!pixel){pixel=map.project(point,zoom);marker.pixels.set(point,pixel);}
  return pixel;
 };
 let x,y,angle=marker.heading??angles[idx];
 if(segment?.length){
  const {vertices,offsets,length}=segment,distance=length*replayMotionFraction(path,idx,time);
  let edge=1;
  while(edge<offsets.length-1&&offsets[edge]<=distance)edge++;
  const a=project(vertices[edge-1]),b=project(vertices[edge]),span=offsets[edge]-offsets[edge-1];
  const u=span>0?(distance-offsets[edge-1])/span:0;
  x=a.x+(b.x-a.x)*u;y=a.y+(b.y-a.y)*u;
  const target=Math.atan2(b.x-a.x,a.y-b.y)*180/Math.PI;
  const turn=((target-angle)%360+540)%360-180;
  angle+=turn*(Number.isFinite(elapsed)?1-Math.exp(-elapsed/75):1);
 }else{
  ({x,y}=project(coord));
 }
 marker.heading=angle;
 const position=`translate3d(${x-origin.x}px,${y-origin.y}px,0)`;
 if(element.style.transform!==position)element.style.transform=position;
 const rotation=`rotate(${angle%360}deg)`;
 if(arrow.style.transform!==rotation)arrow.style.transform=rotation;
 const speed=replayVehicleSpeed(),shade=speed==null?null:Math.round(speed);
 if(marker.shade!==shade){marker.shade=shade;element.style.color=speedColor(shade);}
}
function paintReplaySpeed(){
 const ui=replayState.ui,value=fmt(replayVehicleSpeed());
 const node=ui.values[1];
 if(node.nodeValue!==value)node.nodeValue=value;
 if(ui.fullscreen&&!ui.fullscreen.hidden){
  const live=ui.fullscreen.querySelector('[data-replay-live-speed]');
  if(live&&live.textContent!==value)live.textContent=value;
 }
}
function paintReplayDetails(){
 const r=replayState,{idx,path,ui,points,events}=r;
 if(idx===r.hudIdx)return;
 r.hudIdx=idx;
 ui.slider.value=String(idx);
 ui.progress.textContent=`${idx+1} / ${points.length}`;
 const p=points[idx],values=replayHudValues(p),power=path.powers?.[idx]??(Number(p.power)||0);
 ui.values.forEach((node,i)=>{if(i!==1&&node.nodeValue!==values[i])node.nodeValue=values[i];});
 ui.powerLabel.textContent=power<0?'动能回收':'动力输出';
 ui.powerBar.className=power<0?'is-regen':'is-drive';
 ui.powerBar.style.transform=`scaleX(${Math.min(1,Math.abs(power)/180)})`;
 const active=path.eventAt[idx];
 if(active!==r.activeEvent){
  ui.rows[r.activeEvent]?.classList.remove('is-active');
  ui.rows[active]?.classList.add('is-active');
  r.activeEvent=active;
  const ev=events[active],banner=ui.banner;
  banner.hidden=!ev;
  if(ev){banner.className=`replay-event-banner type-${ev.type}`;banner.innerHTML=`<strong>${esc(ev.tag)}</strong><span>${esc(ev.title)}</span><small>${esc(when(ev.time,true))}</small>`;}
 }
 syncReplayFullscreen(ui.fullscreen,p);
}
function seekDriveReplay(idx){
 const r=replayState;
 if(!r.path||!Number.isFinite(idx))return;
 r.idx=Math.max(0,Math.min(r.points.length-1,Math.round(idx)));
 r.time=r.path.times[r.idx];r.lastTick=null;
 paintReplayMarker();paintReplayDetails();paintReplaySpeed();
}
function mountDriveReplay(points,events,drive){
 stopDriveReplay();
 if(!points.length)return;
 const r=replayState,entry=routeMaps.get('detail-route'),hud=$('#replay-hud'),speed=Number($('#replay-speed').value)||2;
 Object.assign(r,{points,events,drive,path:prepareReplayPath(points,events,entry?.coordinatesByPoint),speed,targetSpeed:speed,
  ui:{play:$('#replay-play'),slider:$('#replay-slider'),progress:$('#replay-progress'),banner:$('#replay-event-banner'),
   fullscreen:$('#detail-route-fs-info'),
   values:Array.from(hud.querySelectorAll('[data-replay-value]'),el=>el.firstChild),powerLabel:hud.querySelector('.replay-power-meter span'),
   powerBar:hud.querySelector('.power-bar-track i'),rows:document.querySelectorAll('#drive-timeline .timeline-row')}});
 r.ui.play.disabled=points.length<2;
 const map=entry?.map;
 if(map&&r.path.coords.some(Boolean)){
  const element=document.createElement('div');
  element.className='replay-marker leaflet-zoom-hide';
  element.setAttribute('aria-hidden','true');
  element.innerHTML='<div class="replay-arrow"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 2L19 20L12 16L5 20Z" fill="currentColor" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg></div>';
  map.getPane('markerPane').appendChild(element);
  r.marker={map,element,arrow:element.firstElementChild,zoom:null,pixels:new Map(),heading:null,shade:undefined};
  map.on('zoom viewreset',paintReplayMarker);
 }
 seekDriveReplay(0);
}
function advanceReplayClock(r,dt){
 const change=r.speed-r.targetSpeed;
 if(!change)return r.speed*dt;
 const decay=Math.exp(-dt/140);
 r.speed=r.targetSpeed+change*decay;
 if(Math.abs(r.speed-r.targetSpeed)<.015)r.speed=r.targetSpeed;
 return dt*r.targetSpeed+140*change*(1-decay);
}
function setReplaySpeed(value){
 const r=replayState;
 r.targetSpeed=Number(value)||2;
 if(!r.playing)r.speed=r.targetSpeed;
}
function tickDriveReplay(now){
 const r=replayState;
 r.frame=null;
 if(!r.playing)return;
 if(!$('#detail-dialog')?.open){stopDriveReplay();return;}
 const times=r.path.times,end=times[times.length-1];
 const elapsed=r.lastTick===null?0:Math.min(64,Math.max(0,now-r.lastTick));
 if(elapsed)r.time=Math.min(end,r.time+advanceReplayClock(r,elapsed));
 r.lastTick=now;
 while(r.idx+1<times.length&&times[r.idx+1]<=r.time)r.idx++;
 paintReplayMarker(elapsed);
 if(r.time===end){paintReplayDetails();paintReplaySpeed();pauseDriveReplay('▶ 重新播放');return;}
 r.frame=requestAnimationFrame(tickDriveReplay);
}
function toggleDriveReplay(){
 const r=replayState;
 if(r.points.length<2)return;
 if(r.playing){pauseDriveReplay();paintReplayDetails();paintReplaySpeed();return;}
 if(r.idx===r.points.length-1)seekDriveReplay(0);
 r.playing=true;r.lastTick=null;
 r.ui.play.textContent='⏸ 暂停回放';
 r.hudTimer=setInterval(()=>{
  if(document.hidden||!r.playing)return;
  const now=performance.now();
  if(now-r.lastHud>=90){paintReplayDetails();r.lastHud=now;}
  paintReplaySpeed();
 },50);
 r.frame=requestAnimationFrame(tickDriveReplay);
}
function renderChatMessages(msgs){
 if(!msgs||!msgs.length)return '<div class="chat-empty">你可以向 AI 助手提问任何关于车辆状态、历史行程、充电养护或告警的问题。</div>';
 return msgs.map(m=>`<div class="chat-msg ${m.role==='user'?'is-user':'is-ai'}"><div class="chat-meta">${m.role==='user'?'我':'Tesla AI 助手'} · ${esc(m.time_bj||when(m.created_at,true))}</div><div class="chat-bubble">${aiText(m.content)}${Journal.references(m)}</div></div>`).join('');
}
const ctrlCmdNames={
 wake_up:'唤醒车辆',door_lock:'锁车门',door_unlock:'解锁车门',actuate_trunk:'开关前后备箱',window_control:'控制车窗',
 set_sentry_mode:'哨兵模式',flash_lights:'闪灯寻车',honk_horn:'鸣笛寻车',remote_boombox:'外放音效',remote_start_drive:'远程免钥匙启动',
 set_valet_mode:'代客模式',reset_valet_pin:'重置代客密码',speed_limit_set_limit:'设置限速上限',speed_limit_activate:'开启限速模式',
 speed_limit_deactivate:'关闭限速模式',speed_limit_clear_pin:'清除限速密码',set_pin_to_drive:'驾驶密码开关',reset_pin_to_drive_pin:'重置驾驶密码',
 guest_mode:'访客模式',auto_conditioning_start:'开启空调',auto_conditioning_stop:'关闭空调',set_temps:'设置空调温度',
 set_climate_keeper_mode:'空调保持模式',set_preconditioning_max:'最大除霜预热',set_cabin_overheat_protection:'过热保护开关',
 set_cop_temp:'过热保护温度',remote_seat_heater_request:'座椅加热',remote_seat_cooler_request:'座椅通风',
 remote_auto_seat_climate_request:'自动座椅温控',remote_steering_wheel_heater_request:'方向盘加热开关',
 remote_steering_wheel_heat_level_request:'方向盘加热挡位',set_bioweapon_mode:'生化防御模式',charge_start:'开始充电',
 charge_stop:'停止充电',charge_port_door_open:'打开充电口',charge_port_door_close:'关闭充电口',set_charge_limit:'设置充电上限',
 set_charging_amps:'设置充电电流',charge_standard:'日常充电上限',charge_max_range:'长途满电上限',set_scheduled_charging:'预约定时充电',
 set_scheduled_departure:'预约按时出发',media_toggle_playback:'播放或暂停',media_next_track:'下一曲',media_prev_track:'上一曲',
 media_volume_up:'增大音量',media_volume_down:'减小音量',navigation_gps_request:'发送导航坐标',share:'发送导航地址',
 schedule_software_update:'预约软件更新',cancel_software_update:'取消软件更新',set_vehicle_name:'修改车辆名称'
};
const ctrlSvgIcons={
 lock:'M7 11V7a5 5 0 0 1 10 0v4 M5 11h14v10H5z',
 unlock:'M7 11V7a5 5 0 0 1 9.9-1 M5 11h14v10H5z',
 trunk:'M4 15l2-6h11l3 4v4H4z M16 9l2-3 M7 17a1.5 1.5 0 1 0 0.01 0 M17 17a1.5 1.5 0 1 0 0.01 0',
 frunk:'M20 15l-2-6H7l-3 4v4h16z M8 9L6 6 M7 17a1.5 1.5 0 1 0 0.01 0 M17 17a1.5 1.5 0 1 0 0.01 0',
 ac:'M12 2v20 M4.9 7l14.2 10 M19.1 7L4.9 17',
 flame:'M12 3c2.8 3.2 5 5.8 5 9a5 5 0 1 1-10 0c0-2.1 1-4.1 2.4-5.7.3 1.4 1.1 2.3 2.1 2.7-.2-2 .1-4 .5-6z',
 defrost:'M4 16c2-5 4-8 8-8s6 3 8 8 M8 20v-3 M12 20v-4 M16 20v-3',
 bio:'M12 3a3 3 0 0 1 2.6 4.5 M5.5 14a3 3 0 0 1 4.1-1.1 M18.5 14a3 3 0 0 0-4.1-1.1 M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0',
 paw:'M12 13c-2.5 0-4.5 2-4.5 4.2 0 1.4 1.1 2.3 2.5 2.3 1.1 0 1.6-.4 2-.4s.9.4 2 .4c1.4 0 2.5-.9 2.5-2.3C16.5 15 14.5 13 12 13z M7.5 10.5m-1.3 0a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0 M10.5 7.5m-1.3 0a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0 M13.5 7.5m-1.3 0a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0 M16.5 10.5m-1.3 0a1.3 1.3 0 1 0 2.6 0a1.3 1.3 0 1 0-2.6 0',
 camp:'M3 20h18 L12 4 3 20z M10 20v-5l2-3 2 3v5',
 seat:'M7 4v9a3 3 0 0 0 3 3h6l2 4 M6 19h10',
 wheel:'M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0 M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0 M4.5 10h5 M14.5 10h5 M12 14v6',
 sentry:'M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z M12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0',
 shield:'M12 3l7 3v6c0 4.5-3 7.8-7 9-4-1.2-7-4.5-7-9V6l7-3z',
 window:'M4 5h16v14H4z M4 12h16 M12 5v7',
 port:'M13 2L5 14h6l-1 8 9-13h-6z',
 battery:'M3 7h15v10H3z M18 10h2v4h-2z M6 10v4 M9 10v4',
 gauge:'M4 15a8 8 0 1 1 16 0 M12 15l4-5',
 clock:'M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M12 7v5l3 2',
 light:'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-3.5 10.9c.7.5 1.1 1.3 1.2 2.1h4.6c.1-.8.5-1.6 1.2-2.1A6 6 0 0 0 12 3z',
 horn:'M3 10v4h4l5 4V6L7 10H3z M16 9a4 4 0 0 1 0 6 M19 7a7 7 0 0 1 0 10',
 speaker:'M4 9v6h4l5 4V5L8 9H4z M16 8.5a5 5 0 0 1 0 7',
 volDown:'M4 9v6h4l5 4V5L8 9H4z M16 12h5',
 volUp:'M4 9v6h4l5 4V5L8 9H4z M16 12h5 M18.5 9.5v5',
 prev:'M19 20L9 12l10-8v16z M5 19V5',
 play:'M8 5l11 7-11 7V5z',
 next:'M5 4l10 8-10 8V4z M19 5v14',
 media:'M9 18V5l12-2v13 M6 18a3 3 0 1 0 0.01 0 M18 16a3 3 0 1 0 0.01 0',
 nav:'M3 11l18-8-8 18-2.5-7.5L3 11z',
 download:'M12 3v12 M7 10l5 5 5-5 M5 20h14',
 tag:'M4 12V4h8l8 8-8 8-8-8z M8.5 8.5h.01',
 key:'M14 7a4 4 0 1 0 3.9 5H21v3h-2v2h-3v-5.1A4 4 0 0 0 14 7z',
 wake:'M12 3v6 M7.5 6.5a7 7 0 1 0 9 0',
 moon:'M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z',
 refresh:'M20 11a8 8 0 1 0-2.3 5.7 M20 4v7h-7',
 thermo:'M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z',
 check:'M5 13l4 4L19 7',
 x:'M6 6l12 12 M18 6L6 18',
 alert:'M12 4l9 16H3z M12 10v4 M12 17h.01',
 loader:'M12 3a9 9 0 1 0 9 9',
 faceId:'M4 8V6a2 2 0 0 1 2-2h2 M16 4h2a2 2 0 0 1 2 2v2 M4 16v2a2 2 0 0 0 2 2h2 M16 20h2a2 2 0 0 0 2-2v-2 M9 10v1 M15 10v1 M12 10v3.2h-1 M9.5 16c1.4 1.2 3.6 1.2 5 0'
};
const ctrlCmdIcons={
 wake_up:'wake',door_lock:'lock',door_unlock:'unlock',actuate_trunk:'trunk',window_control:'window',
 set_sentry_mode:'sentry',flash_lights:'light',honk_horn:'horn',remote_boombox:'speaker',remote_start_drive:'key',
 set_valet_mode:'shield',reset_valet_pin:'key',speed_limit_set_limit:'gauge',speed_limit_activate:'shield',
 speed_limit_deactivate:'shield',speed_limit_clear_pin:'key',set_pin_to_drive:'key',reset_pin_to_drive_pin:'key',
 guest_mode:'shield',auto_conditioning_start:'ac',auto_conditioning_stop:'ac',set_temps:'thermo',
 set_climate_keeper_mode:'camp',set_preconditioning_max:'defrost',set_cabin_overheat_protection:'flame',
 set_cop_temp:'thermo',remote_seat_heater_request:'seat',remote_seat_cooler_request:'seat',
 remote_auto_seat_climate_request:'seat',remote_steering_wheel_heater_request:'wheel',
 remote_steering_wheel_heat_level_request:'wheel',set_bioweapon_mode:'bio',charge_start:'bolt',
 charge_stop:'bolt',charge_port_door_open:'port',charge_port_door_close:'port',set_charge_limit:'battery',
 set_charging_amps:'bolt',charge_standard:'battery',charge_max_range:'battery',set_scheduled_charging:'clock',
 set_scheduled_departure:'clock',media_toggle_playback:'play',media_next_track:'next',media_prev_track:'prev',
 media_volume_up:'volUp',media_volume_down:'volDown',navigation_gps_request:'nav',share:'nav',
 schedule_software_update:'download',cancel_software_update:'x',set_vehicle_name:'tag'
};
const ctrlIco=(name,cls='')=>`<span class="ctrl-ico ${cls}" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="${ctrlSvgIcons[name]||''}"/></svg></span>`;
let activeTaskTimer=null;
function startTaskTimer(startedAt){
 if(activeTaskTimer)clearInterval(activeTaskTimer);
 activeTaskTimer=setInterval(()=>{
  const sec=Math.max(0,Math.floor((Date.now()-startedAt)/1000));
  document.querySelectorAll('.task-elapsed-sec').forEach(el=>{el.textContent=`${sec}s`;});
 },500);
}
function stopTaskTimer(){
 if(activeTaskTimer){clearInterval(activeTaskTimer);activeTaskTimer=null;}
}
function renderTaskBanner(task){
 if(!task)return '';
 const steps=task.steps||[],idx=Math.min(Math.max(0,Number(task.stage||0)),Math.max(0,steps.length-1));
 const pct=steps.length?Math.round(((idx+0.65)/steps.length)*100):55;
 const sec=Math.max(0,Math.floor((Date.now()-(task.startedAt||Date.now()))/1000));
 const stepHtml=steps.map((s,i)=>{
  const cls=i<idx?'is-done':(i===idx?'is-active':'');
  const ico=i<idx?ctrlIco('check','is-sm'):(i===idx?ctrlIco('loader','is-sm ctrl-spin'):ctrlIco('clock','is-sm'));
  return `<span class="task-step-pill ${cls}">${ico}<span>${esc(s)}</span></span>`;
 }).join('');
 return `<div class="task-banner" role="status" aria-live="polite"><div class="task-banner-head"><span class="task-banner-title">${ctrlIco('loader','ctrl-spin')}<span>${esc(task.title||task.label||'任务执行中')}</span></span><span class="task-elapsed-pill">已耗时 <span class="task-elapsed-sec">${sec}s</span></span></div><div class="task-progress-track"><div class="task-progress-fill" style="width:${Math.min(96,Math.max(18,pct))}%"></div></div>${task.subtext?`<div class="task-banner-sub">${esc(task.subtext)}</div>`:''}${stepHtml?`<div class="task-steps">${stepHtml}</div>`:''}</div>`;
}
async function withBtnBusy(btn,busyHtml,fn){
 if(!btn)return fn();
 const prev=btn.innerHTML,was=btn.disabled;
 btn.disabled=true;btn.classList.add('is-task-busy');
 if(busyHtml)btn.innerHTML=busyHtml;
 try{return await fn();}
 finally{
  btn.classList.remove('is-task-busy');
  if(btn.isConnected){btn.disabled=was;btn.innerHTML=prev;}
 }
}
function controlExpectSpec(command,params={}){
 const p=params||{};
 const onOff=(b,onTxt='开启',offTxt='关闭')=>b===true?onTxt:(b===false?offTxt:'未知');
 const modeMap={off:'关闭',on:'保持空调',dog:'宠物模式',camp:'露营模式'};
 const copMap={Off:'关闭',On:'开启（制冷）',NoAC:'仅风扇通风'};
 const copTempMap={0:'Low',1:'Medium',2:'High'};
 const seatNames={0:'主驾',1:'副驾',2:'后排左',4:'后排中',5:'后排右'};
 const srcName=s=>s==='fleet_telemetry'?'Fleet Telemetry 实时推送':(s==='vehicle_data'?'Tesla API 主动拉取':'车端状态');
 const build=(mode,expectedText,readFn)=>({mode,expectedText,readFn});
 const pack=(matched,meta,actualText,fallbackSource='vehicle_data',fallbackAt=null)=>({
  matched,
  source:meta?.source||fallbackSource,
  sourceLabel:srcName(meta?.source||fallbackSource),
  returnedAt:meta?.at||fallbackAt||null,
  raw:meta?.raw,
  actualText
 });

 if(command==='wake_up'){
  return build('streamed','车辆进入在线状态 (online)',ref=>{
   const st=ref?.state?.state||'unknown',at=ref?.state?.start_date||null;
   return pack(st==='online',{source:'vehicle',at},`在线状态：${stateNames[st]||st}`,'vehicle',at);
  });
 }
 if(command==='door_lock'||command==='door_unlock'){
  const want=command==='door_lock';
  return build('streamed',want?'车门已落锁':'车门已解锁',ref=>{
   const m=ref?.telemetry?.field_meta?.locked,v=m?.val??ref?.telemetry?.locked;
   return pack(v===want,m,`车门：${onOff(v,'已落锁','未锁车')}`);
  });
 }
 if(command==='set_sentry_mode'){
  const want=Boolean(p.on);
  return build('streamed',want?'哨兵模式开启':'哨兵模式关闭',ref=>{
   const m=ref?.telemetry?.field_meta?.sentry_mode,v=m?.val??ref?.telemetry?.sentry_mode;
   const rawTxt=m?.raw!=null?` (${m.raw})`:'';
   return pack(v===want,m,`哨兵：${onOff(v,'开启','关闭')}${rawTxt}`);
  });
 }
 if(command==='auto_conditioning_start'||command==='auto_conditioning_stop'){
  const want=command==='auto_conditioning_start';
  return build('streamed',want?'空调开启运行':'空调关闭',ref=>{
   const m=ref?.telemetry?.field_meta?.hvac_on,v=m?.val??ref?.telemetry?.hvac_on;
   const rawTxt=m?.raw!=null?` (${m.raw})`:'';
   return pack(v===want,m,`空调：${onOff(v,'运行中','已关闭')}${rawTxt}`);
  });
 }
 if(command==='charge_port_door_open'||command==='charge_port_door_close'){
  const want=command==='charge_port_door_open';
  return build('streamed',want?'充电口盖打开':'充电口盖关闭',ref=>{
   const m=ref?.telemetry?.field_meta?.charge_port_open,v=m?.val??ref?.telemetry?.charge_port_open;
   return pack(v===want,m,`充电口：${onOff(v,'已打开','已关闭')}`);
  });
 }
 if(command==='set_charge_limit'&&p.percent!=null){
  const want=Number(p.percent);
  return build('streamed',`充电上限 ${want}%`,ref=>{
   const m=ref?.telemetry?.field_meta?.charge_limit_soc,v=m?.val??ref?.telemetry?.charge_limit_soc;
   return pack(v!=null&&Number(v)===want,m,v!=null?`充电上限：${v}%`:'未读取到充电上限');
  });
 }
 if(command==='set_charging_amps'&&p.charging_amps!=null){
  const want=Number(p.charging_amps);
  return build('streamed',`充电电流 ${want} A`,ref=>{
   const m=ref?.telemetry?.field_meta?.charge_amps,v=m?.val??ref?.telemetry?.charge_amps;
   return pack(v!=null&&Number(v)===want,m,v!=null?`目标/实际电流：${v} A`:'未读取到充电电流');
  });
 }
 if(command==='charge_start'||command==='charge_stop'){
  const wantStart=command==='charge_start';
  return build('streamed',wantStart?'开始充电':'停止充电',ref=>{
   const m=ref?.telemetry?.field_meta?.charge_state,v=String((m?.val??ref?.telemetry?.charge_state)||'');
   const ok=wantStart?['Charging','Starting'].includes(v):(v!==''&&v!=='Charging');
   return pack(ok,m,`充电状态：${v||'未知'}`);
  });
 }
 if(command==='actuate_trunk'){
  const isFront=p.which_trunk==='front';
  return build('streamed',isFront?'前备箱动作':'后备箱动作',ref=>{
   const m=isFront?ref?.telemetry?.field_meta?.trunk_front:ref?.telemetry?.field_meta?.trunk_rear;
   const v=m?.val??(isFront?ref?.telemetry?.doors?.ft:ref?.telemetry?.doors?.rt);
   return pack(v!==undefined&&v!==null,m,`${isFront?'前备箱':'后备箱'}：${onOff(v,'开启','关闭')}`);
  });
 }
 if(command==='set_preconditioning_max'){
  const want=Boolean(p.on);
  return build('streamed',want?'最大除霜预热开启':'最大除霜关闭',ref=>{
   const m=ref?.telemetry?.field_meta?.defrost_mode,pm=ref?.telemetry?.field_meta?.preconditioning;
   const on=(m?.val!=null?Number(m.val)>0:null)??pm?.val;
   return pack(on===want,(m?.at?m:pm),`除霜/预热：${onOff(on,'开启','关闭')}`);
  });
 }
 if(command==='set_temps'&&p.driver_temp!=null){
  const wd=Number(p.driver_temp),wp=Number(p.passenger_temp??p.driver_temp);
  return build('sync',`主驾 ${wd}°C / 副驾 ${wp}°C`,ref=>{
   const m=ref?.telemetry?.field_meta?.driver_temp,pm=ref?.telemetry?.field_meta?.passenger_temp;
   const dv=m?.val??ref?.telemetry?.driver_temp,pv=pm?.val??ref?.telemetry?.passenger_temp;
   const ok=dv!=null&&Math.abs(Number(dv)-wd)<0.2&&(pv==null||Math.abs(Number(pv)-wp)<0.2);
   return pack(ok,m,(dv!=null||pv!=null)?`主驾 ${dv??'—'}°C / 副驾 ${pv??'—'}°C`:'未读取到温度');
  });
 }
 if(command==='set_climate_keeper_mode'){
  const map={0:'off',1:'on',2:'dog',3:'camp'},want=map[Number(p.climate_keeper_mode)]||'off';
  return build('sync',`空调模式：${modeMap[want]||want}`,ref=>{
   const m=ref?.telemetry?.field_meta?.climate_keeper,v=String((m?.val??ref?.telemetry?.climate_keeper_mode)||'').toLowerCase();
   return pack(v===want,m,`当前模式：${modeMap[v]||v||'未知'}`);
  });
 }
 if(command==='remote_seat_heater_request'){
  const id=Number(p.heater||0),lv=Number(p.level||0);
  return build('sync',`${seatNames[id]||'座椅'}加热 ${lv} 档`,ref=>{
   const m=ref?.telemetry?.field_meta?.['seat_'+id],v=m?.val;
   return pack(v!=null&&Number(v)===lv,m,v!=null?`${seatNames[id]||'座椅'}加热：${v} 档`:'未读取到座椅档位');
  });
 }
 if(command==='remote_seat_cooler_request'){
  const pos=Number(p.seat_position||1),lv=Number(p.seat_cooler_level||0),nm=pos===1?'主驾':'副驾';
  return build('sync',`${nm}通风 ${lv} 档`,ref=>{
   const m=ref?.telemetry?.field_meta?.['fan_'+pos],v=m?.val;
   return pack(v!=null&&Number(v)===lv,m,v!=null?`${nm}通风：${v} 档`:'未读取到通风档位');
  });
 }
 if(command==='remote_auto_seat_climate_request'){
  const pos=Number(p.auto_seat_position||1),want=Boolean(p.auto_climate_on),nm=pos===1?'主驾':'副驾';
  return build('sync',`${nm}自动座椅${want?'开启':'关闭'}`,ref=>{
   const m=ref?.telemetry?.field_meta?.['auto_seat_'+pos],v=m?.val;
   return pack(v===want,m,`${nm}自动座椅：${onOff(v)}`);
  });
 }
 if(command==='remote_steering_wheel_heater_request'){
  const want=Boolean(p.on);
  return build('sync',`方向盘加热${want?'开启':'关闭'}`,ref=>{
   const m=ref?.telemetry?.field_meta?.wheel_heater,v=m?.val;
   return pack(v===want,m,`方向盘加热：${onOff(v)}`);
  });
 }
 if(command==='remote_steering_wheel_heat_level_request'){
  const lv=Number(p.level||0);
  return build('sync',`方向盘加热 ${lv} 档`,ref=>{
   const m=ref?.telemetry?.field_meta?.wheel_heat_level,v=m?.val;
   return pack(v!=null&&Number(v)===lv,m,v!=null?`方向盘加热：${v} 档`:'未读取到档位');
  });
 }
 if(command==='set_cabin_overheat_protection'){
  const want=!p.on?'Off':(p.fan_only?'NoAC':'On');
  return build('sync',`过热保护：${copMap[want]}`,ref=>{
   const m=ref?.telemetry?.field_meta?.cop,v=String(m?.val||'');
   return pack(v===want,m,`过热保护：${copMap[v]||v||'未知'}`);
  });
 }
 if(command==='set_cop_temp'){
  const want=copTempMap[Number(p.cop_temp)]||'Medium';
  return build('sync',`过热触发阈值：${want}`,ref=>{
   const m=ref?.telemetry?.field_meta?.cop_temp,v=String(m?.val||'');
   return pack(v.toLowerCase()===want.toLowerCase(),m,`过热阈值：${v||'未知'}`);
  });
 }
 if(command==='set_bioweapon_mode'){
  const want=Boolean(p.on);
  return build('sync',`生化防御模式${want?'开启':'关闭'}`,ref=>{
   const m=ref?.telemetry?.field_meta?.bioweapon,v=m?.val;
   return pack(v===want,m,`生化模式：${onOff(v)}`);
  });
 }
 if(command==='window_control'){
  const wantOpen=p.command==='vent';
  return build('sync',wantOpen?'车窗通风开缝':'全部车窗关闭',ref=>{
   const m=ref?.telemetry?.field_meta?.fd_window,v=m?.val;
   return pack(v===wantOpen,m,`前排车窗：${onOff(v,'已开缝','已关闭')}`);
  });
 }
 if(command==='set_valet_mode'){
  const want=Boolean(p.on);
  return build('sync',`代客模式${want?'开启':'关闭'}`,ref=>{
   const m=ref?.telemetry?.field_meta?.valet_mode,v=m?.val;
   return pack(v===want,m,`代客模式：${onOff(v)}`);
  });
 }
 if(command==='speed_limit_set_limit'&&p.limit_mph!=null){
  const want=Number(p.limit_mph);
  return build('sync',`限速上限 ${Math.round(want*1.60934)} km/h`,ref=>{
   const m=ref?.telemetry?.field_meta?.speed_limit_mph,v=m?.val;
   return pack(v!=null&&Math.round(Number(v))===Math.round(want),m,v!=null?`当前上限：${Math.round(Number(v)*1.60934)} km/h (${v} mph)`:'未读取到限速');
  });
 }
 if(command==='speed_limit_activate'||command==='speed_limit_deactivate'){
  const want=command==='speed_limit_activate';
  return build('sync',`限速模式${want?'开启':'关闭'}`,ref=>{
   const m=ref?.telemetry?.field_meta?.speed_limit_active,v=m?.val;
   return pack(v===want,m,`限速模式：${onOff(v)}`);
  });
 }
 if(command==='set_vehicle_name'){
  const want=String(p.vehicle_name||'').trim();
  return build('sync',`车辆名称：${want}`,ref=>{
   const m=ref?.telemetry?.field_meta?.vehicle_name,v=String(m?.val||'').trim();
   return pack(v===want,m,`车辆名称：${v||'未设置'}`);
  });
 }
 if(command==='set_scheduled_charging'){
  const want=p.enable?'StartAt':'Off';
  return build('sync',`定时充电：${p.enable?'已启用':'已关闭'}`,ref=>{
   const m=ref?.telemetry?.field_meta?.scheduled_charging_mode,v=String(m?.val||'');
   return pack(p.enable?(v!==''&&v!=='Off'):(v==='Off'),m,`定时充电模式：${v||'未知'}`);
  });
 }
 if(command==='reset_valet_pin'||command==='schedule_software_update'||command==='cancel_software_update'){
  return build('sync','已同步车端最新状态',ref=>{
   const st=ref?.state?.state||'unknown',at=ref?.telemetry?.updated_at||ref?.state?.start_date||null;
   const sw=ref?.telemetry?.field_meta?.sw_status?.val;
   return pack(true,{source:'vehicle_data',at},command.includes('software_update')?`更新状态：${sw||'无待安装计划'}`:`车辆状态：${stateNames[st]||st}`);
  });
 }
 return build('oneshot','车端网关确认送达（无持续状态字段）',ref=>{
  const st=ref?.state?.state||'unknown',at=ref?.telemetry?.updated_at||ref?.state?.start_date||null;
  const soc=ref?.telemetry?.charge_limit_soc;
  return pack(null,{source:'vehicle',at},`车端在线状态：${stateNames[st]||st}${soc!=null?' · 充电上限 '+soc+'%':''}`,'vehicle',at);
 });
}
function verifyControlOutcome(command,params,refreshed,sentAtMs=0){
 const spec=controlExpectSpec(command,params);
 const res=spec.readFn(refreshed);
 const tsMs=res.returnedAt?Date.parse(res.returnedAt):0;
 const fresh=sentAtMs>0?(tsMs>0&&tsMs>=sentAtMs-2000):(tsMs>0);
 if(spec.mode==='oneshot'){
  return {
   status:'gateway',
   verifiedOk:true,
   verifiedText:'网关已确认送达',
   expectedText:spec.expectedText,
   actualText:res.actualText,
   sourceLabel:res.sourceLabel,
   returnedAt:res.returnedAt,
   fresh:true
  };
 }
 if(res.matched===true&&fresh){
  return {
   status:'confirmed',
   verifiedOk:true,
   verifiedText:'已收到回传并确认到位',
   expectedText:spec.expectedText,
   actualText:res.actualText,
   sourceLabel:res.sourceLabel,
   returnedAt:res.returnedAt,
   fresh:true
  };
 }
 if(res.matched===true&&!fresh){
  return {
   status:'stale_match',
   verifiedOk:false,
   verifiedText:'状态已一致，未收到本次新回传',
   expectedText:spec.expectedText,
   actualText:res.actualText,
   sourceLabel:res.sourceLabel+'（旧读数）',
   returnedAt:res.returnedAt,
   fresh:false
  };
 }
 return {
  status:'mismatch',
  verifiedOk:false,
  verifiedText:fresh?'已回传但状态未变更':'暂未收到匹配的车端回传',
  expectedText:spec.expectedText,
  actualText:res.actualText,
  sourceLabel:res.sourceLabel+(fresh?'':'（待更新）'),
  returnedAt:res.returnedAt,
  fresh
 };
}
const ctrlCmdIco=(cmd,params={})=>{
 if(cmd==='actuate_trunk'&&params?.which_trunk==='front')return ctrlIco('frunk');
 if(cmd==='set_climate_keeper_mode'&&Number(params?.climate_keeper_mode)===2)return ctrlIco('paw');
 if(cmd==='set_climate_keeper_mode'&&Number(params?.climate_keeper_mode)===3)return ctrlIco('camp');
 return ctrlIco(ctrlCmdIcons[cmd]||'shield');
};
const faceUi={tab:'auto',enrollToken:'',profiles:[],enrolledCount:0,running:false,runSeq:0,stream:null,autoStartedView:'',samples:0,statusText:'',statusTone:''};
let faceApiPromise=null;
async function loadFaceApi(){
 if(!faceApiPromise){
  faceApiPromise=(async()=>{
   const mod=await import('/vendor/face/face-api.esm.js');
   const fa=mod.default||mod;
   if(fa.tf){
    let ready=false;
    for(const backend of ['webgl','cpu']){
     try{
      if(await fa.tf.setBackend(backend)){
       await fa.tf.ready();
       ready=true;
       break;
      }
     }catch{}
    }
    if(!ready&&fa.tf.ready)await fa.tf.ready();
   }
   await Promise.all([
    fa.nets.tinyFaceDetector.loadFromUri('/vendor/face/model'),
    fa.nets.faceLandmark68TinyNet.loadFromUri('/vendor/face/model'),
    fa.nets.faceRecognitionNet.loadFromUri('/vendor/face/model')
   ]);
   return fa;
  })().catch(err=>{faceApiPromise=null;throw err;});
 }
 return faceApiPromise;
}
function stopFaceCamera(){
 faceUi.runSeq++;
 faceUi.running=false;
 if(faceUi.stream){
  try{faceUi.stream.getTracks().forEach(t=>t.stop());}catch{}
  faceUi.stream=null;
 }
 document.querySelectorAll('#face-video').forEach(v=>{try{v.srcObject=null;}catch{}});
}
function updateFaceDom(root,statusText,tone='',stageCls=''){
 const rootEl=root||document;
 const st=rootEl.querySelector('#face-status-text');
 if(st&&statusText!=null){
  st.textContent=statusText;
  st.classList.toggle('is-ok',tone==='ok');
  st.classList.toggle('is-err',tone==='err');
 }
 const stage=rootEl.querySelector('#face-stage');
 if(stage){
  stage.classList.toggle('is-live',!!faceUi.stream);
  stage.classList.toggle('is-scanning',stageCls==='scanning');
  stage.classList.toggle('is-matched',stageCls==='matched');
  stage.classList.toggle('is-err',stageCls==='err');
 }
}
function drawFaceOverlay(canvas,video,det){
 if(!canvas||!video||!video.videoWidth)return;
 if(canvas.width!==video.videoWidth||canvas.height!==video.videoHeight){
  canvas.width=video.videoWidth;canvas.height=video.videoHeight;
 }
 const ctx=canvas.getContext('2d');
 ctx.clearRect(0,0,canvas.width,canvas.height);
 if(!det)return;
 const b=det.detection.box;
 ctx.strokeStyle='#38bdf8';ctx.lineWidth=2.5;
 ctx.strokeRect(b.x,b.y,b.width,b.height);
 const pts=det.landmarks?.positions||[];
 ctx.fillStyle='#6ee7b7';
 for(let i=0;i<pts.length;i+=2){
  ctx.beginPath();ctx.arc(pts[i].x,pts[i].y,1.8,0,Math.PI*2);ctx.fill();
 }
}
async function openFaceStream(root,runId){
 if(!navigator.mediaDevices?.getUserMedia)throw new Error('当前浏览器或访问协议不支持摄像头，请使用 HTTPS 现代浏览器');
 const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:640},height:{ideal:480}},audio:false});
 if(runId!==faceUi.runSeq){try{stream.getTracks().forEach(t=>t.stop());}catch{}return null;}
 faceUi.stream=stream;
 const video=(root||document).querySelector('#face-video');
 if(!video)return null;
 video.srcObject=stream;
 await new Promise(res=>{
  if(video.readyState>=1)return res();
  video.onloadedmetadata=()=>res();
 });
 await video.play();
 return video;
}
function sleepMs(ms){return new Promise(r=>setTimeout(r,ms));}
async function startFaceVerify(root,onUnlocked){
 stopFaceCamera();
 const runId=faceUi.runSeq;
 faceUi.running=true;
 const rootEl=root||document;
 updateFaceDom(rootEl,'正在请求摄像头并加载人脸模型…','','scanning');
 try{
  const [fa,video]=await Promise.all([loadFaceApi(),openFaceStream(rootEl,runId)]);
  if(!video||runId!==faceUi.runSeq)return;
  const canvas=rootEl.querySelector('#face-overlay');
  const opts=new fa.TinyFaceDetectorOptions({inputSize:320,scoreThreshold:0.48});
  let consecutive=0,fails=0;
  updateFaceDom(rootEl,'摄像头已开启，请正对取景框保持 1 秒…','','scanning');
  while(runId===faceUi.runSeq&&faceUi.running){
   const det=await fa.detectSingleFace(video,opts).withFaceLandmarks(true).withFaceDescriptor();
   if(runId!==faceUi.runSeq)return;
   drawFaceOverlay(canvas,video,det);
   if(!det){
    consecutive=0;
    updateFaceDom(rootEl,'未检测到清晰正面人脸，请对准圆框并保持光线充足','','scanning');
    await sleepMs(260);
    continue;
   }
   if(det.detection.box.width<video.videoWidth*0.16){
    consecutive=0;
    updateFaceDom(rootEl,'距离摄像头过远，请稍微靠近镜头','','scanning');
    await sleepMs(260);
    continue;
   }
   consecutive++;
   if(consecutive<2){
    updateFaceDom(rootEl,'已定位人脸，正在核验活体特征…','','scanning');
    await sleepMs(260);
    continue;
   }
   updateFaceDom(rootEl,'正在比对服务器人脸特征库…','','scanning');
   try{
    const res=await api('/api/control/face/verify',{method:'POST',body:JSON.stringify({descriptor:Array.from(det.descriptor)})});
    if(runId!==faceUi.runSeq)return;
    stopFaceCamera();
    state.controlUnlocked=true;
    updateFaceDom(rootEl,`识别通过：${res.label||'车主'}（相似度 ${res.similarity}%）`,'ok','matched');
    toast(`人脸识别通过（${res.label||'车主'} · 相似度 ${res.similarity}%）`);
    await sleepMs(350);
    if(onUnlocked)await onUnlocked(res);
    return;
   }catch(err){
    consecutive=0;fails++;
    updateFaceDom(rootEl,`${err.message||'人脸未匹配'}（第 ${fails}/6 次）`,'err','err');
    if(fails>=6){
     stopFaceCamera();
     updateFaceDom(rootEl,'多次未匹配，已暂停识别。请调整光线或点击重试','err','err');
     return;
    }
    await sleepMs(1100);
   }
  }
 }catch(err){
  stopFaceCamera();
  const msg=err?.name==='NotAllowedError'?'摄像头权限被拒绝，请在浏览器地址栏允许访问相机后重试':(err?.message||'无法启动摄像头进行人脸识别');
  updateFaceDom(rootEl,msg,'err','err');
 }
}
async function startFaceEnroll(root,onEnrolled){
 stopFaceCamera();
 const runId=faceUi.runSeq;
 faceUi.running=true;
 const rootEl=root||document;
 const label=(rootEl.querySelector('#face-enroll-label')?.value||'车主本人').trim()||'车主本人';
 const setSamplesUi=n=>{
  rootEl.querySelectorAll('[data-face-sample]').forEach((el,idx)=>{
   el.classList.toggle('is-done',idx<n);
   el.classList.toggle('is-active',idx===n);
  });
 };
 setSamplesUi(0);
 updateFaceDom(rootEl,'正在启动摄像头并加载录入模型…','','scanning');
 try{
  const [fa,video]=await Promise.all([loadFaceApi(),openFaceStream(rootEl,runId)]);
  if(!video||runId!==faceUi.runSeq)return;
  const canvas=rootEl.querySelector('#face-overlay');
  const opts=new fa.TinyFaceDetectorOptions({inputSize:320,scoreThreshold:0.52});
  const descriptors=[];
  while(runId===faceUi.runSeq&&faceUi.running&&descriptors.length<3){
   const det=await fa.detectSingleFace(video,opts).withFaceLandmarks(true).withFaceDescriptor();
   if(runId!==faceUi.runSeq)return;
   drawFaceOverlay(canvas,video,det);
   if(!det||det.detection.box.width<video.videoWidth*0.18){
    updateFaceDom(rootEl,!det?'请将面部正对圆框中央':'请再靠近摄像头一点点','','scanning');
    await sleepMs(260);
    continue;
   }
   const vec=Array.from(det.descriptor);
   if(descriptors.length>0){
    const prev=descriptors[descriptors.length-1];
    let diff=0;for(let i=0;i<vec.length;i++)diff+=Math.abs(vec[i]-prev[i]);
    if(diff<0.0005){await sleepMs(220);continue;}
   }
   descriptors.push(vec);
   setSamplesUi(descriptors.length);
   updateFaceDom(rootEl,`正在采集人脸特征（${descriptors.length}/3）…请保持微动正视`,'','scanning');
   await sleepMs(520);
  }
  if(runId!==faceUi.runSeq||descriptors.length<3)return;
  updateFaceDom(rootEl,'采集完成，正在加密保存至控制安全库…','','scanning');
  const res=await api('/api/control/face/enroll',{method:'POST',body:JSON.stringify({enroll_token:faceUi.enrollToken,label,descriptors})});
  if(runId!==faceUi.runSeq)return;
  stopFaceCamera();
  faceUi.enrollToken='';faceUi.tab='verify';
  faceUi.enrolledCount=res.enrolled_count||1;faceUi.profiles=res.profiles||[];
  state.controlUnlocked=true;
  updateFaceDom(rootEl,'人脸录入成功，已自动解锁控制中心！','ok','matched');
  toast(`人脸「${label}」录入成功，已自动解锁`);
  await sleepMs(380);
  if(onEnrolled)await onEnrolled(res);
 }catch(err){
  stopFaceCamera();
  updateFaceDom(rootEl,err?.name==='NotAllowedError'?'摄像头权限被拒绝，请允许相机访问后再试':(err?.message||'人脸录入失败'),'err','err');
 }
}
function renderFaceManageBlock(profiles=[]){
 const listHtml=profiles.length?`<div class="face-profile-list">${profiles.map(p=>`<div class="face-profile-row"><div class="face-profile-meta"><strong>${esc(p.label||'车主本人')}</strong><small>${fmt(p.sample_count||3,0)} 组特征 · 录入于 ${esc(when(p.created_at,true))}${p.last_used_at?' · 最近验证 '+esc(when(p.last_used_at,true)):''}</small></div><button type="button" class="button small-button" data-face-del="${p.id}">删除</button></div>`).join('')}</div>`:'<p class="small muted">当前暂无已录入人脸</p>';
 return `${listHtml}
  <div class="ctrl-field"><label for="face-enroll-label">新录入人脸名称</label><input id="face-enroll-label" type="text" maxlength="24" value="车主本人" placeholder="例如：车主本人 / 家人"></div>
  <div class="face-stage" id="face-stage"><video id="face-video" autoplay muted playsinline></video><canvas id="face-overlay"></canvas><div class="face-ring"></div><div class="face-stage-idle">${ctrlIco('faceId','is-lg')}<span>点击下方按钮开启摄像头采集人脸</span></div></div>
  <div class="face-sample-pills"><span class="task-step-pill" data-face-sample="1">样本 1/3</span><span class="task-step-pill" data-face-sample="2">样本 2/3</span><span class="task-step-pill" data-face-sample="3">样本 3/3</span></div>
  <div class="face-status-pill" id="face-status-text">密码验证已通过，可开始录入本人人脸</div>
  <div class="face-actions"><button type="button" class="button primary" id="face-enroll-start">${ctrlIco('faceId','is-sm')} 开启摄像头录入人脸</button>${profiles.length?`<button type="button" class="button small-button" id="face-tab-verify">返回人脸解锁</button>`:''}</div>`;
}
function renderControlLocked(title='远程控制中心已锁定',desc='进入专属控制页面、向车辆发送指令或升级授权前，请先完成人脸识别验证。',btn='开始人脸识别解锁',iconName='control'){
 const d=state.view==='automation'?state.autoData:state.controlData;
 const count=Number(d?.face_enrolled_count ?? faceUi.enrolledCount ?? 0);
 const profiles=d?.face_profiles ?? faceUi.profiles ?? [];
 faceUi.enrolledCount=count;faceUi.profiles=profiles;
 const mode=faceUi.enrollToken?'enroll_cam':(faceUi.tab==='manage'?'enroll_auth':(count>0?'verify':'enroll_auth'));
 let inner='';
 if(mode==='verify'){
  inner=`<div class="face-stage" id="face-stage"><video id="face-video" autoplay muted playsinline></video><canvas id="face-overlay"></canvas><div class="face-ring"></div><div class="face-stage-idle">${ctrlIco('faceId','is-lg')}<span>前置摄像头将自动启动进行人脸核验</span></div></div>
   <div class="face-status-pill" id="face-status-text">点击「${esc(btn)}」并对准镜头完成识别</div>
   <div class="face-actions"><button type="button" class="button primary" id="face-verify-start">${ctrlIco('faceId','is-sm')} ${esc(btn)}</button><button type="button" class="button small-button" id="face-tab-manage">${ctrlIco('key','is-sm')} 密码录入 / 管理人脸</button></div>`;
 }else if(mode==='enroll_cam'){
  inner=renderFaceManageBlock(profiles);
 }else{
  inner=`<form id="face-enroll-auth-form" class="ctrl-lock-form">
   <p class="small muted">${count===0?'系统尚未录入授权人脸。请先输入控制密码验证身份，再通过摄像头录入本人人脸。':'输入控制密码验证通过后，可新增人脸或删除已有授权人脸。'}</p>
   <label for="control-password">控制密码</label>
   <input id="control-password" name="password" type="password" inputmode="numeric" autocomplete="off" placeholder="请输入控制密码以授权录入人脸" required>
   <p id="control-unlock-error" class="error-text" role="alert"></p>
   <div class="face-actions"><button type="submit" class="button primary" id="control-unlock-btn">${ctrlIco('key','is-sm')} 验证密码并录入人脸</button>${count>0?`<button type="button" class="button small-button" id="face-tab-verify">返回人脸解锁</button>`:''}</div>
  </form>`;
 }
 return `<div class="ctrl-lock-wrap"><section class="ctrl-lock-card face-gate-card" id="control-lock-card"><div class="face-head-meta"><div class="ctrl-lock-head"><div class="ctrl-lock-icon" aria-hidden="true">${icon(iconName)}</div><div><span class="ctrl-lock-badge">人脸识别安全锁</span><h2>${esc(title)}</h2></div></div><span class="ctrl-pill ${count>0?'is-ok':'is-warn'}">${count>0?`已录入 ${count} 组人脸`:'未录入人脸'}</span></div><p>${esc(desc)}</p>${inner}</section></div>`;
}
async function openFaceManageModal(){
 stopFaceCamera();
 const dlg=$('#detail-dialog'),eb=$('#detail-eyebrow'),ttl=$('#detail-title'),body=$('#detail-body');
 if(!dlg)return;
 let fs={enrolled_count:0,profiles:[]};
 try{fs=await api('/api/control/face/status');}catch{}
 faceUi.enrolledCount=fs.enrolled_count||0;faceUi.profiles=fs.profiles||[];
 eb.textContent='FACE SECURITY MANAGEMENT';ttl.textContent='人脸安全管理';
 const renderModal=()=>{
  if(faceUi.enrollToken){
   body.innerHTML=`<div class="ctrl-confirm-box">${renderFaceManageBlock(faceUi.profiles)}</div>`;
   const vBtn=body.querySelector('#face-tab-verify');if(vBtn)vBtn.hidden=true;
  }else{
   body.innerHTML=`<form id="face-modal-auth-form" class="ctrl-lock-form"><p class="small muted">当前已录入 ${faceUi.enrolledCount} 组人脸。修改或新增人脸需先验证控制密码。</p><label for="face-modal-pwd">控制密码</label><input id="face-modal-pwd" type="password" inputmode="numeric" autocomplete="off" placeholder="请输入控制密码" required><p id="face-modal-err" class="error-text" role="alert"></p><div class="ctrl-confirm-actions"><button type="button" class="button small-button" id="face-modal-close">关闭</button><button type="submit" class="button primary">验证密码并管理</button></div></form>`;
  }
 };
 renderModal();
 dlg.showModal();
 body.onclick=async e=>{
  if(e.target.closest('#face-modal-close')){dlg.close();return;}
  if(e.target.closest('#face-enroll-start')){
   await startFaceEnroll(body,async ()=>{dlg.close();if(state.view==='automation')await loadAutomationView(state.epoch,true);else await loadControlView(state.epoch,true);});
   return;
  }
  const delBtn=e.target.closest('[data-face-del]');
  if(delBtn){
   const id=Number(delBtn.dataset.faceDel);
   try{
    const res=await api('/api/control/face/delete',{method:'POST',body:JSON.stringify({id,enroll_token:faceUi.enrollToken})});
    faceUi.enrolledCount=res.enrolled_count||0;faceUi.profiles=res.profiles||[];
    toast('已删除该人脸档案');
    if(faceUi.enrolledCount===0){
     state.controlUnlocked=false;dlg.close();
     if(state.view==='automation')await loadAutomationView(state.epoch,true);else await loadControlView(state.epoch,true);
    }else renderModal();
   }catch(err){toast(err.message||'删除失败');}
  }
 };
 body.onsubmit=async e=>{
  if(e.target.id!=='face-modal-auth-form')return;
  e.preventDefault();
  const pwd=body.querySelector('#face-modal-pwd')?.value||'',err=body.querySelector('#face-modal-err');
  if(err)err.textContent='';
  try{
   const res=await api('/api/control/face/enroll-auth',{method:'POST',body:JSON.stringify({password:pwd})});
   faceUi.enrollToken=res.enroll_token||'';
   const st=await api('/api/control/face/status');
   faceUi.enrolledCount=st.enrolled_count||0;faceUi.profiles=st.profiles||[];
   renderModal();
  }catch(ex){if(err)err.textContent=ex.message||'控制密码不正确';}
 };
}
function hhmmMinutes(val,fallback){
 const [h,m]=String(val||'').split(':').map(Number);
 return Number.isFinite(h)&&Number.isFinite(m)?Math.max(0,Math.min(1439,h*60+m)):fallback;
}
function renderControlCarStage(d,car){
 const t=d.telemetry||{},l=d.latest||{},doors=t.doors||{},hvacOn=t.hvac_on===true,sentry=t.sentry_mode===true,locked=t.locked===true,port=t.charge_port_open===true;
 const ft=!!doors.ft,rt=!!doors.rt;
 const tempTxt=t.driver_temp!=null?`${fmt(t.driver_temp)}°C`:(l.inside_temp!=null?`${fmt(l.inside_temp)}°C`:'待机');
 const socTxt=l.battery_level!=null?`${fmt(l.battery_level,0)}%`:'—';
 const rangeTxt=l.rated_battery_range_km!=null?`${fmt(l.rated_battery_range_km,0)} km`:'—';
 const inTxt=l.inside_temp!=null?`${fmt(l.inside_temp)}°C`:'—';
 const outTxt=l.outside_temp!=null?`${fmt(l.outside_temp)}°C`:'—';
 const busy=state.controlBusy,isBusy=(cmd,p={})=>busy&&busy.key===(cmd+':'+JSON.stringify(p));
 return `<div class="ctrl-car-stage">
  ${busy?'<div class="ctrl-stage-pulse"></div>':''}
  <div class="ctrl-car-caption"><span>${ctrlIco('nav','is-sm')} 车身热点触控</span><span>${esc(carTitle(car))}</span></div>
  <div class="ctrl-car-canvas">
   <svg viewBox="0 0 280 340" aria-hidden="true">
    <defs>
     <linearGradient id="c2d-body" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3c4452"/><stop offset="40%" stop-color="#1c2029"/><stop offset="100%" stop-color="#07090d"/></linearGradient>
     <linearGradient id="c2d-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#223142"/><stop offset="55%" stop-color="#0c131d"/><stop offset="100%" stop-color="#1b2838"/></linearGradient>
     <linearGradient id="c2d-seat" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#2c3340"/><stop offset="100%" stop-color="#151922"/></linearGradient>
    </defs>
    <ellipse cx="140" cy="170" rx="92" ry="148" fill="none" stroke="${sentry?'#e82127':hvacOn?'#38bdf8':'#334155'}" stroke-opacity="0.48" stroke-width="1.5" stroke-dasharray="6 5"/>
    <rect x="65" y="66" width="13" height="38" rx="4" fill="#0d1015" stroke="#475569"/><rect x="202" y="66" width="13" height="38" rx="4" fill="#0d1015" stroke="#475569"/>
    <rect x="65" y="232" width="13" height="40" rx="4" fill="#0d1015" stroke="#475569"/><rect x="202" y="232" width="13" height="40" rx="4" fill="#0d1015" stroke="#475569"/>
    <path d="M 92 26 C 114 19, 166 19, 188 26 C 200 32, 206 50, 206 72 C 209 86, 209 102, 205 114 L 205 224 C 209 238, 210 258, 205 276 C 203 300, 196 316, 184 321 C 164 327, 116 327, 96 321 C 84 316, 77 300, 75 276 C 70 258, 71 238, 75 224 L 75 114 C 71 102, 71 86, 74 72 C 74 50, 80 32, 92 26 Z" fill="url(#c2d-body)" stroke="#64748b" stroke-width="1.3"/>
    <path d="M 94 31 C 114 24, 166 24, 186 31 L 180 77 L 100 77 Z" fill="${ft?'rgba(245,158,11,0.28)':'none'}" stroke="${ft?'#f59e0b':'#334155'}" stroke-width="1.2"/>
    <path d="M 96 277 L 184 277 L 180 316 C 160 321, 120 321, 100 316 Z" fill="${rt?'rgba(245,158,11,0.28)':'none'}" stroke="${rt?'#f59e0b':'#334155'}" stroke-width="1.2"/>
    <path d="M 96 82 C 118 75, 162 75, 184 82 L 190 122 C 160 116, 120 116, 90 122 Z" fill="url(#c2d-glass)" stroke="#3e4b5c"/>
    <rect x="92" y="125" width="96" height="98" rx="14" fill="url(#c2d-glass)" stroke="#364252"/>
    <path d="M 94 227 L 186 227 L 178 272 C 156 278, 124 278, 102 272 Z" fill="url(#c2d-glass)" stroke="#3e4b5c"/>
    <g opacity="0.8">
     <rect x="102" y="137" width="24" height="33" rx="6" fill="url(#c2d-seat)" stroke="#94a3b8" stroke-width="0.5"/>
     <rect x="154" y="137" width="24" height="33" rx="6" fill="url(#c2d-seat)" stroke="#94a3b8" stroke-width="0.5"/>
     <rect x="101" y="183" width="78" height="32" rx="8" fill="url(#c2d-seat)" stroke="#94a3b8" stroke-width="0.5"/>
    </g>
    <path d="M 84 42 C 88 32, 98 27, 109 27 M 196 42 C 192 32, 182 27, 171 27" fill="none" stroke="${!locked?'#f8fafc':'#64748b'}" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M 83 305 C 87 314, 98 318, 111 318 M 197 305 C 193 314, 182 318, 169 318" fill="none" stroke="${!locked?'#ef4444':'#7f1d1d'}" stroke-width="2.8" stroke-linecap="round"/>
    <rect x="70" y="271" width="6" height="15" rx="2" fill="${port?'#34d399':'#2b313b'}" stroke="${port?'#6ee7b7':'#4b5563'}"/>
    ${sentry?'<circle cx="140" cy="104" r="4.5" fill="#e82127"/>':''}
    ${hvacOn?'<ellipse cx="140" cy="170" rx="30" ry="38" fill="#38bdf8" opacity="0.16"/>':''}
   </svg>
   <button type="button" class="ctrl-hotspot ${ft?'is-warn':''} ${isBusy('actuate_trunk',{which_trunk:'front'})?'is-task-busy':''}" style="left:50%;top:11%" data-ctrl-cmd="actuate_trunk" data-ctrl-params='{"which_trunk":"front"}' data-ctrl-confirm="确认要远程弹开前备箱吗？前备箱开启后需手动合上。">${ctrlIco(isBusy('actuate_trunk',{which_trunk:'front'})?'loader':'frunk','is-sm'+(isBusy('actuate_trunk',{which_trunk:'front'})?' ctrl-spin':''))} 前备箱</button>
   <button type="button" class="ctrl-hotspot ${isBusy('flash_lights')?'is-task-busy':''}" style="left:19%;top:16%" data-ctrl-cmd="flash_lights" data-ctrl-params="{}">${ctrlIco(isBusy('flash_lights')?'loader':'light','is-sm'+(isBusy('flash_lights')?' ctrl-spin':''))} 闪灯</button>
   <button type="button" class="ctrl-hotspot ${locked?'is-active':'is-warn'} ${isBusy(locked?'door_unlock':'door_lock')?'is-task-busy':''}" style="left:50%;top:36%" data-ctrl-cmd="${locked?'door_unlock':'door_lock'}" data-ctrl-params="{}" ${locked?'data-ctrl-confirm="确认要远程解锁车门吗？"':''}>${ctrlIco(isBusy(locked?'door_unlock':'door_lock')?'loader':(locked?'lock':'unlock'),'is-sm'+(isBusy(locked?'door_unlock':'door_lock')?' ctrl-spin':''))} ${locked?'已锁车':'未锁车'}</button>
   <button type="button" class="ctrl-hotspot ${hvacOn?'is-active':''} ${isBusy(hvacOn?'auto_conditioning_stop':'auto_conditioning_start')?'is-task-busy':''}" style="left:50%;top:57%" data-ctrl-cmd="${hvacOn?'auto_conditioning_stop':'auto_conditioning_start'}" data-ctrl-params="{}">${ctrlIco(isBusy(hvacOn?'auto_conditioning_stop':'auto_conditioning_start')?'loader':'ac','is-sm'+(isBusy(hvacOn?'auto_conditioning_stop':'auto_conditioning_start')?' ctrl-spin':''))} 空调 ${esc(tempTxt)}</button>
   <button type="button" class="ctrl-hotspot ${port?'is-active':''} ${isBusy(port?'charge_port_door_close':'charge_port_door_open')?'is-task-busy':''}" style="left:15%;top:80%" data-ctrl-cmd="${port?'charge_port_door_close':'charge_port_door_open'}" data-ctrl-params="{}">${ctrlIco(isBusy(port?'charge_port_door_close':'charge_port_door_open')?'loader':'port','is-sm'+(isBusy(port?'charge_port_door_close':'charge_port_door_open')?' ctrl-spin':''))} 充电口</button>
   <button type="button" class="ctrl-hotspot ${rt?'is-warn':''} ${isBusy('actuate_trunk',{which_trunk:'rear'})?'is-task-busy':''}" style="left:50%;top:90%" data-ctrl-cmd="actuate_trunk" data-ctrl-params='{"which_trunk":"rear"}' data-ctrl-confirm="确认要开启或关闭后备箱吗？">${ctrlIco(isBusy('actuate_trunk',{which_trunk:'rear'})?'loader':'trunk','is-sm'+(isBusy('actuate_trunk',{which_trunk:'rear'})?' ctrl-spin':''))} 后备箱</button>
  </div>
  <div class="ctrl-stage-hud">
   <div class="ctrl-hud-item">${ctrlIco('battery','is-sm')}<div class="ctrl-hud-meta"><strong>${esc(socTxt)}</strong><span>电量</span></div></div>
   <div class="ctrl-hud-item">${ctrlIco('bolt','is-sm')}<div class="ctrl-hud-meta"><strong>${esc(rangeTxt)}</strong><span>表显续航</span></div></div>
   <div class="ctrl-hud-item">${ctrlIco('thermo','is-sm')}<div class="ctrl-hud-meta"><strong>${esc(inTxt)}</strong><span>车内</span></div></div>
   <div class="ctrl-hud-item">${ctrlIco('sun','is-sm')}<div class="ctrl-hud-meta"><strong>${esc(outTxt)}</strong><span>车外</span></div></div>
  </div>
 </div>`;
}
function renderControlView(){
 const d=state.controlData;
 if(!d||!d.unlocked)return renderControlLocked();
 const car=currentCar(),t=d.telemetry||{},l=d.latest||{},st=d.state?.state||'unknown';
 const drvTemp=Number(t.driver_temp??22),pasTemp=Number(t.passenger_temp??22),socLim=Number(t.charge_limit_soc??80);
 const latVal=l.latitude??31.23,lonVal=l.longitude??121.47;
 const locked=t.locked===true,hvacOn=t.hvac_on===true,sentry=t.sentry_mode===true,port=t.charge_port_open===true;
 const tab=state.controlTab||'security',selSeat=Number(state.controlSeat||0),busy=state.controlBusy;
 const oauthNeeded=!d.has_vehicle_cmds||!d.has_charging_cmds;
 const last=state.controlLastResult;
 const cmdBtn=(cmd,label,params={},cls='',confirmMsg='')=>{const k=cmd+':'+JSON.stringify(params||{});const isRun=busy&&busy.key===k;return `<button type="button" class="ctrl-btn ${cls} ${isRun?'is-task-busy':''}" data-ctrl-cmd="${cmd}" data-ctrl-params="${esc(JSON.stringify(params))}" ${confirmMsg?`data-ctrl-confirm="${esc(confirmMsg)}"`:''} ${busy?'disabled':''}>${isRun?ctrlIco('loader','ctrl-spin'):ctrlCmdIco(cmd,params)}<span>${esc(isRun?'执行中…':label)}</span></button>`;};
 const cardHead=(icoName,badgeCls,title,statusText='',statusCls='')=>`<div class="ctrl-card-head"><div class="ctrl-card-title"><span class="ctrl-card-badge ${badgeCls}">${ctrlIco(icoName)}</span><h3>${esc(title)}</h3></div>${statusText?`<span class="ctrl-card-status ${statusCls}">${esc(statusText)}</span>`:''}</div>`;
 const tabsHtml=[
  ['security','常用与安全','shield'],
  ['climate','空调与座舱','ac'],
  ['charging','充电与日程','bolt'],
  ['vehicle','影音与系统','media']
 ].map(([k,n,ico])=>`<button type="button" class="ctrl-tab ${tab===k?'active':''}" data-ctrl-tab="${k}">${ctrlIco(ico,'is-sm')}<span>${n}</span></button>`).join('');

 let body='';
 if(tab==='security'){
  body=`<div class="ctrl-grid">
   <section class="panel ctrl-card">${cardHead('lock','is-sec','门锁与车窗控制',locked?'已锁车':'未锁车',locked?'is-ok':'is-warn')}<div class="ctrl-btn-grid">
    ${cmdBtn('door_lock','锁车门',{},locked?'is-ok':'')}
    ${cmdBtn('door_unlock','解锁车门',{},'is-danger','确认要远程解锁车门吗？')}
    ${cmdBtn('actuate_trunk','开关后备箱',{which_trunk:'rear'},'is-accent','确认要开启或关闭后备箱吗？')}
    ${cmdBtn('actuate_trunk','弹开前备箱',{which_trunk:'front'},'is-danger','确认要远程弹开前备箱吗？前备箱开启后需手动合上。')}
    ${cmdBtn('window_control','车窗通风',{command:'vent'})}
    ${cmdBtn('window_control','一键关窗',{command:'close'},'is-accent','确认要关闭全部车窗吗？将自动附带车辆当前坐标用于安全校验。')}
   </div></section>
   <section class="panel ctrl-card">${cardHead('sentry','is-sec','哨兵、寻车与外放音效',sentry?'哨兵开启':'未开启',sentry?'is-ok':'')}<div class="ctrl-btn-grid">
    ${cmdBtn('set_sentry_mode','开启哨兵',{on:true},sentry?'is-ok':'is-accent')}
    ${cmdBtn('set_sentry_mode','关闭哨兵',{on:false})}
    ${cmdBtn('flash_lights','闪灯寻车')}
    ${cmdBtn('honk_horn','鸣笛寻车')}
   </div><form class="ctrl-form-row" data-ctrl-form="remote_boombox"><div class="ctrl-field"><label for="ctrl-boombox">外放扬声器音效</label><select id="ctrl-boombox" name="sound"><option value="0">趣味随机音效</option><option value="2000">定位提示音</option></select></div><button type="submit" class="ctrl-btn is-accent" ${busy?'disabled':''}>${ctrlIco('speaker')}<span>播放音效</span></button></form></section>
   <section class="panel ctrl-card is-wide">${cardHead('gauge','is-sec','车速限制上限（公英里自动换算）','高速预设')}
    <form class="ctrl-slider-box" data-ctrl-form="speed_limit_set_limit">
     <div class="ctrl-slider-head"><label for="ctrl-limit-mph">目标限速</label><div class="ctrl-slider-readout"><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-limit-mph" data-step="-5">−</button><span class="ctrl-slider-val" data-ctrl-readout="speed">120 km/h</span><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-limit-mph" data-step="5">+</button></div></div>
     <input id="ctrl-limit-mph" class="ctrl-range" name="limit_mph" type="range" min="50" max="120" step="1" value="75" data-ctrl-bind="speed">
     <div class="ctrl-form-row" style="justify-content:space-between">
      <div class="ctrl-presets"><button type="button" class="ctrl-chip" data-ctrl-preset="#ctrl-limit-mph" data-val="50">80 km/h (50 mph)</button><button type="button" class="ctrl-chip" data-ctrl-preset="#ctrl-limit-mph" data-val="62">100 km/h (62 mph)</button><button type="button" class="ctrl-chip is-active" data-ctrl-preset="#ctrl-limit-mph" data-val="75">120 km/h (75 mph)</button><button type="button" class="ctrl-chip" data-ctrl-preset="#ctrl-limit-mph" data-val="87">140 km/h (87 mph)</button></div>
      <button type="submit" class="ctrl-btn is-accent" ${busy?'disabled':''}>${ctrlIco('gauge')}<span>设置限速上限</span></button>
     </div>
    </form>
    <details class="ctrl-fold"><summary><span>${ctrlIco('key','is-sm')} 高级安防与密码设置（代客模式 / 驾驶 PIN / 限速开关 / 远程启动）</span><span>▾</span></summary><div class="ctrl-fold-body">
     <div class="ctrl-btn-grid">${cmdBtn('remote_start_drive','远程免钥匙启动',{},'is-danger','确认要远程启动车辆吗？开启后短时间内无需钥匙即可挂挡行驶。')}${cmdBtn('guest_mode','开启访客模式',{enable:true},'','确认要开启访客模式吗？')}${cmdBtn('guest_mode','关闭访客模式',{enable:false})}</div>
     <form class="ctrl-form-row" data-ctrl-form="valet"><div class="ctrl-field"><label for="ctrl-valet-pin">代客四位数字密码</label><input id="ctrl-valet-pin" name="password" maxlength="4" inputmode="numeric" placeholder="四位数字（开启时可填）"></div><button type="button" class="ctrl-btn is-accent" data-ctrl-valet="on" ${busy?'disabled':''}>${ctrlIco('shield')}<span>开启代客</span></button><button type="button" class="ctrl-btn" data-ctrl-valet="off" ${busy?'disabled':''}><span>关闭代客</span></button>${cmdBtn('reset_valet_pin','清除代客密码',{},'is-danger','确认清除代客密码吗？')}</form>
     <form class="ctrl-form-row" data-ctrl-form="pin_drive"><div class="ctrl-field"><label for="ctrl-drive-pin">驾驶四位数字密码</label><input id="ctrl-drive-pin" name="password" maxlength="4" inputmode="numeric" placeholder="四位数字密码" required></div><button type="button" class="ctrl-btn is-danger" data-ctrl-pindrive="on" ${busy?'disabled':''}>${ctrlIco('key')}<span>开启驾驶密码</span></button><button type="button" class="ctrl-btn" data-ctrl-pindrive="off" ${busy?'disabled':''}><span>关闭驾驶密码</span></button>${cmdBtn('reset_pin_to_drive_pin','重置驾驶密码',{},'is-danger','确认重置驾驶密码吗？')}</form>
     <form class="ctrl-form-row" data-ctrl-form="speed_pin"><div class="ctrl-field"><label for="ctrl-speed-pin">限速四位数字密码</label><input id="ctrl-speed-pin" name="pin" maxlength="4" inputmode="numeric" placeholder="四位数字密码" required></div><button type="button" class="ctrl-btn is-danger" data-ctrl-speedpin="activate" ${busy?'disabled':''}>${ctrlIco('shield')}<span>开启限速</span></button><button type="button" class="ctrl-btn" data-ctrl-speedpin="deactivate" ${busy?'disabled':''}><span>关闭限速</span></button><button type="button" class="ctrl-btn is-danger" data-ctrl-speedpin="clear" ${busy?'disabled':''}>${ctrlIco('x')}<span>清除密码</span></button></form>
    </div></details>
   </section>
  </div>`;
 }else if(tab==='climate'){
  const seatMeta=[[0,'主驾座椅','前排左'],[1,'副驾座椅','前排右'],[2,'后排左侧','后排左'],[4,'后排中间','后排中'],[5,'后排右侧','后排右']];
  const seatBtn=([id,name,pos])=>`<button type="button" class="ctrl-seat-btn ${selSeat===id?'active':''}" data-ctrl-seat="${id}">${ctrlIco('seat','is-sm')}<span>${name}</span><small>${pos}</small></button>`;
  body=`<div class="ctrl-grid">
   <section class="panel ctrl-card">${cardHead('thermo','','双区空调温度调节',`${fmt(drvTemp)}°C / ${fmt(pasTemp)}°C`,hvacOn?'is-on':'')}
    <form class="ctrl-form-stack" data-ctrl-form="set_temps">
     <div class="ctrl-slider-box">
      <div class="ctrl-slider-head"><label for="ctrl-dtemp">主驾温度</label><div class="ctrl-slider-readout"><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-dtemp" data-step="-0.5">−</button><span class="ctrl-slider-val" data-ctrl-readout="dtemp">${fmt(drvTemp)}°C</span><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-dtemp" data-step="0.5">+</button></div></div>
      <input id="ctrl-dtemp" class="ctrl-range" name="driver_temp" type="range" min="15" max="28" step="0.5" value="${esc(String(drvTemp))}" data-ctrl-bind="dtemp">
      <div class="ctrl-slider-head"><label for="ctrl-ptemp">副驾温度</label><div class="ctrl-slider-readout"><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-ptemp" data-step="-0.5">−</button><span class="ctrl-slider-val" data-ctrl-readout="ptemp">${fmt(pasTemp)}°C</span><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-ptemp" data-step="0.5">+</button></div></div>
      <input id="ctrl-ptemp" class="ctrl-range" name="passenger_temp" type="range" min="15" max="28" step="0.5" value="${esc(String(pasTemp))}" data-ctrl-bind="ptemp">
     </div>
     <div class="ctrl-form-row" style="justify-content:space-between">
      <div class="ctrl-presets">${[18,20,22,24,26].map(tp=>`<button type="button" class="ctrl-chip ${drvTemp===tp&&pasTemp===tp?'is-active':''}" data-ctrl-temp-sync="${tp}">${tp}°C</button>`).join('')}</div>
      <button type="submit" class="ctrl-btn is-accent" ${busy?'disabled':''}>${ctrlIco('thermo')}<span>应用温度</span></button>
     </div>
    </form>
   </section>
   <section class="panel ctrl-card">${cardHead('ac','','空调模式与座舱守护',hvacOn?'空调运行中':'已关闭',hvacOn?'is-on':'')}<div class="ctrl-btn-grid">
    ${cmdBtn('auto_conditioning_start','开启空调',{},hvacOn?'is-on':'is-accent')}
    ${cmdBtn('auto_conditioning_stop','关闭空调')}
    ${cmdBtn('set_climate_keeper_mode','保持空调',{climate_keeper_mode:1},'is-accent')}
    ${cmdBtn('set_climate_keeper_mode','宠物模式',{climate_keeper_mode:2},'is-accent')}
    ${cmdBtn('set_climate_keeper_mode','露营模式',{climate_keeper_mode:3},'is-accent')}
    ${cmdBtn('set_climate_keeper_mode','关闭保持',{climate_keeper_mode:0})}
    ${cmdBtn('set_preconditioning_max','开启最大除霜',{on:true,manual_override:true})}
    ${cmdBtn('set_preconditioning_max','关闭最大除霜',{on:false,manual_override:true})}
    ${cmdBtn('set_bioweapon_mode','开启生化模式',{on:true,manual_override:true})}
    ${cmdBtn('set_bioweapon_mode','关闭生化模式',{on:false,manual_override:true})}
   </div></section>
   <section class="panel ctrl-card">${cardHead('seat','','图形化座椅加热与通风','点选座位')}
    <div class="ctrl-seat-cabin">
     <div class="ctrl-seat-row is-front">${seatBtn(seatMeta[0])}${seatBtn(seatMeta[1])}</div>
     <div class="ctrl-seat-row is-rear">${seatBtn(seatMeta[2])}${seatBtn(seatMeta[3])}${seatBtn(seatMeta[4])}</div>
    </div>
    <div class="ctrl-level-row">${[[0,'关闭'],[1,'一档'],[2,'二档'],[3,'三档']].map(([lv,lb])=>`<button type="button" class="ctrl-btn ${lv?'is-accent':''}" data-ctrl-seat-level="${lv}" ${busy?'disabled':''}>${ctrlIco(lv?'flame':'x','is-sm')}<span>${lb}加热</span></button>`).join('')}</div>
    <div class="ctrl-form-row" style="justify-content:space-between">
     <form class="ctrl-form-row" data-ctrl-form="remote_seat_cooler_request" style="flex:1"><div class="ctrl-field"><label for="ctrl-seat-c">前排通风</label><select id="ctrl-seat-c" name="seat_position"><option value="1">主驾座椅</option><option value="2">副驾座椅</option></select></div><div class="ctrl-field"><label for="ctrl-seat-cl">挡位</label><select id="ctrl-seat-cl" name="seat_cooler_level"><option value="0">关闭</option><option value="1">一档</option><option value="2">二档</option><option value="3" selected>三档</option></select></div><button type="submit" class="ctrl-btn" ${busy?'disabled':''}>${ctrlIco('ac')}<span>设置通风</span></button></form>
    </div>
    <form class="ctrl-form-row" data-ctrl-form="auto_seat"><div class="ctrl-field"><label for="ctrl-seat-a">自动座椅</label><select id="ctrl-seat-a" name="auto_seat_position"><option value="1">主驾座椅</option><option value="2">副驾座椅</option></select></div><button type="button" class="ctrl-btn is-accent" data-ctrl-autoseat="on" ${busy?'disabled':''}>${ctrlIco('seat')}<span>开启自动</span></button><button type="button" class="ctrl-btn" data-ctrl-autoseat="off" ${busy?'disabled':''}><span>关闭自动</span></button></form>
   </section>
   <section class="panel ctrl-card">${cardHead('wheel','','方向盘加热与过热保护','座舱舒适')}
    <div class="ctrl-btn-grid">
     ${cmdBtn('remote_steering_wheel_heater_request','开启方向盘加热',{on:true},'is-accent')}
     ${cmdBtn('remote_steering_wheel_heater_request','关闭方向盘加热',{on:false})}
     ${cmdBtn('remote_steering_wheel_heat_level_request','加热关闭',{level:0})}
     ${cmdBtn('remote_steering_wheel_heat_level_request','加热低档',{level:1})}
     ${cmdBtn('remote_steering_wheel_heat_level_request','加热高档',{level:3},'is-accent')}
    </div>
    <form class="ctrl-form-stack" data-ctrl-form="cop">
     <div class="ctrl-form-row"><label class="ctrl-check"><input type="checkbox" id="ctrl-cop-fan">仅使用风扇通风</label><button type="button" class="ctrl-btn is-accent" data-ctrl-cop="on" ${busy?'disabled':''}>${ctrlIco('flame')}<span>开启过热保护</span></button><button type="button" class="ctrl-btn" data-ctrl-cop="off" ${busy?'disabled':''}><span>关闭过热保护</span></button></div>
     <div class="ctrl-btn-grid">${cmdBtn('set_cop_temp','触发温度 30°C',{cop_temp:0})}${cmdBtn('set_cop_temp','触发温度 35°C',{cop_temp:1})}${cmdBtn('set_cop_temp','触发温度 40°C',{cop_temp:2})}</div>
    </form>
   </section>
  </div>`;
 }else if(tab==='charging'){
  body=`<div class="ctrl-grid">
   <section class="panel ctrl-card">${cardHead('port','is-chg','充电启停与充电口',port?'充电口已开启':'充电口关闭',port?'is-ok':'')}<div class="ctrl-btn-grid">
    ${cmdBtn('charge_start','开始充电',{},'is-accent')}
    ${cmdBtn('charge_stop','停止充电')}
    ${cmdBtn('charge_port_door_open','打开充电口',{},port?'is-ok':'is-accent')}
    ${cmdBtn('charge_port_door_close','关闭充电口')}
    ${cmdBtn('charge_standard','日常充电模式')}
    ${cmdBtn('charge_max_range','长途满电模式')}
   </div></section>
   <section class="panel ctrl-card">${cardHead('battery','is-chg','充电上限与交流电流',`${fmt(socLim,0)}%`,'is-ok')}
    <form class="ctrl-slider-box" data-ctrl-form="set_charge_limit">
     <div class="ctrl-slider-head"><label for="ctrl-soc-limit">充电上限</label><div class="ctrl-slider-readout"><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-soc-limit" data-step="-5">−</button><span class="ctrl-slider-val" data-ctrl-readout="soc">${esc(String(socLim))}%</span><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-soc-limit" data-step="5">+</button></div></div>
     <input id="ctrl-soc-limit" class="ctrl-range" name="percent" type="range" min="50" max="100" step="1" value="${esc(String(socLim))}" data-ctrl-bind="soc">
     <div class="ctrl-form-row" style="justify-content:space-between"><div class="ctrl-presets">${[70,80,90,100].map(p=>`<button type="button" class="ctrl-chip ${socLim===p?'is-active':''}" data-ctrl-preset="#ctrl-soc-limit" data-val="${p}">${p}%</button>`).join('')}</div><button type="submit" class="ctrl-btn is-accent" ${busy?'disabled':''}>${ctrlIco('battery')}<span>设置上限</span></button></div>
    </form>
    <form class="ctrl-slider-box" data-ctrl-form="set_charging_amps">
     <div class="ctrl-slider-head"><label for="ctrl-amps">充电电流</label><div class="ctrl-slider-readout"><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-amps" data-step="-1">−</button><span class="ctrl-slider-val" data-ctrl-readout="amps">16 A</span><button type="button" class="ctrl-step-btn" data-ctrl-step="#ctrl-amps" data-step="1">+</button></div></div>
     <input id="ctrl-amps" class="ctrl-range" name="charging_amps" type="range" min="1" max="48" step="1" value="16" data-ctrl-bind="amps">
     <div class="ctrl-form-row" style="justify-content:space-between"><div class="ctrl-presets">${[8,16,24,32].map(a=>`<button type="button" class="ctrl-chip ${a===16?'is-active':''}" data-ctrl-preset="#ctrl-amps" data-val="${a}">${a} A</button>`).join('')}</div><button type="submit" class="ctrl-btn is-accent" ${busy?'disabled':''}>${ctrlIco('bolt')}<span>设置电流</span></button></div>
    </form>
   </section>
   <section class="panel ctrl-card">${cardHead('clock','is-chg','预约定时充电','每日循环')}<form class="ctrl-form-stack" data-ctrl-form="sched_charge">
    <div class="ctrl-form-row"><label class="ctrl-check"><input type="checkbox" name="enable" checked>启用定时充电</label><div class="ctrl-field"><label for="ctrl-sc-time">开始时间</label><input id="ctrl-sc-time" name="time" type="time" value="23:00"></div><button type="submit" class="ctrl-btn is-accent" ${busy?'disabled':''}>${ctrlIco('clock')}<span>应用定时充电</span></button></div>
   </form></section>
   <section class="panel ctrl-card">${cardHead('clock','is-chg','预约按时出发','预热与谷电')}<form class="ctrl-form-stack" data-ctrl-form="sched_dep">
    <div class="ctrl-form-row"><label class="ctrl-check"><input type="checkbox" name="enable" checked>启用按时出发</label><label class="ctrl-check"><input type="checkbox" name="preconditioning" checked>座舱预热</label><label class="ctrl-check"><input type="checkbox" name="off_peak">仅谷电时段</label></div>
    <div class="ctrl-form-row"><div class="ctrl-field"><label for="ctrl-dep-time">出发时间</label><input id="ctrl-dep-time" name="departure_time" type="time" value="08:00"></div><div class="ctrl-field"><label for="ctrl-peak-end">谷电结束</label><input id="ctrl-peak-end" name="off_peak_end" type="time" value="06:00"></div><button type="submit" class="ctrl-btn is-accent" ${busy?'disabled':''}>${ctrlIco('clock')}<span>应用按时出发</span></button></div>
   </form></section>
  </div>`;
 }else{
  body=`<div class="ctrl-grid">
   <section class="panel ctrl-card is-wide">${cardHead('media','is-veh','车机多媒体遥控器','媒体控制')}<div class="ctrl-media-bar">
    <button type="button" class="ctrl-media-btn" data-ctrl-cmd="media_volume_down" data-ctrl-params="{}" ${busy?'disabled':''}>${ctrlIco('volDown')} 音量 −</button>
    <button type="button" class="ctrl-media-btn" data-ctrl-cmd="media_prev_track" data-ctrl-params="{}" ${busy?'disabled':''}>${ctrlIco('prev')} 上一曲</button>
    <button type="button" class="ctrl-media-btn is-play" data-ctrl-cmd="media_toggle_playback" data-ctrl-params="{}" ${busy?'disabled':''}>${ctrlIco('play')} 播放 / 暂停</button>
    <button type="button" class="ctrl-media-btn" data-ctrl-cmd="media_next_track" data-ctrl-params="{}" ${busy?'disabled':''}>下一曲 ${ctrlIco('next')}</button>
    <button type="button" class="ctrl-media-btn" data-ctrl-cmd="media_volume_up" data-ctrl-params="{}" ${busy?'disabled':''}>${ctrlIco('volUp')} 音量 +</button>
   </div></section>
   <section class="panel ctrl-card">${cardHead('nav','is-veh','发送地址与坐标到导航','车机导航')}<div class="ctrl-form-stack">
    <form class="ctrl-form-row" data-ctrl-form="share"><div class="ctrl-field"><label for="ctrl-share-addr">目的地名称或地址</label><input id="ctrl-share-addr" name="address" maxlength="200" placeholder="输入地址或地点名称" required></div><button type="submit" class="ctrl-btn is-accent" ${busy?'disabled':''}>${ctrlIco('nav')}<span>发送地址</span></button></form>
    <form class="ctrl-form-row" data-ctrl-form="navigation_gps_request"><div class="ctrl-field"><label for="ctrl-nav-lat">纬度</label><input id="ctrl-nav-lat" name="lat" type="number" step="0.000001" value="${esc(String(latVal))}"></div><div class="ctrl-field"><label for="ctrl-nav-lon">经度</label><input id="ctrl-nav-lon" name="lon" type="number" step="0.000001" value="${esc(String(lonVal))}"></div><button type="submit" class="ctrl-btn" ${busy?'disabled':''}>${ctrlIco('nav')}<span>发送坐标</span></button></form>
   </div></section>
   <section class="panel ctrl-card">${cardHead('download','is-veh','软件更新与车辆名称','OTA 与命名')}<div class="ctrl-form-stack">
    <form class="ctrl-form-stack" data-ctrl-form="schedule_software_update">
     <div class="ctrl-form-row"><div class="ctrl-field"><label for="ctrl-ota-sec">延迟安装（秒）</label><input id="ctrl-ota-sec" name="offset_sec" type="number" min="0" max="86400" value="120"></div><button type="submit" class="ctrl-btn is-danger" ${busy?'disabled':''}>${ctrlIco('download')}<span>预约更新</span></button>${cmdBtn('cancel_software_update','取消更新')}</div>
     <div class="ctrl-presets"><button type="button" class="ctrl-chip" data-ctrl-preset="#ctrl-ota-sec" data-val="0">立即安装 (0s)</button><button type="button" class="ctrl-chip is-active" data-ctrl-preset="#ctrl-ota-sec" data-val="120">2 分钟后</button><button type="button" class="ctrl-chip" data-ctrl-preset="#ctrl-ota-sec" data-val="600">10 分钟后</button></div>
    </form>
    <form class="ctrl-form-row" data-ctrl-form="set_vehicle_name"><div class="ctrl-field"><label for="ctrl-car-name">新车辆名称</label><input id="ctrl-car-name" name="vehicle_name" maxlength="40" value="${esc(carTitle(car))}" required></div><button type="submit" class="ctrl-btn is-danger" ${busy?'disabled':''}>${ctrlIco('tag')}<span>保存名称</span></button></form>
   </div></section>
  </div>`;
 }

 const histRows=(d.history||[]).map(r=>`<tr><td>${esc(when(r.created_at,true))}</td><td><div class="ctrl-hist-cmd"><span class="ctrl-hist-ico">${ctrlCmdIco(r.command,r.params||{})}</span><div><strong>${esc(ctrlCmdNames[r.command]||r.command)}</strong><div class="small muted">${esc(r.command)}</div></div></div></td><td><code>${esc(JSON.stringify(r.params||{}))}</code></td><td><span class="ctrl-status-tag ${r.ok?'is-ok':'is-err'}">${ctrlIco(r.ok?'check':'x','is-sm')} ${r.ok?'成功':'失败'} (${esc(String(r.status))})</span></td><td>${esc(r.reason||'—')}</td></tr>`).join('');
 const sleepBanner=st!=='online'?`<div class="ctrl-sleep-hint"><span class="ctrl-sleep-copy">${ctrlIco('moon','is-sm')} <span>车辆当前处于「${esc(stateNames[st]||st)}」状态 · 发送任意指令将自动唤醒后执行</span></span><button type="button" class="ctrl-btn is-accent ${busy&&busy.command==='wake_up'?'is-task-busy':''}" data-ctrl-cmd="wake_up" data-ctrl-params="{}" ${busy?'disabled':''}>${ctrlIco(busy&&busy.command==='wake_up'?'loader':'wake','is-sm'+(busy&&busy.command==='wake_up'?' ctrl-spin':''))}<span>${busy&&busy.command==='wake_up'?'唤醒中…':'立即唤醒车辆'}</span></button></div>`:'';
 const busyBanner=busy?renderTaskBanner(busy):'';

 return `<div class="ctrl-shell">
  <div class="ctrl-hero-grid">
   ${renderControlCarStage(d,car)}
   <section class="panel ctrl-quick-deck">
    <div class="ctrl-banner-top">
     <div class="ctrl-banner-title"><h2>${esc(carTitle(car))} · 快捷控制台</h2><span class="state-badge ${st==='online'?'':'offline'}">${ctrlIco(st==='online'?'wake':'moon','is-sm')} ${esc(stateNames[st]||st)}</span></div>
     <div class="ctrl-banner-actions">
      <button type="button" class="button small-button" data-ctrl-cmd="wake_up" data-ctrl-params="{}" ${busy?'disabled':''}>${ctrlIco('wake','is-sm')} 唤醒车辆</button>
      <button type="button" class="button small-button" id="ctrl-sync-now" ${busy?'disabled':''}>${ctrlIco('bolt','is-sm')} 拉取车况</button>
      <button type="button" class="button small-button" id="ctrl-refresh" ${busy?'disabled':''}>${ctrlIco('refresh','is-sm')} 刷新面板</button>
      <button type="button" class="button small-button" id="ctrl-face-manage">${ctrlIco('faceId','is-sm')} 人脸管理</button>
      <button type="button" class="button small-button" id="ctrl-lock-now">${ctrlIco('lock','is-sm')} 立即锁定</button>
     </div>
    </div>
    ${sleepBanner}
    <div class="ctrl-tile-grid">
     ${[[locked?'door_unlock':'door_lock',{},locked?'is-ok':'is-danger',locked?'lock':'unlock',locked?'已锁车':'未锁车',locked?'解锁车门':'锁车门','一键切换全车门锁',locked?'确认要远程解锁车门吗？':''],
        [hvacOn?'auto_conditioning_stop':'auto_conditioning_start',{},hvacOn?'is-on':'','ac',hvacOn?'运行中':'已关闭',hvacOn?'关闭空调':'开启空调',`车内 ${fmt(l.inside_temp)}°C · 设定 ${fmt(drvTemp)}°C`,''],
        ['set_sentry_mode',{on:!sentry},sentry?'is-ok':'','sentry',sentry?'守护中':'未开启',sentry?'关闭哨兵':'开启哨兵','驻车环境监控录像',''],
        ['window_control',{command:'vent'},'','window','快捷','车窗通风','四窗微开透气散热',''],
        [port?'charge_port_door_close':'charge_port_door_open',{},port?'is-ok':'','port',port?'已打开':'已关闭',port?'关闭充电口':'打开充电口',`电量 ${fmt(l.battery_level,0)}% · 上限 ${fmt(socLim,0)}%`,''],
        ['flash_lights',{},'','light','寻车','闪灯寻车','车外灯光闪烁提示','']
     ].map(([cmd,p,cls,ico,stTxt,lbl,sub,cfm])=>{const isRun=busy&&busy.key===(cmd+':'+JSON.stringify(p));return `<button type="button" class="ctrl-tile ${cls} ${isRun?'is-task-busy':''}" data-ctrl-cmd="${cmd}" data-ctrl-params="${esc(JSON.stringify(p))}" ${cfm?`data-ctrl-confirm="${esc(cfm)}"`:''} ${busy?'disabled':''}><div class="ctrl-tile-top"><span class="ctrl-tile-ico">${isRun?ctrlIco('loader','ctrl-spin'):ctrlIco(ico)}</span><span class="ctrl-tile-state">${esc(isRun?'执行中…':stTxt)}</span></div><strong>${esc(lbl)}</strong><small>${esc(sub)}</small></button>`;}).join('')}
    </div>
    <div class="ctrl-pills">
     <span class="ctrl-pill ${d.key_paired?'is-ok':'is-warn'}">${ctrlIco(d.key_paired?'key':'alert','is-sm')} ${d.key_paired?'虚拟钥匙已配对':'虚拟钥匙待配对'}</span>
     <span class="ctrl-pill ${d.proxy_ok?'is-ok':'is-warn'}">${ctrlIco(d.proxy_ok?'check':'alert','is-sm')} ${d.proxy_ok?'签名网关在线':'签名网关离线'}</span>
     <span class="ctrl-pill ${d.has_vehicle_cmds?'is-ok':'is-warn'}">${ctrlIco(d.has_vehicle_cmds?'shield':'alert','is-sm')} ${d.has_vehicle_cmds?'控车权限就绪':'缺少控车权限'}</span>
     <span class="ctrl-pill ${d.has_charging_cmds?'is-ok':'is-warn'}">${ctrlIco(d.has_charging_cmds?'bolt':'alert','is-sm')} ${d.has_charging_cmds?'充电控制权限就绪':'缺少充电控制权限'}</span>
    </div>
   </section>
  </div>
  ${oauthNeeded?`<section class="panel ctrl-oauth-card"><div class="ctrl-oauth-copy"><strong>当前官方令牌尚无控车权限（需要补充授权一次）</strong><p>您当前授权仅含只读数据权限，请先点击「前往 Tesla 授权控车」在官网确认授权，再回到此处点「我已授权，同步令牌」。</p></div><div class="ctrl-oauth-actions"><button type="button" class="button primary" id="ctrl-oauth-start">前往 Tesla 授权控车</button><button type="button" class="button small-button" id="ctrl-oauth-exchange" ${state.controlOAuthState?'':'hidden'}>我已授权，同步令牌</button></div></section>`:''}
  <div class="ctrl-tabs" role="tablist">${tabsHtml}</div>
  ${body}
  <section class="panel ctrl-history"><div class="panel-head"><div class="ctrl-card-title"><span class="ctrl-card-badge">${ctrlIco('clock')}</span><div><h3>指令审计日志</h3><p>保留最近 20 条远程控制记录</p></div></div></div><div class="table-wrap"><table><thead><tr><th>时间</th><th>指令</th><th>参数</th><th>结果</th><th>回执说明</th></tr></thead><tbody>${histRows||'<tr><td colspan="5" class="muted">暂无控制指令记录</td></tr>'}</tbody></table></div></section>
 </div>`;
}
async function loadControlView(epoch,quiet=false){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='正在检查控制权限…';
 if(!quiet)$('#view').innerHTML='<div class="loading-panel"><div class="loading-dot"></div>正在读取控制中心…</div>';
 try{
  const data=await api('/api/control/status?'+new URLSearchParams({car:String(state.car)}));
  if(epoch!==state.epoch)return;
  state.controlData=data;state.controlUnlocked=!!data.unlocked;
  $('#view').innerHTML=renderControlView();
  notify('');$('#refresh-status').textContent='检查于 '+when(new Date());
  if(!data.unlocked&&(data.face_enrolled_count||0)>0&&!faceUi.enrollToken&&faceUi.tab!=='manage'&&faceUi.autoStartedView!=='control:'+epoch){
   faceUi.autoStartedView='control:'+epoch;
   startFaceVerify($('#view'),()=>loadControlView(state.epoch,false));
  }
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='更新失败';}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
function confirmControlAction(message){
 const dlg=$('#detail-dialog'),eb=$('#detail-eyebrow'),ttl=$('#detail-title'),body=$('#detail-body');
 if(!dlg)return Promise.resolve(window.confirm(message));
 return new Promise(resolve=>{
  eb.textContent='VEHICLE CONTROL CONFIRMATION';ttl.textContent='确认发送车辆控制指令';
  body.innerHTML=`<div class="ctrl-confirm-box"><p>${esc(message)}</p><div class="ctrl-confirm-actions"><button type="button" class="button small-button" id="ctrl-cfm-no">取消</button><button type="button" class="button primary" id="ctrl-cfm-yes">确认执行</button></div></div>`;
  const done=ans=>{cleanup();dlg.close();resolve(ans);};
  const onYes=()=>done(true),onNo=()=>done(false),onClose=()=>{cleanup();resolve(false);};
  function cleanup(){body.querySelector('#ctrl-cfm-yes')?.removeEventListener('click',onYes);body.querySelector('#ctrl-cfm-no')?.removeEventListener('click',onNo);dlg.removeEventListener('close',onClose);}
  body.querySelector('#ctrl-cfm-yes').addEventListener('click',onYes);
  body.querySelector('#ctrl-cfm-no').addEventListener('click',onNo);
  dlg.addEventListener('close',onClose);
  dlg.showModal();
 });
}
function formatControlConfirmCopy(command,params,spec,customConfirm=''){
 const name=ctrlCmdNames[command]||command;
 if(customConfirm)return customConfirm;
 return `确认向「${carTitle(currentCar())}」发送「${name}」（${spec.expectedText}）指令吗？`;
}
function renderControlExecutionModal(modalState){
 const {command,params,spec,phase,busy,feed,result}=modalState;
 const name=ctrlCmdNames[command]||command;
 const feedHtml=feed.length?`<div class="ctrl-modal-feed">${feed.map(it=>`<div class="ctrl-modal-feed-item"><span>${esc(it.text)}</span><time>${esc(it.ts)}</time></div>`).join('')}</div>`:'';
 if(phase==='running'){
  return `<div class="ctrl-modal-shell">
   <div class="ctrl-modal-cmd"><span class="ctrl-modal-cmd-ico">${ctrlCmdIco(command,params)}</span><div class="ctrl-modal-cmd-meta"><strong>${esc(name)}</strong><small>目标：${esc(spec.expectedText)}</small></div></div>
   ${renderTaskBanner(busy)}
   ${feedHtml}
   <div class="ctrl-confirm-actions"><button type="button" class="button small-button" id="ctrl-modal-close">后台继续</button></div>
  </div>`;
 }
 const cls=!result.ok?'is-err':(result.verifiedStatus==='confirmed'||result.verifiedStatus==='gateway'?'is-ok':'is-warn');
 const badgeCls=result.verifiedStatus==='confirmed'?'':(result.verifiedStatus==='gateway'?'is-info':'is-pending');
 const badgeIco=result.verifiedStatus==='confirmed'?'check':(result.verifiedStatus==='gateway'?'bolt':'clock');
 const statusCopy=!result.ok?'执行未成功':(result.verifiedStatus==='confirmed'?'已执行并回传确认':(result.verifiedStatus==='gateway'?'网关已送达':'指令已下发 · 待回传核对'));
 const canReverify=result.ok&&result.verifiedStatus!=='confirmed'&&result.verifiedStatus!=='gateway';
 return `<div class="ctrl-modal-shell">
  <div class="ctrl-result ${cls} task-flash">
   <div class="ctrl-result-head">
    <span class="ctrl-result-main">${ctrlIco(result.ok?(result.verifiedStatus==='confirmed'||result.verifiedStatus==='gateway'?'check':'alert'):'x')} ${ctrlCmdIco(command,params)} <strong>${esc(name)}</strong> · ${statusCopy}（${esc(String(result.status))}${result.autoWoke?' · 已自动唤醒':''}${result.reason?' · '+esc(result.reason):''}）${result.verifiedText?`<span class="ctrl-verify-badge ${badgeCls}">${ctrlIco(badgeIco,'is-sm')} ${esc(result.verifiedText)}</span>`:''}</span>
    <small>${esc(result.at)}</small>
   </div>
   ${result.ok&&result.actualText?`<div class="ctrl-return-box"><div class="ctrl-return-grid"><div class="ctrl-return-item"><small>期望执行目标</small><strong>${esc(result.expectedText||'—')}</strong></div><div class="ctrl-return-item"><small>车端实际回传</small><strong>${esc(result.actualText)}</strong></div><div class="ctrl-return-item"><small>回传渠道与时间</small><strong>${esc(result.sourceLabel||'—')}${result.returnedAt?' · '+esc(when(result.returnedAt,true)):''}</strong></div></div></div>`:''}
  </div>
  ${feedHtml}
  <div class="ctrl-confirm-actions">${canReverify?`<button type="button" class="button small-button" id="ctrl-modal-reverify">${ctrlIco('refresh','is-sm')} 主动拉取回传</button>`:''}<button type="button" class="button primary" id="ctrl-modal-close">完成关闭</button></div>
 </div>`;
}
async function sendVehicleControl(command,params={},confirmText=''){
 const dlg=$('#detail-dialog'),eb=$('#detail-eyebrow'),ttl=$('#detail-title'),body=$('#detail-body');
 const spec=controlExpectSpec(command,params),cmdName=ctrlCmdNames[command]||command;
 const st=state.controlData?.state?.state||'unknown',waking=st!=='online'&&command!=='wake_up';
 const msg=formatControlConfirmCopy(command,params,spec,confirmText);
 let confirmed=false;
 if(!dlg){
  confirmed=window.confirm(msg);
 }else{
  stopFaceCamera();
  eb.textContent='VEHICLE CONTROL CONFIRMATION';ttl.textContent=`确认执行「${cmdName}」`;
  body.innerHTML=`<div class="ctrl-modal-shell">
   <div class="ctrl-modal-cmd"><span class="ctrl-modal-cmd-ico">${ctrlCmdIco(command,params)}</span><div class="ctrl-modal-cmd-meta"><strong>${esc(cmdName)}</strong><small>目标：${esc(spec.expectedText)}</small></div></div>
   <p style="margin:0;color:#cbd5e1;font-size:13.5px;line-height:1.55">${esc(msg)}${waking?'<br><span class="small muted">提示：车辆当前未在线，确认后将先自动唤醒再执行。</span>':''}</p>
   <div class="ctrl-confirm-actions"><button type="button" class="button small-button" id="ctrl-cfm-no">取消</button><button type="button" class="button primary" id="ctrl-cfm-yes">确认执行</button></div>
  </div>`;
  confirmed=await new Promise(resolve=>{
   let doneFlag=false;
   const finish=ans=>{if(doneFlag)return;doneFlag=true;cleanup();if(!ans)dlg.close();resolve(ans);};
   const onYes=()=>finish(true),onNo=()=>finish(false),onClose=()=>finish(false);
   function cleanup(){body.querySelector('#ctrl-cfm-yes')?.removeEventListener('click',onYes);body.querySelector('#ctrl-cfm-no')?.removeEventListener('click',onNo);dlg.removeEventListener('close',onClose);}
   body.querySelector('#ctrl-cfm-yes').addEventListener('click',onYes);
   body.querySelector('#ctrl-cfm-no').addEventListener('click',onNo);
   dlg.addEventListener('close',onClose);
   dlg.showModal();
  });
 }
 if(!confirmed)return;

 const startedAt=Date.now();
 const step3=spec.mode==='oneshot'?'刷新车辆当前状态':(spec.mode==='sync'?'同步车端最新状态':'等待车端回传状态');
 const steps=command==='wake_up'?['发送唤醒请求','等待车辆上线','等待车端回传状态']:['检查并唤醒车辆','下发控制指令',step3];
 state.controlBusy={
  key:command+':'+JSON.stringify(params||{}),
  command,label:cmdName,waking,startedAt,
  stage:waking?0:1,
  title:(waking?'自动唤醒并执行：':'正在执行指令：')+cmdName,
  subtext:waking?'车辆当前处于休眠/离线状态，正在发送唤醒脉冲…':'正在通过官方签名网关下发控制指令…',
  steps
 };
 const modalState={command,params,spec,phase:'running',busy:state.controlBusy,feed:[],result:null};
 const nowTimeStr=()=>new Date().toTimeString().slice(0,8);
 let modalClosed=false;
 const onModalClose=()=>{modalClosed=true;};
 if(dlg){
  dlg.addEventListener('close',onModalClose,{once:true});
  eb.textContent='EXECUTION & RETURN STATUS';ttl.textContent=`正在执行「${cmdName}」`;
 }
 const pushFeed=text=>{modalState.feed.push({text,ts:nowTimeStr()});};
 const paintModal=()=>{
  if(!dlg||modalClosed||!dlg.open)return;
  body.innerHTML=renderControlExecutionModal(modalState);
  const closeBtn=body.querySelector('#ctrl-modal-close');
  if(closeBtn)closeBtn.onclick=()=>{modalClosed=true;dlg.close();};
 };
 pushFeed(waking?'检测到车辆非在线状态，开始自动唤醒…':`开始向车辆网关发送「${cmdName}」…`);
 startTaskTimer(startedAt);
 if(state.view==='control'&&state.controlUnlocked)$('#view').innerHTML=renderControlView();
 paintModal();

 const phaseTimer=waking?setTimeout(()=>{
  if(state.controlBusy&&state.controlBusy.startedAt===startedAt&&state.controlBusy.stage===0){
   state.controlBusy.stage=1;
   state.controlBusy.title='正在下发指令：'+cmdName;
   state.controlBusy.subtext='车辆已唤醒，正在向车端网关下发指令…';
   pushFeed('车辆唤醒成功，正在下发控制指令…');
   paintModal();
  }
 },4500):null;

 let cmdOk=false,cmdStatus=0,cmdReason='',autoWoke=false,sentAtMs=Date.now();
 try{
  const data=await api('/api/control/command',{method:'POST',body:JSON.stringify({car:state.car,command,params})});
  cmdOk=!!data.ok;cmdStatus=data.status||200;cmdReason=data.reason||data.message||'';autoWoke=!!data.auto_woke;
  if(data.sent_at){const parsed=Date.parse(data.sent_at);if(Number.isFinite(parsed))sentAtMs=parsed;}
  pushFeed(cmdOk?`网关已接收指令（HTTP ${cmdStatus}${autoWoke?' · 已自动唤醒':''}）`:`指令未成功（HTTP ${cmdStatus}${cmdReason?' · '+cmdReason:''}）`);
  if(cmdOk&&state.controlBusy){
   state.controlBusy.stage=2;
   state.controlBusy.title=spec.mode==='oneshot'?'网关已回执，正在刷新车况…':'指令已发往车辆，正在等待车端回传状态…';
   state.controlBusy.subtext=spec.mode==='sync'?'等待车端生效并主动拉取最新 vehicle_data 回传…':'正在监听车辆实时遥测回传（期望：'+spec.expectedText+'）…';
   paintModal();
  }
 }catch(e){
  if(/控制密码|人脸识别/i.test(String(e.message||''))){state.controlUnlocked=false;state.controlData={unlocked:false};}
  cmdOk=false;cmdStatus=0;cmdReason=e.message||'控制指令发送失败';
  pushFeed(`请求异常：${cmdReason}`);
 }finally{
  if(phaseTimer)clearTimeout(phaseTimer);
 }

 let verifyRes={status:'failed',verifiedOk:false,verifiedText:'',expectedText:spec.expectedText,actualText:'',sourceLabel:'',returnedAt:null,fresh:false};
 if(cmdOk&&state.controlUnlocked){
  const pullStatus=async()=>{
   const refreshed=await api('/api/control/status?'+new URLSearchParams({car:String(state.car)}));
   state.controlData=refreshed;state.controlUnlocked=!!refreshed.unlocked;
   return verifyControlOutcome(command,params,refreshed,sentAtMs);
  };
  const syncLive=async()=>{
   try{await api('/api/control/sync',{method:'POST',body:JSON.stringify({car:state.car})});}catch{}
   return pullStatus();
  };
  try{
   if(spec.mode==='oneshot'){
    await sleepMs(1400);
    verifyRes=await pullStatus();
    pushFeed(`已刷新车辆状态（${verifyRes.actualText||'在线'}）`);
   }else if(spec.mode==='sync'){
    await sleepMs(2200);
    if(state.controlBusy){state.controlBusy.subtext='正在向 Tesla API 主动拉取车端回传状态…';}
    pushFeed('正在主动调用 Tesla API 拉取最新车端状态…');
    paintModal();
    verifyRes=await syncLive();
    if(verifyRes.status!=='confirmed'){
     await sleepMs(2500);
     verifyRes=await syncLive();
    }
    pushFeed(`${verifyRes.verifiedText}：${verifyRes.actualText||'—'}`);
   }else{
    let syncedOnce=false;
    for(let i=1;i<=6;i++){
     await sleepMs(i===1?1800:2000);
     verifyRes=await pullStatus();
     if(verifyRes.status==='confirmed'){
      pushFeed(`第 ${i} 次轮询已确认回传：${verifyRes.actualText}（${verifyRes.sourceLabel}）`);
      break;
     }
     if(i===3&&!syncedOnce){
      syncedOnce=true;
      if(state.controlBusy)state.controlBusy.subtext=`遥测暂未推回变化（当前：${verifyRes.actualText||'未知'}），正在主动拉取车端回传…`;
      pushFeed('遥测暂未推回变更，触发主动拉取车端状态…');
      paintModal();
      verifyRes=await syncLive();
      if(verifyRes.status==='confirmed'){
       pushFeed(`主动拉取已确认回传：${verifyRes.actualText}`);
       break;
      }
     }else{
      if(state.controlBusy)state.controlBusy.subtext=`正在等待车端遥测回传（第 ${i}/6 次 · 当前回传：${verifyRes.actualText||'未知'}）`;
      pushFeed(`第 ${i}/6 次核对：当前读数「${verifyRes.actualText||'未知'}」`);
      paintModal();
     }
    }
   }
  }catch{}
 }else if(state.controlUnlocked){
  try{
   const refreshed=await api('/api/control/status?'+new URLSearchParams({car:String(state.car)}));
   state.controlData=refreshed;state.controlUnlocked=!!refreshed.unlocked;
  }catch{}
 }

 stopTaskTimer();
 state.controlBusy=null;
 const finalResult={
  command,params,ok:cmdOk,status:cmdStatus,autoWoke,reason:cmdReason,sentAtMs,
  verifiedStatus:verifyRes.status,verifiedOk:verifyRes.verifiedOk,verifiedText:verifyRes.verifiedText,
  expectedText:verifyRes.expectedText,actualText:verifyRes.actualText,
  sourceLabel:verifyRes.sourceLabel,returnedAt:verifyRes.returnedAt,
  at:when(new Date(),true)
 };
 state.controlLastResult=finalResult;
 modalState.phase='done';modalState.result=finalResult;
 if(dlg&&!modalClosed&&dlg.open){
  ttl.textContent=cmdOk?(verifyRes.status==='confirmed'?`「${cmdName}」已确认执行到位`:`「${cmdName}」执行回传结果`):`「${cmdName}」执行未成功`;
  paintModal();
  const revBtn=body.querySelector('#ctrl-modal-reverify');
  if(revBtn){
   revBtn.onclick=()=>withBtnBusy(revBtn,`${ctrlIco('loader','is-sm ctrl-spin')} 核对中…`,async()=>{
    try{
     await api('/api/control/sync',{method:'POST',body:JSON.stringify({car:state.car})});
     const refreshed=await api('/api/control/status?'+new URLSearchParams({car:String(state.car)}));
     state.controlData=refreshed;state.controlUnlocked=!!refreshed.unlocked;
     const v=verifyControlOutcome(command,params,refreshed,sentAtMs);
     Object.assign(finalResult,{verifiedStatus:v.status,verifiedOk:v.verifiedOk,verifiedText:v.verifiedText,expectedText:v.expectedText,actualText:v.actualText,sourceLabel:v.sourceLabel,returnedAt:v.returnedAt,at:when(new Date(),true)});
     pushFeed(`重新拉取回传：${v.verifiedText}（${v.actualText}）`);
     if(v.status==='confirmed')ttl.textContent=`「${cmdName}」已确认执行到位`;
     paintModal();
     if(state.view==='control'&&state.controlUnlocked)$('#view').innerHTML=renderControlView();
    }catch(err){toast(err.message||'核对回传失败');}
   });
  }
 }
 if(!cmdOk)toast(`${cmdName} 失败：${cmdReason}`);
 else if(verifyRes.status==='confirmed')toast(`${cmdName} 已确认执行到位（${verifyRes.actualText}）`);
 else if(verifyRes.status==='gateway')toast(`${cmdName} 已发送并收到网关回执`);
 else toast(`${cmdName} 已发送，暂未收到匹配的车端回传`);
 if(state.view==='control')$('#view').innerHTML=renderControlView();
}
function renderNavPreviewBar(){
 const p=state.navPreview;
 if(!p)return `<div class="nav-preview-bar"><div class="nav-preview-meta"><strong>${ctrlIco('nav','is-sm')} 点击地图选点，或点选任意地点在地图预览</strong><small>支持点击高德地图任意位置直接选点发送导航 / 收藏，也会展示所有已收藏点位（★ 金色标记）。</small></div></div>`;
 const coordTxt=p.lat!=null&&p.lon!=null?`${Number(p.lat).toFixed(5)}, ${Number(p.lon).toFixed(5)}`:'';
 return `<div class="nav-preview-bar">
  <div class="nav-preview-meta">
   <strong>${ctrlIco('nav','is-sm')} ${esc(p.name||'当前预览地点')} ${p.isPicked?'<span class="ctrl-pill">地图选点</span>':''}</strong>
   <small>${esc(p.formatted_address||p.address||p.name||'')}${coordTxt?' · '+esc(coordTxt):''}</small>
  </div>
  <div class="nav-item-actions">
   <button type="button" class="button primary small-button" id="nav-preview-send">${ctrlIco('nav','is-sm')} 发送此点导航</button>
   <button type="button" class="button small-button" id="nav-preview-fav">☆ 收藏此点</button>
   <button type="button" class="button small-button" id="nav-preview-clear">清除预览</button>
  </div>
 </div>`;
}
function isNavPreviewMatch(item){
 const p=state.navPreview;
 if(!p||!item)return false;
 if(p.id!=null&&item.id!=null)return Number(p.id)===Number(item.id);
 return p.lat!=null&&item.lat!=null&&Math.abs(Number(p.lat)-Number(item.lat))<1e-4&&Math.abs(Number(p.lon)-Number(item.lon))<1e-4;
}
function mountNavMap(autoFit=false){
 const el=document.querySelector('#nav-map');
 if(!el||typeof L==='undefined')return;
 const d=state.navData||{},favs=(d.favorites||[]).filter(f=>f.lat!=null&&f.lon!=null),carC=d.car_coords||{};
 const hasCar=carC.lat!=null&&carC.lon!=null&&(Number(carC.lat)!==0||Number(carC.lon)!==0);
 let entry=routeMaps.get('nav-map');
 if(!entry||!entry.map.getContainer()?.isConnected||entry.map.getContainer()!==el){
  destroyRouteMap('nav-map');
  const center=state.navPreview?.lat!=null?wgs84ToGcj02(state.navPreview.lat,state.navPreview.lon):(hasCar?wgs84ToGcj02(carC.lat,carC.lon):[32.02,119.18]);
  const map=L.map(el,{zoomControl:true,attributionControl:true,preferCanvas:true}).setView(center,13);
  const layers=amapLayers(state.mapMode);
  for(const l of layers)l.addTo(map);
  const markerLayer=L.layerGroup().addTo(map);
  entry={map,layers,markerLayer,coords:[center],single:true};
  routeMaps.set('nav-map',entry);
  map.on('click',async ev=>{
   const [wLat,wLon]=gcj02ToWgs84(ev.latlng.lat,ev.latlng.lng);
   const fallback=`地图选点 (${wLat.toFixed(5)}, ${wLon.toFixed(5)})`;
   state.navPreview={name:fallback,address:fallback,formatted_address:fallback,lat:wLat,lon:wLon,source:'map_pick',isPicked:true};
   updateNavPreviewDom();
   mountNavMap(false);
   try{
    const res=await api('/api/nav/regeo',{method:'POST',body:JSON.stringify({car:state.car,lat:wLat,lon:wLon})});
    if(res.place&&state.navPreview&&Math.abs(Number(state.navPreview.lat)-wLat)<1e-4){
     state.navPreview={...res.place,formatted_address:res.place.address,isPicked:true};
     updateNavPreviewDom();
     mountNavMap(false);
    }
   }catch{}
  });
 }
 const {map,markerLayer}=entry;
 markerLayer.clearLayers();
 const allBounds=[];
 const mkPin=(cls,glyph)=>L.divIcon({className:'nav-pin-wrap',html:`<span class="nav-pin ${cls}">${glyph}</span>`,iconSize:[28,28],iconAnchor:[14,14]});
 if(hasCar){
  const g=wgs84ToGcj02(carC.lat,carC.lon);allBounds.push(g);
  L.marker(g,{icon:mkPin('is-car','车')}).addTo(markerLayer).bindTooltip('车辆当前位置').bindPopup(`<strong>车辆当前位置</strong><br>${Number(carC.lat).toFixed(5)}, ${Number(carC.lon).toFixed(5)}`);
 }
 for(const f of favs){
  const g=wgs84ToGcj02(f.lat,f.lon);allBounds.push(g);
  const m=L.marker(g,{icon:mkPin('is-fav',f.is_favorite?'★':'●')}).addTo(markerLayer);
  m.bindTooltip(esc(f.name),{direction:'top',offset:[0,-12]});
  m.bindPopup(`<strong>${esc(f.name)}</strong><br><small>${esc(f.address||f.name)}</small>`);
  m.on('click',()=>{
   state.navPreview={...f,formatted_address:f.address,isPicked:false};
   updateNavPreviewDom();
   mountNavMap(false);
  });
 }
 const pv=state.navPreview;
 if(pv&&pv.lat!=null&&pv.lon!=null){
  const g=wgs84ToGcj02(pv.lat,pv.lon);allBounds.push(g);
  const pm=L.marker(g,{icon:mkPin('is-preview','⌖'),zIndexOffset:500}).addTo(markerLayer);
  pm.bindPopup(`<strong>${esc(pv.name||'预览位置')}</strong><br><small>${esc(pv.formatted_address||pv.address||'')}</small>`);
  if(!autoFit){
   map.panTo(g,{animate:true});
   if(map.getZoom()<14)map.setZoom(15,{animate:true});
   pm.openPopup();
  }
 }
 if(autoFit&&allBounds.length){
  if(allBounds.length===1)map.setView(allBounds[0],15);
  else map.fitBounds(L.latLngBounds(allBounds),{padding:[36,36],maxZoom:16});
 }
 setTimeout(()=>map.invalidateSize(false),60);
}
function updateNavPreviewDom(){
 const slot=$('#nav-preview-slot');
 if(slot)slot.innerHTML=renderNavPreviewBar();
 document.querySelectorAll('.nav-item[data-nav-key]').forEach(el=>{
  const key=el.dataset.navKey;
  const p=state.navPreview;
  el.classList.toggle('is-preview',!!p&&(p._key===key||(p.id!=null&&key==='fav:'+p.id)));
 });
}
function setNavPreview(item,key=''){
 if(!item||item.lat==null||item.lon==null){
  toast('该地点暂无精确坐标，可直接按文字发送或先检索坐标');
  return;
 }
 state.navPreview={...item,formatted_address:item.formatted_address||item.address||item.name,_key:key};
 updateNavPreviewDom();
 mountNavMap(false);
 const mapBox=$('#nav-map');
 if(mapBox)mapBox.scrollIntoView({behavior:'smooth',block:'nearest'});
}
function renderNavView(){
 const d=state.navData||{},favsAll=d.favorites||[],hist=d.history||[],carC=d.car_coords||{};
 const favs=state.navFilterFav?favsAll.filter(x=>x.is_favorite):favsAll;
 const distText=m=>{if(m==null||!Number.isFinite(Number(m)))return '';const n=Number(m);return n>=1000?`${(n/1000).toFixed(1)} km`:`${Math.round(n)} m`;};
 const candsHtml=(state.navCandidates||[]).map((c,idx)=>`<div class="nav-item nav-item-clickable ${isNavPreviewMatch(c)?'is-preview':''}" data-nav-key="cand:${idx}" data-nav-cand-preview="${idx}"><div class="nav-item-top"><div class="nav-item-info"><span class="nav-item-title">${ctrlIco('nav','is-sm')} ${esc(c.name)} ${c.distance_m!=null?`<span class="ctrl-pill">${esc(distText(c.distance_m))}</span>`:''}</span><span class="nav-item-addr">${esc(c.formatted_address||c.address||'')} · ${Number(c.lat).toFixed(5)}, ${Number(c.lon).toFixed(5)}</span></div><div class="nav-item-actions"><button type="button" class="button small-button" data-nav-cand-preview="${idx}">地图预览</button><button type="button" class="button primary small-button" data-nav-cand-send="${idx}">${ctrlIco('nav','is-sm')} 发送导航</button><button type="button" class="button small-button" data-nav-cand-save="${idx}">☆ 收藏</button></div></div></div>`).join('');
 const favsHtml=favs.map(f=>{
  const isEd=Number(state.navEditingId)===Number(f.id);
  const coordTxt=f.lat!=null&&f.lon!=null?`${Number(f.lat).toFixed(5)}, ${Number(f.lon).toFixed(5)}`:'按地址文本发送';
  return `<div class="nav-item nav-item-clickable ${f.is_favorite?'is-fav':''} ${isNavPreviewMatch(f)?'is-preview':''}" data-nav-key="fav:${f.id}" data-nav-fav-preview="${f.id}">
   <div class="nav-item-top">
    <div class="nav-item-info">
     ${isEd?`<div class="nav-search-row"><input id="nav-rename-input" type="text" maxlength="80" value="${esc(f.name)}" placeholder="输入新名称"><button type="button" class="button primary small-button" data-nav-rename-save="${f.id}">保存名称</button><button type="button" class="button small-button" id="nav-rename-cancel">取消</button></div>`:`<span class="nav-item-title">${esc(f.name)} ${f.use_count?`<span class="ctrl-pill">已导航 ${fmt(f.use_count,0)} 次</span>`:''}</span>`}
     <span class="nav-item-addr">${esc(f.address||f.name)} · ${esc(coordTxt)}</span>
    </div>
    <div class="nav-item-actions">
     <button type="button" class="nav-star-btn ${f.is_favorite?'is-on':''}" data-nav-star="${f.id}" title="${f.is_favorite?'取消收藏':'加入收藏'}">${f.is_favorite?'★':'☆'}</button>
     ${f.lat!=null?`<button type="button" class="button small-button" data-nav-fav-preview="${f.id}">预览</button>`:''}
     <button type="button" class="button primary small-button" data-nav-fav-send="${f.id}">${ctrlIco('nav','is-sm')} 发送导航</button>
     <button type="button" class="button small-button" data-nav-edit="${f.id}">重命名</button>
     <button type="button" class="button small-button" data-nav-del="${f.id}">删除</button>
    </div>
   </div>
  </div>`;
 }).join('');
 const recsHtml=(state.navAiRecs||[]).map((r,idx)=>`<div class="nav-item nav-item-clickable ${isNavPreviewMatch(r)?'is-preview':''}" data-nav-key="rec:${idx}" data-nav-rec-preview="${idx}"><div class="nav-item-top"><div class="nav-item-info"><span class="nav-item-title">${ctrlIco(r.source==='ai'?'bolt':'clock','is-sm')} ${esc(r.name)} ${r.distance_m!=null?`<span class="ctrl-pill">${esc(distText(r.distance_m))}</span>`:''}</span><span class="nav-item-addr">${esc(r.reason||'')} · ${esc(r.address||'')}</span></div><div class="nav-item-actions"><button type="button" class="button small-button" data-nav-rec-preview="${idx}">预览</button><button type="button" class="button primary small-button" data-nav-rec-send="${idx}">${ctrlIco('nav','is-sm')} 发送导航</button><button type="button" class="button small-button" data-nav-rec-save="${idx}">☆ 收藏</button></div></div></div>`).join('');
 const histHtml=hist.map(h=>`<tr><td>${esc(when(h.created_at,true))}</td><td>${esc(h.command==='share'?'地址分享导航':'GPS 坐标导航')}</td><td><code>${esc(JSON.stringify(h.params||{}))}</code></td><td><span class="ctrl-status-tag ${h.ok?'is-ok':'is-err'}">${ctrlIco(h.ok?'check':'x','is-sm')} ${h.ok?'已送达':'失败'} (${esc(String(h.status))})</span></td></tr>`).join('');
 const modes=[['dark','深色'],['standard','标准'],['sat','卫星']];
 return `<div class="nav-shell">
  <section class="panel nav-hero">
   <div class="nav-card-head">
    <div><h3>${ctrlIco('nav','is-sm')} 发送具体地点到车机导航</h3><p class="small muted">本页无需人脸验证；输入目的地关键词搜索、或在下方地图点击选点发送到车辆导航。</p></div>
    <div class="ctrl-pills"><span class="ctrl-pill is-ok">${ctrlIco('check','is-sm')} 免人脸直达导航</span><span class="ctrl-pill">车况 · ${esc(stateNames[d.online_state]||d.online_state||'未知')}</span>${carC.lat?`<span class="ctrl-pill">车位 ${Number(carC.lat).toFixed(4)}, ${Number(carC.lon).toFixed(4)}</span>`:''}</div>
   </div>
   <form id="nav-search-form" class="nav-search-row">
    <input id="nav-query-input" type="text" maxlength="120" value="${esc(state.navQuery||'')}" placeholder="输入具体地点或地址，例如：句容万达广场 / 南京南站" required>
    <button type="submit" class="button primary" id="nav-resolve-btn" ${state.navResolving?'disabled':''}>${state.navResolving?`${ctrlIco('loader','is-sm ctrl-spin')} 检索中…`:`${ctrlIco('nav','is-sm')} 检索地点`}</button>
    <button type="button" class="button small-button" id="nav-send-direct-btn">直接按文字发送车机</button>
   </form>
   ${candsHtml?`<div class="nav-list">${candsHtml}</div>`:''}
  </section>
  <section class="panel nav-map-panel">
   <div class="nav-card-head">
    <div><h3>🗺 交互式导航选点与收藏地图</h3><p class="small muted">点击地图任意位置直接选点；点击地图上的 ★ 收藏标记或下方列表中的地点可快速预览。</p></div>
    <div class="nav-map-legend"><span><i class="nav-dot is-car"></i>当前车辆</span><span><i class="nav-dot is-fav"></i>收藏/常用点 (${fmt(favsAll.filter(x=>x.lat!=null).length,0)})</span><span><i class="nav-dot is-preview"></i>当前预览选点</span></div>
   </div>
   <div class="amap-toolbar">
    <div class="amap-modes" data-map-id="nav-map">${modes.map(([m,lb])=>`<button type="button" data-map-mode="${m}" class="${state.mapMode===m?'active':''}">${lb}</button>`).join('')}</div>
    <div class="amap-actions"><button type="button" class="amap-fit" id="nav-map-car">定位到车辆</button><button type="button" class="amap-fit" id="nav-map-fit">总览收藏点位</button></div>
   </div>
   <div id="nav-map" class="amap-box nav-map-box" role="region" aria-label="快速导航选点与预览地图"></div>
   <div id="nav-preview-slot">${renderNavPreviewBar()}</div>
  </section>
  <div class="nav-columns">
   <section class="panel nav-card">
    <div class="nav-card-head">
     <h3>★ 收藏与常用目的地</h3>
     <div class="nav-item-actions">
      <button type="button" class="button small-button ${state.navFilterFav?'is-active':''}" id="nav-filter-fav">${state.navFilterFav?'显示全部':'仅看收藏'}</button>
      <button type="button" class="button primary small-button" id="nav-new-toggle">${state.navShowNew?'收起新建':'+ 新建目的地'}</button>
     </div>
    </div>
    ${state.navShowNew?`<form id="nav-new-form" class="nav-new-form">
     <div class="ctrl-form-row"><div class="ctrl-field"><label for="nav-new-name">目的地名称</label><input id="nav-new-name" name="name" maxlength="80" placeholder="例如：公司 / 父母家 / 常去超充" required></div><div class="ctrl-field"><label for="nav-new-addr">详细地址或关键词（将自动匹配坐标）</label><input id="nav-new-addr" name="address" maxlength="200" placeholder="输入地址或地标名"></div></div>
     <div class="ctrl-form-row"><button type="submit" class="button primary small-button" id="nav-new-submit">保存并收藏</button><button type="button" class="button small-button" id="nav-new-cancel">取消</button></div>
    </form>`:''}
    <div class="nav-list">${favsHtml||'<p class="small muted">暂无收藏或保存的目的地，可以从上方搜索结果、地图选点、右侧 AI 推荐或点击「+ 新建目的地」添加。</p>'}</div>
   </section>
   <section class="panel nav-card">
    <div class="nav-card-head">
     <div><h3>✦ AI 行程推荐目的地</h3><p class="small muted">${state.navAiMeta?.model?`由 ${esc(state.navAiMeta.model)} 结合历史行驶规律推荐`:'结合以往高频行程与当前时段推荐'}</p></div>
     <button type="button" class="button small-button" id="nav-ai-refresh" ${state.navRecommending?'disabled':''}>${state.navRecommending?`${ctrlIco('loader','is-sm ctrl-spin')} 推荐中…`:`${ctrlIco('refresh','is-sm')} 刷新 AI 推荐`}</button>
    </div>
    <div class="nav-list">${recsHtml||(state.navRecommending?'<div class="loading-panel"><div class="loading-dot"></div>AI 正在分析历史行程目的地…</div>':'<p class="small muted">暂无足够历史行程用于推荐，可点击上方检索任意地点。</p>')}</div>
   </section>
  </div>
  <section class="panel ctrl-history"><div class="panel-head"><div class="ctrl-card-title"><span class="ctrl-card-badge">${ctrlIco('clock')}</span><div><h3>导航发送记录</h3><p>保留最近 12 条快速导航下发状态</p></div></div></div><div class="table-wrap"><table><thead><tr><th>时间</th><th>方式</th><th>参数</th><th>结果</th></tr></thead><tbody>${histHtml||'<tr><td colspan="4" class="muted">暂无导航下发记录</td></tr>'}</tbody></table></div></section>
 </div>`;
}
async function loadNavView(epoch,quiet=false){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='正在加载快速导航…';
 if(!quiet&&!state.navData)$('#view').innerHTML='<div class="loading-panel"><div class="loading-dot"></div>正在加载快速导航与推荐目的地…</div>';
 try{
  const data=await api('/api/nav/list?'+new URLSearchParams({car:String(state.car)}));
  if(epoch!==state.epoch)return;
  state.navData=data;
  $('#view').innerHTML=renderNavView();
  mountNavMap(!quiet);
  notify('');$('#refresh-status').textContent='检查于 '+when(new Date());
  if(!state.navAiRecs.length&&!state.navRecommending){
   loadNavRecommendations(epoch);
  }
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='更新失败';}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
async function loadNavRecommendations(epoch){
 state.navRecommending=true;
 if(state.view==='nav'){$('#view').innerHTML=renderNavView();mountNavMap(false);}
 try{
  const res=await api('/api/nav/recommend',{method:'POST',body:JSON.stringify({car:state.car})});
  if(epoch!==state.epoch)return;
  state.navAiRecs=res.recommendations||[];
  state.navAiMeta={source:res.source,model:res.model};
 }catch{}
 finally{
  state.navRecommending=false;
  if(epoch===state.epoch&&state.view==='nav'){$('#view').innerHTML=renderNavView();mountNavMap(false);}
 }
}
async function sendNavToCar(dest){
 const dlg=$('#detail-dialog'),eb=$('#detail-eyebrow'),ttl=$('#detail-title'),body=$('#detail-body');
 const name=dest.name||dest.address||'目的地';
 const startedAt=Date.now();
 const busy={key:'nav',command:'navigation_gps_request',label:'发送车机导航',startedAt,stage:0,title:`正在发送导航至：${name}`,subtext:'如车辆处于休眠状态，将先自动唤醒再发送目的地到车机…',steps:['检查并唤醒车辆','发送目的地到车机','回执状态确认']};
 const feed=[];
 const nowT=()=>new Date().toTimeString().slice(0,8);
 let modalClosed=false;
 const paint=(phase,result=null)=>{
  if(!dlg||modalClosed||!dlg.open)return;
  const feedHtml=feed.length?`<div class="ctrl-modal-feed">${feed.map(it=>`<div class="ctrl-modal-feed-item"><span>${esc(it.text)}</span><time>${esc(it.ts)}</time></div>`).join('')}</div>`:'';
  if(phase==='running'){
   body.innerHTML=`<div class="ctrl-modal-shell"><div class="ctrl-modal-cmd"><span class="ctrl-modal-cmd-ico">${ctrlIco('nav')}</span><div class="ctrl-modal-cmd-meta"><strong>${esc(name)}</strong><small>${esc(dest.formatted_address||dest.address||'')}</small></div></div>${renderTaskBanner(busy)}${feedHtml}<div class="ctrl-confirm-actions"><button type="button" class="button small-button" id="ctrl-modal-close">后台继续</button></div></div>`;
  }else{
   const cls=result.ok?'is-ok':'is-err';
   body.innerHTML=`<div class="ctrl-modal-shell"><div class="ctrl-result ${cls} task-flash"><div class="ctrl-result-head"><span class="ctrl-result-main">${ctrlIco(result.ok?'check':'x')} ${ctrlIco('nav','is-sm')} <strong>${esc(name)}</strong> · ${result.ok?'已发送至车机导航':'发送失败'}（${esc(String(result.status))}${result.autoWoke?' · 已自动唤醒':''}${result.reason?' · '+esc(result.reason):''}）</span><small>${esc(result.at)}</small></div></div>${feedHtml}<div class="ctrl-confirm-actions"><button type="button" class="button primary" id="ctrl-modal-close">完成关闭</button></div></div>`;
  }
  const cb=body.querySelector('#ctrl-modal-close');if(cb)cb.onclick=()=>{modalClosed=true;dlg.close();};
 };
 if(dlg){
  stopFaceCamera();
  eb.textContent='QUICK NAVIGATION';ttl.textContent=`发送导航至「${name}」`;
  dlg.addEventListener('close',()=>{modalClosed=true;},{once:true});
  dlg.showModal();
 }
 feed.push({text:`准备发送目的地「${name}」至车机…`,ts:nowT()});
 startTaskTimer(startedAt);
 paint('running');
 let ok=false,status=0,reason='',autoWoke=false;
 try{
  busy.stage=1;paint('running');
  const res=await api('/api/nav/send',{method:'POST',body:JSON.stringify({car:state.car,fav_id:dest.id||null,name,address:dest.formatted_address||dest.address||name,lat:dest.lat,lon:dest.lon,prefer_address:!!dest.prefer_address})});
  ok=!!res.ok;status=res.status||200;reason=res.reason||res.message||'';autoWoke=!!res.auto_woke;
  busy.stage=2;
  feed.push({text:ok?`车机网关已确认接收导航目的地（HTTP ${status}${autoWoke?' · 已自动唤醒':''}）`:`发送未成功（HTTP ${status}${reason?' · '+reason:''}）`,ts:nowT()});
 }catch(err){
  ok=false;status=0;reason=err.message||'发送导航失败';
  feed.push({text:`请求失败：${reason}`,ts:nowT()});
 }
 stopTaskTimer();
 if(dlg&&!modalClosed&&dlg.open){
  ttl.textContent=ok?`已发送「${name}」到车机`:`导航发送未成功`;
  paint('done',{ok,status,reason,autoWoke,at:when(new Date(),true)});
 }
 toast(ok?`已发送「${name}」到车机导航`:`发送失败：${reason}`);
 if(state.view==='nav')loadNavView(state.epoch,true);
}
const autoExamples=[
 '工作日时，如果汽车停在恒大御景居，并且外面气温很低，则早上7点45开启空调加热到21摄氏度',
 '每天晚上22点后如果停在家且电量低于50%，开始充电并设置上限80%',
 '如果车内温度高于38度且驻车中，则自动车窗通风',
 '停在外面且未锁车时，自动锁车门并开启哨兵模式'
];
const autoActionCatalog=[
 ['auto_conditioning_start','开启空调',{}],
 ['auto_conditioning_stop','关闭空调',{}],
 ['set_temps','设置空调温度',{driver_temp:21,passenger_temp:21}],
 ['set_preconditioning_max','最大除霜预热',{on:true,manual_override:true}],
 ['remote_seat_heater_request','主驾座椅加热',{heater:0,level:3}],
 ['remote_steering_wheel_heater_request','方向盘加热开关',{on:true}],
 ['door_lock','锁车门',{}],
 ['door_unlock','解锁车门',{}],
 ['window_control','控制车窗',{command:'vent'}],
 ['set_sentry_mode','哨兵模式',{on:true}],
 ['charge_start','开始充电',{}],
 ['charge_stop','停止充电',{}],
 ['set_charge_limit','设置充电上限',{percent:80}],
 ['set_charging_amps','设置充电电流',{charging_amps:16}],
 ['flash_lights','闪灯寻车',{}],
 ['wake_up','唤醒车辆',{}]
];
function defaultAutoDraft(){
 return {
  name:'新建自动化规则',description:'',ai_summary:'手动设计的新规则，请填写条件与动作后复核启用。',
  ai_notes:'',safety_level:'medium',cooldown_min:120,wake_if_asleep:true,
  schedule:{days:[1,2,3,4,5],start_time:'07:45',end_time:'07:55'},
  conditions:[{type:'parked_state',value:'parked'}],
  actions:[{command:'auto_conditioning_start',params:{}}]
 };
}
async function ensureControlUnlockModal(){
 stopFaceCamera();
 const dlg=$('#detail-dialog'),eb=$('#detail-eyebrow'),ttl=$('#detail-title'),body=$('#detail-body');
 if(!dlg)return false;
 let fs={enrolled_count:0,profiles:[]};
 try{fs=await api('/api/control/face/status');}catch{}
 faceUi.enrolledCount=fs.enrolled_count||0;faceUi.profiles=fs.profiles||[];
 return new Promise(resolve=>{
  let settled=false;
  const finish=ans=>{if(settled)return;settled=true;stopFaceCamera();body.onclick=null;body.onsubmit=null;dlg.removeEventListener('close',onClose);dlg.close();resolve(ans);};
  const onClose=()=>{if(!settled){settled=true;stopFaceCamera();body.onclick=null;body.onsubmit=null;resolve(false);}};
  eb.textContent='FACE AUTHORIZATION';ttl.textContent='需要通过人脸识别解锁';
  const drawBody=()=>{
   const hasFace=faceUi.enrolledCount>0&&!faceUi.enrollToken;
   body.innerHTML=`<div class="ctrl-confirm-box">${hasFace?`<p>为防止误触发实车操作，请先通过人脸识别解锁自动化与控车权限。</p><div class="face-stage" id="face-stage"><video id="face-video" autoplay muted playsinline></video><canvas id="face-overlay"></canvas><div class="face-ring"></div><div class="face-stage-idle">${ctrlIco('faceId','is-lg')}<span>请点击开启摄像头完成人脸识别</span></div></div><div class="face-status-pill" id="face-status-text">点击下方按钮进行人脸识别</div><div class="ctrl-confirm-actions"><button type="button" class="button small-button" id="face-modal-cancel">取消</button><button type="button" class="button primary" id="face-modal-verify">${ctrlIco('faceId','is-sm')} 开始人脸识别</button></div>`:(faceUi.enrollToken?renderFaceManageBlock(faceUi.profiles):`<form id="face-modal-enroll-auth" class="ctrl-lock-form"><p class="small muted">尚未录入人脸，请先输入控制密码验证后再录入本人人脸。</p><label for="face-modal-pwd">控制密码</label><input id="face-modal-pwd" type="password" inputmode="numeric" autocomplete="off" placeholder="请输入控制密码" required><p id="face-modal-err" class="error-text" role="alert"></p><div class="ctrl-confirm-actions"><button type="button" class="button small-button" id="face-modal-cancel">取消</button><button type="submit" class="button primary">验证密码并录入人脸</button></div></form>`)}</div>`;
   if(faceUi.enrollToken){const vb=body.querySelector('#face-tab-verify');if(vb)vb.hidden=true;}
  };
  drawBody();
  dlg.addEventListener('close',onClose);
  dlg.showModal();
  if(faceUi.enrolledCount>0&&!faceUi.enrollToken){
   startFaceVerify(body,()=>{if(state.autoData){state.autoData.unlocked=true;state.autoData.control_unlocked=true;}finish(true);});
  }
  body.onclick=async e=>{
   if(e.target.closest('#face-modal-cancel')){finish(false);return;}
   if(e.target.closest('#face-modal-verify')){
    await startFaceVerify(body,()=>{if(state.autoData){state.autoData.unlocked=true;state.autoData.control_unlocked=true;}finish(true);});
    return;
   }
   if(e.target.closest('#face-enroll-start')){
    await startFaceEnroll(body,()=>{if(state.autoData){state.autoData.unlocked=true;state.autoData.control_unlocked=true;}finish(true);});
    return;
   }
  };
  body.onsubmit=async e=>{
   if(e.target.id!=='face-modal-enroll-auth')return;
   e.preventDefault();
   const pwd=body.querySelector('#face-modal-pwd')?.value||'',err=body.querySelector('#face-modal-err');
   if(err)err.textContent='';
   try{
    const res=await api('/api/control/face/enroll-auth',{method:'POST',body:JSON.stringify({password:pwd})});
    faceUi.enrollToken=res.enroll_token||'';
    drawBody();
   }catch(ex){if(err)err.textContent=ex.message||'控制密码不正确';}
  };
 });
}
function autoCondLabel(c){
 const t=c.type;
 if(t==='parked_state')return {parked:'驻车中',driving:'行驶中',charging:'充电中',unplugged:'未插枪',any:'任意状态'}[c.value]||c.value;
 if(t==='location_name')return `位于 ${c.name||'指定点'} (${c.radius_m||250}m)`;
 if(t==='outside_temp')return `车外 ${c.op} ${c.value}°C`;
 if(t==='inside_temp')return `车内 ${c.op} ${c.value}°C`;
 if(t==='battery_level')return `电量 ${c.op} ${c.value}%`;
 if(t==='sentry_mode')return c.value==='on'?'哨兵已开':'哨兵关闭';
 if(t==='locked')return c.value==='locked'?'已锁车':'未锁车';
 return t;
}
function autoActSummary(a){
 const n=ctrlCmdNames[a.command]||a.command,p=a.params||{};
 if(a.command==='set_temps')return `${n} ${p.driver_temp??21}°C`;
 if(a.command==='set_charge_limit')return `${n} ${p.percent??80}%`;
 if(a.command==='set_charging_amps')return `${n} ${p.charging_amps??16}A`;
 if(a.command==='window_control')return p.command==='close'?'一键关窗':'车窗通风';
 if(a.command==='set_sentry_mode')return p.on?'开启哨兵':'关闭哨兵';
 return n;
}
function renderAutomationStudio(){
 const r=state.autoDraft;
 if(!r)return '';
 const days=r.schedule?.days||[1,2,3,4,5,6,7];
 const wLabels=[[1,'一'],[2,'二'],[3,'三'],[4,'四'],[5,'五'],[6,'六'],[7,'日']];
 const condsHtml=(r.conditions||[]).map((c,i)=>{
  let fields='';
  if(c.type==='parked_state'){
   fields=`<div class="ctrl-field"><label>车辆状态</label><select data-auto-cond="${i}" data-field="value"><option value="parked" ${c.value==='parked'?'selected':''}>驻车停放中</option><option value="charging" ${c.value==='charging'?'selected':''}>正在充电</option><option value="unplugged" ${c.value==='unplugged'?'selected':''}>未插充电枪</option><option value="driving" ${c.value==='driving'?'selected':''}>行驶中</option><option value="any" ${c.value==='any'?'selected':''}>任意状态</option></select></div>`;
  }else if(c.type==='location_name'){
   const hasCoords=c.lat!=null&&c.lon!=null;
   fields=`<div class="ctrl-form-row"><div class="ctrl-field"><label>地点名称</label><input type="text" value="${esc(c.name||'')}" data-auto-cond="${i}" data-field="name" placeholder="例如：恒大御景居"></div><div class="ctrl-field" style="max-width:95px"><label>半径（米）</label><input type="number" min="50" max="5000" value="${esc(String(c.radius_m||250))}" data-auto-cond="${i}" data-field="radius_m"></div></div>
    <div class="ctrl-form-row"><button type="button" class="ctrl-chip" data-auto-resolve="${i}">检索高德坐标</button><button type="button" class="ctrl-chip" data-auto-usecar="${i}">用当前车位置</button><span class="auto-coord-badge ${hasCoords?'':'is-miss'}">${hasCoords?`已定位 ${Number(c.lat).toFixed(4)}, ${Number(c.lon).toFixed(4)}`:'尚未解析坐标，请点检索或用当前位置'}</span></div>
    ${c.formatted_address?`<small class="muted">${esc(c.formatted_address)}</small>`:''}`;
  }else if(['outside_temp','inside_temp','battery_level'].includes(c.type)){
   const unit=c.type==='battery_level'?'%':'°C';
   fields=`<div class="ctrl-form-row"><div class="ctrl-field" style="max-width:110px"><label>比较方式</label><select data-auto-cond="${i}" data-field="op"><option value="<=" ${c.op==='<='?'selected':''}>小于等于 ≤</option><option value="<" ${c.op==='<'?'selected':''}>小于 &lt;</option><option value=">=" ${c.op==='>='?'selected':''}>大于等于 ≥</option><option value=">" ${c.op==='>'?'selected':''}>大于 &gt;</option></select></div><div class="ctrl-field"><label>阈值（${unit}）</label><input type="number" step="${c.type==='battery_level'?'1':'0.5'}" value="${esc(String(c.value??10))}" data-auto-cond="${i}" data-field="value"></div></div>`;
  }else if(c.type==='locked'){
   fields=`<div class="ctrl-field"><label>车门锁状态</label><select data-auto-cond="${i}" data-field="value"><option value="locked" ${c.value==='locked'?'selected':''}>已锁车</option><option value="unlocked" ${c.value==='unlocked'?'selected':''}>未锁车</option></select></div>`;
  }else if(c.type==='sentry_mode'){
   fields=`<div class="ctrl-field"><label>哨兵状态</label><select data-auto-cond="${i}" data-field="value"><option value="on" ${c.value==='on'?'selected':''}>哨兵已开启</option><option value="off" ${c.value==='off'?'selected':''}>哨兵关闭</option></select></div>`;
  }
  const cTitle={parked_state:'车辆停行状态',location_name:'地理位置围栏',outside_temp:'车外气温',inside_temp:'车内温度',battery_level:'电池电量',locked:'车门锁状态',sentry_mode:'哨兵状态'}[c.type]||c.type;
  return `<div class="auto-block"><div class="auto-block-head"><span>${esc(cTitle)}</span><button type="button" class="auto-del-btn" data-auto-del-cond="${i}" title="移除条件">×</button></div>${fields}</div>`;
 }).join('');

 const actsHtml=(r.actions||[]).map((a,i)=>{
  const opts=autoActionCatalog.map(([cmd,lb])=>`<option value="${cmd}" ${a.command===cmd?'selected':''}>${esc(lb)}</option>`).join('');
  let pHtml='';
  if(a.command==='set_temps'){
   pHtml=`<div class="ctrl-form-row"><div class="ctrl-field"><label>主驾温度（°C）</label><input type="number" min="15" max="28" step="0.5" value="${esc(String(a.params?.driver_temp??21))}" data-auto-act="${i}" data-pfield="driver_temp"></div><div class="ctrl-field"><label>副驾温度（°C）</label><input type="number" min="15" max="28" step="0.5" value="${esc(String(a.params?.passenger_temp??21))}" data-auto-act="${i}" data-pfield="passenger_temp"></div></div>`;
  }else if(a.command==='set_charge_limit'){
   pHtml=`<div class="ctrl-field"><label>充电上限（%）</label><input type="number" min="50" max="100" value="${esc(String(a.params?.percent??80))}" data-auto-act="${i}" data-pfield="percent"></div>`;
  }else if(a.command==='set_charging_amps'){
   pHtml=`<div class="ctrl-field"><label>电流（安培）</label><input type="number" min="1" max="48" value="${esc(String(a.params?.charging_amps??16))}" data-auto-act="${i}" data-pfield="charging_amps"></div>`;
  }else if(a.command==='window_control'){
   pHtml=`<div class="ctrl-field"><label>车窗动作</label><select data-auto-act="${i}" data-pfield="command"><option value="vent" ${a.params?.command==='vent'?'selected':''}>通风开缝</option><option value="close" ${a.params?.command==='close'?'selected':''}>全部关闭</option></select></div>`;
  }else if(a.command==='set_sentry_mode'){
   pHtml=`<div class="ctrl-field"><label>哨兵开关</label><select data-auto-act="${i}" data-pfield="on"><option value="true" ${a.params?.on!==false?'selected':''}>开启哨兵</option><option value="false" ${a.params?.on===false?'selected':''}>关闭哨兵</option></select></div>`;
  }else if(a.command==='remote_seat_heater_request'){
   pHtml=`<div class="ctrl-form-row"><div class="ctrl-field"><label>座位</label><select data-auto-act="${i}" data-pfield="heater"><option value="0" ${(a.params?.heater??0)===0?'selected':''}>主驾</option><option value="1" ${a.params?.heater===1?'selected':''}>副驾</option></select></div><div class="ctrl-field"><label>挡位</label><select data-auto-act="${i}" data-pfield="level"><option value="1" ${a.params?.level===1?'selected':''}>一档</option><option value="2" ${a.params?.level===2?'selected':''}>二档</option><option value="3" ${(a.params?.level??3)===3?'selected':''}>三档</option></select></div></div>`;
  }
  return `<div class="auto-block"><div class="auto-block-head"><span>步骤 ${i+1}</span><button type="button" class="auto-del-btn" data-auto-del-act="${i}" title="移除动作">×</button></div><div class="ctrl-field"><select data-auto-act="${i}" data-field="command">${opts}</select></div>${pHtml}</div>`;
 }).join('');

 const dry=state.autoDryRun;
 const dryHtml=dry?`<div class="auto-dryrun"><div class="auto-block-head"><span>试运行模拟结果（对照当前实车状态，未发送控车指令）</span><span class="auto-status-tag ${dry.matched?'is-active':'is-paused'}">${dry.matched?'全部条件满足（将触发）':'暂不满足触发条件'}</span></div><div class="auto-dryrun-list">${(dry.checks||[]).map(ch=>`<span class="auto-check-pill ${ch.passed?'is-pass':'is-fail'}">${ch.passed?'✓':'✗'} ${esc(ch.label)} · 当前 ${esc(ch.actual)} / 目标 ${esc(ch.expected)}</span>`).join('')}</div></div>`:'';

 return `<section class="panel auto-studio" id="auto-studio">
  <div class="auto-studio-head">
   <div class="auto-studio-title">
    <span class="auto-status-tag is-draft_review">${state.autoDraftId?'人工复核与编辑':'AI 草案 · 待人工复核'}</span>
    <input type="text" id="auto-rule-name" value="${esc(r.name||'')}" maxlength="80" placeholder="规则名称">
   </div>
   ${state.autoModel?`<span class="ctrl-pill">设计来源 · ${esc(state.autoModel)}</span>`:''}
  </div>
  ${(r.ai_summary||r.ai_notes)?`<div class="auto-ai-note">${r.ai_summary?`<strong>流程解读：${esc(r.ai_summary)}</strong>`:''}${r.ai_notes?`<span>复核提醒：${esc(r.ai_notes)}</span>`:''}</div>`:''}
  <div class="auto-flow">
   <div class="auto-node is-when">
    <span class="auto-node-tag">1. 何时触发 · WHEN</span>
    <div class="ctrl-field"><label>生效星期（点击切换）</label><div class="auto-days">${wLabels.map(([n,lb])=>`<button type="button" class="auto-day ${days.includes(n)?'active':''}" data-auto-day="${n}">${lb}</button>`).join('')}</div></div>
    <div class="ctrl-presets"><button type="button" class="ctrl-chip" data-auto-daypreset="work">工作日</button><button type="button" class="ctrl-chip" data-auto-daypreset="weekend">周末</button><button type="button" class="ctrl-chip" data-auto-daypreset="all">每天</button></div>
    <div class="ctrl-form-row"><div class="ctrl-field"><label>开始时间</label><input type="time" id="auto-start-time" value="${esc(r.schedule?.start_time||'00:00')}"></div><div class="ctrl-field"><label>结束时间</label><input type="time" id="auto-end-time" value="${esc(r.schedule?.end_time||'23:59')}"></div></div>
    <div class="ctrl-form-row"><div class="ctrl-field"><label>冷却防抖（分钟）</label><input type="number" id="auto-cooldown" min="1" max="1440" value="${esc(String(r.cooldown_min||120))}"></div><label class="ctrl-check"><input type="checkbox" id="auto-wake" ${r.wake_if_asleep!==false?'checked':''}>休眠时先唤醒</label></div>
   </div>
   <div class="auto-node is-if">
    <span class="auto-node-tag">2. 满足条件 · IF</span>
    ${condsHtml||'<p class="small muted">暂无条件，请从下方添加</p>'}
    <div class="ctrl-presets"><button type="button" class="ctrl-chip" data-auto-addcond="location_name">+ 地点</button><button type="button" class="ctrl-chip" data-auto-addcond="outside_temp">+ 车外温</button><button type="button" class="ctrl-chip" data-auto-addcond="inside_temp">+ 车内温</button><button type="button" class="ctrl-chip" data-auto-addcond="battery_level">+ 电量</button><button type="button" class="ctrl-chip" data-auto-addcond="parked_state">+ 停行状态</button><button type="button" class="ctrl-chip" data-auto-addcond="locked">+ 锁车状态</button></div>
   </div>
   <div class="auto-node is-then">
    <span class="auto-node-tag">3. 执行动作 · THEN</span>
    ${actsHtml}
    <div class="ctrl-presets"><button type="button" class="ctrl-chip" id="auto-add-action">+ 添加执行动作</button></div>
   </div>
  </div>
  ${dryHtml}
  <div class="auto-review-bar">
   <div class="ctrl-banner-actions">
    <button type="button" class="button small-button" id="auto-dryrun-btn">试运行模拟</button>
    <button type="button" class="button small-button" id="auto-save-draft">保存为待复核草稿</button>
    <button type="button" class="button small-button" id="auto-cancel-draft">取消编辑</button>
   </div>
   <button type="button" class="button primary" id="auto-approve-btn">人工复核通过并启用</button>
  </div>
 </section>`;
}
function renderAutomationView(){
 const d=state.autoData;
 if(!d||!d.unlocked)return renderControlLocked('自动化控制中心已锁定','自动化规则可直接触发控车指令，进入、设计或管理自动化规则前请先完成人脸识别。','开始人脸识别解锁','automation');
 const snap=d.snapshot||{},ntfy=d.ntfy||{ntfy_enabled:true,ntfy_url:'http://64.204.27.192/locrianfifth'},atask=state.autoTask,ares=state.autoTaskResult;
 const statusText={active:'运行中',draft_review:'待人工复核',paused:'已暂停'};
 const isAutoBusy=(kind,id=null)=>atask&&atask.kind===kind&&(id==null||Number(atask.id)===Number(id));
 const rulesHtml=(d.rules||[]).map(row=>{
  const r=row.rule_json||{},sc=r.schedule||{};
  const condPills=(r.conditions||[]).map(c=>`<span class="ctrl-pill">${esc(autoCondLabel(c))}</span>`).join('');
  const actPills=(r.actions||[]).map(a=>`<span class="ctrl-pill is-ok">${esc(autoActSummary(a))}</span>`).join('');
  const wdMap={1:'一',2:'二',3:'三',4:'四',5:'五',6:'六',7:'日'};
  const dTxt=(sc.days||[]).length===7?'每天':((sc.days||[]).join(',')==='1,2,3,4,5'?'工作日':`周${(sc.days||[]).map(x=>wdMap[x]||x).join('·')}`);
  const testRun=isAutoBusy('test',row.id),togRun=isAutoBusy('toggle',row.id),nowRun=isAutoBusy('runnow',row.id),delRun=isAutoBusy('del',row.id);
  return `<article class="panel auto-rule-card">
   <div class="auto-rule-top">
    <div class="ctrl-banner-title"><strong>${esc(row.name)}</strong><span class="auto-status-tag is-${esc(row.status)}">${esc(statusText[row.status]||row.status)}</span></div>
    <div class="auto-rule-actions">
     <button type="button" class="button small-button" data-auto-edit="${row.id}" ${atask?'disabled':''}>复核编辑</button>
     <button type="button" class="button small-button ${testRun?'is-task-busy':''}" data-auto-test="${row.id}" ${atask?'disabled':''}>${testRun?`${ctrlIco('loader','is-sm ctrl-spin')} 试运行中…`:'试运行'}</button>
     ${row.status==='active'?`<button type="button" class="button small-button ${togRun?'is-task-busy':''}" data-auto-toggle="${row.id}" data-target="paused" ${atask?'disabled':''}>${togRun?`${ctrlIco('loader','is-sm ctrl-spin')} 暂停中…`:'暂停'}</button>`:`<button type="button" class="button small-button ${togRun?'is-task-busy':''}" data-auto-toggle="${row.id}" data-target="active" ${atask?'disabled':''}>${togRun?`${ctrlIco('loader','is-sm ctrl-spin')} 启用中…`:'复核启用'}</button>`}
     <button type="button" class="button small-button ${nowRun?'is-task-busy':''}" data-auto-runnow="${row.id}" ${atask?'disabled':''}>${nowRun?`${ctrlIco('loader','is-sm ctrl-spin')} 执行中…`:'立即执行'}</button>
     <button type="button" class="button small-button ${delRun?'is-task-busy':''}" data-auto-del="${row.id}" ${atask?'disabled':''}>${delRun?`${ctrlIco('loader','is-sm ctrl-spin')} 删除中…`:'删除'}</button>
    </div>
   </div>
   <div class="ctrl-pills"><span class="ctrl-pill">${esc(dTxt)} ${esc(sc.start_time||'00:00')}-${esc(sc.end_time||'23:59')}</span>${condPills}${actPills}</div>
   <div class="auto-rule-meta"><span>已触发 ${fmt(row.trigger_count||0,0)} 次</span><span>冷却 ${fmt(r.cooldown_min||60,0)} 分钟</span><span>${row.last_triggered_at?'上次触发 '+esc(when(row.last_triggered_at,true)):'尚未触发过'}</span></div>
  </article>`;
 }).join('');

 const runsHtml=(d.runs||[]).map(run=>`<tr><td>${esc(when(run.created_at,true))}</td><td><strong>${esc(run.rule_name||('规则 #'+run.rule_id))}</strong></td><td>${esc({scheduler:'定时调度',manual:'手动触发',dry_run:'试运行'}[run.trigger_source]||run.trigger_source)}</td><td><span class="table-tag ${run.ok?'':'gray'}">${run.matched?(run.ok?'已执行成功':'执行异常'):'条件未满足'}</span></td><td><code>${esc((run.actions||[]).map(a=>`${a.command}:${a.ok?'ok':(a.reason||a.status)}`).join(', ')||'—')}</code></td></tr>`).join('');

 return `<div class="auto-shell">
  <section class="panel auto-composer">
   <div class="auto-comp-head">
    <div><h2>一句话让 AI 设计自动化流程</h2><p>输入触发时间、地点、气温或电量要求，AI 会自动生成可视化条件与动作，人工复核后再开启。</p></div>
    <div class="ctrl-pills">
     <span class="ctrl-pill">状态 ${esc(stateNames[snap.online_state]||snap.online_state||'未知')}</span>
     <span class="ctrl-pill">车外 ${fmt(snap.outside_temp)}°C</span>
     <span class="ctrl-pill">车内 ${fmt(snap.inside_temp)}°C</span>
     <span class="ctrl-pill">电量 ${fmt(snap.battery_level,0)}%</span>
     <button type="button" class="button small-button" id="auto-face-manage">${ctrlIco('faceId','is-sm')} 人脸管理</button>
     <button type="button" class="button small-button" id="auto-lock-now">立即锁定</button>
    </div>
   </div>
   <div class="auto-prompt-row">
    <textarea id="auto-prompt-input" placeholder="例如：工作日时，如果汽车停在恒大御景居，并且外面气温很低，则早上7点45开启空调加热到21摄氏度">${esc(state.autoPrompt||'')}</textarea>
    <div class="auto-prompt-btns">
     <button type="button" class="button primary ${state.autoDesigning?'is-task-busy':''}" id="auto-ai-design" ${state.autoDesigning||atask?'disabled':''}>${state.autoDesigning?`${ctrlIco('loader','is-sm ctrl-spin')} AI 正在设计…`:'✦ AI 设计流程'}</button>
     <button type="button" class="button small-button" id="auto-new-blank" ${atask?'disabled':''}>+ 空白可视化规则</button>
    </div>
   </div>
   <div class="auto-examples">${autoExamples.map((ex,idx)=>`<button type="button" class="auto-ex-btn" data-auto-example="${idx}">${esc(ex)}</button>`).join('')}</div>
  </section>
  ${atask?renderTaskBanner(atask):''}
  ${ares?`<div class="auto-task-result ${ares.ok?'is-ok':'is-err'} task-flash"><div class="task-banner-head"><span class="ctrl-result-main">${ctrlIco(ares.ok?'check':'x')} <strong>${esc(ares.title)}</strong> · ${esc(ares.summary)}</span><small>${esc(ares.at||'')}</small></div>${ares.actions?.length?`<div class="auto-task-actions">${ares.actions.map(a=>`<span class="ctrl-status-tag ${a.ok?'is-ok':'is-err'}">${ctrlIco(a.ok?'check':'x','is-sm')} ${esc(ctrlCmdNames[a.command]||a.command)}${a.reason?' · '+esc(a.reason):''}</span>`).join('')}</div>`:''}</div>`:''}
  ${renderAutomationStudio()}
  <section class="panel auto-notify-card">
   <div class="auto-comp-head">
    <div><h3>${ctrlIco('speaker','is-sm')} 自动化事件推送（ntfy）</h3><p>自动化规则一旦触发执行或执行失败，立即推送通知到指定 ntfy 订阅主题。</p></div>
    <span class="ctrl-card-status ${ntfy.ntfy_enabled?'is-ok':''}">${ctrlIco(ntfy.ntfy_enabled?'check':'x','is-sm')} ${ntfy.ntfy_enabled?'推送已开启':'推送已关闭'}</span>
   </div>
   <div class="auto-notify-row">
    <label class="ctrl-check"><input type="checkbox" id="auto-ntfy-enabled" ${ntfy.ntfy_enabled?'checked':''}>启用触发与失败通知</label>
    <div class="ctrl-field auto-notify-field"><label for="auto-ntfy-url">ntfy 订阅主题地址</label><input id="auto-ntfy-url" type="text" value="${esc(ntfy.ntfy_url||'http://64.204.27.192/locrianfifth')}" placeholder="http://64.204.27.192/locrianfifth"></div>
    <button type="button" class="button small-button" id="auto-ntfy-save">${ctrlIco('check','is-sm')} 保存配置</button>
    <button type="button" class="button primary small-button" id="auto-ntfy-test" ${state.autoNtfyTesting?'disabled':''}>${ctrlIco(state.autoNtfyTesting?'loader':'nav','is-sm'+(state.autoNtfyTesting?' ctrl-spin':''))} ${state.autoNtfyTesting?'发送中…':'测试推送'}</button>
   </div>
   ${state.autoNtfyResult?`<div class="ctrl-result ${state.autoNtfyResult.ok?'is-ok':'is-err'}"><span class="ctrl-result-main">${ctrlIco(state.autoNtfyResult.ok?'check':'x','is-sm')} ${esc(state.autoNtfyResult.message)} · <code>${esc(state.autoNtfyResult.url||'')}</code></span><small>${esc(state.autoNtfyResult.at||'')}</small></div>`:''}
  </section>
  <section class="auto-rules-list">${rulesHtml||'<div class="panel ctrl-card"><h3>尚无自动化规则</h3><p class="ctrl-card-desc">在上方输入需求并让 AI 设计第一条自动化工作流，或点击示例快速体验。</p></div>'}</section>
  <section class="panel ctrl-history"><div class="panel-head"><div><h3>自动化执行与试运行日志</h3><p>保留最近 30 条评估、试运行与实车动作记录</p></div></div><div class="table-wrap"><table><thead><tr><th>时间</th><th>规则</th><th>来源</th><th>结论</th><th>动作明细</th></tr></thead><tbody>${runsHtml||'<tr><td colspan="5" class="muted">暂无执行日志</td></tr>'}</tbody></table></div></section>
 </div>`;
}
async function loadAutomationView(epoch,quiet=false){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='正在读取自动化规则…';
 if(!quiet&&!state.autoData)$('#view').innerHTML='<div class="loading-panel"><div class="loading-dot"></div>正在加载自动化中心…</div>';
 try{
  const data=await api('/api/automation/list?'+new URLSearchParams({car:String(state.car)}));
  if(epoch!==state.epoch)return;
  state.autoData=data;state.controlUnlocked=!!data.unlocked;
  $('#view').innerHTML=renderAutomationView();
  notify('');$('#refresh-status').textContent='检查于 '+when(new Date());
  if(!data.unlocked&&(data.face_enrolled_count||0)>0&&!faceUi.enrollToken&&faceUi.tab!=='manage'&&faceUi.autoStartedView!=='automation:'+epoch){
   faceUi.autoStartedView='automation:'+epoch;
   startFaceVerify($('#view'),()=>loadAutomationView(state.epoch,false));
  }
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='更新失败';}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
function handleAutoError(err){
 if(/控制密码|人脸识别/i.test(String(err?.message||''))){
  state.controlUnlocked=false;state.autoData={unlocked:false};
  if(state.view==='automation')loadAutomationView(state.epoch,true);
 }
 toast(err?.message||'操作失败');
}
async function runAutoTask(kind,id,title,steps,fn){
 const startedAt=Date.now();
 state.autoTask={kind,id,title,stage:0,startedAt,steps};
 startTaskTimer(startedAt);
 if(state.view==='automation')$('#view').innerHTML=renderAutomationView();
 try{return await fn(s=>{if(state.autoTask&&state.autoTask.startedAt===startedAt){state.autoTask.stage=s;if(state.view==='automation')$('#view').innerHTML=renderAutomationView();}});}
 finally{stopTaskTimer();state.autoTask=null;}
}
async function saveOrApproveAutomation(targetStatus){
 if(!state.autoDraft)return;
 if(targetStatus==='active'&&!state.autoData?.unlocked){
  const ok=await ensureControlUnlockModal();
  if(!ok)return;
 }
 const ruleName=state.autoDraft.name||'自动化规则';
 try{
  await runAutoTask('save',state.autoDraftId,(targetStatus==='active'?'正在复核并启用：':'正在保存草稿：')+ruleName,['校验规则结构','写入自动化配置','刷新规则列表'],async setStage=>{
   const res=await api('/api/automation/save',{method:'POST',body:JSON.stringify({
    car:state.car,id:state.autoDraftId,prompt:state.autoPrompt,designer:state.autoDesigner||'manual',status:targetStatus,rule:state.autoDraft
   })});
   setStage(2);
   state.autoTaskResult={ok:true,title:ruleName,summary:targetStatus==='active'?'已复核通过并启用':'已保存为待人工复核草稿',actions:[],at:when(new Date(),true)};
   toast(targetStatus==='active'?'复核通过，自动化规则已启用':'已暂存为待人工复核草稿');
   state.autoDraft=null;state.autoDraftId=null;state.autoDryRun=null;
   await loadAutomationView(state.epoch,true);
  });
 }catch(e){
  state.autoTaskResult={ok:false,title:ruleName,summary:e.message||'保存失败',actions:[],at:when(new Date(),true)};
  handleAutoError(e);
  if(state.view==='automation')$('#view').innerHTML=renderAutomationView();
 }
}
async function loadAssistantView(epoch,quiet=false){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='正在读取 AI 助手…';
 if(!quiet&&!$('#assistant-shell'))$('#view').innerHTML='<div class="loading-panel">正在连接 OpenRouter AI 助手…</div>';
 try{
  const [ov,chat]=await Promise.all([fetchAi('/api/ai/overview?'+query()),fetchAi('/api/ai/chat?'+query())]);
  if(epoch!==state.epoch)return;
  const q=ov.quota||chat.quota;
  const driveCards=(ov.drive_insights||[]).map(d=>`<div class="ai-drive-item"><div class="ai-drive-head"><strong>${esc(d.title)}</strong><span>${esc(d.updated_bj||'')}</span></div><div class="ai-body">${aiText(d.content)}</div></div>`).join('');
  if(quiet&&$('#assistant-shell')){
   if($('#ai-quota-pill'))$('#ai-quota-pill').textContent=quotaMeta(q)||'正在使用免费模型路由';
   if($('#ai-quota-slot'))$('#ai-quota-slot').innerHTML=quotaBanner(q);
   if($('#ai-summaries-slot'))$('#ai-summaries-slot').innerHTML=`${renderAiCard('state_summary','当前车辆状态总结与建议',ov.state_summary,q)}${renderAiCard('weekly_digest','本周驾驶与能耗简报',ov.weekly_digest,q)}${renderAiCard('history_summary','车辆历史情况总结与建议',ov.history_summary,q)}${renderAiCard('charging_summary','充电记录历史与养护建议',ov.charging_summary,q)}`;
   if($('#ai-drives-slot'))$('#ai-drives-slot').innerHTML=driveCards||'<p class="small muted">暂无行程分析，稍后将自动生成。</p>';
   if($('#chat-messages')&&!$('#chat-send')?.disabled&&document.activeElement?.id!=='chat-input')$('#chat-messages').innerHTML=renderChatMessages(chat.messages);
  }else{
   $('#view').innerHTML=renderSubTabs('assistant')+`<div id="assistant-shell" class="assistant-shell">
    <section class="panel ai-status-bar"><div><span class="eyebrow">OPENROUTER · ${esc(ov.model||'openrouter/free')}</span><h2>AI 车务助手与自动总结</h2><p id="ai-quota-pill" class="small muted">${esc(quotaMeta(q)||'正在使用免费模型路由')}</p></div><div class="ai-card-actions"><button type="button" class="button small-button" id="ai-refresh-all">刷新全部分析</button></div></section>
    <div id="ai-quota-slot">${quotaBanner(q)}</div>
    <section class="panel chat-shell"><div class="panel-head"><div><h2>AI 对话问答</h2><p>实时读取车辆位置、电量、行程、充电、告警与历史记录</p></div><button type="button" class="button small-button" id="chat-clear">清空对话</button></div>
     <div class="chat-messages" id="chat-messages">${renderChatMessages(chat.messages)}</div>
     <div class="chat-chips">${Journal.prompts.map(p=>`<button type="button" class="chat-chip" data-chat-prompt="${esc(p)}">${esc(p)}</button>`).join('')}</div>
     <form class="chat-form" id="chat-form"><textarea id="chat-input" rows="2" placeholder="输入想了解的问题，例如：最近这次行程能耗和车速怎么样？"></textarea><button type="submit" class="button primary" id="chat-send">发送</button></form>
    </section>
    <div id="ai-summaries-slot" class="ai-summary-stack">${renderAiCard('state_summary','当前车辆状态总结与建议',ov.state_summary,q)}${renderAiCard('weekly_digest','本周驾驶与能耗简报',ov.weekly_digest,q)}${renderAiCard('history_summary','车辆历史情况总结与建议',ov.history_summary,q)}${renderAiCard('charging_summary','充电记录历史与养护建议',ov.charging_summary,q)}</div>
    <section class="panel ai-drives-panel"><div class="panel-head"><div><h2>各次行程具体总结与建议</h2><p>每次行驶自动生成专项总结与改进建议</p></div></div><div id="ai-drives-slot" class="ai-drives-list">${driveCards||'<p class="small muted">暂无行程分析，稍后将自动生成。</p>'}</div></section>
   </div>`;
   const box=$('#chat-messages');if(box)box.scrollTop=box.scrollHeight;
  }
  notify('');$('#refresh-status').textContent='检查于 '+when(new Date());
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='更新失败';}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
async function sendChat(text){
 const input=$('#chat-input'),btn=$('#chat-send'),box=$('#chat-messages');
 text=(text||'').trim();if(!text||!btn||btn.disabled)return;
 btn.disabled=true;if(input)input.disabled=true;
 const emptyEl=box?.querySelector('.chat-empty');if(emptyEl)emptyEl.remove();
 if(box){box.insertAdjacentHTML('beforeend',`<div class="chat-msg is-user"><div class="chat-meta">我 · ${esc(when(new Date(),true))}</div><div class="chat-bubble">${aiText(text)}</div></div><div class="chat-msg is-ai is-typing"><div class="chat-meta">Tesla AI 助手</div><div class="chat-bubble">正在分析车辆数据…</div></div>`);box.scrollTop=box.scrollHeight;}
 try{
  const data=await fetchAi('/api/ai/chat',{method:'POST',body:JSON.stringify({car:state.car,message:text})});
  const typing=box?.querySelector('.is-typing');if(typing)typing.remove();
  if(data.quota_exceeded){
   if($('#ai-quota-slot'))$('#ai-quota-slot').innerHTML=quotaBanner(data.quota);
   if(box)box.insertAdjacentHTML('beforeend',`<div class="chat-msg is-ai"><div class="chat-meta">系统提示</div><div class="chat-bubble">${quotaBanner(data.quota)}</div></div>`);
  }else if(data.reply){
   if(input)input.value='';
   if(box)box.insertAdjacentHTML('beforeend',`<div class="chat-msg is-ai"><div class="chat-meta">Tesla AI 助手 · ${esc(data.reply.time_bj||when(new Date(),true))}</div><div class="chat-bubble">${aiText(data.reply.content)}${Journal.references(data.reply)}</div></div>`);
   if(data.quota&&$('#ai-quota-pill'))$('#ai-quota-pill').textContent=quotaMeta(data.quota)||'';
  }
 }catch(e){
  const typing=box?.querySelector('.is-typing');if(typing)typing.remove();
  toast(e.message);
 }finally{
  btn.disabled=false;if(input){input.disabled=false;input.focus();}
  if(box)box.scrollTop=box.scrollHeight;
 }
}
document.addEventListener('click',async e=>{
 const ref=e.target.closest('button[data-ai-refresh]');
 if(ref){
  const scope=ref.dataset.aiRefresh;
  await withBtnBusy(ref,`${ctrlIco('loader','is-sm ctrl-spin')} 生成中…`,async()=>{
   try{
    const data=await fetchAi('/api/ai/insight',{method:'POST',body:JSON.stringify({car:state.car,scope,force:true})});
    if(data.quota_exceeded){
     toast(`${data.quota?.reason||'OpenRouter 暂时不可用'} · ${quotaMeta(data.quota)||'请稍后重试'}`);
     const card=ref.closest('[data-ai-card]');
     if(card){const h=card.querySelector('.ai-body')||card.querySelector('.ai-quota-warn')||card.querySelector('.muted');if(h)h.outerHTML=quotaBanner(data.quota);}
    }else if(data.insight){
     const card=ref.closest('[data-ai-card]');
     const title=card?.querySelector('h2')?.textContent||'AI 分析';
     if(card)card.outerHTML=renderAiCard(scope,title,data.insight,data.quota,card.classList.contains('is-compact'));
    }
   }catch(err){toast(err.message);}
  });
  return;
 }
 if(e.target.closest('#ai-refresh-all')){
  const btn=e.target.closest('#ai-refresh-all');
  await withBtnBusy(btn,`${ctrlIco('loader','is-sm ctrl-spin')} 刷新中…`,async()=>{
   try{
    const data=await fetchAi('/api/ai/insight',{method:'POST',body:JSON.stringify({car:state.car,scope:'all',force:true})});
    if(data.quota_exceeded)toast(`${data.quota?.reason||'OpenRouter 暂时不可用'} · ${quotaMeta(data.quota)||'请稍后重试'}`);
    await loadAssistantView(state.epoch,true);
   }catch(err){toast(err.message);}
  });
  return;
 }
 const chip=e.target.closest('button[data-chat-prompt]');
 if(chip){sendChat(chip.dataset.chatPrompt);return;}
 const ctrlTab=e.target.closest('button[data-ctrl-tab]');
 if(ctrlTab){state.controlTab=ctrlTab.dataset.ctrlTab;if(state.view==='control')$('#view').innerHTML=renderControlView();return;}
 const seatBtn=e.target.closest('button[data-ctrl-seat]');
 if(seatBtn){state.controlSeat=Number(seatBtn.dataset.ctrlSeat||0);document.querySelectorAll('.ctrl-seat-btn').forEach(b=>b.classList.toggle('active',Number(b.dataset.ctrlSeat)===state.controlSeat));return;}
 const seatLv=e.target.closest('button[data-ctrl-seat-level]');
 if(seatLv){sendVehicleControl('remote_seat_heater_request',{heater:Number(state.controlSeat||0),level:Number(seatLv.dataset.ctrlSeatLevel||0)});return;}
 const stepBtn=e.target.closest('button[data-ctrl-step]');
 if(stepBtn){const inp=$(stepBtn.dataset.ctrlStep);if(inp){const mn=Number(inp.min||0),mx=Number(inp.max||100),nv=Math.max(mn,Math.min(mx,Number(inp.value||0)+Number(stepBtn.dataset.step||0)));inp.value=String(nv);inp.dispatchEvent(new Event('input',{bubbles:true}));}return;}
 const presetBtn=e.target.closest('button[data-ctrl-preset]');
 if(presetBtn){const inp=$(presetBtn.dataset.ctrlPreset);if(inp){inp.value=String(presetBtn.dataset.val);inp.dispatchEvent(new Event('input',{bubbles:true}));}return;}
 const tempSync=e.target.closest('button[data-ctrl-temp-sync]');
 if(tempSync){const v=String(tempSync.dataset.ctrlTempSync||22),d=$('#ctrl-dtemp'),p=$('#ctrl-ptemp');if(d){d.value=v;d.dispatchEvent(new Event('input',{bubbles:true}));}if(p){p.value=v;p.dispatchEvent(new Event('input',{bubbles:true}));}return;}
 const ctrlBtn=e.target.closest('[data-ctrl-cmd]');
 if(ctrlBtn){
  let p={};try{p=JSON.parse(ctrlBtn.dataset.ctrlParams||'{}');}catch{}
  sendVehicleControl(ctrlBtn.dataset.ctrlCmd,p,ctrlBtn.dataset.ctrlConfirm||'');return;
 }
 const valetBtn=e.target.closest('button[data-ctrl-valet]');
 if(valetBtn){
  const f=valetBtn.closest('form'),on=valetBtn.dataset.ctrlValet==='on',pw=(f?.querySelector('[name="password"]')?.value||'').trim();
  const msg=on?'确认要开启代客模式吗？':'确认要关闭代客模式吗？';
  sendVehicleControl('set_valet_mode',pw?{on,password:pw}:{on},msg);return;
 }
 const pinBtn=e.target.closest('button[data-ctrl-pindrive]');
 if(pinBtn){
  const f=pinBtn.closest('form'),on=pinBtn.dataset.ctrlPindrive==='on',pw=(f?.querySelector('[name="password"]')?.value||'').trim();
  sendVehicleControl('set_pin_to_drive',{on,password:pw},on?'确认要开启驾驶密码保护吗？':'确认要关闭驾驶密码保护吗？');return;
 }
 const spdBtn=e.target.closest('button[data-ctrl-speedpin]');
 if(spdBtn){
  const f=spdBtn.closest('form'),act=spdBtn.dataset.ctrlSpeedpin,pin=(f?.querySelector('[name="pin"]')?.value||'').trim();
  if(act==='activate')sendVehicleControl('speed_limit_activate',{pin},'确认要开启限速模式吗？');
  else if(act==='deactivate')sendVehicleControl('speed_limit_deactivate',{pin});
  else sendVehicleControl('speed_limit_clear_pin',{pin},'确认要清除限速密码吗？');
  return;
 }
 const copBtn=e.target.closest('button[data-ctrl-cop]');
 if(copBtn){
  const f=copBtn.closest('form'),fan=!!f?.querySelector('#ctrl-cop-fan')?.checked;
  sendVehicleControl('set_cabin_overheat_protection',{on:copBtn.dataset.ctrlCop==='on',fan_only:fan});return;
 }
 const autoSeatBtn=e.target.closest('button[data-ctrl-autoseat]');
 if(autoSeatBtn){
  const f=autoSeatBtn.closest('form'),pos=Number(f?.querySelector('[name="auto_seat_position"]')?.value||1);
  sendVehicleControl('remote_auto_seat_climate_request',{auto_seat_position:pos,auto_climate_on:autoSeatBtn.dataset.ctrlAutoseat==='on'});return;
 }
 if(e.target.closest('#ctrl-refresh')){await withBtnBusy(e.target.closest('#ctrl-refresh'),`${ctrlIco('loader','is-sm ctrl-spin')} 刷新中…`,()=>loadControlView(state.epoch,true));return;}
 if(e.target.closest('#ctrl-sync-now')){
  const btn=e.target.closest('#ctrl-sync-now');
  await withBtnBusy(btn,`${ctrlIco('loader','is-sm ctrl-spin')} 拉取中…`,async()=>{
   try{
    const sres=await api('/api/control/sync',{method:'POST',body:JSON.stringify({car:state.car})});
    await loadControlView(state.epoch,true);
    toast(sres.ok?'已从车端拉取并刷新最新回传状态':(sres.message||'拉取车况失败'));
   }catch(err){toast(err.message||'拉取车况失败');}
  });return;
 }
 if(e.target.closest('#ctrl-reverify-btn')&&state.controlLastResult){
  const btn=e.target.closest('#ctrl-reverify-btn'),last=state.controlLastResult;
  await withBtnBusy(btn,`${ctrlIco('loader','is-sm ctrl-spin')} 核对中…`,async()=>{
   try{
    await api('/api/control/sync',{method:'POST',body:JSON.stringify({car:state.car})});
    const refreshed=await api('/api/control/status?'+new URLSearchParams({car:String(state.car)}));
    state.controlData=refreshed;state.controlUnlocked=!!refreshed.unlocked;
    const v=verifyControlOutcome(last.command,last.params||{},refreshed,last.sentAtMs||0);
    Object.assign(last,{verifiedStatus:v.status,verifiedOk:v.verifiedOk,verifiedText:v.verifiedText,expectedText:v.expectedText,actualText:v.actualText,sourceLabel:v.sourceLabel,returnedAt:v.returnedAt,justFinished:true,at:when(new Date(),true)});
    $('#view').innerHTML=renderControlView();
    toast(v.status==='confirmed'?`已确认回传到位（${v.actualText}）`:`已更新回传：${v.actualText}`);
   }catch(err){toast(err.message||'核对回传失败');}
  });return;
 }
 if(e.target.closest('#ctrl-face-manage')||e.target.closest('#auto-face-manage')){openFaceManageModal();return;}
 if(e.target.closest('#face-verify-start')&&!e.target.closest('#detail-dialog')){
  startFaceVerify($('#view'),()=>state.view==='automation'?loadAutomationView(state.epoch,false):loadControlView(state.epoch,false));return;
 }
 if(e.target.closest('#face-enroll-start')&&!e.target.closest('#detail-dialog')){
  startFaceEnroll($('#view'),()=>state.view==='automation'?loadAutomationView(state.epoch,false):loadControlView(state.epoch,false));return;
 }
 if(e.target.closest('#face-tab-manage')&&!e.target.closest('#detail-dialog')){
  stopFaceCamera();faceUi.tab='manage';
  $('#view').innerHTML=state.view==='automation'?renderAutomationView():renderControlView();return;
 }
 if(e.target.closest('#face-tab-verify')&&!e.target.closest('#detail-dialog')){
  stopFaceCamera();faceUi.tab='verify';faceUi.enrollToken='';
  $('#view').innerHTML=state.view==='automation'?renderAutomationView():renderControlView();return;
 }
 const delFace=e.target.closest('[data-face-del]');
 if(delFace&&!e.target.closest('#detail-dialog')){
  const id=Number(delFace.dataset.faceDel);
  try{
   const res=await api('/api/control/face/delete',{method:'POST',body:JSON.stringify({id,enroll_token:faceUi.enrollToken})});
   faceUi.enrolledCount=res.enrolled_count||0;faceUi.profiles=res.profiles||[];
   if(state.controlData){state.controlData.face_enrolled_count=faceUi.enrolledCount;state.controlData.face_profiles=faceUi.profiles;}
   if(state.autoData){state.autoData.face_enrolled_count=faceUi.enrolledCount;state.autoData.face_profiles=faceUi.profiles;}
   toast('已删除该人脸档案');
   $('#view').innerHTML=state.view==='automation'?renderAutomationView():renderControlView();
  }catch(err){toast(err.message||'删除失败');}
  return;
 }
 if(e.target.closest('#ctrl-lock-now')||e.target.closest('#auto-lock-now')){
  stopFaceCamera();faceUi.enrollToken='';faceUi.tab='auto';faceUi.autoStartedView='';
  api('/api/control/lock',{method:'POST',body:'{}'}).then(()=>{
   state.controlUnlocked=false;state.controlData={unlocked:false,face_enrolled_count:faceUi.enrolledCount,face_profiles:faceUi.profiles};state.autoData={unlocked:false,face_enrolled_count:faceUi.enrolledCount,face_profiles:faceUi.profiles};
   state.autoDraft=null;state.autoDraftId=null;state.autoDryRun=null;state.controlLastResult=null;
   if(state.view==='automation')loadAutomationView(state.epoch,true);
   else loadControlView(state.epoch,true);
   toast('控制中心已锁定');
  }).catch(err=>toast(err.message));return;
 }
 if(e.target.closest('#ctrl-oauth-start')){
  const btn=e.target.closest('#ctrl-oauth-start');
  await withBtnBusy(btn,`${ctrlIco('loader','is-sm ctrl-spin')} 生成授权链接…`,()=>api('/api/control/oauth-start',{method:'POST',body:'{}'}).then(d=>{
   state.controlOAuthState=d.state||'';state.controlOAuthUrl=d.url||'';
   if(d.url)window.open(d.url,'_blank','noopener');
   const ex=$('#ctrl-oauth-exchange');if(ex)ex.hidden=false;
   toast('已打开 Tesla 官方授权页，完成授权后请点击同步令牌');
  }).catch(err=>toast(err.message)));return;
 }
 if(e.target.closest('#ctrl-oauth-exchange')){
  const btn=e.target.closest('#ctrl-oauth-exchange');
  await withBtnBusy(btn,`${ctrlIco('loader','is-sm ctrl-spin')} 同步令牌中…`,()=>api('/api/control/oauth-exchange',{method:'POST',body:JSON.stringify({state:state.controlOAuthState})}).then(d=>{
   if(d.has_vehicle_cmds&&d.has_charging_cmds)toast('控车授权同步成功');
   else toast('已同步令牌，但仍缺少控车权限，请在 Tesla 授权页勾选全部控制权限');
   state.controlOAuthState='';loadControlView(state.epoch,true);
  }).catch(err=>toast(err.message)));return;
 }
 if(e.target.closest('button[data-model-demo]')){toggleModel2dDemo(e.target.closest('button[data-model-demo]'));return;}
 if(e.target.closest('button[data-model-labels]')){state.hide2dLabels=!state.hide2dLabels;const st=$('#model3-stage'),btn=e.target.closest('button[data-model-labels]');if(st)st.classList.toggle('hide-labels',state.hide2dLabels);if(btn){btn.classList.toggle('is-active',!state.hide2dLabels);btn.textContent=state.hide2dLabels?'标注关':'标注开';}return;}
 const chgMetric=e.target.closest('button[data-charge-metric]');
 if(chgMetric&&state.chargeDetail){
  state.chargeDetail.metric=chgMetric.dataset.chargeMetric;
  const panel=$('#charge-detail-panel');
  if(panel){
   panel.outerHTML=renderChargeChartPanel(state.chargeDetail.points,state.chargeDetail.total,state.chargeDetail.metric);
   if(state.chargeDetail.metric==='combo')attachChargeComboHover($('#charge-detail-chart'));
   else attachChartHover($('#charge-detail-chart'),state.chargeDetail.points,state.chargeDetail.metric);
  }
  return;
 }
 if(e.target.closest('#replay-play')){toggleDriveReplay();return;}
 if(e.target.closest('#replay-restart')){pauseDriveReplay();seekDriveReplay(0);return;}
 const evBtn=e.target.closest('button[data-replay-idx]');
 if(evBtn){seekDriveReplay(Number(evBtn.dataset.replayIdx));return;}
 if(e.target.closest('#chat-clear')){
  try{await fetchAi('/api/ai/chat/clear',{method:'POST',body:JSON.stringify({car:state.car})});if($('#chat-messages'))$('#chat-messages').innerHTML=renderChatMessages([]);}catch(err){toast(err.message);}
  return;
 }
 const nameBar=e.target.closest('.drive-rename-bar');
 if(nameBar){
  const did=Number(nameBar.dataset.driveId);
  if(e.target.closest('#drive-name-save')){saveDriveName(did,'set',$('#drive-name-input')?.value||'');return;}
  if(e.target.closest('#drive-name-auto')){saveDriveName(did,'auto');return;}
  if(e.target.closest('#drive-name-clear')){saveDriveName(did,'set','');return;}
  const preset=e.target.closest('[data-drive-preset]');
  if(preset){const inp=$('#drive-name-input');if(inp)inp.value=preset.dataset.drivePreset;saveDriveName(did,'set',preset.dataset.drivePreset);return;}
 }
 if(state.view==='automation'){
  const ex=e.target.closest('[data-auto-example]');
  if(ex){const txt=autoExamples[Number(ex.dataset.autoExample)]||'';state.autoPrompt=txt;const inp=$('#auto-prompt-input');if(inp)inp.value=txt;return;}
  if(e.target.closest('#auto-ai-design')){
   const txt=($('#auto-prompt-input')?.value||'').trim();
   if(!txt){toast('请先输入你想让 AI 设计的自动化需求');return;}
   state.autoPrompt=txt;state.autoDesigning=true;
   try{
    await runAutoTask('ai_design',null,'正在由 AI 解析并生成自动化工作流',['解析语义条件','匹配地点与车况','生成试运行草案'],async setStage=>{
     const d=await api('/api/automation/design',{method:'POST',body:JSON.stringify({car:state.car,prompt:txt})});
     setStage(2);
     state.autoDraft=d.rule;state.autoDraftId=null;state.autoDesigner=d.designer;state.autoModel=d.model;state.autoDryRun=d.evaluation;
     state.autoTaskResult={ok:true,title:d.rule?.name||'AI 自动化草案',summary:'已生成规则草案并完成试运行校验，请人工复核后启用',actions:[],at:when(new Date(),true)};
     toast('AI 已设计好规则草案，请人工复核确认');
    });
   }catch(err){
    state.autoTaskResult={ok:false,title:'AI 设计流程',summary:err.message||'生成失败',actions:[],at:when(new Date(),true)};
    handleAutoError(err);
   }finally{state.autoDesigning=false;if(state.view==='automation')$('#view').innerHTML=renderAutomationView();}
   return;
  }
  if(e.target.closest('#auto-new-blank')){state.autoDraft=defaultAutoDraft();state.autoDraftId=null;state.autoDesigner='manual';state.autoModel='手动设计';state.autoDryRun=null;$('#view').innerHTML=renderAutomationView();return;}
  if(e.target.closest('#auto-cancel-draft')){state.autoDraft=null;state.autoDraftId=null;state.autoDryRun=null;$('#view').innerHTML=renderAutomationView();return;}
  const dBtn=e.target.closest('[data-auto-day]');
  if(dBtn&&state.autoDraft){
   const n=Number(dBtn.dataset.autoDay),ds=new Set(state.autoDraft.schedule?.days||[]);
   if(ds.has(n)&&ds.size>1)ds.delete(n);else ds.add(n);
   state.autoDraft.schedule.days=[...ds].sort((a,b)=>a-b);$('#view').innerHTML=renderAutomationView();return;
  }
  const dp=e.target.closest('[data-auto-daypreset]');
  if(dp&&state.autoDraft){
   const p=dp.dataset.autoDaypreset;
   state.autoDraft.schedule.days=p==='work'?[1,2,3,4,5]:(p==='weekend'?[6,7]:[1,2,3,4,5,6,7]);
   $('#view').innerHTML=renderAutomationView();return;
  }
  const addC=e.target.closest('[data-auto-addcond]');
  if(addC&&state.autoDraft){
   const t=addC.dataset.autoAddcond;
   const def={parked_state:{type:'parked_state',value:'parked'},location_name:{type:'location_name',name:'',radius_m:250},outside_temp:{type:'outside_temp',op:'<=',value:10},inside_temp:{type:'inside_temp',op:'>=',value:35},battery_level:{type:'battery_level',op:'<=',value:40},locked:{type:'locked',value:'unlocked'}}[t];
   if(def){state.autoDraft.conditions.push(def);$('#view').innerHTML=renderAutomationView();}return;
  }
  const delC=e.target.closest('[data-auto-del-cond]');
  if(delC&&state.autoDraft){state.autoDraft.conditions.splice(Number(delC.dataset.autoDelCond),1);$('#view').innerHTML=renderAutomationView();return;}
  const resLoc=e.target.closest('[data-auto-resolve]');
  if(resLoc&&state.autoDraft){
   const idx=Number(resLoc.dataset.autoResolve),c=state.autoDraft.conditions[idx];
   if(!c?.name){toast('请先填写地点名称');return;}
   await withBtnBusy(resLoc,`${ctrlIco('loader','is-sm ctrl-spin')} 检索中…`,()=>api('/api/automation/resolve-place',{method:'POST',body:JSON.stringify({car:state.car,name:c.name})}).then(res=>{
    Object.assign(c,res.location||{});$('#view').innerHTML=renderAutomationView();
    toast(res.location?.lat!=null?'地点坐标检索成功':'未能在高德检索到精确坐标，可点击用当前车位置');
   }).catch(handleAutoError));return;
  }
  const useCar=e.target.closest('[data-auto-usecar]');
  if(useCar&&state.autoDraft){
   const idx=Number(useCar.dataset.autoUsecar),sn=state.autoData?.snapshot||{};
   if(sn.latitude==null||sn.longitude==null){toast('暂无车辆当前坐标');return;}
   Object.assign(state.autoDraft.conditions[idx],{lat:sn.latitude,lon:sn.longitude,source:'vehicle_current',formatted_address:'当前车辆坐标'});
   $('#view').innerHTML=renderAutomationView();toast('已填入当前车辆坐标');return;
  }
  if(e.target.closest('#auto-add-action')&&state.autoDraft){state.autoDraft.actions.push({command:'flash_lights',params:{}});$('#view').innerHTML=renderAutomationView();return;}
  const delA=e.target.closest('[data-auto-del-act]');
  if(delA&&state.autoDraft){if(state.autoDraft.actions.length>1){state.autoDraft.actions.splice(Number(delA.dataset.autoDelAct),1);$('#view').innerHTML=renderAutomationView();}else toast('至少保留一个执行动作');return;}
  if(e.target.closest('#auto-dryrun-btn')&&state.autoDraft){
   const btn=e.target.closest('#auto-dryrun-btn');
   await withBtnBusy(btn,`${ctrlIco('loader','is-sm ctrl-spin')} 模拟校验中…`,()=>api('/api/automation/dry-run',{method:'POST',body:JSON.stringify({car:state.car,rule:state.autoDraft})}).then(res=>{
    state.autoDryRun=res.evaluation;$('#view').innerHTML=renderAutomationView();
    toast(res.evaluation?.matched?'试运行：全部条件已满足':'试运行：当前暂不满足触发条件');
   }).catch(handleAutoError));return;
  }
  if(e.target.closest('#auto-save-draft')){saveOrApproveAutomation('draft_review');return;}
  if(e.target.closest('#auto-approve-btn')){saveOrApproveAutomation('active');return;}
  const ed=e.target.closest('[data-auto-edit]');
  if(ed){const row=(state.autoData?.rules||[]).find(r=>r.id===Number(ed.dataset.autoEdit));if(row){state.autoDraft=JSON.parse(JSON.stringify(row.rule_json));state.autoDraftId=row.id;state.autoPrompt=row.prompt||'';state.autoModel=row.designer||'';state.autoDryRun=null;$('#view').innerHTML=renderAutomationView();}return;}
  const tst=e.target.closest('[data-auto-test]');
  if(tst){
   const id=Number(tst.dataset.autoTest),row=(state.autoData?.rules||[]).find(r=>r.id===id);
   try{
    await runAutoTask('test',id,'正在试运行校验：'+(row?.name||`#${id}`),['读取实时车况','逐项评估条件','记录试运行日志'],async setStage=>{
     const res=await api('/api/automation/dry-run',{method:'POST',body:JSON.stringify({car:state.car,id})});
     setStage(2);
     const passed=!!res.evaluation?.matched;
     state.autoTaskResult={ok:passed,title:row?.name||`#${id}`,summary:passed?'试运行通过：全部触发条件已满足':'试运行完成：当前暂不满足触发条件',actions:[],at:when(new Date(),true)};
     toast(passed?'试运行：全部条件已满足':'试运行：当前暂不满足触发条件');
     await loadAutomationView(state.epoch,true);
    });
   }catch(err){handleAutoError(err);if(state.view==='automation')$('#view').innerHTML=renderAutomationView();}
   return;
  }
  const tog=e.target.closest('[data-auto-toggle]');
  if(tog){
   const id=Number(tog.dataset.autoToggle),target=tog.dataset.target,row=(state.autoData?.rules||[]).find(r=>r.id===id);
   try{
    if(target==='active'&&!state.autoData?.unlocked){const ok=await ensureControlUnlockModal();if(!ok)return;}
    await runAutoTask('toggle',id,(target==='active'?'正在启用规则：':'正在暂停规则：')+(row?.name||`#${id}`),['更新规则状态','刷新规则列表'],async setStage=>{
     await api('/api/automation/status',{method:'POST',body:JSON.stringify({car:state.car,id,status:target})});
     setStage(1);
     state.autoTaskResult={ok:true,title:row?.name||`#${id}`,summary:target==='active'?'自动化规则已启用':'自动化规则已暂停',actions:[],at:when(new Date(),true)};
     toast(target==='active'?'自动化规则已启用':'自动化规则已暂停');
     await loadAutomationView(state.epoch,true);
    });
   }catch(err){handleAutoError(err);if(state.view==='automation')$('#view').innerHTML=renderAutomationView();}
   return;
  }
   const rnow=e.target.closest('[data-auto-runnow]');
  if(rnow){
   const id=Number(rnow.dataset.autoRunnow),row=(state.autoData?.rules||[]).find(r=>r.id===id);
   try{
    if(!state.autoData?.unlocked){const ok=await ensureControlUnlockModal();if(!ok)return;}
    await runAutoTask('runnow',id,'正在执行自动化规则：'+(row?.name||`#${id}`),['检查并唤醒车辆','依次下发控车动作','同步车端回传状态','刷新运行与核验日志'],async setStage=>{
     const sentAtMs=Date.now();
     const res=await api('/api/automation/run',{method:'POST',body:JSON.stringify({car:state.car,id,force:true})});
     setStage(2);
     await new Promise(r=>setTimeout(r,2000));
     try{await api('/api/control/sync',{method:'POST',body:JSON.stringify({car:state.car})});}catch{}
     let ctrlSnap=null;
     try{ctrlSnap=await api('/api/control/status?'+new URLSearchParams({car:String(state.car)}));}catch{}
     setStage(3);
     const acts=(res.actions||[]).map(a=>{
      if(!a.ok||!ctrlSnap||a.command==='wake_up')return a;
      const v=verifyControlOutcome(a.command,a.params||{},ctrlSnap,sentAtMs);
      return {...a,reason:`${v.verifiedText}${v.actualText?' · '+v.actualText:''}`};
     });
     state.autoTaskResult={ok:!!res.ok,title:row?.name||`#${id}`,summary:res.ok?'自动化动作已执行并完成回传核对':'部分或全部动作未执行成功，请核对明细',actions:acts,at:when(new Date(),true)};
     toast(res.ok?'自动化动作已执行并完成回传核对':'部分动作未执行成功，请查看下方日志');
     await loadAutomationView(state.epoch,true);
    });
   }catch(err){
    state.autoTaskResult={ok:false,title:row?.name||`#${id}`,summary:err.message||'执行失败',actions:[],at:when(new Date(),true)};
    handleAutoError(err);
    if(state.view==='automation')$('#view').innerHTML=renderAutomationView();
   }
   return;
  }
  const delR=e.target.closest('[data-auto-del]');
  if(delR){
   const id=Number(delR.dataset.autoDel),row=(state.autoData?.rules||[]).find(r=>r.id===id);
   try{
    if(!state.autoData?.unlocked){const ok=await ensureControlUnlockModal();if(!ok)return;}
    await runAutoTask('del',id,'正在删除自动化规则：'+(row?.name||`#${id}`),['移除规则记录','刷新列表'],async setStage=>{
     await api('/api/automation/delete',{method:'POST',body:JSON.stringify({car:state.car,id})});
     setStage(1);
     state.autoTaskResult={ok:true,title:row?.name||`#${id}`,summary:'已删除该自动化规则',actions:[],at:when(new Date(),true)};
     toast('已删除自动化规则');
     await loadAutomationView(state.epoch,true);
    });
   }catch(err){handleAutoError(err);if(state.view==='automation')$('#view').innerHTML=renderAutomationView();}
   return;
  }
  if(e.target.closest('#auto-ntfy-save')){
   const btn=e.target.closest('#auto-ntfy-save');
   const ntfy_url=($('#auto-ntfy-url')?.value||'').trim(),ntfy_enabled=!!$('#auto-ntfy-enabled')?.checked;
   await withBtnBusy(btn,`${ctrlIco('loader','is-sm ctrl-spin')} 保存中…`,()=>api('/api/automation/notify-save',{method:'POST',body:JSON.stringify({car:state.car,ntfy_url,ntfy_enabled})}).then(res=>{
    if(state.autoData)state.autoData.ntfy=res.ntfy;
    state.autoNtfyResult={ok:true,message:'ntfy 通知配置已保存',url:res.ntfy?.ntfy_url||ntfy_url,at:when(new Date(),true)};
    $('#view').innerHTML=renderAutomationView();toast('ntfy 通知配置已保存');
   }).catch(handleAutoError));return;
  }
 if(e.target.closest('#auto-ntfy-test')){
   const ntfy_url=($('#auto-ntfy-url')?.value||'').trim();
   state.autoNtfyTesting=true;$('#view').innerHTML=renderAutomationView();
   api('/api/automation/notify-test',{method:'POST',body:JSON.stringify({car:state.car,ntfy_url})}).then(res=>{
    state.autoNtfyResult={ok:!!res.ok,message:res.message||'测试通知发送成功',url:res.ntfy_url||ntfy_url,at:when(new Date(),true)};
    toast(state.autoNtfyResult.message);
   }).catch(err=>{
    state.autoNtfyResult={ok:false,message:err.message||'测试通知发送失败',url:ntfy_url,at:when(new Date(),true)};
    handleAutoError(err);
   }).finally(()=>{state.autoNtfyTesting=false;if(state.view==='automation')$('#view').innerHTML=renderAutomationView();});return;
  }
 }
 if(state.view==='nav'){
  if(e.target.closest('#nav-send-direct-btn')){
   const q=($('#nav-query-input')?.value||'').trim();
   if(!q){toast('请先输入具体地点或地址');return;}
   sendNavToCar({name:q,address:q,prefer_address:true});return;
  }
  if(e.target.closest('#nav-preview-send')&&state.navPreview){sendNavToCar(state.navPreview);return;}
  if(e.target.closest('#nav-preview-fav')&&state.navPreview){
   const p=state.navPreview;
   api('/api/nav/save',{method:'POST',body:JSON.stringify({car:state.car,name:p.name||'地图选点',address:p.formatted_address||p.address||p.name,lat:p.lat,lon:p.lon,source:p.source||'map_pick',is_favorite:true})}).then(res=>{if(state.navData)state.navData.favorites=res.favorites;toast(`已收藏「${p.name}」`);$('#view').innerHTML=renderNavView();mountNavMap(false);}).catch(err=>toast(err.message));
   return;
  }
  if(e.target.closest('#nav-preview-clear')){state.navPreview=null;updateNavPreviewDom();mountNavMap(false);return;}
  if(e.target.closest('#nav-map-car')){
   const carC=state.navData?.car_coords||{},en=routeMaps.get('nav-map');
   if(en&&carC.lat!=null&&carC.lon!=null)en.map.setView(wgs84ToGcj02(carC.lat,carC.lon),16,{animate:true});
   else toast('暂无车辆位置坐标');
   return;
  }
  if(e.target.closest('#nav-map-fit')){mountNavMap(true);return;}
  if(e.target.closest('#nav-filter-fav')){state.navFilterFav=!state.navFilterFav;$('#view').innerHTML=renderNavView();mountNavMap(false);return;}
  if(e.target.closest('#nav-new-toggle')){state.navShowNew=!state.navShowNew;$('#view').innerHTML=renderNavView();mountNavMap(false);return;}
  if(e.target.closest('#nav-new-cancel')){state.navShowNew=false;$('#view').innerHTML=renderNavView();mountNavMap(false);return;}
  if(e.target.closest('#nav-ai-refresh')){loadNavRecommendations(state.epoch);return;}
  const cs=e.target.closest('[data-nav-cand-send]');
  if(cs){const c=state.navCandidates[Number(cs.dataset.navCandSend)];if(c)sendNavToCar(c);return;}
  const cfv=e.target.closest('[data-nav-cand-save]');
  if(cfv){
   const c=state.navCandidates[Number(cfv.dataset.navCandSave)];
   if(c)api('/api/nav/save',{method:'POST',body:JSON.stringify({car:state.car,name:c.name,address:c.formatted_address||c.address||c.name,lat:c.lat,lon:c.lon,source:c.source||'amap',is_favorite:true})}).then(res=>{if(state.navData)state.navData.favorites=res.favorites;toast(`已收藏「${c.name}」`);$('#view').innerHTML=renderNavView();mountNavMap(false);}).catch(err=>toast(err.message));
   return;
  }
  const rs=e.target.closest('[data-nav-rec-send]');
  if(rs){const r=state.navAiRecs[Number(rs.dataset.navRecSend)];if(r)sendNavToCar(r);return;}
  const rfv=e.target.closest('[data-nav-rec-save]');
  if(rfv){
   const r=state.navAiRecs[Number(rfv.dataset.navRecSave)];
   if(r)api('/api/nav/save',{method:'POST',body:JSON.stringify({car:state.car,name:r.name,address:r.address||r.name,lat:r.lat,lon:r.lon,source:r.source||'ai',is_favorite:true})}).then(res=>{if(state.navData)state.navData.favorites=res.favorites;toast(`已收藏「${r.name}」`);$('#view').innerHTML=renderNavView();mountNavMap(false);}).catch(err=>toast(err.message));
   return;
  }
  const fs=e.target.closest('[data-nav-fav-send]');
  if(fs){const f=(state.navData?.favorites||[]).find(x=>x.id===Number(fs.dataset.navFavSend));if(f)sendNavToCar(f);return;}
  const star=e.target.closest('[data-nav-star]');
  if(star){
   const f=(state.navData?.favorites||[]).find(x=>x.id===Number(star.dataset.navStar));
   if(f)api('/api/nav/save',{method:'POST',body:JSON.stringify({car:state.car,id:f.id,is_favorite:!f.is_favorite})}).then(res=>{if(state.navData)state.navData.favorites=res.favorites;toast(f.is_favorite?'已取消收藏':'已加入收藏');$('#view').innerHTML=renderNavView();mountNavMap(false);}).catch(err=>toast(err.message));
   return;
  }
  const ed=e.target.closest('[data-nav-edit]');
  if(ed){state.navEditingId=Number(ed.dataset.navEdit);$('#view').innerHTML=renderNavView();mountNavMap(false);$('#nav-rename-input')?.focus();return;}
  if(e.target.closest('#nav-rename-cancel')){state.navEditingId=null;$('#view').innerHTML=renderNavView();mountNavMap(false);return;}
  const rsv=e.target.closest('[data-nav-rename-save]');
  if(rsv){
   const id=Number(rsv.dataset.navRenameSave),name=($('#nav-rename-input')?.value||'').trim();
   if(!name){toast('请输入新名称');return;}
   api('/api/nav/save',{method:'POST',body:JSON.stringify({car:state.car,id,name})}).then(res=>{state.navEditingId=null;if(state.navData)state.navData.favorites=res.favorites;toast('已更新目的地名称');$('#view').innerHTML=renderNavView();mountNavMap(false);}).catch(err=>toast(err.message));
   return;
  }
  const dl=e.target.closest('[data-nav-del]');
  if(dl){
   const id=Number(dl.dataset.navDel);
   api('/api/nav/delete',{method:'POST',body:JSON.stringify({car:state.car,id})}).then(res=>{if(state.navData)state.navData.favorites=res.favorites;toast('已删除该目的地');$('#view').innerHTML=renderNavView();mountNavMap(false);}).catch(err=>toast(err.message));
   return;
  }
  if(e.target.closest('#nav-rename-input'))return;
  const cp=e.target.closest('[data-nav-cand-preview]');
  if(cp){const i=Number(cp.dataset.navCandPreview),c=state.navCandidates[i];if(c)setNavPreview(c,`cand:${i}`);return;}
  const fp=e.target.closest('[data-nav-fav-preview]');
  if(fp){const id=Number(fp.dataset.navFavPreview),f=(state.navData?.favorites||[]).find(x=>x.id===id);if(f)setNavPreview(f,`fav:${id}`);return;}
  const rp=e.target.closest('[data-nav-rec-preview]');
  if(rp){const i=Number(rp.dataset.navRecPreview),r=state.navAiRecs[i];if(r)setNavPreview(r,`rec:${i}`);return;}
 }
});
document.addEventListener('input',e=>{
 if(e.target.id==='nav-query-input'){state.navQuery=e.target.value;return;}
 if(e.target.id==='replay-slider'){seekDriveReplay(Number(e.target.value));return;}
 if(state.view==='automation'&&state.autoDraft){
  const d=state.autoDraft;
  if(e.target.id==='auto-prompt-input'){state.autoPrompt=e.target.value;return;}
  if(e.target.id==='auto-rule-name'){d.name=e.target.value;return;}
  if(e.target.id==='auto-start-time'){d.schedule.start_time=e.target.value;return;}
  if(e.target.id==='auto-end-time'){d.schedule.end_time=e.target.value;return;}
  if(e.target.id==='auto-cooldown'){d.cooldown_min=Number(e.target.value||60);return;}
  if(e.target.dataset.autoCond!=null){
   const c=d.conditions[Number(e.target.dataset.autoCond)],f=e.target.dataset.field;
   if(c&&f){c[f]=(f==='radius_m'||(f==='value'&&['outside_temp','inside_temp','battery_level'].includes(c.type)))?Number(e.target.value):e.target.value;}
   return;
  }
  if(e.target.dataset.autoAct!=null){
   const a=d.actions[Number(e.target.dataset.autoAct)],pf=e.target.dataset.pfield;
   if(a&&pf){a.params=a.params||{};a.params[pf]=(pf==='command')?e.target.value:(pf==='on'?e.target.value==='true':Number(e.target.value));}
   return;
  }
 }
 const b=e.target.dataset?.ctrlBind;
 if(b){
  const v=Number(e.target.value),out=document.querySelector(`[data-ctrl-readout="${b}"]`);
  if(out){
   if(b==='speed')out.textContent=`${Math.round(v*1.60934)} km/h`;
   else if(b==='dtemp'||b==='ptemp')out.textContent=`${fmt(v)}°C`;
   else if(b==='soc')out.textContent=`${Math.round(v)}%`;
   else if(b==='amps')out.textContent=`${Math.round(v)} A`;
  }
 }
});
document.addEventListener('change',e=>{
 if(e.target.id==='replay-speed'){setReplaySpeed(e.target.value);return;}
 if(state.view==='automation'&&state.autoDraft){
  const d=state.autoDraft;
  if(e.target.id==='auto-wake'){d.wake_if_asleep=!!e.target.checked;return;}
  if(e.target.dataset.autoCond!=null){
   const c=d.conditions[Number(e.target.dataset.autoCond)],f=e.target.dataset.field;
   if(c&&f){c[f]=(f==='radius_m'||(f==='value'&&['outside_temp','inside_temp','battery_level'].includes(c.type)))?Number(e.target.value):e.target.value;}
   return;
  }
  if(e.target.dataset.autoAct!=null){
   const idx=Number(e.target.dataset.autoAct),a=d.actions[idx],f=e.target.dataset.field,pf=e.target.dataset.pfield;
   if(a&&f==='command'){
    const def=autoActionCatalog.find(x=>x[0]===e.target.value);
    d.actions[idx]={command:e.target.value,params:JSON.parse(JSON.stringify(def?def[2]:{}))};
    $('#view').innerHTML=renderAutomationView();return;
   }
   if(a&&pf){a.params=a.params||{};a.params[pf]=(pf==='command')?e.target.value:(pf==='on'?e.target.value==='true':Number(e.target.value));}
  }
 }
});
document.addEventListener('submit',async e=>{
 if(e.target.id==='chat-form'){e.preventDefault();sendChat($('#chat-input')?.value);return;}
 if(e.target.id==='nav-search-form'){
  e.preventDefault();
  const q=($('#nav-query-input')?.value||'').trim();
  if(!q){toast('请先输入具体地点或地址');return;}
  state.navQuery=q;state.navResolving=true;$('#view').innerHTML=renderNavView();mountNavMap(false);
  try{
   const res=await api('/api/nav/resolve',{method:'POST',body:JSON.stringify({car:state.car,query:q})});
   state.navCandidates=res.candidates||[];
   if(state.navCandidates.length)state.navPreview={...state.navCandidates[0],_key:'cand:0'};
   if(!state.navCandidates.length)toast('未检索到精确POI，可直接点击「直接按文字发送车机」');
  }catch(err){toast(err.message||'检索地点失败');}
  finally{state.navResolving=false;if(state.view==='nav'){$('#view').innerHTML=renderNavView();mountNavMap(false);}}
  return;
 }
 if(e.target.id==='nav-new-form'){
  e.preventDefault();
  const name=($('#nav-new-name')?.value||'').trim(),addr=($('#nav-new-addr')?.value||'').trim();
  if(!name){toast('请输入目的地名称');return;}
  const btn=$('#nav-new-submit');
  await withBtnBusy(btn,`${ctrlIco('loader','is-sm ctrl-spin')} 保存中…`,async()=>{
   let lat=null,lon=null,fullAddr=addr||name,src='manual';
   try{
    const r=await api('/api/nav/resolve',{method:'POST',body:JSON.stringify({car:state.car,query:addr||name})});
    const hit=(r.candidates||[])[0];
    if(hit){lat=hit.lat;lon=hit.lon;fullAddr=hit.formatted_address||hit.address||fullAddr;src=hit.source||'amap';}
   }catch{}
   const res=await api('/api/nav/save',{method:'POST',body:JSON.stringify({car:state.car,name,address:fullAddr,lat,lon,source:src,is_favorite:true})});
   if(state.navData)state.navData.favorites=res.favorites;
   if(res.item?.lat!=null)state.navPreview={...res.item,formatted_address:res.item.address,_key:'fav:'+res.item.id};
   state.navShowNew=false;toast(`已新建并收藏「${name}」`);
   if(state.view==='nav'){$('#view').innerHTML=renderNavView();mountNavMap(false);}
  });
  return;
 }
 if(e.target.id==='face-enroll-auth-form'){
  e.preventDefault();
  const inp=$('#control-password'),err=$('#control-unlock-error'),btn=$('#control-unlock-btn');
  if(err)err.textContent='';if(btn)btn.disabled=true;
  api('/api/control/face/enroll-auth',{method:'POST',body:JSON.stringify({password:inp?.value||''})}).then(async res=>{
   if(inp)inp.value='';
   faceUi.enrollToken=res.enroll_token||'';faceUi.tab='enroll';
   try{
    const st=await api('/api/control/face/status');
    faceUi.enrolledCount=st.enrolled_count||0;faceUi.profiles=st.profiles||[];
    if(state.controlData){state.controlData.face_enrolled_count=faceUi.enrolledCount;state.controlData.face_profiles=faceUi.profiles;}
    if(state.autoData){state.autoData.face_enrolled_count=faceUi.enrolledCount;state.autoData.face_profiles=faceUi.profiles;}
   }catch{}
   $('#view').innerHTML=state.view==='automation'?renderAutomationView():renderControlView();
  }).catch(ex=>{
   if(err)err.textContent=ex.message||'控制密码不正确';
  }).finally(()=>{if(btn)btn.disabled=false;});
  return;
 }
 const cf=e.target.closest('form[data-ctrl-form]');
 if(cf){
  e.preventDefault();
  const kind=cf.dataset.ctrlForm,fd=new FormData(cf);
  if(kind==='remote_boombox')sendVehicleControl('remote_boombox',{sound:Number(fd.get('sound')||0)});
  else if(kind==='speed_limit_set_limit')sendVehicleControl('speed_limit_set_limit',{limit_mph:Number(fd.get('limit_mph')||75)});
  else if(kind==='set_temps')sendVehicleControl('set_temps',{driver_temp:Number(fd.get('driver_temp')||22),passenger_temp:Number(fd.get('passenger_temp')||22)});
  else if(kind==='remote_seat_heater_request')sendVehicleControl('remote_seat_heater_request',{heater:Number(fd.get('heater')||0),level:Number(fd.get('level')||0)});
  else if(kind==='remote_seat_cooler_request')sendVehicleControl('remote_seat_cooler_request',{seat_position:Number(fd.get('seat_position')||1),seat_cooler_level:Number(fd.get('seat_cooler_level')||0)});
  else if(kind==='set_charge_limit')sendVehicleControl('set_charge_limit',{percent:Number(fd.get('percent')||80)});
  else if(kind==='set_charging_amps')sendVehicleControl('set_charging_amps',{charging_amps:Number(fd.get('charging_amps')||16)});
  else if(kind==='sched_charge')sendVehicleControl('set_scheduled_charging',{enable:!!cf.querySelector('[name="enable"]')?.checked,time:hhmmMinutes(fd.get('time'),1380)});
  else if(kind==='sched_dep')sendVehicleControl('set_scheduled_departure',{enable:!!cf.querySelector('[name="enable"]')?.checked,departure_time:hhmmMinutes(fd.get('departure_time'),480),preconditioning_enabled:!!cf.querySelector('[name="preconditioning"]')?.checked,off_peak_charging_enabled:!!cf.querySelector('[name="off_peak"]')?.checked,off_peak_hours_end_time:hhmmMinutes(fd.get('off_peak_end'),360)});
  else if(kind==='share')sendVehicleControl('share',{address:String(fd.get('address')||'').trim()});
  else if(kind==='navigation_gps_request')sendVehicleControl('navigation_gps_request',{lat:Number(fd.get('lat')),lon:Number(fd.get('lon')),order:1});
  else if(kind==='schedule_software_update')sendVehicleControl('schedule_software_update',{offset_sec:Number(fd.get('offset_sec')||120)},'确认要预约安装软件更新吗？');
  else if(kind==='set_vehicle_name')sendVehicleControl('set_vehicle_name',{vehicle_name:String(fd.get('vehicle_name')||'').trim()},'确认要修改车辆名称吗？');
 }
});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){
  const fs=document.querySelector('.amap-wrap.is-fullscreen');
  if(fs){const b=fs.querySelector('[data-map-fs]');if(b){e.preventDefault();toggleMapFullscreen(b.dataset.mapFs);return;}}
 }
 if(e.target.id==='chat-input'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat(e.target.value);return;}
 if(e.target.id==='drive-name-input'&&e.key==='Enter'){e.preventDefault();const did=Number(e.target.closest('.drive-rename-bar')?.dataset.driveId||0);if(did)saveDriveName(did,'set',e.target.value||'');}
});
document.addEventListener('fullscreenchange',()=>{
 if(!document.fullscreenElement){
  document.querySelectorAll('.amap-wrap.is-fullscreen').forEach(wrap=>{
   wrap.classList.remove('is-fullscreen');
   const b=wrap.querySelector('[data-map-fs]');
   if(b){b.textContent='全屏查看';updateFullscreenOverlay(b.dataset.mapFs);const en=routeMaps.get(b.dataset.mapFs);if(en)fitRouteMap(en);}
  });
 }
});

Journal.setup(sections,icons);
init();
