/* Calendar reports use the same local evidence as the history assistant. */
(() => {
  'use strict';
  const en = document.documentElement.lang === 'en';
  const t = (zh, english) => en ? english : zh;
  const n = (v,d=1) => v == null ? '—' : Number(v).toLocaleString(en ? 'en-GB' : 'zh-CN',{maximumFractionDigits:d});
  const periods = {day:t('日报','Day'),week:t('周报','Week'),month:t('月报','Month')};
  const units = {distance:'km',minutes:t('分钟','min'),charge_kwh:'kWh'};
  const metrics = {distance:t('里程','Distance'),minutes:t('驾驶时长','Driving time'),charge_kwh:t('充电','Charging')};
  const week = en ? ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'] : ['一','二','三','四','五','六','日'];
  const delta = (value,prev,unit,d=1) => {
    if (value == null || prev == null) return t('上期暂无可比数据','No comparable prior data');
    const change = Number((value - prev).toFixed(d));
    if (!change) return t('与上期持平','Unchanged');
    return t('较上期 ','Change ') + (change > 0 ? '+' : '−') + n(Math.abs(change),d) + unit;
  };
  const stat = (name,value,unit,detail) =>
    `<div class="j-stat"><span>${esc(name)}</span><strong>${esc(value)} <small>${esc(value === '—' ? '' : unit)}</small></strong><p>${esc(detail)}</p></div>`;
  function selectGroup(key,values,current) {
    return `<div class="ji-switch">${Object.entries(values).map(([v,label]) =>
      `<button type="button" class="j-btn${current === v ? ' active' : ''}" data-ji-${key}="${v}" aria-pressed="${current === v}">${label}</button>`).join('')}</div>`;
  }

  function controls(data) {
    return `<div class="ji-controls">
      ${selectGroup('period',periods,data.period)}
      <div class="ji-date">
        <button type="button" class="j-btn" data-ji-date="${esc(data.before || '')}" aria-label="${t('上一期','Previous period')}" ${data.before ? '' : 'disabled'}>‹</button>
        <input type="date" min="2000-01-01" max="${esc(data.today)}" value="${esc(data.date)}" aria-label="${t('报告日期','Report date')}">
        <button type="button" class="j-btn" data-ji-date="${esc(data.after || '')}" aria-label="${t('下一期','Next period')}" ${data.after ? '' : 'disabled'}>›</button>
        <button type="button" class="j-btn" data-ji-date="${esc(data.today)}" ${data.date === data.today ? 'disabled' : ''}>${t('本期','Current')}</button>
      </div>
    </div>`;
  }

  function summary(data) {
    const a = data.current, b = data.previous;
    const scale = a.minutes >= 120 ? 60 : 1;
    const timeUnit = scale === 60 ? t('小时','h') : units.minutes;
    const activeDays = new Set(data.entries.filter(e => e.kind === 'drives').map(e => e.at.slice(0,10))).size;
    const headline = !a.drive_count && !a.charge_count
      ? t('本期暂无已结束的行程和充电记录','No completed trips or charges in this period')
      : t(`${activeDays} 天出行 · ${a.drive_count} 段行程 · ${a.charge_count} 次充电`,`${activeDays} driving days · ${a.drive_count} trips · ${a.charge_count} charges`);
    return `<section class="j-panel ji-summary">
      <div class="j-head"><div><h2>${esc(data.label)}</h2><p>${t('对比','Compared with')} ${esc(data.prior_label)}</p></div>
        <span class="j-pill">${data.partial_period ? t('统计至当前时间','In progress') : t('已结束','Completed')}</span>
      </div>
      <div class="ji-total"><strong>${n(a.distance_km,2)} <small>km</small></strong>
        <div><b>${esc(headline)}</b><p>${b.drive_count ? esc(delta(a.distance_km,b.distance_km,' km',2)) : t('上期没有行程记录','No prior trips recorded')}</p></div>
      </div>
      <div class="j-metrics">
        ${stat(metrics.minutes,n(a.minutes/scale),timeUnit,delta(a.minutes/scale,b.drive_count ? b.minutes/scale : null,' ' + timeUnit))}
        ${stat(t('综合表显达成率','Range achieved'),n(a.rated_pct),'%',t(`${a.rated_count} 段有效`,`${a.rated_count} valid trips`) + ' · ' + delta(a.rated_pct,b.rated_pct,t(' 个百分点',' pp')))}
        ${stat(t('平均驾驶评分','Mean score'),n(a.mean_score),'/ 100',t(`${a.score_count} 段已评`,`${a.score_count} scored`) + ' · ' + delta(a.mean_score,b.mean_score,t(' 分',' pts')))}
        ${stat(t('已记录充入','Energy added'),n(a.charge_kwh,2),'kWh',t(`${a.charge_known}/${a.charge_count} 次有读数`,`${a.charge_known}/${a.charge_count} measured`) + ' · ' + delta(a.charge_kwh,b.charge_kwh,' kWh',2))}
      </div>
    </section>`;
  }

  function energy(data) {
    const current = data.current, a = current.power || {}, p = current.parking || {};
    const item = (name,value,unit) =>
      `<div><dt>${esc(name)}</dt><dd>${n(value,2)} ${value != null ? esc(unit) : ''}</dd></div>`;
    return `<section class="j-panel ji-energy">
      <div class="j-head"><div><h2>${t('本期能源','Energy')}</h2><p>${t('行驶电量为功率覆盖时段的估算值。','Driving energy is estimated over sampled intervals only.')}</p></div><a class="j-btn" href="#energy">${t('能量账单','Energy ledger')} ↗</a></div>
      <div class="ji-meter"><div style="width:${Math.max(0,Math.min(100,Number(a.coverage_pct) || 0))}%"></div></div>
      <p class="j-muted">${t('功率采样覆盖','Power coverage')} ${n(a.coverage_pct)}${a.coverage_pct == null ? '' : '%'}</p>
      <dl class="ji-lines">
        ${item(t('电池放电','Discharged'),a.discharge_kwh,'kWh')}
        ${item(t('动能回收','Regenerated'),a.regen_kwh,'kWh')}
        ${item(t('行驶净耗电','Net driving energy'),a.net_kwh,'kWh')}
        ${item(t('百公里净电耗','Net consumption'),a.kwh_per_100km,'kWh/100 km')}
        ${item(t('驻车表显净减少','Parked range loss'),p.total_loss_km,'km')}
        ${item(t('已记录充电费','Recorded charge cost'),current.cost,t('元','CNY'))}
      </dl>
      <p class="j-muted">${esc(t(`驻车表显按停车开始时间归属，${p.measured_count || 0}/${p.count || 0} 段有读数。${current.cost_known}/${current.charge_count} 次充电有费用。`,`Parking is grouped by start time. ${p.measured_count || 0}/${p.count || 0} stops have readings. ${current.cost_known}/${current.charge_count} charges include costs.`))}</p>
    </section>`;
  }

  function observations(data) {
    const a = data.current;
    const notes = data.findings.map(note => {
      const direction = note.delta > 0 ? t('上升','rose by') : t('下降','fell by');
      const amount = n(Math.abs(note.delta),2);
      if (note.kind === 'rated') return t(`综合表显达成率较上期${direction} ${amount} 个百分点。`,`Range achievement ${direction} ${amount} percentage points.`);
      if (note.kind === 'score') return t(`平均驾驶评分较上期${direction} ${amount} 分。`,`Mean driving score ${direction} ${amount} points.`);
      if (note.kind === 'park') return t(`有可比记录的停车期间，表显平均每小时多减少 ${amount} km。`,`Measured parked range loss increased by ${amount} km/h.`);
      if (note.kind === 'unscored') return t(`有 ${note.count} 段行程达到 5 km，评分数据暂不完整。`,`${note.count} trips of 5 km or more have no confirmed score.`);
      if (note.kind === 'partial') return t('功率覆盖低于 80%，净耗电不能代表全程。','Power coverage is below 80%. Net energy does not cover whole trips.');
      return '';
    }).filter(Boolean);
    if (!notes.length) {
      const distance = a.drive_count ? n(a.distance_km/a.drive_count,2) : null;
      notes.push(distance
        ? t(`平均每段行驶 ${distance} km。点击下方时段可核对对应的行程与充电记录。`,`Average trip length was ${distance} km. Select a time slot to inspect its records.`)
        : t('本期没有行程可供驾驶分析。可切换到其他日期。','No completed trips for driving analysis. Choose a different date.'));
    }
    const hasData = a.drive_count || a.charge_count || a.parking?.measured_count;
    return `<section class="j-panel ji-notes">
      <div class="j-head"><div><h2>${t('本期观察','Highlights')}</h2><p>${t('根据两期已记录的数据自动整理','Computed locally from both periods')}</p></div></div>
      <ul>${notes.map(note => `<li>${esc(note)}</li>`).join('')}</ul>
      ${hasData ? `<div class="ji-ai"><button type="button" class="j-btn" data-ji-ai>${t('生成 AI 解读','Generate AI insight')}</button>
        <span class="j-muted">${t('按需使用免费模型，同一份报告复用解读','Free model on request. Unchanged reports reuse their insight.')}</span>
        <p data-ji-answer role="status"></p></div>` : ''}
    </section>`;
  }

  function bucket(data,entry) {
    if (data.period === 'day') return Number(entry.at.slice(11,13));
    return Math.round((Date.parse(entry.at.slice(0,10)) - Date.parse(data.first_date))/86400000);
  }

  function slotLabel(data,index,short) {
    if (data.period === 'day') return String(index).padStart(2,'0') + (short ? '' : ':00');
    const date = new Date(Date.parse(data.first_date) + index * 86400000);
    if (!short) return date.toISOString().slice(0,10);
    if (data.period === 'week') return week[index];
    return String(date.getUTCDate());
  }

  function buckets(data,metric) {
    const size = data.period === 'day' ? 24 : data.days;
    const totals = Array(size).fill(null);
    data.entries.forEach(entry => {
      if (entry[metric] == null || (metric === 'charge_kwh') !== (entry.kind === 'charging')) return;
      const i = bucket(data,entry);
      if (i >= 0 && i < size) totals[i] = (totals[i] || 0) + entry[metric];
    });
    return totals;
  }

  function chart(data,metric,selected) {
    const totals=buckets(data,metric), size=totals.length;
    const peak = Math.max(...totals,0);
    const peakIndex = totals.indexOf(peak);
    const label = peakIndex >= 0 && peak > 0
      ? t('最高','Peak') + ' · ' + slotLabel(data,peakIndex) + ' · ' + n(peak,2) + ' ' + units[metric]
      : t('本期无对应读数','No readings in this period');
    const bars = totals.map((value,index) => {
      const shortLabel = slotLabel(data,index,true);
      const show = data.period === 'week' || index === 0 || index === size-1 || (index % 5 === 0 && index < size-2);
      const title = slotLabel(data,index) + ' · ' + (value == null ? t('没有读数','No reading') : n(value,2) + ' ' + units[metric]);
      const height = value && peak > 0 ? Math.max(2,value/peak*100) : 0;
      return `<button type="button" data-ji-bucket="${index}" title="${esc(title)}" aria-label="${esc(title)}" aria-pressed="${selected === index}">
        <span><i style="height:${height}%"></i></span><small>${show ? esc(shortLabel) : ''}</small>
      </button>`;
    }).join('');
    const choices = totals.map((value,i) =>
      `<option value="${i}" ${selected === i ? 'selected' : ''}>${esc(slotLabel(data,i))} · ${n(value,2)} ${value == null ? '' : units[metric]}</option>`).join('');
    return `<div class="j-head"><div><h2>${t('出行分布','Activity distribution')}</h2><p>${esc(label)}</p></div>${selectGroup('metric',metrics,metric)}</div>
      <div class="ji-bars" data-metric="${metric}">${bars}</div>
      <select class="ji-slots" aria-label="${t('选择时段','Select interval')}"><option value="">${t('查看全期','Full period')}</option>${choices}</select>
      <small class="j-muted">${t('按开始时间统计，点选柱形查看该时段的全部记录。','Grouped by start time. Select a bar to see all its records.')}</small>`;
  }

  function records(data,selected,limit) {
    const rows = selected == null ? data.entries : data.entries.filter(e => bucket(data,e) === selected);
    const title = selected == null ? t('本期明细','Period details') : slotLabel(data,selected);
    const list = rows.slice(0,limit).map(e => {
      const drive = e.kind === 'drives';
      const name = drive ? t('行程','Trip') : t('充电','Charge');
      const value = drive ? e.distance : e.charge_kwh;
      const measure = value == null ? '—' : n(value,2) + (drive ? ' km' : ' kWh');
      const detail = e.minutes == null ? '' : n(e.minutes) + ' ' + units.minutes;
      const extra = drive && e.score != null ? ' · ' + e.score + t(' 分',' pts') : '';
      return `<button type="button" data-open="${drive ? 'drives':'charging'}" data-id="${Number(e.id)}">
        <span><strong>${name} #${Number(e.id)}</strong><span class="j-muted">${esc(e.at.slice(5))}</span></span>
        <span><strong>${esc(measure)}</strong><span class="j-muted">${esc(detail + extra)}</span></span><i aria-hidden="true">›</i>
      </button>`;
    }).join('');
    return `<div class="j-head"><h2>${esc(title)} · ${rows.length}</h2>${selected != null ? `<button type="button" class="j-btn" data-ji-clear>${t('查看全期','Full period')}</button>` : ''}</div>
      <div class="ji-rows">${list || `<p class="j-empty">${t('这个时段没有已结束的记录。','No completed records for this interval.')}</p>`}</div>
      ${limit < rows.length ? `<button type="button" class="j-btn ji-more" data-ji-more>${t('更多记录','More records')}</button>` : ''}`;
  }

  const pending = new Map();
  async function insight(panel,data,request) {
    const button = panel.querySelector('[data-ji-ai]');
    if (!button) return;
    const result = panel.querySelector('[data-ji-answer]');
    const key = data.signature;
    if (request || pending.has(key)) {
      button.disabled = true;
      result.textContent = t('正在解读…','Analysing…');
    }
    try {
      const car = state.car;
      if (request && !pending.has(key)) {
        const op = fetchAi('/api/ai/insight',{
          method:'POST',body:JSON.stringify({car,scope:data.scope,force:false})
        }).finally(() => pending.delete(key));
        pending.set(key,op);
      }
      const existing = pending.get(key);
      const response = await (existing || fetchAi('/api/ai/insight?' + new URLSearchParams({car,scope:data.scope,cached_only:1})));
      if (!panel.isConnected || (!existing && pending.has(key))) return;
      if (response.insight?.data_signature === key) {
        const note = response.insight;
        button.hidden = true;
        panel.querySelector('.ji-ai .j-muted').textContent = 'AI · ' + note.model + ' · ' + (note.updated_bj || '');
        result.textContent = note.content;
      } else if (existing) {
        result.textContent = response.quota_exceeded
          ? t('免费模型暂不可用，本地统计仍可查看。','Free models are unavailable. Local statistics are still available.')
          : t('统计已更新，请刷新报告。','Statistics changed. Refresh the report.');
      }
    } catch {
      if (panel.isConnected && request) result.textContent = t('解读暂不可用，已保留本地统计。','Insight unavailable. Local statistics were kept.');
    } finally {
      if (!pending.has(key)) button.disabled = false;
    }
  }

  let selection = {};
  async function saveReport(data) {
    // Render only aggregate numbers. No screenshots or free-text fields.
    const canvas = document.createElement('canvas');
    canvas.width=1080; canvas.height=1440;
    const c=canvas.getContext('2d'), ink='#f9fafb', muted='#aab6c5', green='#72e4be', blue='#9ac3ff';
    const color=c.createLinearGradient(0,0,380,1440);
    color.addColorStop(0,'#202d43'); color.addColorStop(.43,'#161d28'); color.addColorStop(1,'#10151b');
    c.fillStyle=color; c.fillRect(0,0,1080,1440);
    function write(value,x,y,size,fill=ink,weight=500,max=930){
      c.fillStyle=fill;
      c.font=`${weight} ${size}px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      c.fillText(String(value),x,y,max);
    }
    const s=data.current, p=s.power||{};
    const first=data.first_date, name={day:t('用车日报','DAILY'),week:t('用车周报','WEEKLY'),month:t('用车月报','MONTHLY')}[data.period];
    const stamp=data.period==='month'?first.slice(0,7):data.period==='day'?first:first+' – '+slotLabel(data,6,false);
    write('TESLA JOURNAL',72,94,30,ink,700);
    write(name,810,94,30,blue,600,192);
    write(stamp+(data.partial_period?t('    ·    本期进行中','    ·    In progress'):''),72,174,33,muted);
    write(n(s.distance_km,2)+' km',66,319,128,ink,650);
    write(t('行驶里程','Distance')+'    /    '+s.drive_count+t(' 段行程',' trips')+'    /    '+n(s.minutes/60,2)+' h',74,387,34,blue);
    const cells=[
      [t('综合表显达成率','Range achievement'),s.rated_pct,'%',green],
      [t('平均驾驶评分','Mean score'),s.mean_score,' / 100',ink],
      [t('行驶净耗电估算','Net driving energy'),p.net_kwh,' kWh',ink],
      [t('回收电量估算','Regenerated'),p.regen_kwh,' kWh',green],
      [t('已记录充入','Charge added'),s.charge_kwh,' kWh',ink],
      [t('已录入费用','Recorded cost'),s.cost,' CNY',ink]
    ];
    cells.forEach(([label,v,u,col],i)=>{
      const x=72+482*(i%2), y=462+160*Math.floor(i/2);
      c.fillStyle='#ffffff0a'; c.beginPath(); c.roundRect(x,y,452,141,20); c.fill();
      write(label,x+28,y+47,29,muted,400,398);
      write(v==null?'—':n(v,2)+u,x+28,y+108,47,col,650,398);
    });
    write(t('分时里程','Distance')+'   /   km',72,1013,31);
    const total=buckets(data,'distance'), peak=Math.max(1,...total);
    const step=934/total.length;
    total.forEach((v,i)=>{
      const x=72+i*step, h=v?Math.max(4,175*v/peak):2;
      c.fillStyle=!v?'#3c4654':v===peak?green:'#82a7da';
      c.fillRect(x+step*.1,1230-h,step*.8,h);
      if(data.period==='week'||i===0||i===total.length-1||i%5===0&&i<total.length-2){
        c.textAlign='center';
        write(slotLabel(data,i,true),x+step*.5,1274,23,muted,400,80);
        c.textAlign='start';
      }
    });
    const coverage=p.coverage_pct==null?'—':n(p.coverage_pct)+'%';
    write(t('功率采样覆盖 ','Power coverage ')+coverage+'    ·    '+t('已评分 ','Scored ')+s.score_count+'/'+s.drive_count+
          '    ·    '+t('充电费用已录入 ','Priced charges ')+s.cost_known+'/'+s.charge_count,72,1364,25,muted);
    write(t('行驶电量仅按有采样的时段估算。','Energy estimates cover sampled intervals only.'),72,1407,24,muted);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob)throw new Error('PNG unavailable');
    const link=document.createElement('a');
    link.download=`Tesla-Journal-${data.period}-${first}.png`;
    link.href=URL.createObjectURL(blob);
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }

  function render(view,data,root,reload) {
    if (selection.key !== data.scope) selection = {key:data.scope,metric:'distance',bucket:null,limit:6};
    const panel = document.createElement('div');
    panel.className = 'j-stack ji-report';
    panel.innerHTML = controls(data) + summary(data)
      + `<div class="j-grid">${energy(data)}${observations(data)}</div>
         <section class="j-panel" data-ji-chart></section><section class="j-panel" data-ji-records></section>
         ${data.entries.length?`<section class="j-panel"><div class="j-head"><div><h2>${t('用车分享图','Report poster')}</h2>
         <p>${t('在本机生成 PNG，仅含周期与汇总数据。已隐藏车辆身份、地点、行程名称和 AI 对话。','Generated on this device. Contains the period and totals only, without vehicle identity, locations, trip names or chat.')}</p></div>
         <button type="button" data-ji-poster class="j-btn">${t('下载分享图','Save PNG')} ↓</button></div></section>`:''}
         <details class="j-panel ji-method"><summary>${t('统计与评分说明','About the statistics and scores')}</summary>
         <p>${t('使用北京时间，周一开始。按开始时间归属，纳入已结束且至少 1 km 的行程及已结束的充电。未结束的周期与上期相同进度比较，最晚截至上期末。','Beijing time. Weeks start Monday. Completed trips of 1 km or more and completed charges are grouped by start time. Ongoing periods use the same elapsed time in the prior period, up to its end.')}</p>
         <p>${t('综合达成率为有效行驶总里程除以对应表显消耗总里程，排除表显未下降和与充电重叠的行程。仅在功率覆盖至少 90% 时折算百公里电耗。','Range achievement divides total valid distance by total indicated range used. Non-decreasing range and trips overlapping charging are excluded. Consumption per 100 km requires at least 90% power coverage.')}</p>
         <p>${t('评分只使用平顺度 60 分和表显达成率 40 分。至少 5 km、有效车速间隔覆盖至少 40%、有 5 组移动区间并且表显有效才可评分。超过 20 km 后按每 20 km 的事件密度折算。','Scores use smoothness (60 points) and range achievement (40). Trips need 5 km, valid range, 40% speed coverage and 5 moving intervals. Over 20 km, event penalties are scaled per 20 km.')}</p></details>`;
    const chartPanel = panel.querySelector('[data-ji-chart]');
    const listPanel = panel.querySelector('[data-ji-records]');
    function draw() {
      chartPanel.innerHTML = chart(data,selection.metric,selection.bucket);
      listPanel.innerHTML = records(data,selection.bucket,selection.limit);
    }
    draw();
    root.replaceChildren(panel);
    const change = (period,date) => reload({period,date});
    panel.querySelector('input[type=date]').addEventListener('change',e => {
      if (e.target.value && e.target.validity.valid) change(data.period,e.target.value);
    });
    chartPanel.addEventListener('change',e => {
      if (!e.target.matches('.ji-slots')) return;
      selection.bucket = e.target.value === '' ? null : Number(e.target.value);
      selection.limit = 6;
      draw();
      chartPanel.querySelector('.ji-slots').focus({preventScroll:true});
    });
    panel.addEventListener('click',e => {
      const target = e.target.closest('button');
      if (!target || target.disabled) return;
      const d = target.dataset;
      if (d.jiPeriod) return change(d.jiPeriod,data.date);
      if (d.jiDate) return change(data.period,d.jiDate);
      if ('jiAi' in d) return insight(panel,data,true);
      if ('jiPoster' in d) {
        target.disabled=true;
        return saveReport(data).catch(()=>toast(t('下载失败，请重试。','Export failed. Please retry.')))
          .finally(()=>{ target.disabled=false; });
      }
      if (d.jiMetric) selection.metric = d.jiMetric;
      else if ('jiBucket' in d) selection.bucket = selection.bucket === Number(d.jiBucket) ? null : Number(d.jiBucket);
      else if ('jiClear' in d) selection.bucket = null;
      else if ('jiMore' in d) {
        selection.limit += 12;
        listPanel.innerHTML = records(data,selection.bucket,selection.limit);
        return;
      } else return;
      selection.limit = 6;
      const slot = d.jiBucket, metric = d.jiMetric;
      draw();
      if (slot != null || metric) {
        const query = metric ? `[data-ji-metric="${metric}"]` : `[data-ji-bucket="${slot}"]`;
        chartPanel.querySelector(query)?.focus({preventScroll:true});
      }
    });
    insight(panel,data,false);
  }

  window.JournalInsights = {render};
})();
