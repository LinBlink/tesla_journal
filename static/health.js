/* Longitudinal diagnostics. This module only reads the journal and local AI status. */
(() => {
  'use strict';

  const english = document.documentElement.lang === 'en';
  const t = (zh, en) => english ? en : zh;
  const safe = value => String(value ?? '').replace(/[&<>"']/g,
    c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const display = (value, digits = 1) => value == null || !Number.isFinite(Number(value))
    ? '—' : Number(value).toLocaleString(english ? 'en-GB' : 'zh-CN', {
        minimumFractionDigits: digits, maximumFractionDigits: digits
      });
  const signed = (v, digits = 1) => (v > 0 ? '+' : '') + display(v, digits);
  const dateFormat = new Intl.DateTimeFormat(english ? 'en-GB' : 'zh-CN', {
    timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'
  });
  const timeFormat = new Intl.DateTimeFormat(english ? 'en-GB' : 'zh-CN', {
    timeZone:'Asia/Shanghai', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false
  });
  function stamp(at, dateOnly = false) {
    return at != null && Number.isFinite(new Date(at).getTime())
      ? (dateOnly ? dateFormat : timeFormat).format(new Date(at)) : '—';
  }
  function period(first, last) {
    if (!first || !last) return '—';
    const a = stamp(first, true), b = stamp(last, true);
    return a === b ? a : a + ' – ' + b;
  }
  function elapsed(seconds) {
    if (seconds == null) return '—';
    if (seconds < 60) return display(seconds, 0) + t(' 秒',' s');
    if (seconds < 3600) return display(seconds / 60) + t(' 分钟',' min');
    return display(seconds / 3600) + t(' 小时',' h');
  }
  const dayCount = count => display(count, 0) + t(' 天', ' days');
  const observations = n => display(n, 0) + t(' 帧', ' frames');
  const wheels = {fl:t('左前轮','Front left'), fr:t('右前轮','Front right'),
    rl:t('左后轮','Rear left'), rr:t('右后轮','Rear right')};
  const palette = ['#81b7fc', '#57d5a2', '#f6b868', '#c6a1fa'];
  const none = message => `<div class="j-empty">${safe(message)}</div>`;
  const head = (title, subtitle = '', actions = '') => `<header class="j-head">
    <div><h2>${safe(title)}</h2>${subtitle ? `<p>${safe(subtitle)}</p>` : ''}</div>${actions}</header>`;
  const stat = (name, value, unit, caption) => `<div class="j-stat">
    <span>${safe(name)}</span><strong>${safe(value)} <small>${safe(unit)}</small></strong>
    <p>${safe(caption)}</p></div>`;
  const label = (text, kind = '') => `<span class="j-pill ${kind}">${safe(text)}</span>`;
  const detail = (summary, content) => `<details class="jh-detail"><summary>${safe(summary)}</summary>${content}</details>`;
  const note = text => `<p class="j-muted jh-note">${safe(text)}</p>`;
  const link = (view, text) => `<a class="j-btn" href="#${view}">${safe(text)} ↗</a>`;
  const driveLink = id => `<button type="button" class="j-btn" data-open="drives" data-id="${Number(id)}">#${Number(id)} ↗</button>`;
  function table(headers, rows, cards = true) {
    return `<div class="j-scroll"><table class="j-table ${cards ? 'jh-cards' : 'jh-days'}"><thead><tr>
      ${headers.map(h => `<th scope="col">${safe(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(row => `<tr>${row.map((cell,i) =>
        `<td data-label="${safe(headers[i])}">${cell}</td>`).join('')}</tr>`).join('')}</tbody>
      </table></div>`;
  }
  function band(parts) {
    const total = parts.reduce((n, part) => n + part.value, 0);
    if (!total) return none(t('此时段没有可用的连续记录。','No qualifying readings for this period.'));
    return `<div class="jh-band" aria-hidden="true">${parts.map(p =>
      `<span style="width:${p.value / total * 100}%;background:${p.color}"></span>`).join('')}</div>
      <div class="jh-band-list">${parts.map(p => `<div><span><i style="background:${p.color}"></i>
      ${safe(p.name)}</span><b>${safe(p.text)}</b><span>${display(p.value / total * 100, 0)}%</span></div>`).join('')}</div>`;
  }
  function median(values) {
    const n = values.length, a = [...values].sort((x,y) => x - y);
    return n ? (a[Math.floor((n - 1) / 2)] + a[Math.floor(n / 2)]) / 2 : null;
  }

  function niceStepAxis(minVal, maxVal, {steps = [0.1], minFloor = 0, minIntervals = 3, maxIntervals = 6, decimals = 1} = {}) {
    let step = steps[0];
    for (const candidate of steps) {
      step = candidate;
      const loTest = Math.max(minFloor, Math.floor(minVal / step + 1e-9) * step);
      const hiTest = Math.ceil(maxVal / step - 1e-9) * step;
      if (Math.round((hiTest - loTest) / step) <= maxIntervals) break;
    }
    let lo = Math.max(minFloor, Math.floor(minVal / step + 1e-9) * step);
    let hi = Math.ceil(maxVal / step - 1e-9) * step;
    if (hi <= lo) hi = lo + step;
    while (Math.round((hi - lo) / step) < minIntervals) {
      if (lo - step >= minFloor - 1e-9) lo = Math.max(minFloor, lo - step);
      else hi += step;
    }
    const count = Math.round((hi - lo) / step), scale = 10 ** Math.max(decimals, 2);
    lo = Math.round(lo * scale) / scale;
    hi = Math.round((lo + count * step) * scale) / scale;
    const ticks = [];
    for (let i = count; i >= 0; i--) ticks.push(Math.round((lo + i * step) * scale) / scale);
    return {lo, hi, ticks, decimals};
  }

  // The x axis uses actual calendar gaps. Keep missing days blank and place
  // labels outside the viewBox so the font stays legible at phone widths.
  function drawChart(slot, title, points, series, unit, digits) {
    const data = points.filter(d => series.some(s => Number.isFinite(d[s.key])));
    if (!data.length) {
      slot.innerHTML = none(t('此时段未采集到可用数据。','No matching readings for this period.'));
      return;
    }
    const all = data.flatMap(d => series.map(s => d[s.key]).filter(Number.isFinite));
    const dates = data.map(d => Date.parse(d.day + 'T00:00:00Z'));
    const min = Math.min(...all), max = Math.max(...all);
    let lo, hi, guides;
    if (unit === 'bar') {
      const axis = niceStepAxis(min, max, {steps: [0.1, 0.2, 0.5, 1], minFloor: 0, minIntervals: 3, maxIntervals: 6, decimals: 1});
      lo = axis.lo; hi = axis.hi;
      guides = axis.ticks.map(v => ({pos: (hi - v) * 100 / (hi - lo), label: display(v, axis.decimals)}));
    } else {
      const pad = Math.max((max - min) * .12, 2 * 10 ** -digits);
      lo = Math.max(0, min - pad); hi = max + pad;
      guides = [0, 50, 100].map(pos => ({pos, label: display(hi - (hi - lo) * pos / 100, digits)}));
    }
    const x = i => dates.length < 2 ? 50 : 100 * (dates[i]-dates[0]) / (dates.at(-1)-dates[0]);
    const y = value => (hi - value) * 100 / (hi - lo);
    const line = (s, j) => {
      let path = '', marks = '';
      data.forEach((d, i) => {
        if (!Number.isFinite(d[s.key])) return;
        const connect = i > 0 && Number.isFinite(data[i-1][s.key]) && dates[i] - dates[i-1] <= 86400000;
        const left = x(i), top = y(d[s.key]);
        path += `${connect?'L':'M'}${left.toFixed(3)} ${top.toFixed(3)} `;
        if (data.length <= 120 || !connect || i === data.length - 1) {
          marks += `<i class="jh-mark" style="left:${left}%;top:${top}%;background:${palette[j]}"></i>`;
        }
      });
      return `<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d="${path}" fill="none" stroke="${palette[j]}" stroke-width="2" stroke-linejoin="round"
          vector-effect="non-scaling-stroke"/></svg>${marks}`;
    };
    slot.innerHTML = `<div class="jh-readout"></div>
      <div class="jh-chart" role="slider" tabindex="0" aria-label="${safe(title)}" aria-valuemin="1"
           aria-valuemax="${data.length}" aria-valuenow="${data.length}">
        ${guides.map(g => `<div class="jh-guide" style="top:${g.pos}%"><span>
          ${g.label}</span></div>`).join('')}
        ${series.map(line).join('')}<div class="jh-cursor"></div>
      </div><div class="jh-axis"><span>${safe(stamp(data[0].day, true))}</span>
        ${data.length > 1 ? `<span>${safe(stamp(data.at(-1).day, true))}</span>` : ''}</div>`;
    const chart = slot.querySelector('.jh-chart');
    const cursor = slot.querySelector('.jh-cursor');
    const readout = slot.querySelector('.jh-readout');
    let index = -1;
    function show(next) {
      if (index === next) return;
      index = next;
      const d = data[index];
      readout.innerHTML = `<b>${safe(stamp(d.day, true))}</b>` + series.map((s, j) =>
        `<span><i style="background:${palette[j]}"></i>${safe(s.name)}
          <strong>${display(d[s.key],digits)} ${safe(unit)}</strong></span>`).join('')
        + (d.temp != null ? `<span>${t('车外','Outside')} ${display(d.temp)} °C</span>` : '')
        + (d[series[0].key + '_n'] ? `<span>${observations(d[series[0].key + '_n'])}</span>` : '');
      cursor.style.left = x(index) + '%';
      chart.setAttribute('aria-valuenow', String(index + 1));
      chart.setAttribute('aria-valuetext', readout.textContent);
    }
    function nearest(event) {
      const rect = chart.getBoundingClientRect();
      const percent = (event.clientX - rect.left) * 100 / rect.width;
      let i = 0;
      while (i + 1 < dates.length && percent > (x(i) + x(i + 1)) / 2) ++i;
      show(i);
    }
    chart.addEventListener('pointerdown', nearest);
    chart.addEventListener('pointermove', nearest);
    chart.addEventListener('keydown', e => {
      const next = {ArrowLeft:index-1, ArrowDown:index-1, ArrowRight:index+1, ArrowUp:index+1,
                    Home:0, End:data.length-1}[e.key];
      if (typeof next !== 'number') return;
      e.preventDefault();
      show(Math.max(0, Math.min(data.length - 1, next)));
    });
    show(data.length - 1);
  }

  function battery(data, root) {
    const {days, match, charging, observed_s:seconds} = data;
    const values = key => days.map(d => d[key]).filter(Number.isFinite);
    const capacity = values('capacity'), fullRange = values('range');
    const {ac,dc,unknown} = charging.types;
    const total = seconds.low + seconds.mid + seconds.high;
    const charts = [
      {key:'capacity', title:t('估算满电容量','Estimated full capacity'), unit:'kWh', digits:1},
      {key:'range', title:t('折算满电表显','Full rated range'), unit:'km', digits:0},
      {key:'voltage', title:t('电芯压差','Cell spread'), unit:'mV', digits:1, high:true},
      {key:'temperature', title:t('模组温差','Module spread'), unit:'°C', digits:1, high:true}
    ];
    const controls = `<div class="jh-switch">${charts.map((ch, i) =>
      `<button type="button" class="j-btn" data-jh-chart="${i}">${ch.title}</button>`).join('')}</div>`;
    const sampleNames = [t('直流快充','DC charging'), t('交流充电','AC charging'), t('未确认类型','Unclassified')];
    const bands = [t('低于 20%','Below 20%'), t('20% 至不足 90%','20% to under 90%'), t('90% 及以上','90% or above')];
    const columns = [t('日期','Date'), t('估算容量 / kWh','Capacity / kWh'), t('满电表显 / km','Range / km'),
      t('压差中位 / 峰值 mV','Cell median / peak mV'),t('温差中位 / 峰值 °C','Module median / peak °C')];
    const summary = days.length ? detail(t('展开每日统计','Daily figures'), table(columns, [...days].reverse().map(d =>
      [stamp(d.day,true),display(d.capacity,2),display(d.range,1),
        display(d.voltage) + ' / ' + display(d.voltage_max),
        display(d.temperature) + ' / ' + display(d.temperature_max)]),false)) : '';
    const matched = match ? `<div class="jh-match">
      <div><span class="j-muted">${t('匹配条件','Matched conditions')}</span>
        <b>SOC ${display(match.soc,0)}–&lt;${display(match.soc+10,0)}%</b>
        <b>${t('模组最高温','Max module temp.')} ${display(match.temperature,0)}–&lt;${display(match.temperature+10,0)} °C</b>
        ${note(dayCount(match.days.length) + ' · ' + period(match.days[0].day,match.days.at(-1).day))}</div>
      ${match.change_pct == null ? note(t('对比需要至少 6 个采样日，首尾间隔至少 14 天。',
           'Comparison needs six sample days spanning at least two weeks.')) :
        `<div><span class="j-muted">${t('最早 3 天 → 最近 3 天','First 3 days → Last 3 days')}</span>
           <b>${display(match.early,2)} → ${display(match.late,2)} kWh</b>
           <strong>${signed(match.change_pct,2)}%</strong></div>`}
      </div><div data-jh-match></div>` : none(t('等待电量、剩余储能和模组温度同帧上报。',
            'Waiting for charge, remaining energy and module temperature in the same frame.'));
    root.innerHTML = `<div class="j-stack jh">
      <div class="j-metrics">
        ${stat(charts[0].title, display(median(capacity),2),'kWh',dayCount(capacity.length) + t(' · 日中位数',' · daily medians'))}
        ${stat(charts[1].title, display(median(fullRange),0),'km',dayCount(fullRange.length) + t(' · 日中位数',' · daily medians'))}
        ${stat(t('等效充电循环','Equivalent cycles'),display(charging.cycles,2),t('次',''),
          t('有效充电记录 ','Valid sessions ') + display(charging.usable,0) + ' / ' + display(charging.total,0))}
        ${stat(t('直流快充占比','DC share'), display(ac + dc ? dc / (ac + dc) * 100 : null,0),'%',
          t('类型已确认 ','Typed sessions ') + display(ac+dc,0) + ' / ' + display(charging.total,0))}
      </div>
      <section class="j-panel">
        ${head(t('电池趋势','Battery history'), t('按北京时间取每日中位数。拖动图表查看日期，空白表示缺少采样。',
            'Daily medians in China time. Drag to explore. Gaps indicate missing readings.'), controls)}
        <div data-jh-history></div>
        ${note(t('满电估算只使用同帧电量为 40% 至不足 90% 的数据，分别用剩余储能和表显里程除以电量比例。压差和温差取同帧最高值减最低值。',
          'Full estimates divide remaining energy or rated range by the charge fraction from the same frame at 40% to under 90%. Spreads use same-frame extremes.'))}
        ${summary}
      </section>
      <section class="j-panel">
        ${head(t('相近温度与电量下的容量','Capacity under similar conditions'),
          t('选取观测天数最多的一组。估算值会随工况波动，不能据此判定电池衰减。',
            'The most observed group is shown. Changes in estimates alone cannot establish battery degradation.'))}
        ${matched}
      </section>
      <div class="j-grid">
        <section class="j-panel">${head(t('充电方式','Charging mix'), t('按已结束的充电次数统计','Completed sessions'))}
          ${band([dc,ac,unknown].map((value,i) => ({name:sampleNames[i],value,
             color:[palette[0],palette[1],'#87909c'][i],text:display(value,0)+t(' 次','')})))}
          ${note(t('直流占比仅计算设备类型明确的记录。等效循环累加每次充电增加的电量百分比，每 100 个百分点折算 1 次，仅覆盖所选时段。',
            'DC share uses classified sessions. Each 100 percentage points gained across completed charges counts as one cycle in this period.'))}
        </section>
        <section class="j-panel">${head(t('电量区间停留','Time by charge level'),
          t('可观测时长 ','Observed for ') + elapsed(total))}
          ${band([seconds.low,seconds.mid,seconds.high].map((value,i) => ({
            name:bands[i],value,color:[palette[2],palette[1],palette[0]][i],text:elapsed(value)})))}
          ${note(t('只累计前后采样间隔不超过 5 分钟、且电量落在同一区间的时长。休眠等空缺不计入。',
            'Counts intervals up to five minutes with both samples in the same band. Long gaps such as sleep are omitted.'))}
        </section>
      </div></div>`;
    const buttons = [...root.querySelectorAll('[data-jh-chart]')];
    function plot(i) {
      const {key,title,unit,digits,high} = charts[i];
      const series = [{key, name:t('中位数','Median')}];
      if (high) series.push({key:key+'_max', name:t('峰值','Peak')});
      buttons.forEach((button,j) => {
        button.classList.toggle('active', i === j);
        button.setAttribute('aria-pressed', String(i === j));
      });
      drawChart(root.querySelector('[data-jh-history]'), title, days, series, unit, digits);
    }
    buttons.forEach((button, i) => button.addEventListener('click', () => plot(i)));
    plot(Math.max(0, charts.findIndex(ch => values(ch.key).length)));
    if (match) {
      const points = match.days.map(d => ({...d,capacity_n:d.count}));
      drawChart(root.querySelector('[data-jh-match]'), t('同条件容量','Matched capacity'), points,
        [{key:'capacity',name:t('估算容量','Est. capacity')}], 'kWh', 2);
    }
  }

  function tires(data,root) {
    const {days, latest, targets, trend, rises} = data;
    const series = Object.entries(wheels).map(([key,name]) => ({key,name}));
    const alerts = series.filter(({key}) => trend?.wheels[key]?.watch);
    const status = !trend?.qualified ? label(t('积累样本中','Collecting samples')) :
      alerts.length ? label(t('建议复测','Recheck trend'),'j-warn') : label(t('未见持续偏降','No persistent drop'),'j-good');
    const info = trend
      ? period(trend.from,trend.at) + ' · ' + dayCount(trend.days) + ' · ' + display(trend.temp) + ' ±3 °C'
      : t('等待驻车期间的四轮同帧读数','Waiting for all four tires in a parked frame');
    const pressureTable = days.length ? detail(t('展开每日读数','Daily readings'), table(
      [t('采样时间','Reading'), t('车外温度','Outside'), ...Object.values(wheels), t('可比条件','Eligible')],
      [...days].reverse().map(d => [stamp(d.at),display(d.temp)+' °C',
        ...series.map(s => display(d[s.key],2)), d.comparable ? t('符合','Yes') : '—']),false)) : '';
    const change = trend?.days >= 2 ? table(
      [t('轮位','Tire'), t('基准 / bar','Base / bar'), t('本次 / bar','Recent / bar'),
        t('绝对变化','Change'),t('相对另三轮','Vs. peers')],
      series.map(({key,name}) => {
        const w = trend.wheels[key];
        return [name, display(w.initial,2), display(w.value,2), signed(w.change,2) + ' bar',
                w.watch ? label(signed(w.relative,2)+' bar','j-warn') : signed(w.relative,2)+' bar'];
      })) : '';
    root.innerHTML = `<div class="j-stack jh">
      <div class="j-metrics">${series.map(({key,name}) => {
        const target = targets[key[0]];
        const ref = target ? t(' · 车辆参考 ',' · Ref. ') + display(target.target,2) : '';
        return stat(name,display(latest[key]?.pressure,2),'bar',stamp(latest[key]?.at) + ref);
      }).join('')}</div>
      <section class="j-panel">
        ${head(t('四轮胎压','Tire pressure'), t('卡片显示所选时段内各轮最近一次读数，参考值采用车辆最新上报。',
          'Cards show the last observed values in this period and the latest vehicle pressure targets.'))}
        <div data-jh-tires></div>
        ${note(t('每天优先采用首次驻车、车速为零、此前 2 小时无行程且含车外温度的四轮同帧读数。其余日期仅展示首条四轮记录，不参与比较。',
          'Uses the first parked, stationary frame with all four tires and outside temperature after two hours without recorded driving. Other days show the first complete set for context only.'))}
        ${pressureTable}
      </section>
      <section class="j-panel">${head(t('单轮持续降压观察','Persistent pressure changes'), info, status)}
        ${change}
        ${alerts.length ? `<p class="j-warn">${safe(alerts.map(a => a.name).join(' / '))} · ${t(
          '连续两个可比日的降幅高于其他车轮，建议复测。','Two comparable readings fell faster than the other tires. Recheck the pressure.')}</p>` : ''}
        ${note(trend?.qualified ? t('基准为最早 3 个可比日的中位数。另三轮的中位数用于扣除共同变化。',
          'The baseline uses the first three eligible days. The median of the other tires accounts for common changes.') :
          t('未满足至少 6 个可比日、跨度至少 7 天的条件。若有两个读数，仅展示与首日的差值。',
            'At least six comparable days spanning a week are needed. Earlier values show the change from the first reading only.'))}
        ${detail(t('查看判断方式','How the trend is determined'),note(t(
          '比较最近一个可比日之前 30 天内、气温相差不超过 3 °C 的数据。最后两次均下降至少 0.15 bar 且相对另三轮多降至少 0.10 bar 时才提示。趋势提示不能确认漏气。',
          'Looks back 30 days from the latest eligible day within ±3 °C. Both last readings must drop at least 0.15 bar and at least 0.10 bar more than the other tires. The trend cannot confirm a leak.')))}
      </section>
      <section class="j-panel">${head(t('疑似补气记录','Possible refills'), t(
        '一周内相近气温下，胎压上升至少 0.15 bar，并在另一天得到复测支持。时间为观测区间。',
        'A rise of at least 0.15 bar confirmed on another day at similar temperatures within a week. Dates are observation windows.'))}
        ${rises.length ? table([t('观测区间','Window'),t('轮位与升幅','Tire and rise'),t('复测日期','Rechecked')],
          [...rises].reverse().map(item => [period(item.from,item.at), Object.entries(item.rises)
            .map(([key,rise]) => safe(wheels[key])+' '+signed(rise,2)+' bar').join(' · '), stamp(item.verified_at,true)]))
            : none(t('暂无满足条件的记录。','No confirmed rise in the selected period.'))}
      </section></div>`;
    drawChart(root.querySelector('[data-jh-tires]'),t('胎压','Pressure'),days,series,'bar',2);
  }

  function todo(task) {
    const position = task.task_key?.slice('pressure_trend_'.length);
    if (!Object.hasOwn(wheels, position)) return '';
    const done = Boolean(task.completed_at);
    const reading = done ? task.completion : task.evidence;
    if (!reading) return '';
    const name = english ? `Recheck ${wheels[position].toLowerCase()} tire pressure` : `复测${wheels[position]}胎压`;
    const info = done ? t('连续两天回升至参考值附近','Near the target on two days') + ' · ' + display(reading.value,2)+' bar'
      : t('相对另三轮 ','Vs. other tires ') + signed(reading.relative,2) + ' bar · ' + dayCount(reading.days);
    return `<li class="vehicle-todo"><div><strong>${safe(name)}</strong><p>${safe(info)}
      <a class="jh-text-link" href="#tires">${t('查看趋势','See trend')} ↗</a></p></div>
      <span class="vehicle-todo-tag ${done?'is-done':''}">${done?t('AI 已确认完成','AI verified'):t('待处理','Pending')}</span></li>`;
  }

  function firmware({versions},root) {
    if (!versions.length) {
      root.innerHTML = `<section class="j-panel jh">
        ${head(t('版本记录','Version history'),'',link('updates',t('更新日志','Update log')))}
        ${none(t('所选时段没有可确认的软件版本。','No confirmed version for this period.'))}</section>`;
      return;
    }
    const selector = versions.length > 1 ? `<select class="jh-versions" aria-label="${t('选择版本','Select version')}">
      ${versions.map((v,i) => `<option value="${i}">${safe(v.version)} · ${stamp(v.seen,true)}</option>`).join('')}</select>` : '';
    const headers = [t('版本','Version'),t('观测区间','Observation period'), t('有效行程','Usable trips'),
      t('综合达成率','Range achieved'), t('驻车表显损耗','Parked loss'),t('明确休眠','Confirmed sleep'),
      t('直流峰值中位','Median DC peak'),t('告警数 / 日均','Alerts / daily average')];
    const tableRows = versions.map(v => [safe(v.version), period(v.from, new Date(v.to).getTime() - 1),
      display(v.usable,0) + ' / ' + display(v.count,0), display(v.achievement)+'%', display(v.parked_rate,2)+' km/h',
      display(v.asleep_hours)+' h', display(v.dc_peak)+' kW', display(v.alerts,0)+' / '+display(v.alerts_per_day,2)]);
    root.innerHTML = `<div class="j-stack jh">
      <section class="j-panel">
        ${head(t('软件版本表现','Software versions'), t('按车辆首次确认的版本分段，仅比较所选时段。','Each period starts when a version was first observed within the records.'), selector)}
        <div data-jh-version></div>
      </section>
      <section class="j-panel">
        ${head(t('更新前后的相似行程','Similar trips around an update'),
          t('同方向、相近车外温度的行程一一配对。观测差异不能证明由软件更新引起。','Matching trips in the same direction and similar temperatures cannot establish causation.'))}
        <div data-jh-pairs></div>
        ${detail(t('配对条件','Matching criteria'),note(t(
          '限所选时间内相邻两个版本，切换日前后各最多 28 天。行程至少 5 km，双端分别相距不超过 500 m，距离差不超过 15%，车外温差不超过 5 °C。单次行程只参与一对。',
          'Adjacent versions within the selected period, up to 28 days on either side. Trips must be at least 5 km, with endpoints within 500 m, distance within 15% and outside temperature within 5 °C. Each trip is used once.')))}
      </section>
      <section class="j-panel">
        ${head(t('版本记录','Version history'),'',link('updates',t('更新日志','Update log')))}
        ${table(headers, tableRows)}
        ${note(t('仅统计完整落在区间内的行程、充电和已结束驻车。达成率剔除充电交叠和表显未下降的记录。驻车负值表示表显回升。仅计入明确休眠的闭合时段。相同代码及开始时间的遥测告警只计一次，观测区间满 3 天才计算日均。',
          'Only completed trips, charging and parking periods inside each window count. Range calculations exclude concurrent charging and non-decreasing rated range. Negative parked loss indicates a rebound. Sleep requires observed start and end times. Telemetry alerts are deduplicated by code and start time. Daily averages require three days.'))}
      </section></div>`;
    function select(index) {
      const v = versions[index], pairs = v.comparison;
      const previous = versions[index+1];
      root.querySelector('[data-jh-version]').innerHTML = `<div class="jh-version">
        <b>${safe(v.version)}</b><span>${t('首次记录 ','First seen ')}${stamp(v.seen,true)}</span></div>
        <div class="j-metrics">
          ${stat(t('行驶里程','Distance'), display(v.distance),'km', display(v.count,0) + t(' 段行程',' trips'))}
          ${stat(headers[3], display(v.achievement),'%', display(v.usable,0) + t(' 段有效行程',' usable trips'))}
          ${stat(headers[4], display(v.parked_rate,2),'km/h', display(v.parked_hours) + t(' 小时可比',' h observed'))}
          ${stat(headers[6], display(v.dc_peak),'kW', display(v.dc_sessions,0) + t(' 次直流充电',' DC sessions'))}
        </div>`;
      const section = root.querySelector('[data-jh-pairs]');
      if (!previous || !pairs?.count) {
        section.innerHTML = none(previous ?
          t('这两个版本还没有满足条件的行程对。','There are no matching trips for these versions yet.') :
          t('此版本作为基线。所选时段内有相邻版本和可比行程后，这里将自动展示变化。',
            'This version is the baseline. Choose a period with adjacent versions and comparable trips to see changes.'));
        return;
      }
      const before = pairs.before, after = pairs.after;
      const change = after.achievement - before.achievement;
      const timeChange = after.minutes_per_10km - before.minutes_per_10km;
      section.innerHTML = `<div class="jh-version"><b>${safe(previous.version)} → ${safe(v.version)}</b>
        <span>${display(pairs.count,0)} ${t('对行程',pairs.count === 1 ? 'trip pair' : 'trip pairs')}</span></div>
        ${table([t('指标','Metric'),t('更新前','Before'),t('更新后','After'),t('变化','Change')], [
          [headers[3],display(before.achievement)+'%',display(after.achievement)+'%',signed(change)+t(' 个百分点',' pp')],
          [t('每 10 km 用时','Time per 10 km'),display(before.minutes_per_10km)+' min',
            display(after.minutes_per_10km)+' min',signed(timeChange)+' min']])}
        ${detail(t('查看配对行程','Inspect matches'), table([t('更新前','Before'),t('更新后','After'), t('更新后里程','Distance after'), t('车外温差','Temp. change')],
          pairs.pairs.map(pair => [driveLink(pair.before),driveLink(pair.after),display(pair.km)+' km',
            signed(pair.ambient_delta)+' °C'])))}`;
    }
    root.querySelector('.jh-versions')?.addEventListener('change', e => select(Number(e.target.value)));
    select(0);
  }

  const checks = {
    stream:t('车辆遥测','Fleet Telemetry'), mqtt:t('MQTT 接收','MQTT receiver'),
    collector:t('接口采集服务','API collector'),database:t('数据库','Database'),
    budget:t('接口额度','API budget'), ai:t('AI 服务','AI service')
  };
  const explanations = {
    running:t('采集服务运行中','Collector running'),
    stale:t('服务心跳超时','Heartbeat overdue'),
    disconnected:t('消息连接中断','Messaging disconnected'),
    connected:t('接收服务已连接','Receiver connected'),
    asleep:t('车辆休眠，等待自然唤醒','Vehicle asleep, waiting for normal wake'),
    offline:t('车辆离线，暂时无法判断车端链路','Vehicle offline, stream unverified'),
    receiving:t('近期有新信号','Recently received signals'),
    waiting:t('等待新信号','Waiting for a new signal'),
    missing:t('行驶或充电期间信号中断','Signal gap while driving or charging'),
    error:t('采集服务异常','Collector error'),
    writes:t('近期有写入或服务心跳','Recent write or heartbeat'),
    readable:t('查询成功，近期写入待确认','Read succeeded, writes unconfirmed'),
    available:t('本地请求额度可用','Local requests available'),
    daily_limit:t('已达本地上限，遥测继续独立接收','Local cap reached, telemetry uses a separate stream'),
    paused_budget:t('请求预算暂停或待确认','Budget paused or unverified'),
    rate_limited:t('接口限流等待中','Waiting after rate limit'),
    tesla_budget_limit:t('达到车辆接口额度','Vehicle API budget reached'),
    authorization_required:t('需要重新授权','Reauthorization required'),
    pending:t('正在检查本地服务','Checking local status'),
    ai_active:t('服务响应，当前无已知暂停','Responding, no known pause'),
    ai_paused:t('服务响应，模型请求已暂停','Responding, model requests paused'),
    ai_failed:t('暂时无法读取服务状态','Local status unavailable')
  };
  const color = level => ({good:'j-good',warn:'j-warn',bad:'j-bad',idle:'j-muted'}[level] || 'j-muted');
  function checkItem(key,{level,reason,at}) {
    return `<div class="jh-check" data-jh-check="${key}">
      <b>${safe(checks[key])}</b><span class="${color(level)}"><i></i>${safe(explanations[reason] || '—')}</span>
      <small>${safe(stamp(at))}</small></div>`;
  }
  function serviceStatus(data) {
    const items = Object.values(data.checks);
    if (items.some(item => item.level === 'bad')) return ['j-bad', t('采集异常','Collection error')];
    if (items.some(item => item.level === 'warn')) return ['j-warn', t('采集需关注','Check collection')];
    if (data.checks.stream.reason === 'asleep') return ['j-muted',t('车辆休眠','Vehicle asleep')];
    if (data.checks.stream.reason === 'offline') return ['j-muted',t('车辆离线','Vehicle offline')];
    if (data.checks.budget.reason === 'daily_limit') return ['j-muted',t('请求已达上限','Local cap reached')];
    if (data.checks.budget.reason === 'paused_budget') return ['j-muted',t('请求暂停','Polling paused')];
    return ['j-good',t('采集服务正常','Collector online')];
  }
  function pulse(data, root) {
    const [kind,text] = serviceStatus(data);
    const info = data.issues.length
      ? data.issues.map(key => checks[key]).join(' · ')
      : t('近期遥测 ','Last signal ') + stamp(data.checks.stream.at);
    root.innerHTML = `<a class="jh-pulse" href="#monitor">
      <strong class="${kind}"><i></i>${safe(text)}</strong><span>${safe(info)}</span>
      <span>${t('请求余量 ','Requests left ')}${display(data.remaining,0)} / ${display(data.limit,0)}</span>
      <b>${t('采集监控','Diagnostics')} ↗</b></a>`;
  }
  async function localAI(slot) {
    let level = 'idle', reason = 'pending';
    try {
      const result = await api('/api/ai/quota');
      if (!result.quota) throw new Error('Missing local status');
      const paused = result.quota.quota_exceeded || result.quota.available === false;
      level = paused ? 'warn' : 'good';
      reason = paused ? 'ai_paused' : 'ai_active';
    } catch {
      level = 'warn';
      reason = 'ai_failed';
    }
    if (slot.isConnected) slot.outerHTML = checkItem('ai',{level,reason,at:new Date()});
  }
  function monitor(data,root) {
    const [kind,text] = serviceStatus(data);
    const issues = {gps:t('定位缺口','GPS gap'),power:t('功率缺口','Power gap'),interrupted:t('中断结束','Interrupted')};
    const tripRows = data.drives.map(row => {
      const tag = row.issues.length ? label(row.issues.map(k => issues[k]).join(' · '),'j-warn') :
        row.end ? label(t('未见长缺口','No long gaps'),'j-good') : label(t('行驶中','In progress'));
      return [driveLink(row.id),stamp(row.start),observations(row.gps)+' / '+elapsed(row.gps_gap),
        observations(row.power)+' / '+elapsed(row.power_gap),tag];
    });
    root.innerHTML = `<div class="j-stack jh">
      <div class="j-metrics">
        ${stat(t('本地请求余量','Local allowance left'),display(data.remaining,0),'',
          t('24 小时已用 ','Used in 24 h ') + display(data.used,0)+' / '+display(data.limit,0))}
        ${stat(t('近 24 小时遥测','Telemetry · 24 h'), display(data.frames,0),t('帧','frames'),
          t('最近信号 ','Last signal ') + stamp(data.checks.stream.at))}
        ${stat(t('最近原始记录','Latest archive'),stamp(data.archive_at),'',t('仅当前车辆','Selected vehicle only'))}
      </div>
      <section class="j-panel">
        ${head(t('采集链路','Collection services'),t('检查于 ','Checked at ') + stamp(data.at),label(text,kind))}
        <div class="jh-checks">${Object.keys(checks).map(key =>
          checkItem(key,data.checks[key] || {level:'idle',reason:'pending'})).join('')}</div>
        ${note(t('车辆离线或休眠时不因遥测静默报警。请求额度由所有车辆共享，按滚动 24 小时统计。AI 项仅读取本地服务状态，不调用模型或验证外部连接。',
          'Sleep and offline states suppress vehicle silence warnings. The 24-hour API budget is shared across vehicles. AI status is local only. It never calls a model or tests external connectivity.'))}
        ${detail(t('查看触发条件','Diagnostic thresholds'),note(t(
          'MQTT 接收服务 90 秒、接口采集服务 3 分钟未写入心跳时提示。仅在行驶超过 2 分钟或充电超过 10 分钟且期间一直没有新遥测时提示车端静默。',
          'Heartbeat limits are 90 seconds for MQTT and three minutes for polling. Vehicle signal warnings apply only after two minutes of silent driving or ten minutes of silent charging.')))}
      </section>
      <section class="j-panel">
        ${head(t('最近行程采样','Recent trip coverage'),
          t('按真实新读数统计帧数和最大采样间隙，包含行程首尾。','Fresh readings and longest gaps, including trip boundaries.'),
          link('data',t('原始记录','Raw data')))}
        ${tripRows.length ? table([t('行程','Trip'),t('出发时间','Start'),t('定位 / 最大间隙','GPS / max gap'),
          t('功率 / 最大间隙','Power / max gap'),t('检查结果','Review')], tripRows)
          : none(t('尚无可检查的行程。','No qualifying trips yet.'))}
        ${note(t('显示最近 5 段至少 1 km 的行程。整段无读数、超过 3 分钟未采样或因观测中断结束时提示。高频定位不会被重复计为功率更新。',
          'Shows up to five trips of at least 1 km. Flags missing readings, gaps over three minutes and interrupted trips. GPS updates cannot inflate power counts.'))}
      </section></div>`;
    localAI(root.querySelector('[data-jh-check="ai"]'));
  }

  function render(view, data, root) {
    ({battery, tires, firmware, monitor})[view](data, root);
  }
  window.JournalHealth = {render, pulse, todo};
})();
