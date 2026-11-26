'use strict';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = new Intl.NumberFormat('en-GB',{maximumFractionDigits:1});
const nf2 = new Intl.NumberFormat('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const integer = new Intl.NumberFormat('en-GB',{maximumFractionDigits:0});
const dt = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
const fullDt = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
const fmt = (v,d=1) => v == null || !Number.isFinite(Number(v)) ? '—' : (d===0?integer:d===2?nf2:nf).format(v);
const when = (v,full=false) => v ? (full?fullDt:dt).format(new Date(v)) : '—';
const day = date => new Date(date.getTime()+8*3600000).toISOString().slice(0,10);
const stateNames={online:'Online',asleep:'Asleep',offline:'Offline',driving:'Driving',charging:'Charging',suspended:'Logging paused',updating:'Updating'};
const icons={overview:'M3 3h6v6H3z M15 3h6v6h-6z M3 15h6v6H3z M15 15h6v6h-6z',assistant:'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M19 16l.9 2.1L22 19l-2.1.9L19 22l-.9-2.1L16 19l2.1-.9z',alerts:'M12 3L2 20h20L12 3z M12 9v5 M12 17v.1',drives:'M4 17h16l-1-7H5z M6 10l2-5h8l2 5 M7 17v3 M17 17v3 M7 13h1 M16 13h1',charging:'M13 2L5 14h6l-1 8 9-13h-6z',positions:'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0z M15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',states:'M3 12h4l3-7 4 14 3-7h4',updates:'M4 11a8 8 0 0 1 14-5l2 2 M20 3v5h-5 M20 13a8 8 0 0 1-14 5l-2-2 M4 21v-5h5',geofences:'M4 4h16v16H4z M4 12h16 M12 4v16',charges:'M4 4h10v16H4z M7 8h4 M7 12h4 M14 9h3l3 3v5a2 2 0 0 1-4 0v-3h-2',clock:'M12 8v5l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',energy:'M13 2L5 14h6l-1 8 9-13h-6z',distance:'M3 19l6-14 6 14 6-14 M6 12h6',info:'M12 11v6 M12 7v.1 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',download:'M12 3v12 M7 10l5 5 5-5 M4 16v5h16v-5',arrow:'M4 12h16 M14 6l6 6-6 6'};
const icon=name=>`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[name]||icons.info}"/></svg>`;
const sections={
 overview:{name:'Overview',title:'Overview',description:'Your vehicle, energy and journeys at a glance.'},
 assistant:{name:'AI Assistant',title:'AI Vehicle Assistant',description:'Periodic vehicle status, history, trip and charging insights with live Q&A.'},
 alerts:{name:'Alerts',title:'Vehicle alerts',description:'Review vehicle fault notices, driving events and safety alerts in one place.'},
 drives:{name:'Drives',title:'Drives',description:'Review distance, duration, speed and samples from every drive.',empty:'No drives yet',hint:'Your drive details will appear here after a trip.',columns:[['id','ID'],['custom_name','Trip name'],['start_date','Departure'],['start_location','Origin'],['end_location','Destination'],['distance','Distance'],['duration_min','Duration'],['speed_max','Max speed'],['end_date','State']]},
 charging:{name:'Charging',title:'Charging',description:'Review charging sessions, battery changes, energy added and costs.',empty:'No charging sessions yet',hint:'Charging sessions will appear here as your vehicle charges.',columns:[['id','ID'],['start_date','Start time'],['location','Charging location'],['battery_change','Battery change'],['charge_energy_added','Energy added'],['duration_min','Duration'],['cost','Cost'],['end_date','State']]},
 positions:{name:'Samples',title:'Samples',description:'Explore every saved reading: battery, location, mileage, temperature and tire pressure.',empty:'No samples yet',hint:'TeslaMate  will show samples here once vehicle data is available.',columns:[['id','ID'],['date','Sample time'],['battery_level','Battery'],['odometer','Odometer'],['speed','Speed'],['power','Power'],['outside_temp','Outside temperature'],['latitude','Coordinates']]},
 charges:{name:'Charge samples',title:'Charge samples',description:'Explore charging power, voltage, current, battery and charger details.',empty:'No charging samples yet',hint:'While your vehicle charges, TeslaMate  saves charging samples here.',columns:[['id','ID'],['date','Sample time'],['charging_process_id','Charging session'],['battery_level','Battery'],['charge_energy_added','Energy added'],['charger_power','Charging power'],['charger_voltage','Voltage'],['charger_actual_current','Current']]},
 states:{name:'State history',title:'Vehicle state',description:'See when your vehicle was online, asleep or offline.',empty:'No state history yet',hint:'Vehicle state changes will appear here.',columns:[['id','ID'],['state','Vehicle state'],['start_date','Start time'],['end_date','End time'],['state_duration','Duration']]},
 updates:{name:'Software updates',title:'Software updates',description:'Software versions and update history observed by TeslaMate.',empty:'No software updates yet',hint:'Software updates detected after connecting your vehicle will appear here.',columns:[['id','ID'],['version','Software version'],['start_date','Start time'],['end_date','End time']]},
 geofences:{name:'Geofences',title:'Geofences',description:'View geofences and charging rates configured in TeslaMate.',empty:'No geofences yet',hint:'Add home, work or other locations in TeslaMate to see them here.',columns:[['id','ID'],['name','Geofence name'],['radius','Radius'],['latitude','Center coordinates'],['cost_per_unit','Unit price'],['session_fee','Session fee']]},
 payback:{name:'Payback',title:'VehiclePayback',description:'Payback progress & breakdown at ¥350k vehicle cost and ¥1.5/km.'},
 listening:{name:'Listening',title:'Media Playback History',description:'Review tracks, artists, audio sources and drive associations.'}
};
const state={cars:[],labels:{},car:null,view:'overview',page:1,size:25,q:'',from:'',to:'',metric:'battery_level',mapMode:'dark',routeDrive:'latest',routeView:'track',heatmap:null,batteryHealth:null,listeningData:null,listeningQuery:'',alertsExpanded:true,alertsFilter:'all',alertsQuery:'',demoDoors:false,hide2dLabels:false,tpmsVisible:{tpms_pressure_fl:true,tpms_pressure_fr:true,tpms_pressure_rl:true,tpms_pressure_rr:true,outside_temp:true},summary:null,series:{points:[],total:0},records:null,epoch:0,detailEpoch:0};
let searchTimeout;
const NAV_GROUPS=[
 {key:'overview',href:'#overview',views:['overview'],name:'Overview'},
 {key:'assistant',href:'#assistant',views:['assistant'],name:'AI Assistant'},
 {key:'drives',href:'#drives',views:['drives','positions'],name:'Drives & Routes',countKey:'drives'},
 {key:'charging',href:'#charging',views:['charging','charges'],name:'Charging',countKey:'charging'},
 {key:'alerts',href:'#alerts',views:['alerts'],name:'Alerts',alertCount:true},
 {key:'data',href:'#payback',views:['payback','listening','data','updates','states','geofences'],name:'More'}
];
const SUB_TAB_GROUPS=[
 {views:['drives','positions'],tabs:[['drives','Drives'],['positions','Routes & Samples']]},
 {views:['charging','charges'],tabs:[['charging','Charging'],['charges','Charging samples']]},
 {views:['payback','listening','data','updates','states','geofences'],tabs:[['payback','Payback'],['listening','Listening'],['data','Vehicle Profile & Data'],['updates','OTA & Release Notes'],['states','State history'],['geofences','Geofences']]}
];
function renderSubTabs(view){
 const grp=SUB_TAB_GROUPS.find(g=>g.views.includes(view));
 if(!grp)return '';
 return `<div class="subtabs" role="tablist">${grp.tabs.map(([k,lbl])=>`<a href="#${k}" class="subtab ${view===k?'active':''}" role="tab" aria-selected="${view===k?'true':'false'}">${lbl}</a>`).join('')}</div>`;
}
const metricDefs={battery_level:{name:'Battery',unit:'%',color:'#e82127'},rated_battery_range_km:{name:'Rated range',unit:'km',color:'#686d74'},outside_temp:{name:'Outside temperature',unit:'°C',color:'#9a9ea4'},inside_temp:{name:'Cabin temperature',unit:'°C',color:'#9a9ea4'},speed:{name:'Speed',unit:'km/h',color:'#363b43'},power:{name:'Power',unit:'kW',color:'#b2b5ba'},odometer:{name:'Odometer',unit:'km',color:'#363b43'},charger_power:{name:'Charging power',unit:'kW',color:'#e82127',decimals:1},charge_energy_added:{name:'Energy added',unit:'kWh',color:'#34d399',decimals:2},charger_voltage:{name:'Voltage',unit:'V',color:'#38bdf8',decimals:0},charger_actual_current:{name:'Current',unit:'A',color:'#f59e0b',decimals:1}};

async function api(path,options={}){
 const localizedPath=/[?&]lang=/.test(path)?path:path+(path.includes('?')?'&':'?')+'lang=en';
 const r=await fetch(localizedPath,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});
 let data;try{data=await r.json();}catch{throw new Error('Unexpected response. Please try again.');}
 if(!r.ok){if(r.status===401 && !path.endsWith('/login'))showLogin();throw new Error(r.status===429?'Too many attempts. Please wait a minute.':data.error||'Unable to load data');}return data;
}
function showLogin(){state.epoch++;$('#application').hidden=true;$('#login-screen').hidden=false;}
function query(extra={}){const p=new URLSearchParams({lang:'en',car:String(state.car),...extra});if(state.from)p.set('from',state.from);if(state.to)p.set('to',state.to);return p.toString();}
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;setTimeout(()=>$('#toast').hidden=true,3500);}
function notify(text,error=false){const n=$('#notice');n.textContent=text;n.classList.toggle('error',error);n.hidden=!text;}
function empty(title,hint,kind='info'){return `<div class="empty-state"><div class="empty-icon">${icon(kind)}</div><h3>${esc(title)}</h3><p>${esc(hint)}</p></div>`;}
function currentCar(){return state.cars.find(c=>c.id===state.car)||{};}
function carTitle(car){return car.name||car.marketing_name||`Model ${car.model||'Tesla'}`;}
function modelName(car){return car.marketing_name||`Model ${car.model||'Tesla'}`;}
function duration(v){if(v==null)return '—';const h=Math.floor(v/60),m=Math.round(v%60);return h?`${h} h ${m} min`:`${m} min`;}
function stateBadge(v){return `<span class="table-tag ${['online','charging','driving'].includes(v)?'':'gray'}">${esc(stateNames[v]||v||'Unknown')}</span>`;}
function updateNav(){
 document.querySelectorAll('[data-tab]').forEach(a=>{
  const t=a.dataset.tab;
  const active=(t===state.view)||(t==='drives'&&state.view==='positions')||(t==='charging'&&state.view==='charges');
  a.classList.toggle('active',active);
  if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
 });
 $('#mobile-more').classList.toggle('active',['alerts','positions','payback','listening','updates','states','geofences','data'].includes(state.view));
 const df=$('.date-filter');if(df)df.hidden=['assistant','alerts','updates','geofences','data'].includes(state.view);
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
 else{const now=new Date();state.to=day(now);state.from=day(new Date(now.getTime()-(Number(range)-1)*86400000));}
 state.page=1;
}
const chartPlots=new Map();
const tpmsTires=[
 {key:'tpms_pressure_fl',label:'FL',short:'Front L',color:'#e82127'},
 {key:'tpms_pressure_fr',label:'FR',short:'Front R',color:'#38bdf8'},
 {key:'tpms_pressure_rl',label:'RL',short:'Rear L',color:'#34d399'},
 {key:'tpms_pressure_rr',label:'RR',short:'Rear R',color:'#f59e0b'}
];
function chartMetrics(){
 const compact=typeof window.matchMedia==='function'&&window.matchMedia('(max-width: 760px)').matches;
 return {w:compact?360:740,h:220,pad:{l:48,r:23,t:23,b:32},ticks:compact?3:5};
}
function chart(points,metric,container='main-chart'){
 const def=metricDefs[metric]||metricDefs.battery_level;
 const data=points.filter(p=>p[metric]!=null && Number.isFinite(Number(p[metric]))).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
 if(!data.length){chartPlots.delete(container);return empty('No chart data yet','The chart will appear once readings are available.','states');}
 const {w,h,pad,ticks}=chartMetrics(),dec=def.decimals??1;
 const values=data.map(p=>Number(p[metric]));let lo=Math.min(...values),hi=Math.max(...values);
 if(metric==='battery_level'){lo=Math.max(0,Math.floor(lo/10)*10-10);hi=Math.min(100,Math.ceil(hi/10)*10+10);}else{const delta=Math.max((hi-lo)*.2,metric.includes('temp')?2:1);lo-=delta;hi+=delta;}
 if(hi===lo)hi=lo+1;
 const times=data.map(p=>new Date(p.date).getTime());let minT=times[0],maxT=times.at(-1);if(maxT===minT){minT-=1800000;maxT+=1800000;}
 const x=i=>pad.l+(times[i]-minT)/(maxT-minT)*(w-pad.l-pad.r);
 const y=i=>pad.t+(hi-values[i])/(hi-lo)*(h-pad.t-pad.b);
 const plotPts=data.map((p,i)=>({cx:x(i),cy:y(i),date:p.date,value:values[i]}));
 chartPlots.set(container,{w,h,pad,metric,unit:def.unit,decimals:dec,points:plotPts});
 const line=plotPts.map((pt,i)=>`${i?'L':'M'}${pt.cx.toFixed(2)},${pt.cy.toFixed(2)}`).join(' ');
 const area=`${line} L${plotPts.at(-1).cx.toFixed(2)},${h-pad.b} L${plotPts[0].cx.toFixed(2)},${h-pad.b} Z`;
 let grid='';for(let i=0;i<5;i++){const yy=pad.t+(h-pad.t-pad.b)*i/4;grid+=`<line class="grid-line" x1="${pad.l}" y1="${yy}" x2="${w-pad.r}" y2="${yy}"/><text x="${pad.l-10}" y="${yy+3}" text-anchor="end">${fmt(hi-(hi-lo)*i/4,dec)}</text>`;}
 for(let i=0;i<ticks;i++){const xx=pad.l+(w-pad.l-pad.r)*i/(ticks-1);grid+=`<text x="${xx}" y="${h-8}" text-anchor="${i===0?'start':i===ticks-1?'end':'middle'}">${esc(when(new Date(minT+(maxT-minT)*i/(ticks-1))))}</text>`;}
 return `<div class="chart-wrap" id="${container}" data-metric="${esc(metric)}"><svg class="line-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${def.name} over time;  ${data.length} points shown"><defs><linearGradient id="gradient-${container}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${def.color}" stop-opacity=".19"/><stop offset="1" stop-color="${def.color}" stop-opacity=".01"/></linearGradient></defs>${grid}<path d="${area}" fill="url(#gradient-${container})"/><path d="${line}" fill="none" stroke="${def.color}" stroke-width="2.2" stroke-linejoin="round"/><line class="chart-crosshair" x1="0" y1="${pad.t}" x2="0" y2="${h-pad.b}" style="display:none" hidden/>${plotPts.map((pt,i)=>`<circle cx="${pt.cx.toFixed(2)}" cy="${pt.cy.toFixed(2)}" r="${data.length<30?3:1.5}" fill="${def.color}"><title>${esc(when(pt.date,true))} · ${esc(fmt(pt.value,dec))} ${def.unit}</title></circle>`).join('')}<circle class="chart-focus" cx="0" cy="0" r="4.5" fill="${def.color}" stroke="#fff" stroke-width="2" style="display:none" hidden/></svg><div class="chart-tooltip" hidden></div></div>`;
}
function activeTpmsTires(){
 const vis=state.tpmsVisible||{};
 const sel=tpmsTires.filter(t=>vis[t.key]!==false);
 return sel.length?sel:tpmsTires;
}
function tpmsChart(points,container='tpms-chart'){
 const tires=activeTpmsTires(),showTemp=state.tpmsVisible?.outside_temp!==false;
 const data=(points||[]).filter(p=>tires.some(t=>p[t.key]!=null&&Number.isFinite(Number(p[t.key])))).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
 if(!data.length){chartPlots.delete(container);return empty('No tire pressure history yet','Tire pressure trends will appear once TPMS readings are available.','states');}
 const base=chartMetrics(),compact=base.w===360;
 const tempVals=[];
 if(showTemp)for(const p of data)if(p.outside_temp!=null&&Number.isFinite(Number(p.outside_temp)))tempVals.push(Number(p.outside_temp));
 const hasTemp=showTemp&&tempVals.length>0;
 const w=base.w,h=base.h,ticks=base.ticks,pad={l:base.pad.l,r:hasTemp?(compact?40:46):base.pad.r,t:base.pad.t,b:base.pad.b};
 const allVals=[];
 for(const p of data)for(const t of tires)if(p[t.key]!=null&&Number.isFinite(Number(p[t.key])))allVals.push(Number(p[t.key]));
 let lo=Math.min(...allVals),hi=Math.max(...allVals);
 const delta=Math.max((hi-lo)*0.25,0.05);lo=Math.max(0,lo-delta);hi+=delta;
 if(hi===lo)hi=lo+0.1;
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
 let grid='';for(let i=0;i<5;i++){const yy=pad.t+(h-pad.t-pad.b)*i/4;grid+=`<line class="grid-line" x1="${pad.l}" y1="${yy}" x2="${w-pad.r}" y2="${yy}"/><text x="${pad.l-10}" y="${yy+3}" text-anchor="end">${fmt(hi-(hi-lo)*i/4,2)}</text>${hasTemp?`<text class="temp-axis-label" x="${w-pad.r+8}" y="${yy+3}" text-anchor="start">${fmt(hiT-(hiT-loT)*i/4,1)}°</text>`:''}`;}
 for(let i=0;i<ticks;i++){const xx=pad.l+(w-pad.l-pad.r)*i/(ticks-1);grid+=`<text x="${xx}" y="${h-8}" text-anchor="${i===0?'start':i===ticks-1?'end':'middle'}">${esc(when(new Date(minT+(maxT-minT)*i/(ticks-1))))}</text>`;}
 const rcp=state.summary?.telemetry?.safety?.tpms_rcp_front||2.9;
 const refLine=(rcp>=lo&&rcp<=hi)?`<line class="tpms-ref-line" x1="${pad.l}" y1="${yVal(rcp).toFixed(2)}" x2="${w-pad.r}" y2="${yVal(rcp).toFixed(2)}"/><text class="tpms-ref-label" x="${w-pad.r-4}" y="${(yVal(rcp)-4).toFixed(2)}" text-anchor="end">Rec ${fmt(rcp,2)}</text>`:'';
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
 return `<div class="chart-wrap" id="${container}"><svg class="line-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Tire Pressure & Outside Temp History，Total ${data.length} points shown">${grid}${refLine}${tempPath}${paths}<line class="chart-crosshair" x1="0" y1="${pad.t}" x2="0" y2="${h-pad.b}" style="display:none" hidden/>${focusDots}</svg><div class="chart-tooltip" hidden></div></div>`;
}
function chartTabs(metric=state.metric){return `<div class="chart-tabs" role="group" aria-label="Select chart metric">${['battery_level','rated_battery_range_km','outside_temp','speed'].map(k=>`<button type="button" data-metric="${k}" class="${metric===k?'active':''}">${metricDefs[k].name}</button>`).join('')}</div>`;}
function renderChartPanel(){return `<section class="panel chart-panel"><div class="panel-head"><div><h2>Vehicle trends</h2><p>Historical readings for the selected period</p></div>${chartTabs()}</div><div id="trend-content">${chart(state.series.points,state.metric)}</div><div class="chart-caption"><span class="chart-legend"><i class="legend-dot"></i><span id="chart-label">${metricDefs[state.metric].name} · ${metricDefs[state.metric].unit}</span></span><span>Total ${fmt(state.series.total,0)} samples${state.series.total>600?' · chart is downsampled; all records remain available':''}</span></div></section>`;}
function renderTpmsChartPanel(){
 const pts=state.series.tpms_points||state.series.points||[];
 const total=state.series.tpms_total??pts.filter(p=>tpmsTires.some(t=>p[t.key]!=null)).length;
 const rcp=state.summary?.telemetry?.safety?.tpms_rcp_front||2.9;
 const vis=state.tpmsVisible||{},activeCount=tpmsTires.filter(t=>vis[t.key]!==false).length,tempOn=vis.outside_temp!==false;
 return `<section class="panel chart-panel tpms-chart-panel"><div class="panel-head"><div><h2>Tire Pressure vs Outside Temp</h2><p>Click tags to toggle individual tires or temperature</p></div><div class="tpms-legend" role="group" aria-label="Toggle tires">${tpmsTires.map(t=>{const on=vis[t.key]!==false;return `<button type="button" class="tpms-legend-btn ${on?'is-on':'is-off'}" data-tpms-toggle="${t.key}" aria-pressed="${on?'true':'false'}"><i style="background:${t.color}"></i>${t.label}</button>`;}).join('')}<button type="button" class="tpms-legend-btn is-temp ${tempOn?'is-on':'is-off'}" data-tpms-toggle="outside_temp" aria-pressed="${tempOn?'true':'false'}"><i style="background:#a78bfa"></i>Outside temperature</button>${activeCount<tpmsTires.length?`<button type="button" class="tpms-legend-reset" data-tpms-reset="all">All 4</button>`:''}</div></div><div id="tpms-trend-content">${tpmsChart(pts,'tpms-chart')}</div><div class="chart-caption"><span class="chart-legend"><i class="legend-dot tpms-dot"></i><span>Cold rec. ${fmt(rcp,2)} bar</span></span><span>Total ${fmt(total,0)} TPMS samples${total>800?' · chart is downsampled; all records remain available':''}</span></div></section>`;
}
function renderVehicle2D(s,p,car){
 const t=s.telemetry||{},vstate=s.state?.state,doors=t.doors||{},wins=t.windows||{},media=t.media||{},safety=t.safety||{};
 const demo=!!state.demoDoors;
 const dFL=!!(doors.df||demo),dFR=!!(doors.pf||demo),dRL=!!(doors.dr||demo),dRR=!!(doors.pr||demo),dFT=!!(doors.ft||demo),dRT=!!(doors.rt||demo);
 const wFL=!!wins.fd,wFR=!!wins.fp,wRL=!!wins.rd,wRR=!!wins.rp;
 const hvacOn=t.hvac_on??p.is_climate_on,isCharging=vstate==='charging'||t.charging_state==='Charging'||(p.power!=null&&Number(p.power)<0&&!t.gear);
 const isDriving=vstate==='driving'||t.gear==='D'||t.gear==='R'||Number(p.speed||0)>0;
 const locked=t.locked===true&&!demo;
 const fl=t.tpms_fl??p.tpms_pressure_fl,fr=t.tpms_fr??p.tpms_pressure_fr,rl=t.tpms_rl??p.tpms_pressure_rl,rr=t.tpms_rr??p.tpms_pressure_rr;
 const rcp=safety.tpms_rcp_front||2.9;
 const tpmsTone=v=>v!=null&&Math.abs(Number(v)-rcp)>=0.25?'#f59e0b':'#34d399';
 const openCount=[doors.df,doors.pf,doors.dr,doors.pr,doors.ft,doors.rt].filter(Boolean).length;
 const winCount=[wFL,wFR,wRL,wRR].filter(Boolean).length;
 const doorSummary=demo?'Demo open':openCount?`${openCount} open`:winCount?`${winCount} win open`:'All closed';
 const hvacShort=hvacOn===true?(t.driver_temp!=null?`HVAC ${fmt(t.driver_temp)}°C`:'HVAC On'):hvacOn===false?(p.inside_temp!=null?`Cabin ${fmt(p.inside_temp)}°C`:'HVAC Off'):'Cabin Idle';
 const packSub=t.brick_diff_mv!=null?`Spread ${fmt(t.brick_diff_mv,1)} mV`:t.sentry_mode?'Sentry Active':(stateNames[vstate]||'Standby');
 const rrSub=media.title?`♪ ${String(media.title).slice(0,9)}`:(t.gear?`${t.gear} Gear`:(stateNames[vstate]||'Standby'));
 const rlSub=t.charge_port_open||isCharging?'Port Open':locked?'Locked':'Unlocked';
 const auraStroke=isCharging?'#34d399':t.sentry_mode?'#e82127':hvacOn?'#38bdf8':'#475569';
 const calloutCard=(x,y,kicker,title,sub,stroke,ax,ay,cx,cy)=>`<g class="m2d-callout"><line class="m2d-leader" x1="${cx}" y1="${cy}" x2="${ax}" y2="${ay}"/><circle cx="${ax}" cy="${ay}" r="3.4" fill="#fff" stroke="${stroke}" stroke-width="2"/><rect x="${x}" y="${y}" width="144" height="58" rx="9" fill="rgba(14,17,22,0.88)" stroke="${stroke}" stroke-opacity="0.55" stroke-width="1"/><text x="${x+10}" y="${y+16}" class="m2d-kicker">${esc(kicker)}</text><text x="${x+10}" y="${y+34}" class="m2d-title">${esc(title)}</text><text x="${x+10}" y="${y+49}" class="m2d-sub">${esc(sub)}</text></g>`;
 const mirrorL=locked?'translate(2,4) rotate(22 214 130)':'';
 const mirrorR=locked?'translate(-2,4) rotate(-22 346 130)':'';
 const auraPulse=isCharging||t.sentry_mode?' m2d-pulse':'';
 return `<figure class="vehicle-photo"><div class="model3-stage is-2d${state.hide2dLabels?' hide-labels':''}" id="model3-stage"><div class="model3-hud"><span class="model3-badge">2D · MODEL 3</span><button type="button" class="model3-reset${demo?' is-active':''}" data-model-demo>${demo?'Close Doors':'Open Doors'}</button><button type="button" class="model3-reset${state.hide2dLabels?'':' is-active'}" data-model-labels>${state.hide2dLabels?'Labels Off':'Labels On'}</button></div><svg class="model2d-svg" viewBox="0 0 560 390" role="img" aria-label="Black Model 3 2D top-down status view"><defs><linearGradient id="m2d-body" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#363c48"/><stop offset="45%" stop-color="#1a1d24"/><stop offset="100%" stop-color="#0b0d11"/></linearGradient><linearGradient id="m2d-glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1e2a38"/><stop offset="55%" stop-color="#0f151f"/><stop offset="100%" stop-color="#182230"/></linearGradient><linearGradient id="m2d-ev" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#eefcf4"/><stop offset="100%" stop-color="#34c759"/></linearGradient><radialGradient id="m2d-floor" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="${auraStroke}" stop-opacity="0.22"/><stop offset="70%" stop-color="${auraStroke}" stop-opacity="0.06"/><stop offset="100%" stop-color="${auraStroke}" stop-opacity="0"/></radialGradient></defs>
 <ellipse cx="280" cy="196" rx="112" ry="172" fill="url(#m2d-floor)"/>
 <ellipse cx="280" cy="196" rx="88" ry="156" fill="none" stroke="${auraStroke}" stroke-opacity="${isCharging||t.sentry_mode||hvacOn?0.45:0.15}" stroke-width="1.4" stroke-dasharray="6 5" class="${auraPulse}"/>
 <g opacity="0.22" stroke="#475569" stroke-width="0.6"><line x1="172" y1="40" x2="172" y2="355"/><line x1="388" y1="40" x2="388" y2="355"/><line x1="172" y1="196" x2="388" y2="196"/></g>
 <g class="m2d-wheels">
  <rect x="206" y="92" width="13" height="38" rx="4" fill="#101216" stroke="#39404d"/><rect x="215" y="103" width="3" height="16" rx="1" fill="#e82127"/>
  <rect x="341" y="92" width="13" height="38" rx="4" fill="#101216" stroke="#39404d"/><rect x="342" y="103" width="3" height="16" rx="1" fill="#e82127"/>
  <rect x="206" y="256" width="13" height="38" rx="4" fill="#101216" stroke="#39404d"/><rect x="215" y="267" width="3" height="16" rx="1" fill="#e82127"/>
  <rect x="341" y="256" width="13" height="38" rx="4" fill="#101216" stroke="#39404d"/><rect x="342" y="267" width="3" height="16" rx="1" fill="#e82127"/>
 </g>
 ${dFL?`<path d="M 216 136 L 172 184 A 64 64 0 0 0 216 202 Z" fill="rgba(245,158,11,0.16)"/>`:''}
 ${dFR?`<path d="M 344 136 L 388 184 A 64 64 0 0 1 344 202 Z" fill="rgba(245,158,11,0.16)"/>`:''}
 ${dRL?`<path d="M 216 208 L 176 254 A 60 60 0 0 0 216 270 Z" fill="rgba(245,158,11,0.16)"/>`:''}
 ${dRR?`<path d="M 344 208 L 384 254 A 60 60 0 0 1 344 270 Z" fill="rgba(245,158,11,0.16)"/>`:''}
 <path d="M 232 52 C 254 44, 306 44, 328 52 C 340 58, 344 76, 344 102 L 344 292 C 344 318, 338 336, 325 340 C 304 345, 256 345, 235 340 C 222 336, 216 318, 216 292 L 216 102 C 216 76, 220 58, 232 52 Z" fill="url(#m2d-body)" stroke="#5b6373" stroke-width="1.4"/>
 <path d="M 244 62 L 252 104 M 316 62 L 308 104" stroke="#454c59" stroke-width="1" fill="none" opacity="0.7"/>
 ${dFT?`<path d="M 234 55 C 254 48, 306 48, 326 55 L 320 100 L 240 100 Z" fill="rgba(245,158,11,0.22)" stroke="#f59e0b" stroke-width="1.6"/>`:''}
 ${dRT?`<path d="M 236 296 L 324 296 L 320 336 C 300 341, 260 341, 240 336 Z" fill="rgba(245,158,11,0.22)" stroke="#f59e0b" stroke-width="1.6"/>`:''}
 <path d="M 238 105 C 258 99, 302 99, 322 105 L 328 144 C 298 139, 262 139, 232 144 Z" fill="url(#m2d-glass)" stroke="#3e4b5c" stroke-width="1"/>
 <rect x="234" y="148" width="92" height="96" rx="14" fill="url(#m2d-glass)" stroke="#364252" stroke-width="1"/>
 <path d="M 246 156 L 266 156 L 248 232 L 240 232 Z" fill="#ffffff" opacity="0.06"/>
 <path d="M 235 248 L 325 248 L 317 293 C 296 298, 264 298, 243 293 Z" fill="url(#m2d-glass)" stroke="#3e4b5c" stroke-width="1"/>
 ${hvacOn?`<ellipse cx="280" cy="196" rx="28" ry="40" fill="${Number(t.driver_temp||22)>24?'#f59e0b':'#38bdf8'}" opacity="0.16"/>`:''}
 <line x1="229" y1="150" x2="229" y2="198" stroke="${wFL?'#38bdf8':'#455061'}" stroke-width="${wFL?3:1.4}" stroke-linecap="round"/>
 <line x1="331" y1="150" x2="331" y2="198" stroke="${wFR?'#38bdf8':'#455061'}" stroke-width="${wFR?3:1.4}" stroke-linecap="round"/>
 <line x1="229" y1="206" x2="229" y2="254" stroke="${wRL?'#38bdf8':'#455061'}" stroke-width="${wRL?3:1.4}" stroke-linecap="round"/>
 <line x1="331" y1="206" x2="331" y2="254" stroke="${wRR?'#38bdf8':'#455061'}" stroke-width="${wRR?3:1.4}" stroke-linecap="round"/>
 <g class="m2d-door" style="transform-origin:216px 136px;transform:${dFL?'rotate(42deg)':'none'}"><path d="M 215 136 L 222 136 L 222 202 L 215 202 Z" fill="${dFL?'#f59e0b':'#2b313b'}" stroke="${dFL?'#fbbf24':'#5b6373'}"/></g>
 <g class="m2d-door" style="transform-origin:344px 136px;transform:${dFR?'rotate(-42deg)':'none'}"><path d="M 338 136 L 345 136 L 345 202 L 338 202 Z" fill="${dFR?'#f59e0b':'#2b313b'}" stroke="${dFR?'#fbbf24':'#5b6373'}"/></g>
 <g class="m2d-door" style="transform-origin:216px 208px;transform:${dRL?'rotate(38deg)':'none'}"><path d="M 215 208 L 222 208 L 222 268 L 215 268 Z" fill="${dRL?'#f59e0b':'#2b313b'}" stroke="${dRL?'#fbbf24':'#5b6373'}"/></g>
 <g class="m2d-door" style="transform-origin:344px 208px;transform:${dRR?'rotate(-38deg)':'none'}"><path d="M 338 208 L 345 208 L 345 268 L 338 268 Z" fill="${dRR?'#f59e0b':'#2b313b'}" stroke="${dRR?'#fbbf24':'#5b6373'}"/></g>
 <g transform="${mirrorL}"><path d="M 216 126 L 200 131 L 202 138 L 216 135 Z" fill="#232832" stroke="#5b6373"/></g>
 <g transform="${mirrorR}"><path d="M 344 126 L 360 131 L 358 138 L 344 135 Z" fill="#232832" stroke="#5b6373"/></g>
 <path d="M 225 66 C 228 56, 238 52, 248 52" fill="none" stroke="${isDriving||!locked?'#f8fafc':'#64748b'}" stroke-width="2.6" stroke-linecap="round"/>
 <path d="M 335 66 C 332 56, 322 52, 312 52" fill="none" stroke="${isDriving||!locked?'#f8fafc':'#64748b'}" stroke-width="2.6" stroke-linecap="round"/>
 <path d="M 224 328 C 227 336, 238 340, 250 340" fill="none" stroke="${isDriving||!locked||isCharging?'#ef4444':'#7f1d1d'}" stroke-width="2.8" stroke-linecap="round"/>
 <path d="M 336 328 C 333 336, 322 340, 310 340" fill="none" stroke="${isDriving||!locked||isCharging?'#ef4444':'#7f1d1d'}" stroke-width="2.8" stroke-linecap="round"/>
 <rect x="211" y="294" width="6" height="14" rx="2" fill="${t.charge_port_open||isCharging?'#34d399':'#2b313b'}" stroke="${t.charge_port_open||isCharging?'#6ee7b7':'#4b5563'}"/>
 ${t.sentry_mode?`<circle cx="280" cy="126" r="4" fill="#e82127"/><circle cx="280" cy="126" r="8" fill="none" stroke="#e82127" stroke-opacity="0.55" stroke-width="1.2" class="m2d-pulse"/>`:''}
 <g transform="translate(251,347)"><rect width="58" height="15" rx="3" fill="url(#m2d-ev)" stroke="#166534" stroke-width="0.8"/><text x="29" y="10.5" text-anchor="middle" font-size="8.2" font-weight="700" fill="#0f172a" font-family="ui-monospace,monospace">MODEL 3</text></g>
 <g class="model2d-labels">
  ${calloutCard(12,52,'FL TPMS',`${fmt(fl,2)} bar`,`FL · Rec ${fmt(rcp,2)}`,tpmsTone(fl),206,110,156,81)}
  ${calloutCard(12,166,'CABIN',hvacShort,doorSummary,hvacOn?'#38bdf8':'#94a3b8',238,195,156,195)}
  ${calloutCard(12,280,'RL TPMS',`${fmt(rl,2)} bar`,`RL · ${rlSub}`,tpmsTone(rl),206,275,156,309)}
  ${calloutCard(404,52,'FR TPMS',`${fmt(fr,2)} bar`,`FR · Rec ${fmt(rcp,2)}`,tpmsTone(fr),354,110,404,81)}
  ${calloutCard(404,166,'PACK',`${fmt(p.battery_level,0)}% · ${fmt(p.rated_battery_range_km,0)} km`,packSub,isCharging?'#34d399':'#e82127',322,195,404,195)}
  ${calloutCard(404,280,'RR TPMS',`${fmt(rr,2)} bar`,`RR · ${rrSub}`,tpmsTone(rr),354,275,404,309)}
 </g>
 </svg></div><figcaption>Black Model 3 2D top-down view · Live doors, TPMS, HVAC & charging</figcaption></figure>`;
}
function renderLatestVehiclePanel(s,p){
 const t=s.telemetry||{},vstate=s.state?.state,doors=t.doors||{},wins=t.windows||{},comfort=t.comfort||{},media=t.media||{},safety=t.safety||{};
 const openList=[['df','Driver Door'],['pf','Pass Door'],['dr','Rear Left'],['pr','Rear Right'],['ft','Frunk'],['rt','Trunk']].filter(([k])=>doors[k]).map(([,label])=>label);
 const winList=[['fd','FL Win'],['fp','FR Win'],['rd','RL Win'],['rp','RR Win']].filter(([k])=>wins[k]).map(([,label])=>label);
 const doorLabel=openList.length?`Open (${openList.join(', ')})`:'Closed';
 const winLabel=winList.length?`Open (${winList.join(', ')})`:'Closed';
 const lockLabel=t.locked===true?'Locked':t.locked===false?'Unlocked':(stateNames[vstate]||'Standby');
 const sentryDash=[t.sentry_mode?'Sentry On':'Sentry Off',safety.dashcam_state==='Recording'?'Dashcam REC':(safety.dashcam_state||'Dashcam Off')].join(' · ');
 const hvacOn=t.hvac_on??p.is_climate_on;
 const seatParts=[];
 if((comfort.fan_fl||0)>0||(comfort.fan_fr||0)>0)seatParts.push(`Seat Cool`);
 if((comfort.seat_fl||0)>0||(comfort.seat_fr||0)>0||(comfort.seat_rl||0)>0||(comfort.seat_rr||0)>0)seatParts.push(`Seat Heat`);
 if(comfort.wheel_heater)seatParts.push(`Wheel Heat`);
 const hvacLabel=hvacOn===true?`HVAC On${t.driver_temp!=null?` · ${fmt(t.driver_temp)}°C`:''}${seatParts.length?' · '+seatParts.join('/'):''}`:hvacOn===false?`HVAC Off${t.driver_temp!=null?` · Set ${fmt(t.driver_temp)}°C`:''}`:'Unrecorded';
 const portLabel=t.charge_port_open?'Port Open':`Closed${t.charge_limit_soc!=null?` · Limit ${fmt(t.charge_limit_soc,0)}%`:''}`;
 const gearLabel=t.gear?`${t.gear} Gear`:(stateNames[vstate]||'Standby');
 const fl=t.tpms_fl??p.tpms_pressure_fl,fr=t.tpms_fr??p.tpms_pressure_fr,rl=t.tpms_rl??p.tpms_pressure_rl,rr=t.tpms_rr??p.tpms_pressure_rr;
 const rcp=safety.tpms_rcp_front||2.9;
 const tpmsOff=v=>v!=null&&Math.abs(Number(v)-rcp)>=0.25;
 const alertCount=s.alerts_total||0,topAlert=(s.alerts&&s.alerts[0])?(s.alerts[0].user_text||s.alerts[0].name):'';
 const energyLine=t.energy_remaining!=null?`${fmt(t.energy_remaining)} kWh${t.pack_voltage!=null?` · ${fmt(t.pack_voltage,0)} V`:''}`:`${fmt(p.battery_level,0)}%`;
 const mediaPct=media.duration_ms>0?Math.min(100,Math.max(0,Math.round((media.elapsed_ms||0)/media.duration_ms*100))):0;
 const mediaHtml=media.title?`<div class="media-bar"><div class="media-meta"><span class="media-icon" aria-hidden="true">♪</span><div class="media-text"><strong>${esc(media.title)}${media.artist?` · ${esc(media.artist)}`:''}</strong><small>${esc(mediaSourceLabel(media.source))} · ${media.status==='Playing'?'Playing':'Paused'}${media.bluetooth?` · ${esc(media.bluetooth)}`:''}</small></div></div><div class="media-progress"><span style="width:${mediaPct}%"></span></div></div>`:'';
 const cellMeta=[t.brick_diff_mv!=null?`Cell spread ${fmt(t.brick_diff_mv,1)} mV`:null,t.module_temp_min!=null?`Module ${fmt(t.module_temp_min,0)}°C`:null,t.version?`OS ${t.version}`:null].filter(Boolean).join(' · ')||'Unit bar';
 return `<section class="panel latest-panel"><div class="latest-title"><h2>Latest vehicle snapshot · Live status</h2><span class="live-label"><i class="status-dot"></i>${t.updated_at?'Live telemetry':'Saved data'}</span></div><div class="latest-metrics">${[['Odometer',p.odometer??s.lifetime?.odometer,'km'],['Speed / Power',p.speed!=null||p.power!=null?`${fmt(p.speed,0)} / ${fmt(p.power,0)}`:null,'km/h · kW'],['Out / In temp',p.outside_temp!=null||p.inside_temp!=null?`${fmt(p.outside_temp)} / ${fmt(p.inside_temp)}`:null,'°C'],['Pack energy',energyLine,'']].map(([name,value,unit])=>`<div><div class="metric-name">${name}</div><div class="metric-value">${typeof value==='string'?esc(value):fmt(value)}${unit?`<small>${unit}</small>`:''}</div></div>`).join('')}</div><div class="status-chips"><div class="status-chip"><span>Gear & Lock</span><strong>${esc(gearLabel)} · ${esc(lockLabel)}</strong></div><div class="status-chip ${openList.length||winList.length?'is-warn':''}"><span>Doors / Win</span><strong>${esc(doorLabel)} / ${esc(winLabel)}</strong></div><div class="status-chip ${hvacOn?'is-active':''}"><span>HVAC & Seats</span><strong>${esc(hvacLabel)}</strong></div><div class="status-chip ${t.sentry_mode||safety.dashcam_state==='Recording'?'is-active':''}"><span>Sentry / Cam</span><strong>${esc(sentryDash)}</strong></div><div class="status-chip ${t.charge_port_open?'is-active':''}"><span>Charge Port</span><strong>${esc(portLabel)}</strong></div><div class="status-chip"><span>Hardware</span><strong>${esc(t.driver_assist||'Model 3')}${t.total_keys?` · ${fmt(t.total_keys,0)} keys`:''}</strong></div></div>${mediaHtml}<div class="tpms-strip"><div class="tpms-head"><span>Tire pressure (TPMS) (Rec ${fmt(rcp,2)} bar)</span><span>${esc(cellMeta)}</span></div><div class="tpms-grid"><div class="tpms-cell ${tpmsOff(fl)?'is-warn':''}"><span>Front L</span><strong>${fmt(fl,2)} <small>bar</small></strong></div><div class="tpms-cell ${tpmsOff(fr)?'is-warn':''}"><span>Front R</span><strong>${fmt(fr,2)} <small>bar</small></strong></div><div class="tpms-cell ${tpmsOff(rl)?'is-warn':''}"><span>Rear L</span><strong>${fmt(rl,2)} <small>bar</small></strong></div><div class="tpms-cell ${tpmsOff(rr)?'is-warn':''}"><span>Rear R</span><strong>${fmt(rr,2)} <small>bar</small></strong></div></div></div>${topAlert?`<a class="latest-alert-line" href="#alerts"><span>Latest alert (${fmt(alertCount,0)})</span><strong>${esc(topAlert)} ↗</strong></a>`:''}<div class="latest-time"><span>Sampled at ${esc(when(t.updated_at||p.date,true))}</span><a href="#positions">View all fields ↗</a></div></section>`;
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
 const sysList=[...bySys.entries()].sort((a,b)=>b[1]-a[1]).slice(0,5);
 const sysTotal=items.length||1;
 return `<div class="alerts-charts-grid">
  <section class="panel alerts-chart-card">
   <div class="panel-head"><div><h2>Daily Alerts Trend</h2><p>By day (${fmt(days.length,0)} days)</p></div><div class="tpms-legend"><span class="tpms-legend-item"><i style="background:#e82127"></i>Attention</span><span class="tpms-legend-item"><i style="background:#38bdf8"></i>Info</span></div></div>
   <div class="chart-wrap alerts-bar-wrap" id="alerts-daily-chart"><svg class="line-chart alerts-bar-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Daily alert count chart">${grid}${bars}</svg><div class="chart-tooltip" hidden></div></div>
  </section>
  <section class="panel alerts-chart-card">
   <div class="panel-head"><div><h2>Top ${topCodes.length}</h2><p>Most frequent alerts (click to filter)</p></div></div>
   <div class="alerts-rank-list">${topCodes.map(c=>`<button type="button" class="alerts-rank-row" data-alert-code="${esc(c.code)}"><div class="alerts-rank-meta"><span class="alerts-rank-label" title="${esc(c.label)}">${esc(c.label)}</span><strong>${fmt(c.count,0)} <small>samples</small></strong></div><div class="alerts-rank-track"><span class="${c.warn?'is-warn':'is-info'}" style="width:${(c.count/topMax*100).toFixed(1)}%"></span></div></button>`).join('')}</div>
   <div class="alerts-sys-strip"><span class="alerts-sys-title">By Subsystem</span><div class="alerts-sys-bar">${sysList.map(([k,n])=>`<span style="flex:${n};background:${sysColors[k]||'#a78bfa'}" title="${esc(k)}: ${n}"></span>`).join('')}</div><div class="alerts-sys-legend">${sysList.map(([k,n])=>`<span><i style="background:${sysColors[k]||'#a78bfa'}"></i>${esc(k)} ${fmt(n/sysTotal*100,0)}% (${fmt(n,0)})</span>`).join('')}</div></div>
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
  tip.innerHTML=`<div class="chart-tip-time">${esc(d.day)}</div><div class="chart-tip-grid"><span><i style="background:#e82127"></i>Attention <b>${fmt(d.warn,0)}</b></span><span><i style="background:#38bdf8"></i>Info <b>${fmt(d.info,0)}</b></span></div>`;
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
 const critCodes=new Set(['APP_w009_aebFault','RCM2_a002_airbagsUnArmed','DI_a222_vdcDisabled','DI_a223_tractionControlDisabled','APP_w264_lssFault','EPBL_a245_serviceModeActive','EPBR_a245_serviceModeActive','CP_a004_proximityRationality','CP_a054_cableNotSecured']);
 const needsService=a=>(a.audiences||[]).some(x=>String(x).toLowerCase().includes('service'))||critCodes.has(a.name||'');
 const audLabels={'service-fix':'Service fix',service:'Service',customer:'Customer'};
 const formatAud=a=>(a.audiences||[]).map(x=>audLabels[String(x).toLowerCase()]||x);
 const formatDur=a=>a.active?'Active now':a.duration_sec!=null?(a.duration_sec<60?`Duration ${fmt(a.duration_sec,0)} s`:`Duration ${duration(a.duration_sec/60)}`):(a.ended_at?'Resolved':'');
 const warnCount=all.filter(needsService).length;
 const infoCount=all.length-warnCount;
 const q=state.alertsQuery.trim().toLowerCase();
 const items=all.filter(a=>{
  if(state.alertsFilter==='warn'&&!needsService(a))return false;
  if(state.alertsFilter==='info'&&needsService(a))return false;
  if(!q)return true;
  return `${a.user_text||''} ${a.user_text_en||''} ${a.name||''} ${(a.audiences||[]).join(' ')} ${when(a.time,true)}`.toLowerCase().includes(q);
 });
 $('#view').innerHTML=`<div class="summary-pills"><div class="summary-pill">All alerts<strong>${fmt(all.length,0)} records</strong></div><div class="summary-pill">Service notices<strong>${fmt(warnCount,0)} records</strong></div><div class="summary-pill">General info<strong>${fmt(infoCount,0)} records</strong></div></div>${renderAlertsCharts(items,needsService)}<section class="panel alerts-panel"><div class="panel-head"><div><h2>Vehicle alerts</h2><p>${items.length?`Showing ${fmt(items.length,0)} / ${fmt(all.length,0)} deduplicated vehicle alerts`:'Vehicle notices and fault alerts'}</p></div><div class="alerts-toolbar"><div class="chart-tabs" role="group" aria-label="Filter alert severity">${[['all','All'],['warn','Attention'],['info','Info only']].map(([k,lbl])=>`<button type="button" data-alert-filter="${k}" class="${state.alertsFilter===k?'active':''}">${lbl}</button>`).join('')}</div><input class="search-input" id="alerts-search" type="search" placeholder="Search alert text or code…" value="${esc(state.alertsQuery)}"></div></div>${items.length?`<div class="alert-list">${items.map(a=>{const dur=formatDur(a),auds=formatAud(a);return `<div class="alert-row ${needsService(a)||a.active?'is-warn':''}"><span class="alert-dot" aria-hidden="true"></span><div class="alert-main"><div class="alert-text">${esc(a.user_text||a.name)}</div><div class="alert-meta"><code>${esc(a.name)}</code><span>${esc(when(a.time,true))}</span>${dur?`<span>${esc(dur)}</span>`:''}${auds.length?`<span>${esc(auds.join(' / '))}</span>`:''}</div></div><span class="alert-tag ${needsService(a)||a.active?'warn':''}">${a.active?'Active':needsService(a)?'Attention':'Notice'}</span></div>`;}).join('')}</div>`:empty('No vehicle alerts','No vehicle alerts or notices match the current filter.','info')}</section>`;
 attachAlertsChartHover($('#alerts-daily-chart'));
}
const MEDIA_SOURCE_MAP={NetEaseMusicWeb:'NetEase Music',QQMusic:'QQ Music',Bluetooth:'Bluetooth Audio',Spotify:'Spotify'};
function mediaSourceLabel(src){return MEDIA_SOURCE_MAP[src]||src||'Media';}
function mediaStatusLabel(st){return st==='Playing'?'Playing':st==='Paused'?'Paused':st==='Stopped'?'Stopped':(st||'Played');}
function recent(kind,rows){const isDrive=kind==='drives',s=sections[kind];return `<section class="panel"><div class="panel-head"><div><h2>${isDrive?'Latest drive':'Recent charging'}</h2><p>${isDrive?'Recent driving history':'Recent charging history'}</p></div><a class="panel-link" href="#${kind}">View all ↗</a></div>${rows.length?`<div class="recent-list">${rows.map(r=>{const title=isDrive?(r.custom_name||r.end_location||'Unnamed destination'):(r.location||'Unnamed charging location');const sub=isDrive?(r.custom_name?`${when(r.start_date)} · ${r.start_location||'Unnamed origin'} → ${r.end_location||'UnnamedEnd'}`:`${when(r.start_date)} · ${r.start_location||'Unnamed origin'}`):`${when(r.start_date)} · ${r.end_date?'Charging completed':'Charging in progress'}`;return `<div class="recent-row" data-kind="${kind}" data-id="${r.id}" tabindex="0" role="button" aria-label="View record ${r.id}"><span class="recent-icon">${icon(kind)}</span><div><div class="recent-main">${esc(title)}${isDrive&&r.custom_name&&r.name_source==='ai_auto'?' <span class="table-tag ai-name-tag">AI</span>':''}</div><div class="recent-sub">${esc(sub)}</div></div><div class="recent-value">${fmt(isDrive?r.distance:r.charge_energy_added)} <small>${isDrive?'km':'kWh'}</small><p>${esc(duration(r.duration_min))}</p></div></div>`;}).join('')}</div>`:empty(s.empty,s.hint,kind)}</section>`;}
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
 const pctLabel=pct!=null?(pct>=100?'Broken even':`Payback ${fmt(pct,2)}%`):'Waiting for odometer';
 return `<section class="panel payback-panel">
  <div class="panel-head">
   <div><h2>Vehicle Payback · ¥350k Cost Model</h2><p>Based on ¥350,000 total cost at ¥1.50/km (break-even target ${fmt(targetKm,1)} km)</p></div>
   <div class="payback-badge ${pct>=100?'is-done':''}"><span>${esc(pctLabel)}</span><strong>${pct!=null?`${fmt(pct,2)}%`:'—'}</strong></div>
  </div>
  <div class="payback-progress-wrap">
   <div class="payback-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct!=null?Math.min(100,Number(pct.toFixed(2))):0}"><span style="width:${barPct.toFixed(2)}%"></span></div>
   <div class="payback-progress-meta"><span>Recovered <strong>${recoveredOdo!=null?`¥${fmt(recoveredOdo,2)}`:'—'}</strong> (Odo ${fmt(odo)} km)</span><span>Total cost <strong>¥${fmt(costTotal,0)}</strong></span></div>
  </div>
  <div class="payback-grid">
   <div class="payback-item"><span>Odometer Payback</span><strong>${recoveredOdo!=null?`¥${fmt(recoveredOdo,2)}`:'—'}</strong><small>Total odo ${fmt(odo)} km × ¥1.50</small></div>
   <div class="payback-item"><span>Remaining to Break Even</span><strong>${remainCny!=null?`¥${fmt(remainCny,2)}`:'—'}</strong><small>Remaining distance ${fmt(remainKm)} km</small></div>
   <div class="payback-item"><span>Recorded Trips Value</span><strong>${ltCny!=null?`¥${fmt(ltCny,2)}`:'—'}</strong><small>All history ${fmt(ltCount,0)} trips · ${fmt(ltDrive)} km</small></div>
   <div class="payback-item"><span>Selected Range Value</span><strong>${rangeCny!=null?`¥${fmt(rangeCny,2)}`:'—'}</strong><small>Selected period ${fmt(s.counts?.drives,0)} trips · ${fmt(rangeKm)} km</small></div>
   <div class="payback-item"><span>Daily Recovery Rate</span><strong>${dailyCny!=null?`¥${fmt(dailyCny,2)}`:'—'}<small>/day</small></strong><small>${dailyKm!=null?`Avg ${fmt(dailyKm,1)} km${estYears!=null?` · ~${fmt(estYears,1)} yrs to break even`:''}`:'Waiting for more driving history'}</small></div>
   <div class="payback-item"><span>Charging Cost & Net Value</span><strong>${ltChargeCost!=null?`¥${fmt(ltChargeCost,2)}`:'¥0.00'}</strong><small>${ltChargeCost!=null&&recoveredOdo!=null?`Net after charging ¥${fmt(recoveredOdo-ltChargeCost,2)}`:`Recorded charging ${fmt(ltChargeKwh)} kWh · no cost logged`}</small></div>
  </div>
 </section>`;
}
async function loadPaybackView(epoch,quiet){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='Loading records…';
 if(!quiet)$('#view').innerHTML='<div class="loading-panel">Calculating payback data…</div>';
 try{
  const summaryData=await api('/api/summary?'+query());
  if(epoch!==state.epoch)return;
  state.summary=summaryData;notify('');updateNav();
  $('#view').innerHTML=renderSubTabs('payback')+renderPaybackPanel(summaryData,summaryData.latest||{});
  $('#refresh-status').textContent='Checked at '+new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='Refresh failed';if(!quiet)$('#view').innerHTML=empty('Unable to load records','Please use Refresh to try again shortly.');}}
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
  const pin=L.divIcon({className:'media-map-pin-wrap',html:'<div class="media-map-pin" title="Listening pin">♪</div>',iconSize:[24,24],iconAnchor:[12,12]});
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
  return `<article class="listening-row"><div class="listening-icon" aria-hidden="true">♪</div><div class="listening-main"><div class="listening-title"><strong>${esc(r.title)}</strong>${r.artist?`<span>${esc(r.artist)}</span>`:''}</div><div class="listening-meta"><span class="table-tag">${esc(mediaSourceLabel(r.source))}</span><span class="table-tag gray">${esc(mediaStatusLabel(r.status))}</span>${r.album?`<span>Album: ${esc(r.album)}</span>`:''}${r.bluetooth?`<span>Device: ${esc(r.bluetooth)}</span>`:''}<span>${esc(when(r.date,true))}</span>${r.drive_id?`<a class="link-accent" href="#drives" data-open-drive="${r.drive_id}">Drive #${r.drive_id}${r.drive_label?` · ${esc(r.drive_label)}`:''} ↗</a>`:''}</div>${r.duration_ms>0?`<div class="listening-progress"><span style="width:${pct}%"></span></div>`:''}</div></article>`;
 }).join(''):empty(all.length?'No matching tracks found':'No listening history yet',all.length?'Try another keyword or clear your search.':'Media playback captured from the vehicle will appear here.','info');
 $('#view').innerHTML=`${renderSubTabs('listening')}<div class="summary-pills"><div class="summary-pill">Playback entries<strong>${fmt(data?.total||0,0)} records</strong></div><div class="summary-pill">Unique tracks<strong>${fmt(data?.unique_tracks||0,0)} tracks</strong></div><div class="summary-pill">Top source<strong>${esc(data?.top_source?mediaSourceLabel(data.top_source):'—')}</strong></div></div>${geoCount?`<section class="panel listening-map-panel"><div class="panel-head"><div><h2>Listening Map</h2><p>Total ${fmt(geoCount,0)}  geotagged tracks (hover pins for track info)</p></div></div><div class="route-wrap amap-wrap"><div id="listening-map" class="amap-box listening-amap" role="region" aria-label="Listening footprint map"></div></div></section>`:''}<section class="panel listening-panel"><div class="panel-head"><div><h2>Playback History</h2><p>Showing ${fmt(items.length,0)} / ${fmt(all.length,0)} playback entries</p></div><input class="search-input" id="listening-search" type="search" placeholder="Search track, artist, album or source…" value="${esc(state.listeningQuery)}"></div><div class="listening-list">${cards}</div></section>`;
 if(geoCount)mountListeningMap(items);
}
async function loadListeningView(epoch,quiet){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='Loading records…';
 if(!quiet)$('#view').innerHTML='<div class="loading-panel">Loading listening history…</div>';
 try{
  const [summaryData,lData]=await Promise.all([state.summary?Promise.resolve(state.summary):api('/api/summary?'+query()),api('/api/listening?'+query())]);
  if(epoch!==state.epoch)return;
  state.summary=summaryData;state.listeningData=lData;notify('');updateNav();
  renderListeningView(lData);
  $('#refresh-status').textContent='Checked at '+new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='Refresh failed';if(!quiet)$('#view').innerHTML=empty('Unable to load records','Please use Refresh to try again shortly.');}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
function overview(){
 const s=state.summary,p=s.latest||{},car=currentCar(),vstate=s.state?.state;
 $('#view').innerHTML=`<div class="hero-grid"><section class="vehicle-hero"><div class="hero-meta"><span class="eyebrow">YOUR TESLA / ${esc(modelName(car).toUpperCase())}</span><span class="state-badge ${vstate==='online'?'':'offline'}">● ${esc(stateNames[vstate]||'Awaiting status')}</span></div><h2 class="hero-title">${esc(carTitle(car))}</h2><p class="hero-subtitle">${esc(modelName(car))}${car.trim_badging?' · '+esc(car.trim_badging):''}${car.vin_suffix?' · VIN …'+esc(car.vin_suffix):''}</p>${renderVehicle2D(s,p,car)}<div class="hero-bottom"><div><p class="hero-bottom-label">Last recorded battery</p><div class="battery-reading"><div class="battery-icon"><span style="width:${Math.max(0,Math.min(100,p.battery_level||0))}%"></span></div><strong>${fmt(p.battery_level,0)}<small>%</small></strong></div></div><div class="hero-range"><p class="hero-bottom-label">Rated range</p><strong>${fmt(p.rated_battery_range_km)}</strong> km</div></div></section>${renderLatestVehiclePanel(s,p)}</div><div class="stat-grid">${stat('Distance driven',s.drive.distance,'km',`Selected period · ${fmt(s.counts.drives,0)} drives`,'distance')}${stat('Driving time',s.drive.duration_min/60,'h',`Max speed ${fmt(s.drive.max_speed)} km/h`,'clock')}${stat('Energy added',s.charging.energy,'kWh',`Selected period · ${fmt(s.counts.charging,0)} sessions`,'energy')}${stat('Charging cost',s.charging.cost,'CNY',s.charging.cost==null?'No charging costs recorded':'Recorded costs for the selected period','charging')}</div><div class="overview-chart-wrap">${renderChartPanel()}</div><div class="overview-chart-wrap">${renderTpmsChartPanel()}</div><div class="recent-grid">${recent('drives',s.recent_drives)}${recent('charging',s.recent_charging)}</div>`;
 attachChartHover($('#main-chart'),state.series.points,state.metric);
 attachTpmsChartHover($('#tpms-chart'));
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
  const {w,h,pad}=chartMetrics(),values=data.map(p=>Number(p[metric]));
  let lo=Math.min(...values),hi=Math.max(...values);
  if(metric==='battery_level'){lo=Math.max(0,Math.floor(lo/10)*10-10);hi=Math.min(100,Math.ceil(hi/10)*10+10);}else{const delta=Math.max((hi-lo)*.2,metric.includes('temp')?2:1);lo-=delta;hi+=delta;}
  if(hi===lo)hi=lo+1;
  const times=data.map(p=>new Date(p.date).getTime());let minT=times[0],maxT=times.at(-1);if(maxT===minT){minT-=1800000;maxT+=1800000;}
  plot={w,h,pad,metric,unit:def.unit,decimals:def.decimals??1,points:data.map((p,i)=>({cx:pad.l+(times[i]-minT)/(maxT-minT)*(w-pad.l-pad.r),cy:pad.t+(hi-values[i])/(hi-lo)*(h-pad.t-pad.b),date:p.date,value:values[i]}))};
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
  const tempRow=plot.hasTemp&&nearest.vals.outside_temp!=null?`<div class="chart-tip-temp"><i style="background:#a78bfa"></i>Outside temperature <b>${esc(fmt(nearest.vals.outside_temp,1))} °C</b></div>`:'';
  tip.innerHTML=`<div class="chart-tip-time">${esc(when(nearest.date,true))}</div><div class="chart-tip-grid">${tires.map(t=>`<span><i style="background:${t.color}"></i>${t.short} <b>${esc(fmt(nearest.vals[t.key],2))}</b></span>`).join('')}</div>${tempRow}`;
  return minY;
 });
}
function chargeComboChart(points,container='charge-detail-chart'){
 const data=(points||[]).filter(p=>(p.charger_power!=null&&Number.isFinite(Number(p.charger_power)))||(p.battery_level!=null&&Number.isFinite(Number(p.battery_level)))).slice().sort((a,b)=>new Date(a.date)-new Date(b.date));
 if(!data.length){chartPlots.delete(container);return empty('No charging curve data yet','Saved data will appear automatically.','charges');}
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
 return `<div class="chart-wrap" id="${container}"><svg class="line-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Charging power & SoC curve，Total ${data.length} points shown"><defs><linearGradient id="gradient-${container}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e82127" stop-opacity=".20"/><stop offset="1" stop-color="#e82127" stop-opacity=".01"/></linearGradient></defs>${grid}${pwrSvg}${socSvg}<line class="chart-crosshair" x1="0" y1="${pad.t}" x2="0" y2="${h-pad.b}" style="display:none" hidden/><circle class="chart-focus" data-series="charger_power" cx="0" cy="0" r="4.2" fill="#e82127" stroke="#fff" stroke-width="1.8" style="display:none" hidden/><circle class="chart-focus" data-series="battery_level" cx="0" cy="0" r="4.2" fill="#34d399" stroke="#fff" stroke-width="1.8" style="display:none" hidden/></svg><div class="chart-tooltip" hidden></div></div>`;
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
  if(nearest.pwr!=null)items.push(`<span><i style="background:#e82127"></i>Power <b>${esc(fmt(nearest.pwr,1))} kW</b></span>`);
  if(nearest.soc!=null)items.push(`<span><i style="background:#34d399"></i>Battery <b>${esc(fmt(nearest.soc,0))}%</b></span>`);
  if(nearest.energy!=null)items.push(`<span><i style="background:#38bdf8"></i>Added <b>${esc(fmt(nearest.energy,2))} kWh</b></span>`);
  tip.innerHTML=`<div class="chart-tip-time">${esc(when(nearest.date,true))}</div><div class="chart-tip-grid charge-tip-grid">${items.join('')}</div>`;
  return nearest.yp??nearest.ys??plot.h/2;
 });
}
function renderChargeChartPanel(pts,total,metric='combo'){
 const tabs=[['combo','Power & SoC'],['charger_power','Charging power'],['battery_level','Battery'],['charge_energy_added','Energy added'],['charger_voltage','Voltage'],['charger_actual_current','Current']];
 const pwrMax=pts.reduce((m,p)=>p.charger_power!=null&&Number(p.charger_power)>m?Number(p.charger_power):m,0);
 const svgHtml=metric==='combo'?chargeComboChart(pts,'charge-detail-chart'):chart(pts,metric,'charge-detail-chart');
 const legendHtml=metric==='combo'
  ?`<span class="tpms-legend-item"><i style="background:#e82127"></i>Power (kW)</span><span class="tpms-legend-item"><i style="background:#34d399"></i>SoC (%)</span>`
  :`<span class="chart-legend"><i class="legend-dot" style="background:${(metricDefs[metric]||{}).color||'#e82127'}"></i><span>${metricDefs[metric].name} · ${metricDefs[metric].unit}</span></span>`;
 return `<section class="panel chart-panel charge-detail-panel" id="charge-detail-panel"><div class="panel-head"><div><h2>Charging Curve</h2><p>Left axis power (kW) · Right axis SoC (%)</p></div><div class="chart-tabs" role="group" aria-label="Select charging chart metric">${tabs.map(([k,lbl])=>`<button type="button" data-charge-metric="${k}" class="${metric===k?'active':''}">${lbl}</button>`).join('')}</div></div><div id="charge-chart-slot">${svgHtml}</div><div class="chart-caption"><span class="charge-legend-group">${legendHtml}</span><span>Peak power ${fmt(pwrMax,1)} kW · Total ${fmt(total,0)} samples${total>600?' · chart downsampled':''}</span></div></section>`;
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
function destroyRouteMap(id){
 const entry=routeMaps.get(id);
 if(entry){try{entry.map.remove();}catch{}routeMaps.delete(id);}
}
function amapLayers(mode){
 const lang=document.documentElement.lang==='en'?'en':'zh_cn';
 if(mode==='sat'){
  return [
   L.tileLayer('https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}',{subdomains:['1','2','3','4'],maxZoom:18,attribution:'&copy; AMap'}),
   L.tileLayer('https://webst0{s}.is.autonavi.com/appmaptile?style=8&x={x}&y={y}&z={z}',{subdomains:['1','2','3','4'],maxZoom:18})
  ];
 }
 return [L.tileLayer(`https://webrd0{s}.is.autonavi.com/appmaptile?lang=${lang}&size=1&scale=1&style=8&x={x}&y={y}&z={z}`,{subdomains:['1','2','3','4'],maxZoom:18,className:mode==='dark'?'amap-tile-dark':'',attribution:'&copy; AMap'})];
}
function fitRouteMap(entry){
 if(!entry)return;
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
 const map=L.map(el,{zoomControl:true,attributionControl:true,preferCanvas:true});
 const layers=amapLayers(state.mapMode);
 for(const l of layers)l.addTo(map);
 const tip=p=>`${esc(when(p.date,true))}${p.speed!=null?` · ${fmt(p.speed)} km/h`:''}${p.battery_level!=null?` · ${fmt(p.battery_level,0)}%`:''}`;
 const tracks=splitTracks(data);
 for(const seg of tracks){
  const segCoords=seg.map(p=>wgs84ToGcj02(p.latitude,p.longitude));
  if(segCoords.length>1){
   L.polyline(segCoords,{color:'#0f1116',weight:7,opacity:.55,lineCap:'round',lineJoin:'round'}).addTo(map);
   for(let i=1;i<segCoords.length;i++){
    const s1=seg[i-1].speed,s2=seg[i].speed;
    const segSpeed=s1!=null&&s2!=null?(Number(s1)+Number(s2))/2:(s2??s1);
    L.polyline([segCoords[i-1],segCoords[i]],{color:speedColor(segSpeed),weight:4,opacity:.96,lineCap:'round',lineJoin:'round'}).bindTooltip(tip(seg[i]),{sticky:true}).addTo(map);
   }
  }
  const step=Math.max(1,Math.ceil(seg.length/40));
  for(let i=step;i<seg.length-1;i+=step){
   L.circleMarker(segCoords[i],{radius:3,color:'#ffffff',weight:1,fillColor:speedColor(seg[i].speed),fillOpacity:.9}).bindTooltip(tip(seg[i]),{direction:'top'}).addTo(map);
  }
  if(segCoords.length>1){
   L.circleMarker(segCoords[0],{radius:5.5,color:'#7c8188',weight:2,fillColor:'#ffffff',fillOpacity:1}).bindTooltip('Start · '+tip(seg[0]),{direction:'top'}).addTo(map);
  }
 }
 const last=coords.at(-1),lastPt=data.at(-1);
 L.circleMarker(last,{radius:13,stroke:false,fillColor:'#e82127',fillOpacity:.2}).addTo(map);
 L.circleMarker(last,{radius:6,color:'#ffffff',weight:2,fillColor:'#e82127',fillOpacity:1}).bindTooltip((coords.length>1?'End':'Sample location')+' · '+tip(lastPt),{direction:'top'}).addTo(map);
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
   const pin=L.divIcon({className:'media-map-pin-wrap',html:'<div class="media-map-pin" title="Listening pin">♪</div>',iconSize:[24,24],iconAnchor:[12,12]});
   const sub=[m.source?mediaSourceLabel(m.source):'',m.status?mediaStatusLabel(m.status):'',when(m.date,true)].filter(Boolean).join(' · ');
   L.marker(g,{icon:pin,zIndexOffset:450}).bindTooltip(`♪ ${esc(m.title||'Unknown track')}${m.artist?` · ${esc(m.artist)}`:''}${sub?`<br>${esc(sub)}`:''}`,{direction:'top'}).addTo(map);
  }
 }
 const bounds=L.latLngBounds(coords),single=coords.length===1||(Math.abs(bounds.getNorth()-bounds.getSouth())<.00015&&Math.abs(bounds.getEast()-bounds.getWest())<.00015);
 const entry={map,layers,coords,bounds,single,points:data};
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
  return `<div class="fs-head"><strong>Drive #${esc(d.id)} · Detailed trip info</strong><span>${esc(when(d.start_date,true))} → ${esc(when(d.end_date,true))}</span></div>
  <div class="fs-places"><span>Origin: ${esc(d.start_location||'Address not recorded')}</span><span>Destination: ${esc(d.end_location||'Address not recorded')}</span></div>
  <div class="fs-grid">${[['Distance',fmt(d.distance),'km'],['Duration',duration(d.duration_min),''],['Max speed',fmt(d.speed_max),'km/h'],['Avg speed',fmt(avgSpd),'km/h'],['Peak / Regen',d.power_max!=null?`${fmt(d.power_max,0)} / ${fmt(d.power_min,0)}`:'—','kW'],['Range change',d.start_rated_range_km!=null?`${fmt(d.start_rated_range_km)} → ${fmt(d.end_rated_range_km)} (${fmt(rng)})`:'—','km'],['Elevation gain/loss',`${fmt(d.ascent,0)} / ${fmt(d.descent,0)}`,'m'],['Avg out/in temp',`${fmt(d.outside_temp_avg)} / ${fmt(d.inside_temp_avg)}`,'°C']].map(([n,v,u])=>`<div><span>${n}</span><strong>${esc(v)}${u?` <small>${u}</small>`:''}</strong></div>`).join('')}</div>
  ${curPt?`<div class="fs-live"><span>Current time: ${esc(when(curPt.date,true))}</span><span>Speed: <strong>${fmt(curPt.speed)} km/h</strong></span><span>Power: <strong>${fmt(curPt.power,0)} kW</strong></span><span>Battery: <strong>${fmt(curPt.battery_level,0)}%</strong></span><span>Elevation: <strong>${fmt(curPt.elevation,0)} m</strong></span>${gcj?`<span>WGS-84: ${Number(curPt.latitude).toFixed(5)}, ${Number(curPt.longitude).toFixed(5)} · GCJ-02: ${gcj[0].toFixed(5)}, ${gcj[1].toFixed(5)}</span>`:''}</div>`:''}`;
 }
 return `<div class="fs-head"><strong>Fullscreen route details</strong><span>Total ${fmt(pts.length,0)} location samples</span></div>${curPt?`<div class="fs-live"><span>Latest sample: ${esc(when(curPt.date,true))}</span><span>Speed: <strong>${fmt(curPt.speed)} km/h</strong></span><span>Battery: <strong>${fmt(curPt.battery_level,0)}%</strong></span><span>Temp: <strong>${fmt(curPt.outside_temp)}°C</strong></span>${gcj?`<span>WGS-84: ${Number(curPt.latitude).toFixed(5)}, ${Number(curPt.longitude).toFixed(5)} · GCJ-02: ${gcj[0].toFixed(5)}, ${gcj[1].toFixed(5)}</span>`:''}</div>`:''}`;
}
function updateFullscreenOverlay(id){
 const box=document.querySelector(`#${id}-fs-info`);
 if(!box)return;
 const wrap=box.closest('.amap-wrap');
 if(wrap&&wrap.classList.contains('is-fullscreen')){box.hidden=false;box.innerHTML=routeFullscreenInfo(id);}
 else box.hidden=true;
}
function toggleMapFullscreen(id){
 const el=document.querySelector('#'+id),wrap=el?.closest('.amap-wrap');
 if(!wrap)return;
 const active=wrap.classList.toggle('is-fullscreen');
 const btn=wrap.querySelector('[data-map-fs]');
 if(btn)btn.textContent=active?'Exit fullscreen':'Fullscreen';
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
 return `<section class="panel battery-health-panel"><div class="panel-head"><div><h2>HV Battery & Cell Health</h2><p>Cell balance & module thermals from Fleet Telemetry</p></div></div><div class="health-grid"><div><span>Cell spread</span><strong>${fmt(diffVal,1)} <small>mV</small></strong></div><div><span>Cell Voltage Range</span><strong>${bmin!=null?`${Number(bmin).toFixed(3)} ~ ${Number(bmax).toFixed(3)}`:'—'} <small>V</small></strong></div><div><span>Module Temp</span><strong>${tmin!=null?`${fmt(tmin,1)} ~ ${fmt(tmax,1)}`:'—'} <small>°C</small></strong></div><div><span>Pack V / Energy</span><strong>${pv!=null?`${fmt(pv,0)} V`:'—'} · ${er!=null?`${fmt(er,1)} kWh`:'—'}</strong></div></div>${svgHtml?`<div class="health-chart-wrap">${svgHtml}<p class="small muted">Last ${fmt(diffPts.length,0)}  Telemetry Cell Spread Trend (mV)</p></div>`:''}</section>`;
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
 const progressHtml=(ota.pending_version||ota.staged_version)?`<div class="ota-progress"><span>Update staged: <strong>${esc(ota.pending_version||ota.staged_version)}</strong></span><span>Download ${fmt(ota.download_perc||0,0)}% · Install ${fmt(ota.install_perc||0,0)}%</span></div>`:'';
 return `<section class="panel ota-panel"><div class="panel-head"><div><h2>OTA Version & Release Notes</h2><p>Deployed version: ${esc(ota.deployed_version||s?.telemetry?.version||'Unknown')}</p></div></div>${progressHtml}${notes.length?`<div class="ota-notes-grid">${notes.map(n=>{const img=safeImg(n.image_url);return `<article class="ota-note-card">${img?`<img src="${esc(img)}" alt="${esc(n.title||'OTA Release Image')}" loading="lazy">`:''}<div class="ota-note-body"><h3>${esc(n.title||'Improvements')}</h3>${n.subtitle?`<p class="ota-sub">${esc(n.subtitle)}</p>`:''}${n.description?`<p class="ota-desc">${esc(n.description)}</p>`:''}</div></article>`;}).join('')}</div>`:'<div class="ota-empty muted small">No release notes cached yet; details will appear on next update sync.</div>'}</section>`;
}
function renderVehicleProfileCard(s){
 const t=s?.telemetry||{},car=currentCar(),colorMap={positions:'#e82127',drives:'#363b43',charging:'#7c8188',states:'#adb0b5',updates:'#d3d5d8'},total=Object.values(s?.counts||{}).reduce((a,b)=>a+b,0);
 return `<div class="data-top-grid"><section class="panel profile-panel"><div class="panel-head"><div><h2>Vehicle Hardware & Protocol Profile</h2><p>From Tesla Fleet API config & telemetry status</p></div></div><div class="profile-grid"><div><span>Model & Trim</span><strong>${esc(modelName(car))}${car.trim_badging?' · '+esc(car.trim_badging):''}</strong></div><div><span>Autopilot HW</span><strong>${esc(t.driver_assist||'—')}</strong></div><div><span>Rear Drive Unit</span><strong>${esc(t.rear_drive_unit||'—')}</strong></div><div><span>Paint & Wheels</span><strong>${esc(t.exterior_color||'DiamondBlack')} · ${esc(t.wheel_type||'Nova19Dark')}</strong></div><div><span>Seats / Keys</span><strong>${t.has_seat_cooling?'Cooled + Heated':'Standard Seats'}${t.total_keys!=null?` · ${fmt(t.total_keys,0)} keys`:''}</strong></div><div><span>Telemetry Proto</span><strong>${esc(t.fleet_telemetry_version||'v1.3.0')} · OS ${esc(t.version||'—')}</strong></div></div></section><section class="panel"><div class="panel-head"><div><h2>Record Distribution</h2><p>Database row counts in selected period</p></div></div><div class="record-composition"><div class="composition-total"><strong>${fmt(total,0)}</strong><span>records</span></div><div class="composition-bar">${Object.entries(colorMap).map(([k,color])=>s?.counts?.[k]?`<span style="background:${color};flex:${s.counts[k]}"></span>`:'').join('')}</div><div class="composition-list">${Object.entries(colorMap).map(([k,color])=>`<a class="composition-item" href="#${k}"><span><i style="background:${color}"></i>${sections[k].name}</span><strong>${fmt(s?.counts?.[k],0)}</strong></a>`).join('')}</div></div></section></div>`;
}
function renderHeatmapMilestones(hm){
 const m=hm?.milestones||{};
 return `<div class="heatmap-milestones">${[['Total Drives',m.drives_count,'trips'],['Odometer',m.total_km,'km'],['Longest Trip',m.max_trip_km,'km'],['Top Speed',m.max_speed,'km/h'],['Max Elev',m.max_elevation,'m'],['Total Ascent',m.total_ascent,'m']].map(([n,v,u])=>`<div><span>${n}</span><strong>${fmt(v,n==='Total Drives'||n==='Max Elev'||n==='Total Ascent'?0:1)}<small> ${u}</small></strong></div>`).join('')}</div>`;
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
   L.circleMarker(g,{radius:6,color:'#fff',weight:1.5,fillColor:'#22c55e',fillOpacity:.9}).bindTooltip(`⚡ ${esc(sc.name||'Supercharger')} · Avail ${sc.available_stalls??'—'}/${sc.total_stalls??'—'}`).addTo(map);
  }
  const bounds=L.latLngBounds(coords);
  const entry={map,layers,coords,bounds,single:coords.length===1,points:[]};
  routeMaps.set('route-plot',entry);
  fitRouteMap(entry);requestAnimationFrame(()=>fitRouteMap(entry));
 }catch{}
}
function route(points,id='route-plot',mediaCount=0){
 const data=points.filter(p=>p.latitude!=null&&p.longitude!=null);if(!data.length)return empty('No location samples yet','Your route will appear here once location samples are available.','positions');
 const lats=data.map(p=>Number(p.latitude)),lons=data.map(p=>Number(p.longitude)),same=(Math.max(...lons)-Math.min(...lons))<.0001&&(Math.max(...lats)-Math.min(...lats))<.0001;
 const last=data.at(-1),gcj=wgs84ToGcj02(last.latitude,last.longitude);
 const modes=[['dark','AMap Dark'],['light','AMap Standard'],['sat','AMap Satellite']];
 return `<div class="route-wrap amap-wrap"><div class="amap-toolbar"><div class="amap-modes" data-map-id="${id}">${modes.map(([m,label])=>`<button type="button" data-map-mode="${m}" class="${state.mapMode===m?'active':''}">${label}</button>`).join('')}</div><div class="amap-actions"><button type="button" class="amap-fit" data-map-fit="${id}">Fit route</button><button type="button" class="amap-fs" data-map-fs="${id}">Fullscreen</button></div></div><div id="${id}" class="amap-box" role="region" aria-label="AMap route map"></div><div id="${id}-fs-info" class="amap-fs-info" hidden></div><div class="route-note"><span>${same?'Samples are clustered at the same location':`In chronological order:  ${fmt(data.length,0)} location samples`} · AMap</span>${same?'':'<span class="speed-legend" aria-label="Speed color legend"><span>0</span><i class="speed-bar"></i><span>120+ km/h</span></span>'}${mediaCount>0?`<span class="media-legend-chip">♪ Listening pin (${fmt(mediaCount,0)})</span>`:''}<a target="_blank" rel="noreferrer" href="https://uri.amap.com/marker?position=${gcj[1].toFixed(6)},${gcj[0].toFixed(6)}&name=${encodeURIComponent(same?'Sample location':'Trip destination')}">Open AMap for coordinates ↗</a></div></div>`;
}
function cell(kind,key,r){
 const v=r[key];if(key==='id')return `<span class="row-index">#${esc(v)}</span>`;
 if(key==='custom_name')return v?`<span class="cell-primary">${esc(v)}</span>${r.name_source==='ai_auto'?' <span class="ai-name-tag">AI</span>':''}`:'<span class="muted small">Unnamed</span>';
 if(key==='date'||key==='start_date')return `<span class="cell-primary table-date">${esc(when(v))}</span>`;
 if(key==='end_date')return v?`<span class="table-date">${esc(when(v))}</span>`:`<span class="table-tag">${kind==='drives'?'Driving':kind==='charging'?'Charging':'Ongoing'}</span>`;
 if(key==='state')return stateBadge(v);
 if(key==='state_duration'){const end=r.end_date?new Date(r.end_date):new Date();return esc(duration((end-new Date(r.start_date))/60000));}
 if(key==='battery_change')return `<span class="cell-primary">${fmt(r.start_battery_level,0)}% → ${fmt(r.end_battery_level,0)}%</span>`;
 if(key.includes('location'))return `<div class="table-location" title="${esc(v||'Address not recorded')}">${esc(v||'Address not recorded')}</div>`;
 if(key==='latitude')return r.latitude!=null?`<span class="table-date">${Number(r.latitude).toFixed(5)}, ${Number(r.longitude).toFixed(5)}</span>`:'—';
 if(key==='duration_min')return esc(duration(v));
 if(key==='version'||key==='name')return `<span class="cell-primary">${esc(v||'—')}</span>`;
 const units={distance:'km',battery_level:'%',odometer:'km',speed:'km/h',speed_max:'km/h',power:'kW',charge_energy_added:'kWh',charger_power:'kW',charger_voltage:'V',charger_actual_current:'A',outside_temp:'°C',cost:'CNY',radius:'m',cost_per_unit:'CNY/kWh',session_fee:'CNY'};
 if(v==null)return '—';return `${fmt(v)}${units[key]?` <span class="muted small">${units[key]}</span>`:''}`;
}
function recordTable(kind,records){const s=sections[kind];return `<section class="panel"><div class="record-header"><div><h2>${s.name}</h2><p>Total ${fmt(records.total,0)} records · select a record to view all fields</p></div><div class="table-actions"><label class="sr-only" for="record-search">Search records</label><input class="search-input" id="record-search" type="search" placeholder="Search place, time or value…" value="${esc(state.q)}"><a class="button small-button" href="/api/export?${esc(query({kind,q:state.q}))}">${icon('download')} Export CSV</a></div></div><div class="table-wrap">${records.rows.length?`<table><thead><tr>${s.columns.map(([_,label])=>`<th scope="col">${label}</th>`).join('')}<th scope="col"><span class="sr-only">Details</span></th></tr></thead><tbody>${records.rows.map(r=>`<tr data-kind="${kind}" data-id="${r.id}" data-record="true" tabindex="0" role="button" aria-label="View record ${r.id}">${s.columns.map(([key,label])=>`<td data-label="${esc(label)}">${cell(kind,key,r)}</td>`).join('')}<td class="muted">↗</td></tr>`).join('')}</tbody></table>`:empty(state.q?'No matching records':s.empty,state.q?'Try another keyword or clear your search.':s.hint,kind)}</div><div class="table-footer"><span>${records.total?`Showing ${(records.page-1)*records.size+1}–${Math.min(records.page*records.size,records.total)} of ${fmt(records.total,0)} records`:'No records'}</span><div class="pagination"><button id="previous-page" aria-label="Previous page" ${state.page<=1?'disabled':''}>‹</button><span>Page ${state.page} of ${Math.max(1,Math.ceil(records.total/records.size))} </span><button id="next-page" aria-label="Next page" ${state.page*state.size>=records.total?'disabled':''}>›</button><select id="page-size" aria-label="Records per page">${[25,50,100].map(n=>`<option value="${n}" ${state.size===n?'selected':''}>${n} / page</option>`).join('')}</select></div></div></section>`;}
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
  const driveOpts=(!isHeat&&drives.length)?`<select id="route-drive-select" class="route-drive-select" aria-label="Select route scope"><option value="latest" ${state.routeDrive==='latest'?'selected':''}>Latest drive (#${drives[0].id}${drives[0].custom_name?' · '+esc(drives[0].custom_name):''})</option>${drives.map(d=>`<option value="${d.id}" ${String(state.routeDrive)===String(d.id)?'selected':''}>${d.custom_name?esc(d.custom_name)+' · ':''}Drive #${d.id} · ${fmt(d.distance)} km</option>`).join('')}<option value="all" ${state.routeDrive==='all'?'selected':''}>All drives (split segments)</option></select>`:'';
  const viewSwitch=`<div class="route-controls"><div class="chart-tabs" role="group" aria-label="Switch route view"><button type="button" data-route-view="track" class="${!isHeat?'active':''}">Speed Trace</button><button type="button" data-route-view="heatmap" class="${isHeat?'active':''}">Footprint Heatmap</button></div>${driveOpts}</div>`;
  before+=`<div class="summary-pills"><div class="summary-pill">Samples<strong>${fmt(s.counts.positions,0)} records</strong></div><div class="summary-pill">First sample<strong>${esc(when(s.history.first))}</strong></div><div class="summary-pill">Latest sample<strong>${esc(when(s.history.latest))}</strong></div></div><div class="chart-grid"><section class="panel chart-panel"><div class="panel-head"><div><h2>Historical trends</h2><p>Touch or hover to inspect readings</p></div>${chartTabs()}</div><div id="trend-content">${chart(state.series.points,state.metric)}</div></section><section class="panel route-panel"><div class="panel-head"><div><h2>Location & route</h2><p>${isHeat?'Driving footprint heatmap & milestones':(state.routeDrive==='all'?'Split by drive & gaps; no false cross-trip lines':'Single drive trace; avoids multi-trip loops')}</p></div>${viewSwitch}</div>${isHeat?'<div id="heatmap-milestones"></div>':''}<div id="positions-route-slot">${route(routePts,'route-plot',mediaPts.length)}</div></section></div><div class="positions-tpms-wrap">${renderTpmsChartPanel()}</div>`;
 }
 if(kind==='drives')before+=`<div class="summary-pills"><div class="summary-pill">Drives<strong>${fmt(s.counts.drives,0)} trips</strong></div><div class="summary-pill">Total distance<strong>${fmt(s.drive.distance)} km</strong></div><div class="summary-pill">Total duration<strong>${esc(duration(s.drive.duration_min))}</strong></div></div>`;
 if(kind==='charging')before+=`<div class="summary-pills"><div class="summary-pill">Charging sessions<strong>${fmt(s.counts.charging,0)} samples</strong></div><div class="summary-pill">Energy added<strong>${fmt(s.charging.energy)} kWh</strong></div><div class="summary-pill">Recorded costs<strong>${fmt(s.charging.cost)} CNY</strong></div></div><div id="battery-health-slot">${state.batteryHealth?renderBatteryHealthPanel(state.batteryHealth,s):''}</div>`;
 if(kind==='updates')before+=renderOtaSection(s);
 if(kind==='geofences')before+=`<div class="record-guide">${icon('info')}<span>Geofences are shared across vehicles and are not filtered by vehicle or date. Manage them in  <a class="link-accent" href="http://192.168.2.11:4000/geo-fences" target="_blank" rel="noreferrer">TeslaMate Geofences</a> .</span></div>`;
 $('#view').innerHTML=before+recordTable(kind,state.records);attachChartHover($('#main-chart'),state.series.points,state.metric);attachTpmsChartHover($('#tpms-chart'));
 if(kind==='positions'){
  if(state.routeView==='heatmap')mountHeatmapInto(state.epoch);
  else mountRouteMap('route-plot',positionsRoutePoints(),positionsMediaPoints());
 }else destroyRouteMap('route-plot');
 if(kind==='charging')loadBatteryHealth(state.epoch);
}
async function loadView(quiet=false){
 if(!state.car){$('#view').innerHTML=empty('No vehicle found','Open  TeslaMate  to authorize and connect your vehicle.','drives');return;}
 const epoch=++state.epoch;
 const section=sections[state.view];$('#page-title').textContent=section.title;$('#page-description').textContent=section.description;$('#breadcrumb-title').textContent=section.name;updateNav();
 if(state.view!=='positions')destroyRouteMap('route-plot');
 if(state.view!=='listening')destroyRouteMap('listening-map');
 if(state.view!=='overview'&&typeof window.disposeModel3Viewer==='function')window.disposeModel3Viewer();
 if(state.view==='data'){await loadDataView(epoch,quiet);return;}
 if(state.view==='assistant'){await loadAssistantView(epoch,quiet);return;}
 if(state.view==='payback'){await loadPaybackView(epoch,quiet);return;}
 if(state.view==='listening'){await loadListeningView(epoch,quiet);return;}
 if(!quiet)$('#view').innerHTML='<div class="loading-panel"><div class="loading-dot"></div>Loading your vehicle records…</div>';
 $('#refresh-status').textContent='Loading records…';$('#refresh-button').disabled=true;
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
  $('#refresh-status').textContent='Checked at '+new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Shanghai',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
 }catch(e){if(epoch!==state.epoch)return;notify(e.message,true);$('#refresh-status').textContent='Refresh failed';if(!quiet)$('#view').innerHTML=empty('Unable to load records','Please use Refresh to try again shortly.');}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
const driveNameSourceLabels={manual:'Manual',ai_auto:'AI similar match',ai_no_match:'No similar trip'};
function renderDriveRenameBar(row){
 const presets=(state.summary?.trip_names||[]).filter(n=>n&&n!==row.custom_name).slice(0,8);
 const srcText=row.custom_name?(row.name_source==='ai_auto'?'Source: AI auto-match':'Source: Manual'):(row.name_source==='ai_no_match'?'No similar named trip found yet; name manually to teach AI.':'Unnamed · Set a custom name so similar future trips auto-match.');
 return `<section class="panel drive-rename-bar" data-drive-id="${row.id}"><div class="drive-rename-row"><input id="drive-name-input" class="search-input" type="text" maxlength="80" placeholder="Name this trip (e.g. Commute, Airport)…" value="${esc(row.custom_name||'')}"><button type="button" class="button primary small-button" id="drive-name-save">Save name</button><button type="button" class="button small-button" id="drive-name-ai">AI match</button><button type="button" class="button small-button" id="drive-name-clear" ${row.custom_name?'':'hidden'}>Clear</button></div>${presets.length?`<div class="drive-rename-presets"><span class="muted small">Presets:</span>${presets.map(n=>`<button type="button" class="drive-preset-btn" data-drive-preset="${esc(n)}">${esc(n)}</button>`).join('')}</div>`:''}<p id="drive-name-status" class="small muted">${esc(srcText)}</p></section>`;
}
async function saveDriveName(driveId,action,name=''){
 const bar=$(`.drive-rename-bar[data-drive-id="${driveId}"]`),st=$('#drive-name-status'),saveBtn=$('#drive-name-save'),aiBtn=$('#drive-name-ai'),clrBtn=$('#drive-name-clear'),inp=$('#drive-name-input');
 if(!bar)return;
 [saveBtn,aiBtn,clrBtn].forEach(b=>{if(b)b.disabled=true;});
 if(st)st.textContent=action==='auto'?'Comparing against named trips…':'Saving trip name…';
 try{
  const data=await fetchAi('/api/ai/drive-name',{method:'POST',body:JSON.stringify({car:state.car,drive_id:driveId,action,name})});
  if(data.quota_exceeded){
   const msg=`${data.quota?.reason||'OpenRouter is temporarily unavailable'}${quotaMeta(data.quota)?' · '+quotaMeta(data.quota):''}`;
   if(st)st.textContent=msg;toast(msg);return;
  }
  if(action==='auto'&&!data.matched){
   const msg=data.reason||'No similar named trip found; save a manual name as reference.';
   if(st)st.textContent=msg;
   for(const list of [state.records?.rows,state.summary?.recent_drives]){
    const hit=list?.find(r=>r.id===driveId);if(hit)hit.name_source='ai_no_match';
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
  if(st)st.textContent=newName?(newSrc==='ai_auto'?`AI matched: ${newName}${data.reason?'（'+data.reason+'）':''}`:`Saved name: ${newName}`):'Cleared trip name';
  if(state.view==='overview'&&state.summary)overview();
  else if(state.view==='drives'||state.view==='positions')renderRecords();
  else if(state.view==='listening'&&state.listeningData)renderListeningView(state.listeningData);
 }catch(err){
  if(st)st.textContent=err.message;toast(err.message);
 }finally{
  [saveBtn,aiBtn,clrBtn].forEach(b=>{if(b)b.disabled=false;});
 }
}
function fieldValue(key,value){
 if(value==null)return '<span class="null">Unrecorded</span>';
 if(typeof value==='boolean')return value?'Yes':'No';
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
 if(!row&&kind!=='drives')return;
 const epoch=++state.detailEpoch;
 let preloadedReplay=null;
 if(!row&&kind==='drives'){
  $('#detail-title').textContent=`${sections.drives.name} #${id}`;$('#detail-eyebrow').textContent='RECORD DETAILS';$('#detail-body').innerHTML='<div class="loading-panel">Loading trip details…</div>';$('#detail-dialog').showModal();
  try{preloadedReplay=await api('/api/drive-replay?'+new URLSearchParams({car:state.car,drive:id}));}
  catch(e){if(epoch===state.detailEpoch)$('#detail-body').innerHTML=empty('Unable to load details',e.message);return;}
  if(epoch!==state.detailEpoch)return;
  row=preloadedReplay?.drive;if(!row)return;
 }
 const avgSpd=kind==='drives'&&row.duration_min>0&&row.distance!=null?row.distance/(row.duration_min/60):null;
 const rangeDelta=kind==='drives'&&row.start_rated_range_km!=null&&row.end_rated_range_km!=null?row.start_rated_range_km-row.end_rated_range_km:null;
 $('#detail-title').textContent=kind==='drives'&&row.custom_name?`${row.custom_name} · #${id}`:`${sections[kind].name} #${id}`;$('#detail-eyebrow').textContent='RECORD DETAILS';$('#detail-body').innerHTML=`${kind==='drives'?`<div class="detail-overview detail-overview-six">${[['Distance driven',row.distance,'km'],['Drive duration',row.duration_min,'min'],['Max speed',row.speed_max,'km/h'],['Avg speed',avgSpd,'km/h'],['Peak / Regen',row.power_max!=null?`${fmt(row.power_max,0)} / ${fmt(row.power_min,0)}`:null,'kW'],['Range used',rangeDelta,'km']].map(([n,v,u])=>`<div class="detail-metric"><div class="metric-name">${n}</div><div class="metric-value">${typeof v==='string'?esc(v):fmt(v)}<small>${u}</small></div></div>`).join('')}</div><div class="drive-places"><span><strong>Origin: </strong>${esc(row.start_location||'Address not recorded')}</span><span><strong>Destination: </strong>${esc(row.end_location||'Address not recorded')}</span></div>${renderDriveRenameBar(row)}<div id="detail-extra"><div class="loading-panel">Loading detailed drive & events…</div></div>`:kind==='charging'?`<div class="detail-overview">${[['Energy added',row.charge_energy_added,'kWh'],['Charging duration',row.duration_min,'min'],['Charging cost',row.cost,'CNY']].map(([n,v,u])=>`<div class="detail-metric"><div class="metric-name">${n}</div><div class="metric-value">${fmt(v)}<small>${u}</small></div></div>`).join('')}</div><div id="detail-extra"></div>`:kind==='positions'?`<div id="detail-extra">${route([row],'detail-route')}</div>`:''}<h3 class="detail-section-title">All saved fields <span class="muted">· ${Object.keys(row).length} fields</span></h3>${fields(row)}`;
 if(!preloadedReplay)$('#detail-dialog').showModal();
 if(kind==='drives')mountDriveAnalysis(state.car,id);
 if(kind==='positions')mountRouteMap('detail-route',[row]);else destroyRouteMap('detail-route');
 try{
  if(kind==='drives'){
   const replay=preloadedReplay||await api('/api/drive-replay?'+new URLSearchParams({car:state.car,drive:id}));if(epoch!==state.detailEpoch)return;
   const pts=replay.points||[],media=replay.media_events||[];
   const events=buildDriveEvents(replay);
   $('#detail-extra').innerHTML=`<h3 class="detail-section-title">Route & speed trace</h3>${route(pts,'detail-route',media.length)}${renderReplayPanel(pts,events)}<h3 class="detail-section-title">Speed over time</h3>${chart(pts,'speed','detail-chart')}<p class="small muted">Total ${fmt(replay.total,0)} location samples · <a class="link-accent" href="/api/export?${esc(new URLSearchParams({lang:'en',car:state.car,kind:'positions',drive:id}))}">Export all drive samples ↗</a></p>`;
   mountRouteMap('detail-route',pts,media);attachChartHover($('#detail-chart'),pts,'speed');mountDriveReplay(pts,events,replay.drive);
  }else if(kind==='charging'){
   $('#detail-extra').innerHTML='<div class="loading-panel">Loading charging curve & samples…</div>';
   const data=await api('/api/charge-replay?'+new URLSearchParams({car:state.car,session:id}));if(epoch!==state.detailEpoch)return;
   const pts=data.points||[],rows=data.rows||[];
   state.chargeDetail={points:pts,total:data.total||rows.length,metric:'combo'};
   const exportUrl=`/api/export?${esc(new URLSearchParams({lang:'en',car:state.car,kind:'charges',session:id}))}`;
   $('#detail-extra').innerHTML=(pts.length||rows.length)
    ?`${renderChargeChartPanel(pts,state.chargeDetail.total,'combo')}<p class="small muted">Total ${fmt(state.chargeDetail.total,0)} charging samples · <a class="link-accent" href="${exportUrl}">Export all samples for this session ↗</a></p><details class="panel detail-collapse"><summary class="detail-collapse-summary"><span><strong>Charging samples</strong><small>Total ${fmt(state.chargeDetail.total,0)} samples · click to expand</small></span><span class="detail-collapse-chevron" aria-hidden="true">▾</span></summary><div class="detail-collapse-body">${rows.length?`<div class="table-wrap detail-samples"><table><thead><tr><th>Sample time</th><th>Battery</th><th>Power</th><th>Voltage</th><th>Current</th><th>Energy added</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(when(r.date))}</td><td>${fmt(r.battery_level)}%</td><td>${fmt(r.charger_power)} kW</td><td>${fmt(r.charger_voltage)} V</td><td>${fmt(r.charger_actual_current)} A</td><td>${fmt(r.charge_energy_added)} kWh</td></tr>`).join('')}</tbody></table></div><p class="small muted detail-collapse-foot">Latest ${fmt(rows.length,0)} records · <a class="link-accent" href="${exportUrl}">Export all samples for this session ↗</a></p>`:''}</div></details>`
    :empty('No charging samples yet','Saved data will appear automatically.','charges');
   if(pts.length)attachChargeComboHover($('#charge-detail-chart'));
  }
 }catch(e){if(epoch===state.detailEpoch&&$('#detail-extra'))$('#detail-extra').innerHTML=empty('Unable to load details',e.message);}
}
async function init(){
 try{const session=await api('/api/session');if(!session.authenticated){showLogin();return;}await start();}catch(e){showLogin();$('#login-error').textContent=e.message;}
}
async function start(){
 const data=await api('/api/bootstrap');state.cars=data.cars;state.labels=data.labels;state.car=state.cars[0]?.id||null;
 $('#car-select').innerHTML=state.cars.map(c=>`<option value="${c.id}">${esc(carTitle(c))}</option>`).join('')||'<option>No vehicles</option>';
 $('#login-screen').hidden=true;$('#application').hidden=false;state.view=sections[location.hash.slice(1)]?location.hash.slice(1):'overview';setRange();await loadView();
}
$('#login-form').addEventListener('submit',async e=>{e.preventDefault();const button=e.currentTarget.querySelector('button');button.disabled=true;$('#login-error').textContent='';try{await api('/api/login',{method:'POST',body:JSON.stringify({username:$('#username').value,password:$('#password').value})});$('#password').value='';await start();}catch(e){$('#login-error').textContent=e.message;}finally{button.disabled=false;}});
$('#logout-button').addEventListener('click',async()=>{try{await api('/api/logout',{method:'POST',body:'{}'});}finally{showLogin();}});
$('#car-select').addEventListener('change',()=>{state.car=Number($('#car-select').value);state.page=1;loadView();});
$('#range-select').addEventListener('change',()=>{if($('#range-select').value==='custom'){$('#custom-dates').hidden=false;$('#date-from').value=state.from;$('#date-to').value=state.to;return;}setRange();loadView();});
$('#apply-dates').addEventListener('click',()=>{if($('#date-from').value&&$('#date-to').value&&$('#date-from').value>$('#date-to').value){toast('The start date must not be later than the end date.');return;}setRange();loadView();});
$('#refresh-button').addEventListener('click',()=>loadView(true));
$('#mobile-logout').addEventListener('click',()=>$('#logout-button').click());
$('.mobile-dock').addEventListener('click',e=>{if(e.target.closest('a'))$('#mobile-more').open=false;});
$('#menu-button').addEventListener('click',()=>$('#sidebar').classList.toggle('open'));
$('#navigation').addEventListener('click',()=>$('#sidebar').classList.remove('open'));
window.addEventListener('hashchange',()=>{const view=location.hash.slice(1);if(!sections[view])return;state.view=view;state.page=1;state.q='';$('#mobile-more').open=false;window.scrollTo({top:0,behavior:'instant'});loadView();});
$('#close-detail').addEventListener('click',()=>{$('#detail-dialog').close();stopDriveReplay();destroyRouteMap('detail-route');state.detailEpoch++;});
$('#detail-dialog').addEventListener('click',e=>{if(e.target===$('#detail-dialog')){const box=e.target.getBoundingClientRect();if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom){e.target.close();stopDriveReplay();destroyRouteMap('detail-route');state.detailEpoch++;}}});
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
setInterval(()=>{if(!$('#application').hidden&&document.visibilityState==='visible'&&!$('#detail-dialog').open&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement?.tagName))loadView(true);},30000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&!$('#application').hidden&&!$('#detail-dialog').open)loadView(true);});

sections.data={name:'All data',title:'Official API data',description:'Raw records, field provenance and collector status.'};
icons.data='M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5';
const collectorNames={running:'Collecting',paused_budget:'Awaiting free quota verification',daily_limit:'Local request limit reached',tesla_budget_limit:'Tesla quota reached',rate_limited:'Rate limit backoff',authorization_required:'Authorization required',key_required:'Virtual key required',ok:'Available',missing_scope:'Missing scope',not_available:'No data available',not_supported:'Unsupported vehicle',forbidden:'Access restricted',vehicle_asleep:'Vehicle asleep',sleep_preserved:'Sleep preserved',network_error:'Connection failed',api_error:'API error',conditional:'Conditional',error:'Collector error',waiting:'Not yet verified'};
function collectorLabel(s){return collectorNames[s]||s||'Not yet verified';}
async function loadDataView(epoch,quiet){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='Loading records…';
 if(!quiet)$('#view').innerHTML='<div class="loading-panel">Loading records…</div>';
 try{
  const params=query({endpoint:state.endpoint||'',q:state.q,page:state.page,size:state.size});
  const [summaryData,status,fields,raw]=await Promise.all([state.summary?Promise.resolve(state.summary):api('/api/summary?'+query()),api('/api/collector?'+query()),api('/api/fields?'+params),api('/api/raw?'+query({endpoint:state.endpoint||'',q:state.q,size:20}))]);
  if(epoch!==state.epoch)return;
  if(summaryData)state.summary=summaryData;
  const policy=status.policy.settings,health=status.health.find(h=>h.component==='collector'),used=status.usage.requests;
  const registered=new Map(status.endpoints.map(e=>[e.endpoint,e]));
  $('#view').innerHTML=renderSubTabs('data')+renderVehicleProfileCard(state.summary)+`<div class="collection-health panel"><div><span class="eyebrow">FLEET API · CHINA</span><h2>${esc(collectorLabel(health?.state||policy.mode))}</h2><p>Independent database · No paid usage authorized · No vehicle wake requests</p></div><div class="collection-totals"><span><strong>${fmt(used,0)} / ${fmt(policy.daily_request_limit,0)}</strong>Requests in the last 24 hours</span><span><strong>${fmt(status.archive.responses,0)}</strong>Raw responses saved</span><span><strong>${fmt(fields.total,0)}</strong>Observed fields</span></div><p class="small muted">Last received: ${esc(when(status.archive.last_received,true))} · Heartbeat: ${esc(when(health?.heartbeat,true))}</p>${!policy.budget_verified?'<div class="record-guide">Continuous collection is paused until the free quota is verified. Historical and validation data remain available.</div>':''}<p class="small muted">Availability depends on authorization and vehicle support. The model photo is illustrative and does not identify your vehicle configuration.</p></div>
  <section class="panel all-fields"><div class="record-header"><div><h2>All observed fields</h2><p>Original values and individual timestamps; missing values are not replaced with zero.</p></div><div class="data-filters"><select id="source-select" aria-label="Select data source"><option value="">All endpoints</option>${status.catalog.map(e=>`<option value="${esc(e.name)}" ${state.endpoint===e.name?'selected':''}>${esc(e.name)}</option>`).join('')}</select><input id="record-search" class="search-input" type="search" value="${esc(state.q)}" placeholder="Search fields or values"><a class="button" href="/api/raw-export?${esc(query({endpoint:state.endpoint||'',q:state.q}))}">Export raw data</a></div></div>
  <div class="field-list">${fields.rows.length?fields.rows.map(f=>`<button class="field-card" data-kind="raw" data-id="${f.raw_id}" type="button"><span class="field-path">${esc(f.path)}</span><span class="field-value">${esc(f.value===null?'Unrecorded':typeof f.value==='object'?JSON.stringify(f.value):String(f.value))}</span><span class="field-meta">${esc(f.endpoint)} · ${esc(when(f.source_time||f.received_at,true))}${!f.valid?' · Invalid value':''}</span></button>`).join(''):empty('No fields yet','Fields will appear when API data is received.','data')}</div>
  <div class="table-footer"><span>Total ${fmt(fields.total,0)} fields</span><div class="pagination"><button id="previous-page" aria-label="Previous page" ${state.page<=1?'disabled':''}>‹</button><span>Page ${state.page} / ${Math.max(1,Math.ceil(fields.total/state.size))} </span><button id="next-page" aria-label="Next page" ${state.page*state.size>=fields.total?'disabled':''}>›</button><select id="page-size" aria-label="Records per page">${[25,50,100].map(n=>`<option value="${n}" ${n===state.size?'selected':''}>${n}</option>`).join('')}</select></div></div></section>
  <section class="panel endpoint-panel"><div class="panel-head"><div><h2>Endpoint availability</h2><p>Missing scopes, unsupported endpoints and unverified capabilities are shown explicitly.</p></div></div><div class="endpoint-list">${status.catalog.map(e=>{const s=registered.get(e.name);return `<div><code>${esc(e.name)}</code><span class="table-tag gray">${esc(collectorLabel(s?.state))}</span><small>${esc(s?.message||e.scope||'')} · ${esc(when(s?.last_success))}</small></div>`;}).join('')}</div></section>
  <section class="panel raw-panel"><div class="panel-head"><div><h2>Recent raw responses</h2><p>Latest 20 responses. Export includes all raw records matching the current filters.</p></div></div><div class="raw-list">${raw.rows.map(r=>`<button type="button" data-kind="raw" data-id="${r.id}"><span><strong>${esc(r.endpoint)}</strong><small>${esc(when(r.received_at,true))}</small></span><span>HTTP ${r.status} · ${fmt(r.bytes/1024)} KB ↗</span></button>`).join('')||empty('No records','Records will appear when API data is received.','data')}</div></section>`;
  state.records=fields;notify('');$('#refresh-status').textContent='Checked at '+when(new Date());
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='Refresh failed';}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
async function openRawRecord(id){
 const epoch=++state.detailEpoch;$('#detail-title').textContent='Raw response #'+id;$('#detail-eyebrow').textContent='RAW DATA';$('#detail-body').innerHTML='<div class="loading-panel">Loading records…</div>';$('#detail-dialog').showModal();
 try{const data=await api('/api/raw-detail?'+query({id}));if(epoch!==state.detailEpoch)return;$('#detail-body').innerHTML=`<div class="raw-heading">${esc(data.endpoint)} · ${esc(when(data.received_at,true))}</div><pre class="raw-json">${esc(JSON.stringify(data,null,2))}</pre>`;}catch(e){if(epoch===state.detailEpoch)$('#detail-body').innerHTML=empty('Unable to load details',e.message);}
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
  {cls:'rec-urgent',tag:'Priority',re:/^\s*(?:\*{0,2})\[(\u4f18\u5148\u5904\u7406|\u7d27\u6025\u5173\u6ce8|\u5b89\u5168\u68c0\u67e5|\u544a\u8b66\u5904\u7406|\u91cd\u8981|Priority|Urgent)\](?:\*{0,2})[:：]?\s*(.+)$/i},
  {cls:'rec-opt',tag:'Optimize',re:/^\s*(?:\*{0,2})\[(\u4f18\u5316\u5efa\u8bae|\u9a7e\u9a76\u4f18\u5316|\u8865\u80fd\u4f18\u5316|\u6539\u8fdb\u5efa\u8bae|Optimize)\](?:\*{0,2})[:：]?\s*(.+)$/i},
  {cls:'rec-care',tag:'Battery Care',re:/^\s*(?:\*{0,2})\[(\u517b\u62a4\u5efa\u8bae|\u7535\u6c60\u517b\u62a4|\u826f\u597d\u4fdd\u6301|Care)\](?:\*{0,2})[:：]?\s*(.+)$/i},
  {cls:'rec-info',tag:'Advisory',re:/^\s*(?:\*{0,2})\[(\u53c2\u8003\u7b56\u7565|\u5e38\u89c4\u89c2\u5bdf|\u53c2\u8003\u5efa\u8bae|\u5efa\u8bae|Advisory|Info)\](?:\*{0,2})[:：]?\s*(.+)$/i}
 ];
 for(const r of rules){const m=raw.match(r.re);if(m)return {cls:r.cls,tag:r.tag,body:m[2]};}
 if(!inRecSection)return null;
 if(/\u544a\u8b66|\u6545\u969c|\u80ce\u538b|\u5b89\u5168|\u68c0\u67e5|\u5f02\u5e38|\u504f\u4f4e|alert|fault|tire|safety/i.test(raw))return {cls:'rec-urgent',tag:'Priority',body:raw};
 if(/\u5145\u7535|\u4e0a\u9650|\u7535\u82af|\u7535\u6c60|\u6e29\u5ea6|\u9884\u70ed|\u4fdd\u517b|\u517b\u62a4|charg|battery|cell|temp/i.test(raw))return {cls:'rec-care',tag:'Battery Care',body:raw};
 if(/\u9a7e\u9a76|\u901f\u5ea6|\u80fd\u8017|\u56de\u6536|\u4f18\u5316|speed|regen|efficiency/i.test(raw))return {cls:'rec-opt',tag:'Optimize',body:raw};
 return {cls:'rec-info',tag:'Advisory',body:raw};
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
 return `<div class="ai-quota-warn" role="alert"><strong>OpenRouter generation paused</strong><span>${esc(q.reason||'OpenRouter is temporarily unavailable')} · ${esc(quotaMeta(q)||'Please retry later')}</span></div>`;
}
function quotaMeta(q){
 return q?.quota_exceeded&&q.recovery_at?`Retry after ${when(q.recovery_at,true)}`:'';
}
function renderAiCard(scope,title,insight,quota,compact=false){
 const body=insight?`<div class="ai-body">${aiText(insight.content)}</div>`:quota?.quota_exceeded?quotaBanner(quota):'<p class="small muted">Not generated yet; click Refresh to generate.</p>';
 return `<section class="panel ai-card ${compact?'is-compact':''}" data-ai-card="${esc(scope)}"><div class="panel-head"><div><h2>${esc(title)}</h2><p>${insight?`Updated ${esc(insight.updated_bj||when(insight.updated_at,true))} · ${esc(insight.model||'openrouter/free')}`:'OpenRouter trip and vehicle insights'}</p></div><div class="ai-card-actions"><button type="button" class="button small-button" data-ai-refresh="${esc(scope)}">Refresh</button></div></div>${body}</section>`;
}
async function fetchAi(path,options={}){
 const localizedPath=/[?&]lang=/.test(path)?path:path+(path.includes('?')?'&':'?')+'lang=en';
 const r=await fetch(localizedPath,{...options,headers:{'Content-Type':'application/json',...(options.headers||{})}});
 let data;try{data=await r.json();}catch{throw new Error('Unexpected response. Please try again.');}
 if(r.status===401){showLogin();throw new Error(data.error||'Please sign in');}
 if(!r.ok&&!data.quota_exceeded)throw new Error(data.error||'AI service temporarily unavailable');
 return data;
}
async function mountDriveAnalysis(car,id){
 $('#detail-extra').insertAdjacentHTML('beforebegin',`<section class="panel ai-card drive-analysis" id="drive-analysis" aria-labelledby="drive-analysis-title">
  <div class="panel-head"><div><h2 id="drive-analysis-title">Trip AI analysis</h2><p class="drive-analysis-meta">Based on this trip's samples and alerts</p></div>
  <button class="button small-button" type="button" disabled>Generate analysis</button></div>
  <div class="drive-analysis-status small muted" role="status">Loading saved analysis…</div><div class="ai-body" hidden></div>
 </section>`);
 const panel=$('#drive-analysis'),button=panel.querySelector('button');
 const status=panel.querySelector('[role="status"]'),body=panel.querySelector('.ai-body'),meta=panel.querySelector('.drive-analysis-meta');
 const scope=`drive:${id}`;
 const endpoint='/api/ai/insight';
 const active=()=>panel.isConnected&&$('#detail-dialog').open;
 let insight=null;
 function display(result){
  insight=result;
  body.innerHTML=aiText(insight.content);
  body.hidden=false;
  meta.textContent=`Updated ${insight.updated_bj||when(insight.updated_at,true)} · ${insight.model||'OpenRouter'}`;
  status.textContent='';
 }
 button.addEventListener('click',async()=>{
  button.disabled=true;button.textContent='Generating…';
  status.textContent='Analyzing this trip…';
  try{
   const result=await fetchAi(endpoint,{method:'POST',body:JSON.stringify({car,scope,force:!!insight})});
   if(!active())return;
   if(result.quota_exceeded){status.innerHTML=quotaBanner(result.quota);return;}
   if(!result.insight)throw new Error('AI service temporarily unavailable');
   display(result.insight);
  }catch(error){if(active())status.textContent=error.message;}
  finally{button.disabled=false;button.textContent=insight?'Regenerate':'Generate analysis';}
 });
 try{
  const saved=await fetchAi(endpoint+'?'+new URLSearchParams({car,scope,cached_only:1}));
  if(!active())return;
  if(saved.insight)display(saved.insight);
  else status.textContent='No analysis for this trip yet.';
 }catch(error){if(active())status.textContent=error.message;}
 finally{button.disabled=false;button.textContent=insight?'Regenerate':'Generate analysis';}
}
const replayState={timer:0,idx:0,playing:false,speed:2,points:[],events:[],drive:null,marker:null,halo:null};
function stopDriveReplay(){
 replayState.playing=false;clearInterval(replayState.timer);replayState.timer=0;
 const rm=routeMaps.get('detail-route');
 if(rm&&replayState.marker){try{rm.map.removeLayer(replayState.marker);rm.map.removeLayer(replayState.halo);}catch{}}
 replayState.marker=null;replayState.halo=null;replayState.drive=null;
 const btn=$('#replay-play');if(btn)btn.textContent='▶ Play';
}
function buildDriveEvents(replay){
 const d=replay.drive||{},pts=replay.points||[],states=replay.states||[],alerts=replay.alerts||[],media=replay.media_events||[];
 const evs=[];
 const findIdx=ts=>{
  if(!pts.length||!ts)return 0;
  const t=new Date(ts).getTime();let best=0,diff=Infinity;
  for(let i=0;i<pts.length;i++){const dt=Math.abs(new Date(pts[i].date).getTime()-t);if(dt<diff){diff=dt;best=i;}}
  return best;
 };
 evs.push({type:'start',tag:'Depart',title:`From ${d.start_location||'Unrecorded origin'} Depart`,time:d.start_date,idx:0});
 for(const st of states){
  evs.push({type:'state',tag:'State change',title:`Vehicle state changed to: ${stateNames[st.state]||st.state}`,time:st.start_date,idx:findIdx(st.start_date)});
 }
 if(pts.length){
  let maxSpd=pts[0],maxSpdI=0,maxPwr=pts[0],maxPwrI=0,minPwr=pts[0],minPwrI=0;
  pts.forEach((p,i)=>{
   if((p.speed||0)>(maxSpd.speed||0)){maxSpd=p;maxSpdI=i;}
   if((p.power||0)>(maxPwr.power||0)){maxPwr=p;maxPwrI=i;}
   if((p.power||0)<(minPwr.power||0)){minPwr=p;minPwrI=i;}
  });
  if((maxSpd.speed||0)>0)evs.push({type:'speed',tag:'Max speed',title:`Peak drive speed reached ${fmt(maxSpd.speed)} km/h`,time:maxSpd.date,idx:maxSpdI});
  if((maxPwr.power||0)>=25)evs.push({type:'power',tag:'Hard accel',title:`Peak drive power ${fmt(maxPwr.power,0)} kW`,time:maxPwr.date,idx:maxPwrI});
  if((minPwr.power||0)<=-15)evs.push({type:'regen',tag:'Strong regen',title:`Peak regen power ${fmt(minPwr.power,0)} kW`,time:minPwr.date,idx:minPwrI});
 }
 for(const a of alerts){
  evs.push({type:'alert',tag:'Alerts',title:`${a.user_text||a.name} (${a.name})`,time:a.time,idx:findIdx(a.time)});
 }
 for(const m of media){
  const who=m.artist?` · ${m.artist}`:'';
  const src=m.source?`（${mediaSourceLabel(m.source)}）`:'';
  evs.push({type:'media',tag:'Media',title:`♪ ${m.title||'Unknown track'}${who}${src}`,time:m.date,idx:findIdx(m.date)});
 }
 if(d.end_date)evs.push({type:'end',tag:'Arrived',title:`Arrived at ${d.end_location||'Unrecorded destination'}（Total ${fmt(d.distance)} km)`,time:d.end_date,idx:Math.max(0,pts.length-1)});
 evs.sort((a,b)=>new Date(a.time)-new Date(b.time));
 return evs;
}
function renderReplayPanel(pts,events){
 if(!pts.length)return '';
 const p0=pts[0];
 return `<section class="panel replay-card"><div class="panel-head"><div><h2>Drive event playback</h2><p>Replay speed, power, state transitions and alerts along timeline</p></div><div class="replay-controls"><button type="button" class="button primary small-button" id="replay-play">▶ Play</button><button type="button" class="button small-button" id="replay-restart">↺</button><select id="replay-speed" aria-label="Playback speed"><option value="1">1×</option><option value="2" selected>2×</option><option value="5">5×</option><option value="10">10×</option></select></div></div>
 <div class="replay-scrub"><input id="replay-slider" type="range" min="0" max="${Math.max(0,pts.length-1)}" value="0" aria-label="Replay progress"><span id="replay-progress" class="small muted">1 / ${pts.length}</span></div>
 <div class="replay-hud" id="replay-hud">${replayHudHtml(p0)}</div>
 <div id="replay-event-banner" class="replay-event-banner" hidden></div>
 <h4 class="detail-section-title">Drive event timeline <span class="muted">· ${events.length} events (click to jump)</span></h4>
 <div class="drive-timeline" id="drive-timeline">${events.map((ev,i)=>`<button type="button" class="timeline-row type-${ev.type}" data-replay-idx="${ev.idx}" data-ev-idx="${i}"><span class="timeline-time">${esc(when(ev.time,true))}</span><span class="timeline-tag">${esc(ev.tag)}</span><span class="timeline-title">${esc(ev.title)}</span></button>`).join('')}</div></section>`;
}
function replayHudHtml(p){
 const pwr=Number(p.power||0),pct=Math.min(100,Math.round(Math.abs(pwr)/180*100)),isRegen=pwr<0;
 return [['Time',when(p.date,true),''],['Speed',fmt(p.speed),'km/h'],['Power',fmt(p.power,0),'kW'],['Battery',fmt(p.battery_level,0),'%'],['Range',fmt(p.rated_battery_range_km),'km'],['Elevation',fmt(p.elevation,0),'m']].map(([n,v,u])=>`<div><span>${n}</span><strong>${esc(v)}${u?`<small> ${u}</small>`:''}</strong></div>`).join('')+`<div class="replay-power-meter"><span>${isRegen?'Regen':'Drive Power'}</span><div class="power-bar-track"><i class="${isRegen?'is-regen':'is-drive'}" style="width:${pct}%"></i></div></div>`;
}
function updateReplayFrame(idx){
 const pts=replayState.points;if(!pts.length)return;
 idx=Math.max(0,Math.min(pts.length-1,idx));replayState.idx=idx;
 const p=pts[idx],pPrev=pts[Math.max(0,idx-1)],pNext=pts[Math.min(pts.length-1,idx+1)];
 const bearing=calcBearing(pPrev,pNext);
 if($('#replay-slider'))$('#replay-slider').value=String(idx);
 if($('#replay-progress'))$('#replay-progress').textContent=`${idx+1} / ${pts.length}`;
 if($('#replay-hud'))$('#replay-hud').innerHTML=replayHudHtml(p);
 const rm=routeMaps.get('detail-route');
 if(rm&&typeof L!=='undefined'&&p.latitude!=null&&p.longitude!=null){
  const gcj=wgs84ToGcj02(p.latitude,p.longitude),col=speedColor(p.speed);
  const arrowHtml=`<div class="replay-arrow" style="transform:rotate(${bearing.toFixed(1)}deg)"><svg viewBox="0 0 24 24" width="22" height="22"><path d="M12 2L19 20L12 16L5 20Z" fill="${col}" stroke="#fff" stroke-width="2" stroke-linejoin="round"/></svg></div>`;
  const arrowIcon=L.divIcon({className:'replay-arrow-wrap',html:arrowHtml,iconSize:[24,24],iconAnchor:[12,12]});
  if(!replayState.marker){
   replayState.halo=L.circleMarker(gcj,{radius:18,stroke:false,fillColor:col,fillOpacity:.22}).addTo(rm.map);
   replayState.marker=L.marker(gcj,{icon:arrowIcon,zIndexOffset:600}).addTo(rm.map);
  }else{
   replayState.halo.setLatLng(gcj).setStyle({fillColor:col});
   replayState.marker.setLatLng(gcj).setIcon(arrowIcon);
  }
 }
 const evs=replayState.events;
 let activeEv=-1;
 for(let i=0;i<evs.length;i++){if(evs[i].idx<=idx)activeEv=i;}
 document.querySelectorAll('#drive-timeline .timeline-row').forEach((el,i)=>el.classList.toggle('is-active',i===activeEv));
 const banner=$('#replay-event-banner');
 if(banner){
  if(activeEv>=0){const ev=evs[activeEv];banner.hidden=false;banner.className=`replay-event-banner type-${ev.type}`;banner.innerHTML=`<strong>${esc(ev.tag)}</strong><span>${esc(ev.title)}</span><small>${esc(when(ev.time,true))}</small>`;}
  else banner.hidden=true;
 }
 updateFullscreenOverlay('detail-route');
}
function mountDriveReplay(pts,events,drive){
 stopDriveReplay();
 replayState.points=pts||[];replayState.events=events||[];replayState.drive=drive||null;replayState.idx=0;
 if(replayState.points.length)updateReplayFrame(0);
}
function toggleDriveReplay(){
 if(!replayState.points.length)return;
 if(replayState.playing){
  replayState.playing=false;clearInterval(replayState.timer);replayState.timer=0;
  if($('#replay-play'))$('#replay-play').textContent='▶ Play';
  return;
 }
 if(replayState.idx>=replayState.points.length-1)replayState.idx=0;
 replayState.playing=true;
 if($('#replay-play'))$('#replay-play').textContent='⏸ Pause';
 const stepMs=Math.max(40,Math.round(320/replayState.speed));
 replayState.timer=setInterval(()=>{
  if(!replayState.playing||!$('#detail-dialog')?.open){stopDriveReplay();return;}
  if(replayState.idx>=replayState.points.length-1){
   replayState.playing=false;clearInterval(replayState.timer);replayState.timer=0;
   if($('#replay-play'))$('#replay-play').textContent='▶ Replay';
   return;
  }
  updateReplayFrame(replayState.idx+1);
 },stepMs);
}
function renderChatMessages(msgs){
 if(!msgs||!msgs.length)return '<div class="chat-empty">Ask anything about your vehicle status, trips, charging or alerts.</div>';
 return msgs.map(m=>`<div class="chat-msg ${m.role==='user'?'is-user':'is-ai'}"><div class="chat-meta">${m.role==='user'?'Me':'Tesla AI Assistant'} · ${esc(m.time_bj||when(m.created_at,true))}</div><div class="chat-bubble">${aiText(m.content)}</div></div>`).join('');
}
async function loadAssistantView(epoch,quiet=false){
 $('#refresh-button').disabled=true;$('#refresh-status').textContent='Loading AI Assistant…';
 if(!quiet&&!$('#assistant-shell'))$('#view').innerHTML='<div class="loading-panel">Connecting to OpenRouter AI Assistant…</div>';
 try{
  const [ov,chat]=await Promise.all([fetchAi('/api/ai/overview?'+query()),fetchAi('/api/ai/chat?'+query())]);
  if(epoch!==state.epoch)return;
  const q=ov.quota||chat.quota;
  const driveCards=(ov.drive_insights||[]).map(d=>`<div class="ai-drive-item"><div class="ai-drive-head"><strong>${esc(d.title)}</strong><span>${esc(d.updated_bj||'')}</span></div><div class="ai-body">${aiText(d.content)}</div></div>`).join('');
  if(quiet&&$('#assistant-shell')){
   if($('#ai-quota-pill'))$('#ai-quota-pill').textContent=quotaMeta(q)||'Using the free model router';
   if($('#ai-quota-slot'))$('#ai-quota-slot').innerHTML=quotaBanner(q);
   if($('#ai-summaries-slot'))$('#ai-summaries-slot').innerHTML=`${renderAiCard('state_summary','Current vehicle status & advice',ov.state_summary,q)}${renderAiCard('weekly_digest','Weekly Driving & Energy Digest',ov.weekly_digest,q)}${renderAiCard('history_summary','Vehicle history summary & advice',ov.history_summary,q)}${renderAiCard('charging_summary','Charging history & battery care',ov.charging_summary,q)}`;
   if($('#ai-drives-slot'))$('#ai-drives-slot').innerHTML=driveCards||'<p class="small muted">No trip analysis yet; generating shortly.</p>';
   if($('#chat-messages')&&document.activeElement?.id!=='chat-input')$('#chat-messages').innerHTML=renderChatMessages(chat.messages);
  }else{
   $('#view').innerHTML=`<div id="assistant-shell" class="assistant-shell">
    <section class="panel ai-status-bar"><div><span class="eyebrow">OPENROUTER · ${esc(ov.model||'openrouter/free')}</span><h2>AI Vehicle Assistant & Summaries</h2><p id="ai-quota-pill" class="small muted">${esc(quotaMeta(q)||'Using the free model router')}</p></div><div class="ai-card-actions"><button type="button" class="button small-button" id="ai-refresh-all">Refresh all</button></div></section>
    <div id="ai-quota-slot">${quotaBanner(q)}</div>
    <section class="panel chat-shell"><div class="panel-head"><div><h2>AI Chat</h2><p>Reads live location, battery, drives, charging, alerts and history</p></div><button type="button" class="button small-button" id="chat-clear">Clear chat</button></div>
     <div class="chat-messages" id="chat-messages">${renderChatMessages(chat.messages)}</div>
     <div class="chat-chips">${['Analyze current status & tips','Generate weekly driving & energy digest','Summarize overall history','Analyze latest drive','Charging & battery care tips','Explain recent vehicle alerts'].map(p=>`<button type="button" class="chat-chip" data-chat-prompt="${esc(p)}">${esc(p)}</button>`).join('')}</div>
     <form class="chat-form" id="chat-form"><textarea id="chat-input" rows="2" placeholder="Ask a question, e.g. How was efficiency and speed on my latest drive?"></textarea><button type="submit" class="button primary" id="chat-send">Send</button></form>
    </section>
    <div id="ai-summaries-slot" class="ai-summary-stack">${renderAiCard('state_summary','Current vehicle status & advice',ov.state_summary,q)}${renderAiCard('weekly_digest','Weekly Driving & Energy Digest',ov.weekly_digest,q)}${renderAiCard('history_summary','Vehicle history summary & advice',ov.history_summary,q)}${renderAiCard('charging_summary','Charging history & battery care',ov.charging_summary,q)}</div>
    <section class="panel ai-drives-panel"><div class="panel-head"><div><h2>Trip-by-trip summaries & advice</h2><p>Detailed summary and driving tips generated for every drive</p></div></div><div id="ai-drives-slot" class="ai-drives-list">${driveCards||'<p class="small muted">No trip analysis yet; generating shortly.</p>'}</div></section>
   </div>`;
   const box=$('#chat-messages');if(box)box.scrollTop=box.scrollHeight;
  }
  notify('');$('#refresh-status').textContent='Checked at '+when(new Date());
 }catch(e){if(epoch===state.epoch){notify(e.message,true);$('#refresh-status').textContent='Refresh failed';}}
 finally{if(epoch===state.epoch)$('#refresh-button').disabled=false;}
}
async function sendChat(text){
 const input=$('#chat-input'),btn=$('#chat-send'),box=$('#chat-messages');
 text=(text||'').trim();if(!text||!btn)return;
 btn.disabled=true;if(input)input.disabled=true;
 const emptyEl=box?.querySelector('.chat-empty');if(emptyEl)emptyEl.remove();
 if(box){box.insertAdjacentHTML('beforeend',`<div class="chat-msg is-user"><div class="chat-meta">Me · ${esc(when(new Date(),true))}</div><div class="chat-bubble">${aiText(text)}</div></div><div class="chat-msg is-ai is-typing"><div class="chat-meta">Tesla AI Assistant</div><div class="chat-bubble">Analyzing vehicle data…</div></div>`);box.scrollTop=box.scrollHeight;}
 try{
  const data=await fetchAi('/api/ai/chat',{method:'POST',body:JSON.stringify({car:state.car,message:text})});
  const typing=box?.querySelector('.is-typing');if(typing)typing.remove();
  if(data.quota_exceeded){
   if($('#ai-quota-slot'))$('#ai-quota-slot').innerHTML=quotaBanner(data.quota);
   if(box)box.insertAdjacentHTML('beforeend',`<div class="chat-msg is-ai"><div class="chat-meta">System notice</div><div class="chat-bubble">${quotaBanner(data.quota)}</div></div>`);
  }else if(data.reply){
   if(input)input.value='';
   if(box)box.insertAdjacentHTML('beforeend',`<div class="chat-msg is-ai"><div class="chat-meta">Tesla AI Assistant · ${esc(data.reply.time_bj||when(new Date(),true))}</div><div class="chat-bubble">${aiText(data.reply.content)}</div></div>`);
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
  const scope=ref.dataset.aiRefresh;ref.disabled=true;const prev=ref.textContent;ref.textContent='Generating…';
  try{
   const data=await fetchAi('/api/ai/insight',{method:'POST',body:JSON.stringify({car:state.car,scope,force:true})});
   if(data.quota_exceeded){
    toast(`${data.quota?.reason||'OpenRouter is temporarily unavailable'} · ${quotaMeta(data.quota)||'Please retry later'}`);
    const card=ref.closest('[data-ai-card]');
    if(card){const h=card.querySelector('.ai-body')||card.querySelector('.ai-quota-warn')||card.querySelector('.muted');if(h)h.outerHTML=quotaBanner(data.quota);}
   }else if(data.insight){
    const card=ref.closest('[data-ai-card]');
    const title=card?.querySelector('h2')?.textContent||'AI Insight';
    if(card)card.outerHTML=renderAiCard(scope,title,data.insight,data.quota,card.classList.contains('is-compact'));
   }
  }catch(err){toast(err.message);}
  finally{ref.disabled=false;ref.textContent=prev;}
  return;
 }
 if(e.target.closest('#ai-refresh-all')){
  const btn=e.target.closest('#ai-refresh-all');btn.disabled=true;btn.textContent='Refreshing…';
  try{
   const data=await fetchAi('/api/ai/insight',{method:'POST',body:JSON.stringify({car:state.car,scope:'all',force:true})});
   if(data.quota_exceeded)toast(`${data.quota?.reason||'OpenRouter is temporarily unavailable'} · ${quotaMeta(data.quota)||'Please retry later'}`);
   await loadAssistantView(state.epoch,true);
  }catch(err){toast(err.message);}
  finally{btn.disabled=false;btn.textContent='Refresh all';}
  return;
 }
 const chip=e.target.closest('button[data-chat-prompt]');
 if(chip){sendChat(chip.dataset.chatPrompt);return;}
 if(e.target.closest('button[data-model-demo]')){state.demoDoors=!state.demoDoors;if(state.view==='overview'&&state.summary)overview();return;}
 if(e.target.closest('button[data-model-labels]')){state.hide2dLabels=!state.hide2dLabels;const st=$('#model3-stage'),btn=e.target.closest('button[data-model-labels]');if(st)st.classList.toggle('hide-labels',state.hide2dLabels);if(btn){btn.classList.toggle('is-active',!state.hide2dLabels);btn.textContent=state.hide2dLabels?'Labels Off':'Labels On';}return;}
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
 if(e.target.closest('#replay-restart')){stopDriveReplay();updateReplayFrame(0);return;}
 const evBtn=e.target.closest('button[data-replay-idx]');
 if(evBtn){updateReplayFrame(Number(evBtn.dataset.replayIdx));return;}
 if(e.target.closest('#chat-clear')){
  try{await fetchAi('/api/ai/chat/clear',{method:'POST',body:JSON.stringify({car:state.car})});if($('#chat-messages'))$('#chat-messages').innerHTML=renderChatMessages([]);}catch(err){toast(err.message);}
  return;
 }
 const nameBar=e.target.closest('.drive-rename-bar');
 if(nameBar){
  const did=Number(nameBar.dataset.driveId);
  if(e.target.closest('#drive-name-save')){saveDriveName(did,'set',$('#drive-name-input')?.value||'');return;}
  if(e.target.closest('#drive-name-ai')){saveDriveName(did,'auto');return;}
  if(e.target.closest('#drive-name-clear')){saveDriveName(did,'set','');return;}
  const preset=e.target.closest('[data-drive-preset]');
  if(preset){const inp=$('#drive-name-input');if(inp)inp.value=preset.dataset.drivePreset;saveDriveName(did,'set',preset.dataset.drivePreset);return;}
 }
});
document.addEventListener('input',e=>{
 if(e.target.id==='replay-slider')updateReplayFrame(Number(e.target.value));
});
document.addEventListener('change',e=>{
 if(e.target.id==='replay-speed'){replayState.speed=Number(e.target.value)||2;if(replayState.playing){toggleDriveReplay();toggleDriveReplay();}}
});
document.addEventListener('submit',e=>{
 if(e.target.id==='chat-form'){e.preventDefault();sendChat($('#chat-input')?.value);}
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
   if(b){b.textContent='Fullscreen';updateFullscreenOverlay(b.dataset.mapFs);const en=routeMaps.get(b.dataset.mapFs);if(en)fitRouteMap(en);}
  });
 }
});

init();
