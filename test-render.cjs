// Rendering smoke test without a browser: exercise every view with live API data.
const fs=require('node:fs');
const vm=require('node:vm');
const fixture=JSON.parse(fs.readFileSync(0,'utf8'));
const english=process.argv.includes('--en');
const nodes=new Map();
function node(selector){if(!nodes.has(selector)){nodes.set(selector,{innerHTML:'',textContent:'',hidden:false,value:'30',disabled:false,open:false,addEventListener(){},classList:{toggle(){},remove(){}},querySelector(s){return node(selector+' '+s)},showModal(){this.open=true},close(){this.open=false}});}return nodes.get(selector);}
const document={querySelector:node,querySelectorAll(){return[]},addEventListener(){},visibilityState:'hidden',activeElement:null};
const context={document,window:{addEventListener(){}},location:{hash:''},Intl,URLSearchParams,Date,console,setTimeout(){},clearTimeout(){},setInterval(){},fetch:async()=>({ok:true,json:async()=>({authenticated:false})})};
vm.createContext(context);
vm.runInContext(fs.readFileSync(__dirname+(english?'/static/app.en.js':'/static/app.js'),'utf8'),context);
context.fixture=fixture;
context.english=english;
const result=vm.runInContext(`
state.cars=fixture.bootstrap.cars;state.labels=fixture.bootstrap.labels;state.car=state.cars[0].id;state.summary=fixture.summary;state.series=fixture.series;
const results=[];
overview();
if(!$('#view').innerHTML.includes(english?'Latest vehicle snapshot':'最近一次车辆快照') || $('#view').innerHTML.includes('NaN'))throw new Error('Overview rendering failed');
if($('#view').innerHTML.includes('/model3-black.jpg')||$('#view').innerHTML.includes('model3-loading')||$('#view').innerHTML.includes('车辆3D效果渲染中')||!$('#view').innerHTML.includes('model3-stage')||!$('#view').innerHTML.includes('is-2d')||!$('#view').innerHTML.includes('model2d-svg')||!$('#view').innerHTML.includes('2D · MODEL 3')||!$('#view').innerHTML.includes('data-model-labels')||!$('#view').innerHTML.includes('data-model-demo'))throw new Error('Vehicle 2D view stage or controls missing');
if(!$('#view').innerHTML.includes('status-chips')||!$('#view').innerHTML.includes('tpms-strip'))throw new Error('Detailed vehicle status beside 2D model missing');
if($('#view').innerHTML.includes('alerts-panel')||$('#view').innerHTML.includes('overview-ai')||$('#view').innerHTML.includes('ai-card')||$('#view').innerHTML.includes('record-composition'))throw new Error('Overview should not include alerts, AI summary, or DB table composition');
results.push('overview');
state.view='alerts';renderAlertsView();
if(!$('#view').innerHTML.includes('alerts-panel')||$('#view').innerHTML.includes('alerts-ai'))throw new Error('Dedicated alerts page rendering failed');
results.push('alerts');
for(const kind of Object.keys(fixture.records)){
 state.view=kind;state.records=fixture.records[kind];renderRecords();
 if(!$('#view').innerHTML.includes(sections[kind].name) || $('#view').innerHTML.includes('NaN') || $('#view').innerHTML.includes('page-ai') || $('#view').innerHTML.includes('charging-ai'))throw new Error('Record rendering failed: '+kind);
 if(['drives','positions','charging','charges','updates','states','geofences'].includes(kind)&&!$('#view').innerHTML.includes('subtabs'))throw new Error('Missing grouped subtabs for '+kind);
 results.push(kind);
}
if(!renderBatteryHealthPanel({points:[{date:'2026-11-19T00:00:00Z',brick_v_max:3.86,brick_v_min:3.856,brick_diff_mv:4.0},{date:'2026-11-19T00:10:00Z',brick_v_max:3.862,brick_v_min:3.857,brick_diff_mv:5.0}]},fixture.summary).includes('battery-health-panel'))throw new Error('Battery health panel failed');
if(!renderOtaSection({telemetry:{ota:{deployed_version:'2026.38.100',release_notes:[{title:'Test'}]}}}) .includes('ota-panel'))throw new Error('OTA panel failed');
if(!renderVehicleProfileCard(fixture.summary).includes('record-composition'))throw new Error('Profile and DB composition panel failed');
if(!renderHeatmapMilestones({milestones:{drives_count:3,total_km:20}}).includes('heatmap-milestones'))throw new Error('Heatmap milestones failed');
const sample=fixture.records.positions.rows[0];
if(!fields(sample).includes(english?'Sample time':'采样时间') || !fields(sample).includes(english?'tire pressure':'胎压'))throw new Error('Record detail fields missing');
const injection=fields({name:'<img src=x onerror=alert(1)>'});
if(injection.includes('<img'))throw new Error('Unsafe dynamic HTML');
if(!chart([], 'battery_level').includes(english?'No chart data':'尚无'))throw new Error('Empty chart handling');
if(english&&new URLSearchParams(query()).get('lang')!=='en')throw new Error('English export language missing');
if(!route(fixture.series.points).includes('uri.amap.com')||!route(fixture.series.points).includes('amap-box'))throw new Error('Route rendering failed');
const gcj=wgs84ToGcj02(31.2304,121.4737);if(Math.abs(gcj[0]-31.2304)<.0005||Math.abs(gcj[1]-121.4737)<.001)throw new Error('GCJ-02 conversion failed');
if(speedColor(0)===speedColor(120)||!speedColor(65).startsWith('rgb('))throw new Error('Speed color gradient failed');
if(!aiText('### 标题\\n- 第一项\\n\\n**加粗**').includes('<h4 class="md-h">')||!aiText('- item').includes('<ul class="md-list">'))throw new Error('Markdown parser failed');
const recHtml=aiText('> **核心结论**：正常\\n\\n### 分级建议\\n- **[优先处理]** 检查胎压\\n- **[优化建议]** 控制高速电耗\\n- **[养护建议]** 保持月度满充校准\\n- **[参考策略]** 留意系统更新');
if(!recHtml.includes('ai-rec rec-urgent')||!recHtml.includes('ai-rec rec-opt')||!recHtml.includes('ai-rec rec-care')||!recHtml.includes('ai-rec rec-info'))throw new Error('Color-coded recommendation rendering failed');
const tracks=splitTracks([{latitude:32.01,longitude:119.18,date:'2026-11-16T00:00:00Z',drive_id:1},{latitude:31.99,longitude:119.15,date:'2026-11-16T00:05:00Z',drive_id:1},{latitude:32.01,longitude:119.18,date:'2026-11-16T01:00:00Z',drive_id:2}]);
if(tracks.length!==2)throw new Error('Track splitting failed');
results.join(', ');
`,context);
console.log('PASS: frontend rendering with live records:',result);
console.log('PASS: complete detail labels, HTML escaping, empty chart and route rendering.');
