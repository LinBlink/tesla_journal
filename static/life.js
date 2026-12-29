/* Calendar, footprints, charging stations and annual wrap-up. */
(() => {
  'use strict';
  const en = document.documentElement.lang === 'en';
  const t = (zh, english) => en ? english : zh;
  const locale = t('zh-CN', 'en-GB');
  const clock = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const pad = n => String(n).padStart(2, '0');
  function minutes(n) {
    if (n == null) return '—';
    const h=Math.floor(Math.round(n)/60), m=Math.round(n)%60;
    if (!h) return t(`${m} 分钟`, `${m} min`);
    return t(`${h} 小时`,`${h} h`) + (m ? t(` ${m} 分`,` ${m} min`) : '');
  }
  const pct = n => n == null ? '—' : `${fmt(n, 0)}%`;
  const unit = (n, text, places=1) => n == null ? '—' : `${fmt(n, places)}${text==='%'?'':' '}${text}`;
  const tone = n => n == null ? '' : n >= 100 ? 'j-good' : 'j-bad';
  const dateLabel = (iso, options) => new Date(iso+'T00:00:00Z')
    .toLocaleDateString(locale, {timeZone:'UTC', ...options});
  const localDay = iso => dateLabel(iso, {year:'numeric', month:'short', day:'numeric'});
  const monthLabel = n => dateLabel(`2000-${pad(n)}-01`, {month:'short'});
  const yearOptions = (current,year) => Array.from({length:current-1999},(_,i)=>
    `<option ${current-i===year?'selected':''}>${current-i}</option>`).join('');
  const stat = (label, value, suffix='', note='', color='') => `<div class="j-stat">
    <span>${esc(label)}</span><strong class="${color}">${esc(value)}${suffix && value !== '—' ? ` <small>${esc(suffix)}</small>` : ''}</strong>
    ${note ? `<p>${esc(note)}</p>` : ''}</div>`;
  const head = (title, desc='', actions='') => `<div class="j-head"><div><h2>${esc(title)}</h2>
    ${desc ? `<p>${esc(desc)}</p>` : ''}</div>${actions}</div>`;
  const none = text => `<div class="j-empty">${esc(text)}</div>`;
  const open = (kind, id, label) => `<button type="button" class="life-link"
    data-open="${kind}" data-id="${Number(id)}">${esc(label)} <span aria-hidden="true">↗</span></button>`;
  const pill = text => `<span class="j-pill">${esc(text)}</span>`;
  const mkBtn = (text, attr, active=false) => `<button type="button" class="j-btn${active?' active':''}"
    ${attr} aria-pressed="${active}">${esc(text)}</button>`;
  const kwhNote = s => s.metered === s.charges ? '' :
    t(`仅 ${s.metered} / ${s.charges} 次有读数`, `Readings for ${s.metered} of ${s.charges}`);
  let activeMap, controller, lastSelection;
  function destroy() {
    controller?.abort();
    controller = null;
    if (activeMap) {
      activeMap.remove();
      activeMap = null;
    }
  }
  function on(el, event, handler) {
    el.addEventListener(event, handler, {signal:controller.signal});
  }

  function eventRow(e, past=false) {
    const drive = e.kind === 'drives', charge = e.kind === 'charging';
    let title, detail;
    if (drive) {
      title = e.title || t(`行程 #${e.id}`, `Trip #${e.id}`);
      detail = [unit(e.km, 'km'), minutes(e.minutes)];
      if (e.score != null) detail.push(t(`${e.score} 分`, `${e.score} pts`));
    } else if (charge) {
      title = t(`充电 #${e.id}`, `Charge #${e.id}`);
      detail = [unit(e.kwh, 'kWh', 2), minutes(e.minutes)];
      if (e.start_pct != null && e.end_pct != null) detail.push(`${pct(e.start_pct)} → ${pct(e.end_pct)}`);
    } else {
      title = t('软件版本记录', 'Software observed');
      detail = [e.version || '—'];
    }
    if (!e.complete) detail.push(t('进行中', 'In progress'));
    return `<div class="life-event">
      <time datetime="${esc(e.at)}">${past ? e.day.slice(0,4) : time.format(new Date(e.at))}</time>
      <i class="life-mark life-${e.kind}" aria-hidden="true"></i>
      <div>${drive || charge ? open(e.kind, e.id, title) : `<b>${esc(title)}</b>`}
        <p>${past ? `${time.format(new Date(e.at))} · ` : ''}${esc(detail.join(' · '))}</p></div></div>`;
  }

  function calendar(data, root, reload) {
    const {month, today, summary:s, days, memories} = data;
    const [y, m] = month.split('-').map(Number);
    const offset = (new Date(Date.UTC(y, m-1, 1)).getUTCDay()+6)%7;
    const length = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const monthAt = delta => new Date(Date.UTC(y, m-1+delta, 1)).toISOString().slice(0,7);
    const activeMonth = today.slice(0,7);
    const initial = Object.keys(days).sort().at(-1);
    const key = `${state.car}/${month}`;
    const selected = lastSelection?.key === key ? lastSelection.iso :
      (days[today] ? today : initial || (activeMonth === month ? today : month+'-01'));
    const controls = `<div class="life-controls life-calendar-picker">
      <button type="button" class="j-btn" data-life-month="${monthAt(-1)}"
        aria-label="${t('上个月','Previous month')}" ${month==='2000-01'?'disabled':''}>‹</button>
      <select class="life-month-year" aria-label="${t('年份','Year')}">
        ${yearOptions(Number(today.slice(0,4)), y)}</select>
      <select class="life-month" aria-label="${t('月份','Month')}">
        ${Array.from({length:12},(_,i)=>{
          const value=`${y}-${pad(i+1)}`;
          return `<option value="${value}" ${value===month?'selected':''}
            ${value>activeMonth?'disabled':''}>${monthLabel(i+1)}</option>`;
        }).join('')}</select>
      <button type="button" class="j-btn" data-life-month="${monthAt(1)}"
        aria-label="${t('下个月','Next month')}" ${month>=activeMonth?'disabled':''}>›</button>
      <button type="button" class="j-btn" data-life-today>${t('今天','Today')}</button>
    </div>`;
    const cells = Array.from({length}, (_,i) => {
      const iso = `${month}-${pad(i+1)}`;
      const events = days[iso] || [];
      const drives = events.filter(e => e.kind === 'drives');
      const km = drives.reduce((n,e)=>n+e.km, 0);
      const charging = events.some(e=>e.kind==='charging');
      const update = events.some(e=>e.kind==='updates');
      const memory = !!memories[iso.slice(5)]?.length;
      const label = [localDay(iso), drives.length && unit(km, 'km'),
        charging && t('有充电','Charging'), update && t('软件记录','Software'),
        memory && t('有往年记录','On this day')].filter(Boolean).join(' · ');
      return `<button type="button" class="life-cell" aria-label="${esc(label)}" title="${esc(label)}"
        data-life-day="${iso}" ${iso===today?'aria-current="date"':''} ${iso>today?'disabled':''}>
        <span class="life-day-number">${i+1}</span>
        <span aria-hidden="true" class="life-cell-dots">
          ${charging?'<i class="life-mark life-charging"></i>':''}
          ${update?'<i class="life-mark life-updates"></i>':''}
          ${memory?'<i class="life-mark life-memory"></i>':''}
        </span>
        ${drives.length ? `<b>${fmt(km, km>=100?0:1)}</b>` : ''}
      </button>`;
    });
    const weekdays = t(['一','二','三','四','五','六','日'], ['Mo','Tu','We','Th','Fr','Sa','Su']);
    root.innerHTML = `<div class="j-stack life-wrap">
      <div class="j-metrics">
        ${stat(t('本月里程','Monthly distance'),fmt(s.km),'km',t(`${s.drives} 段行程`,`${s.drives} trips`))}
        ${stat(t('驾驶天数','Driving days'),s.days,t('天','days'),minutes(s.drive_minutes))}
        ${stat(t('本月充入','Energy added'),fmt(s.kwh),'kWh',kwhNote(s) || t(`${s.charges} 次充电`, `${s.charges} sessions`))}
        ${stat(t('综合表显达成率','Range achievement'),unit(s.achievement,'%'),'',t(`${s.rated_count} 段有效行程`,`${s.rated_count} eligible trips`),tone(s.achievement))}
      </div>
      <div class="life-cal-layout">
        <section class="j-panel life-calendar">
          ${head(t('月历','Monthly view'), t('按北京时间的出发或开始日期归档','Grouped by start date in Beijing time'), controls)}
          <div class="life-days">${weekdays.map(w=>`<span>${w}</span>`).join('')}
            ${'<i></i>'.repeat(offset)}${cells.join('')}
          </div>
          <div class="life-legend">
            <span><i class="life-mark life-drives"></i>${t('里程','Distance')} · km</span>
            <span><i class="life-mark life-charging"></i>${t('充电','Charge')}</span>
            <span><i class="life-mark life-updates"></i>${t('软件','Software')}</span>
            <span><i class="life-mark life-memory"></i>${t('往年','Memories')}</span>
          </div>
        </section>
        <section class="j-panel life-diary" aria-live="polite"></section>
      </div></div>`;
    function select(iso, focus=false) {
      lastSelection = {key,iso};
      const events = days[iso] || [], past = memories[iso.slice(5)] || [];
      root.querySelectorAll('[data-life-day]').forEach(btn=>{
        const match = btn.dataset.lifeDay === iso;
        btn.setAttribute('aria-pressed',String(match));
        btn.tabIndex = match ? 0 : -1;
        if (match && focus) btn.focus({preventScroll:true});
      });
      root.querySelector('.life-diary').innerHTML = `${head(localDay(iso),
        dateLabel(iso,{weekday:'long'}))}
        ${events.length?events.map(e=>eventRow(e)).join(''):none(t('这一天没有用车记录','No entries on this date'))}
        ${past.length ? `<h3>${t('往年这一天','On this day')}</h3>
          ${past.map(e=>eventRow(e,true)).join('')}` : ''}`;
    }
    select(selected);
    on(root, 'click', e=>{
      const btn = e.target.closest('button');
      if (!btn || btn.disabled) return;
      if (btn.dataset.lifeDay) select(btn.dataset.lifeDay);
      if (btn.dataset.lifeMonth) reload({month:btn.dataset.lifeMonth});
      if (btn.hasAttribute('data-life-today')) {
        if (month === activeMonth) select(today);
        else {
          lastSelection={key:`${state.car}/${activeMonth}`,iso:today};
          reload({month:activeMonth});
        }
      }
    });
    on(root.querySelector('.life-calendar-picker'), 'change', e=>{
      const value=e.target.classList.contains('life-month-year') ? e.target.value+month.slice(4) : e.target.value;
      reload({month:value>activeMonth ? activeMonth : value});
    });
    on(root.querySelector('.life-days'), 'keydown', e=>{
      const shift = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[e.key];
      if (!e.target.dataset.lifeDay || !shift) return;
      const n=Number(e.target.dataset.lifeDay.slice(8))+shift;
      e.preventDefault();
      const iso=`${month}-${pad(n)}`;
      if (n>=1 && n<=length && iso<=today) select(iso,true);
    });
  }

  function places(data, root) {
    const {places, cells, cell_count:count, new_cells:fresh} = data;
    const haveAreas = places.some(p=>p.center);
    const haveMap = (haveAreas || cells.length) && typeof L !== 'undefined';
    const focus = t('定位区域','Locate area');
    root.innerHTML = `<div class="j-stack life-wrap">
      <div class="j-metrics">
        ${stat(t('省级地区','Provinces'),data.states||'—')}
        ${stat(t('已确认城市','Known cities'),data.cities||'—')}
        ${stat(t('区县','Districts'),data.districts||'—')}
        ${stat(t('到访网格','Explored cells'),fmt(count,0),'',
          t(`首次到访 ${fresh} 格`, `${fresh} first visits`))}
      </div>
      <section class="j-panel">
        ${head(t('足迹地图','Places visited'),t('按已结束行程的起终点和行驶采样归纳，位置已粗化。','Based on completed trips. Precise locations are withheld.'),
          haveMap ? `<div class="life-controls">
          ${haveAreas ? mkBtn(t('起终点','Endpoints'),'data-life-mode="areas"') : ''}
          ${cells.length ? mkBtn(t('探索网格','Grid'),'data-life-mode="grid"') : ''}
          <button class="j-btn" type="button" data-life-reset>${t('全图','Fit map')}</button></div>` : '')}
        ${haveMap ? `<div class="life-map" role="region" aria-label="${t('城市足迹地图','Footprint map')}"></div>
        <p class="life-note" data-life-map-note></p>` : none(t('暂无可用的位置采样','No locations available'))}
      </section>
      <section class="j-panel">
        ${head(t('常去的地方','Frequent areas'),
          t('按到访天数排序，往返同一地区的一段行程只计一次。','Ranked by days visited. Trips within the same area count once.'))}
        <div class="life-place-list">${places.map((p,i)=>{
          const labels = [p.state && p.state!==p.area && p.state,
            p.city ? p.districts.join(' · ') : t('区县 · 上级城市未知','District · city unknown')].filter(Boolean);
          const action = p.center && haveMap;
          return `<article>
            <div><div class="life-place-title">
              ${action ? `<button type="button" data-life-place="${i}" title="${focus}">${esc(p.area)} <span aria-hidden="true">⌖</span></button>` : `<b>${esc(p.area)}</b>`}
              ${pill(t(`${p.days} 天`, `${p.days} days`))}</div>
              ${labels.length?`<p>${esc(labels.join(' · '))}</p>`:''}
              <p>${esc(localDay(p.first))}${p.first!==p.last ? ` – ${esc(localDay(p.last))}` : ''}</p>
            </div><div class="life-place-right">
              <b>${t(`${p.drives} 段行程`,`${p.drives} trips`)}</b>
              ${open('drives',p.last_id,t('最近一程','Latest trip'))}
            </div>
          </article>`;
        }).join('')}</div>
        ${places.length?'':none(t('未能识别起终点地区，仍可在探索网格里查看采样范围。','No named areas available. Check the grid for location samples.'))}
        ${data.unresolved?`<p class="life-note">${t(
          `${data.endpoints} 个起终点中有 ${data.unresolved} 个缺少可靠的城市名称。能识别的区县单独列出。`,
          `City unknown for ${data.unresolved} of ${data.endpoints} endpoints. Known districts are listed separately.`)}</p>`:''}
      </section>
    </div>`;
    if (!haveMap) return;
    const el=root.querySelector('.life-map');
    const map=activeMap=L.map(el,{maxZoom:11,scrollWheelZoom:false});
    for (const layer of amapLayers('dark')) layer.addTo(map);
    const overlays=L.layerGroup().addTo(map);
    const centers=places.map(p=>p.center && wgs84ToGcj02(...p.center));
    const markers=new Map();
    let mode, bounds;
    function fit(){
      if (activeMap!==map || !el.isConnected || !bounds?.isValid()) return;
      map.invalidateSize(false);
      map.fitBounds(bounds,{padding:[35,35],maxZoom:9,animate:false});
    }
    function paint(next) {
      mode=next;
      overlays.clearLayers();
      markers.clear();
      bounds=L.latLngBounds([]);
      const grid = next==='grid';
      if (grid) {
        for (const [lat,lon,n,isNew] of cells) {
          const box=[wgs84ToGcj02(lat-.05,lon-.05),wgs84ToGcj02(lat+.05,lon+.05)];
          const rect=L.rectangle(box,{color:isNew?'#57d5a2':'#85b7ea',weight:1.1,
            fillOpacity:Math.min(.64,.2+Math.log2(n+1)*.072)});
          const name=isNew?t('首次探索','First observed'):t('再次到访','Revisited');
          rect.bindTooltip(esc(t(`${name} · ${n} 段行程`,`${name} · ${n} trips`))).addTo(overlays);
          bounds.extend(rect.getBounds());
        }
      } else {
        places.forEach((p,i)=>{
          const xy=centers[i];
          if (!xy) return;
          const pin=L.circleMarker(xy,{radius:Math.min(26,7+Math.sqrt(p.days)*2),
            color:'#fff',weight:2,fillColor:'#314f75',fillOpacity:.85});
          pin.bindTooltip(`<b>${esc(p.area)}</b><br>${t(`${p.days} 天 · ${p.drives} 段行程`,
            `${p.days} days · ${p.drives} trips`)}`).addTo(overlays);
          markers.set(i,pin);
          bounds.extend(xy);
        });
      }
      root.querySelectorAll('[data-life-mode]').forEach(btn=>{
        const match=btn.dataset.lifeMode===mode;
        btn.classList.toggle('active',match);
        btn.setAttribute('aria-pressed',String(match));
      });
      const note = grid ? t('绿色为首次记录，蓝色为再次到访。每格经纬度各 0.1°，依据行驶采样，包含途经区域。',
          'Green cells are new, blue cells are revisits. Each cell spans 0.1° and may include pass-throughs.') :
        t('圆点标记该地区最常出现起终点的网格，大小代表到访天数。','Circles mark the most frequent endpoint cell in each area, sized by days visited.');
      root.querySelector('[data-life-map-note]').textContent = note + (grid && cells.length<count ?
        t(` 仅绘制行程最多的 ${cells.length} 格。`,` Showing the top ${cells.length} cells by trips.`) : '');
      fit();
    }
    paint(haveAreas?'areas':'grid');
    requestAnimationFrame(fit);
    on(root,'click',e=>{
      const btn=e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.lifeMode) paint(btn.dataset.lifeMode);
      if (btn.hasAttribute('data-life-reset')) fit();
      if (btn.dataset.lifePlace != null) {
        const id=Number(btn.dataset.lifePlace);
        if (mode!=='areas') paint('areas');
        map.setView(centers[id],9,{animate:false});
        markers.get(id)?.openTooltip();
        el.scrollIntoView({block:'center'});
      }
    });
  }

  function siteTitle(site) {
    if (!site) return t('未定位的充电','Location unavailable');
    return site.name || [site.area,t(`站点 #${site.id}`,`Site #${site.id}`)].filter(Boolean).join(' · ');
  }

  function chargeCycle(s, site, expanded) {
    const c=s.cycle;
    const stamp = value => clock.format(new Date(value));
    const title = !s.complete ? t('充电中','Charging') :
      !c ? t('等待后续采样','Awaiting data') :
      c.possible_split ? t('可能为同次充电','Possible continuation') :
      c.ongoing ? t('本轮用车中','Current cycle') : t('已完成','Closed');
    const range = c && c.range_used != null ? (c.range_used<0 ?
      t(`回升 ${unit(-c.range_used,'km')}`,`Gained ${unit(-c.range_used,'km')}`) :
      t(`减少 ${unit(c.range_used,'km')}`,`Lost ${unit(c.range_used,'km')}`)) : '—';
    const facts = c ? [
      [t('记录里程','Logged distance'),unit(c.km,'km')],
      [t('驾驶时间','Drive time'),minutes(c.drive_minutes)],
      [t('间隔电量','Battery change'),`${pct(c.start_pct)} → ${pct(c.end_pct)}`],
      [t('表显续航','Rated range'),range],
    ] : [];
    return `<details class="life-cycle" ${expanded?'open':''}><summary>
      <div><span>${stamp(s.at)} · ${esc(siteTitle(site))}</span>
        <b>${unit(s.kwh,'kWh',2)} <small>${pct(s.start_pct)} → ${pct(s.end_pct)}</small></b></div>
      <div>${pill(title)}
        ${c?`<span>${unit(c.km,'km')} · ${t(`${c.trips.length} 段`,`${c.trips.length} trips`)}</span>`:''}
      </div><i aria-hidden="true">⌄</i></summary>
      <div class="life-cycle-body">
        <div class="life-inline">
          ${open('charging',s.id,t(`充电 #${s.id}`,`Charge #${s.id}`))}
          <span>${minutes(s.minutes)}</span>
          <span>${t('峰值','Peak')} ${unit(s.peak_kw,'kW')}</span>
          <span>${s.cost==null?t('费用未记录','Cost unknown'):`¥${fmt(s.cost,2)}`}</span>
        </div>
        ${c ? `<p class="life-note">${t('充电结束','Charge ended')} ${stamp(c.start)} —
          ${c.ongoing?t('最近采样','Latest sample'):t('下次开始','Next charge')} ${stamp(c.end)}
          ${c.ongoing?'':open('charging',c.next_id,`#${c.next_id}`)}</p>
          <dl class="life-facts">${facts.map(([label,val])=>
            `<div><dt>${esc(label)}</dt><dd>${esc(val)}</dd></div>`).join('')}</dl>
          ${c.possible_split?`<p class="life-note">${t(
            '同站间隔不超过 20 分钟，电量相近且没有行程，可能是一次充电的两个记录。',
            'Same location within 20 min, similar charge levels and no trips. The two sessions may belong to one stop.')}</p>`:''}
          ${c.partial_trips?`<p class="life-note">${t('跨越充电边界的行程已排除。','Trips spanning a charge boundary were excluded.')}</p>`:''}
          ${c.trips.length?`<div class="life-inline life-trip-list"><span>${t('本轮行程','Trips')}</span>
            ${c.trips.map(id=>open('drives',id,`#${id}`)).join('')}</div>`:''}` :
        `<p class="life-note">${t('充电完成并记录到后续采样后显示。','Available once charging ends and a later sample arrives.')}</p>`}
      </div></details>`;
  }

  function stations(data, root) {
    const {summary:s,sites,sessions,unlocated} = data;
    if (!sessions.length) {
      root.innerHTML=none(t('所选时段内没有充电记录。','No charges in the selected period.'));
      return;
    }
    const byId=new Map(sites.map(site=>[site.id,site]));
    let sort='count', filter='all';
    const sortedBy = [
      ['count',t('常去','Sessions')],['avg_kw',t('功率','Power')],['price',t('电价','Price')]
    ].filter(([key])=>sites.some(site=>site[key]!=null));
    root.innerHTML=`<div class="j-stack life-wrap">
      <div class="j-metrics">
        ${stat(t('充电地点','Locations'),sites.length,'',t(`${unlocated} 次未定位`,`${unlocated} unlocated`))}
        ${stat(t('累计充入','Energy added'),fmt(s.kwh),'kWh',kwhNote({...s,charges:s.count}) || t(`${s.count} 次充电`,`${s.count} sessions`))}
        ${stat(t('平均充电功率','Average power'),fmt(s.avg_kw),'kW',t(`峰值 ${unit(s.peak_kw,'kW')}`,`Peak ${unit(s.peak_kw,'kW')}`))}
        ${stat(t('已记录费用','Recorded cost'),s.cost==null?'—':`¥${fmt(s.cost,2)}`,'',t(`${s.priced} / ${s.count} 次有费用`, `${s.priced} of ${s.count} priced`))}
      </div>
      ${sites.length ? `<section class="j-panel">
        ${head(t('充电站档案','Charging profiles'),
          t('按围栏或距首个记录 150 米内的位置聚合，邻近站点可能被合并。','Grouped by geofence or within 150 m of the first record. Nearby chargers may be combined.'),
          sortedBy.length>1 ? `<div class="life-controls">${sortedBy.map(([key,label])=>
            mkBtn(label,`data-life-sort="${key}"`,key===sort)).join('')}</div>` : '')}
        <div class="life-stations"></div>
        <p class="life-note">${t(
          '平均功率按有完整时长的已结束会话计算。电价按有费用和充入量的会话加权，缺少费用不计为免费。',
          'Average power uses complete timed sessions. Price uses priced energy only. Unknown costs are excluded.')}</p>
      </section>` : ''}
      <section class="j-panel life-cycles">
        ${head(t('两次充电之间','Between charges'),t(
          '按充电开始时间筛选，计算充完至下次充电前的完整行程。表显变化包含驻车和温度影响。',
          'Filtered by charge start. Includes completed trips until the next charge. Rated range changes also reflect parking and temperature.'),
          `<select aria-label="${t('按地点筛选','Filter by location')}" class="life-filter">
            <option value="all">${t('所有地点','All sites')}</option>
            ${sites.map(site=>`<option value="${site.id}">${esc(siteTitle(site))}</option>`).join('')}
            ${unlocated?`<option value="null">${t('未定位','Unlocated')}</option>`:''}</select>`)}
        <div data-life-cycles></div>
      </section>
    </div>`;
    const stationList = root.querySelector('.life-stations');
    function drawSites() {
      if (!stationList) return;
      const ranked=[...sites].sort((a,b)=>a[sort]==null?Number(b[sort]!=null):
        b[sort]==null?-1:sort==='price'?a.price-b.price:b[sort]-a[sort]);
      const cap=Math.max(1,...ranked.map(site=>site[sort]||0));
      stationList.innerHTML=ranked.map(site=>`<button type="button" data-life-site="${site.id}"
        aria-pressed="${filter===String(site.id)}" title="${t('筛选下方记录','Filter sessions below')}">
        <span class="life-site-name"><b>${esc(siteTitle(site))}</b>
          <small>${t(`${site.count} 次 · 最近`,`${site.count} sessions · Latest`)} ${clock.format(new Date(site.last))}</small></span>
        <span>${unit(site.kwh,'kWh',2)}<small>${t('累计充入','Energy')}</small></span>
        <span>${unit(site.avg_kw,'kW')}<small>${t('平均功率','Avg. power')}</small></span>
        <span>${unit(site.peak_kw,'kW')}<small>${t('峰值功率','Peak')}</small></span>
        <span>${site.price==null?'—':`¥${fmt(site.price,2)}`}<small>${t('每度电','Per kWh')}</small></span>
        <i style="width:${100*(site[sort]||0)/cap}%"></i>
      </button>`).join('');
    }
    function drawCycles() {
      const rows = sessions.filter(row=>filter==='all' || String(row.site)===filter);
      root.querySelector('[data-life-cycles]').innerHTML = rows.map((row,i)=>
        chargeCycle(row,byId.get(row.site),i===0)).join('');
    }
    const select=root.querySelector('.life-filter');
    on(select,'change',()=>{
      filter=select.value;
      drawSites();
      drawCycles();
    });
    on(root,'click',e=>{
      const btn=e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.lifeSort) {
        sort=btn.dataset.lifeSort;
        root.querySelectorAll('[data-life-sort]').forEach(b=>{
          b.classList.toggle('active',b===btn);
          b.setAttribute('aria-pressed',String(b===btn));
        });
        drawSites();
      }
      if (btn.dataset.lifeSite) {
        filter=filter===btn.dataset.lifeSite?'all':btn.dataset.lifeSite;
        select.value=filter;
        drawSites();
        drawCycles();
        root.querySelector('.life-cycles').scrollIntoView({block:'start'});
        select.focus({preventScroll:true});
      }
    });
    drawSites();
    drawCycles();
  }

  function yearbook(data, root, reload) {
    const {year,current_year:current,summary:s,months,highlights:h,tracks,cities} = data;
    const available=s.drives+s.charges+s.updates+tracks>0;
    const chooser=`<div class="life-controls">
      <select class="life-year" aria-label="${t('选择年份','Choose year')}">
        ${yearOptions(current,year)}
      </select>
      ${available ? `<button type="button" class="j-btn" data-life-poster>${t('下载分享图','Save poster')} ↓</button>`:''}
    </div>`;
    const heading=`<div class="life-year-top"><div>
      <b>${t(`${year} 年度记录`,`${year} in review`)}</b>
      <p>${t('仅统计已结束的行程和充电，按开始日期归属。','Completed trips and charges by start date.')}</p>
      </div>${chooser}</div>`;
    const mount = html => {
      root.innerHTML = `<div class="j-stack life-wrap">${heading}${html}</div>`;
      on(root.querySelector('.life-year'),'change',e=>reload({year:Number(e.target.value)}));
    };
    if (!available) {
      mount(none(t('本年没有可供回顾的记录。','There are no entries to review for this year.')));
      return;
    }
    const top=Math.max(1,...months.map(x=>x.km||0));
    const monthWithMost=months.reduce((index,m,i)=>m.km>months[index].km?i:index,0);
    const yearText = t(`${s.days} 天出行，${s.drives} 段行程。`,`${s.drives} trips across ${s.days} driving days.`);
    const moments=[
      h.first && [t('这一年的第一次出发','First drive'),h.first],
      h.first_charge && [t('第一次充电','First charge'),h.first_charge],
      ...h.versions.map(v=>[t('记录到软件版本','Software observed'), v])
    ].filter(Boolean).sort((a,b)=>a[1].at.localeCompare(b[1].at));
    const records=[
      h.longest && [t('最远单程','Longest trip'),unit(h.longest.km,'km'),open('drives',h.longest.id,localDay(h.longest.day))],
      h.best_day && [t('走得最远的一天','Furthest day'),unit(h.day_km,'km'),localDay(h.best_day)],
      h.top_score && [t('最高驾驶评分','Best drive score'),t(`${h.top_score.score} 分`,`${h.top_score.score} pts`),open('drives',h.top_score.id,localDay(h.top_score.day))],
      h.scored && [t('平均驾驶评分','Average score'),t(`${fmt(h.avg_score)} 分`,`${fmt(h.avg_score)} pts`),
        t(`${h.scored} 段有评分`,`${h.scored} rated trips`)]
    ].filter(Boolean);
    mount(`<section class="life-cover">
        <div class="life-kicker">TESLA JOURNAL &nbsp; / &nbsp; ${year}</div>
        <div class="life-cover-grid">
          <div><strong>${fmt(s.km)} <small>km</small></strong><p>${esc(yearText)}</p></div>
          <dl><div><dt>${t('驾驶时间','Drive time')}</dt><dd>${minutes(s.drive_minutes)}</dd></div>
            <div><dt>${t('综合表显达成率','Range achievement')}</dt><dd class="${tone(s.achievement)}">${unit(s.achievement,'%')}</dd></div>
            <div><dt>${t('有效行程','Eligible trips')}</dt><dd>${s.rated_count} / ${s.drives}</dd></div></dl>
        </div>
      </section>
      <div class="j-metrics">
        ${stat(t('已确认城市','Known cities'),cities||'—','',t(`${data.districts} 个区县`,`${data.districts} districts`))}
        ${stat(t('充入电量','Energy added'),fmt(s.kwh),'kWh',kwhNote(s) || t(`${s.charges} 次充电`,`${s.charges} charges`))}
        ${stat(t('已记录电费','Recorded cost'),s.cost==null?'—':`¥${fmt(s.cost,2)}`,'',
          t(`${s.priced} / ${s.charges} 次有费用`,`${s.priced} of ${s.charges} priced`))}
        ${stat(t('车机曲目','Music tracks'),tracks||'—','',t('按已观察的歌名和歌手去重','Distinct recorded title and artist pairs'))}
      </div>
      <section class="j-panel">
        ${head(t('每月里程','Distance each month'),
          s.drives ? t(`${monthLabel(monthWithMost+1)} 驾驶里程最多，点击各月查看细分记录。`,
            `${monthLabel(monthWithMost+1)} had the most kilometres. Choose any month for details.`)
            : t('点击各月查看细分记录。','Choose a month for details.'))}
        <div class="life-bars">${months.map((m,i)=>{
          const label=`${monthLabel(i+1)} · ${unit(m.km,'km')}`;
          return `<button type="button" data-life-bar="${i}" title="${label}" aria-label="${label}">
            <span><i style="height:${100*(m.km||0)/top}%"></i></span>
            <b>${en?monthLabel(i+1):i+1}</b></button>`;
        }).join('')}</div>
        <div class="life-month-info" aria-live="polite"></div>
      </section>
      ${records.length ? `<section class="j-panel">
        ${head(t('驾驶成就','Personal highlights'),t('评分仅含已有有效评分的行程。','Scores include only rated trips.'))}
        <div class="life-records">${records.map(([name,value,detail])=>
          `<div><span>${esc(name)}</span><b>${esc(value)}</b><small>${detail}</small></div>`).join('')}</div>
      </section>`:''}
      ${moments.length ? `<section class="j-panel">
        ${head(t('车辆大事记','Milestones'))}
        <div class="life-moments">${moments.map(([label,event])=>
          `<div><time>${localDay(event.day)}</time><span>${esc(label)}</span>
            ${event.kind==='updates'?`<b>${esc(event.version||'—')}</b>`:
            open(event.kind,event.id,event.kind==='drives'?unit(event.km,'km'):unit(event.kwh,'kWh',2))}
          </div>`).join('')}</div>
      </section>`:''}
      <p class="life-note">${t('分享图只含汇总统计和月份，不包含车辆身份、精确日期、地点、行程名称或曲目。',
        'The poster contains only totals and months. It omits vehicle identifiers, exact dates, locations, trip names and tracks.')}</p>`);
    function showMonth(i) {
      const m=months[i];
      root.querySelectorAll('[data-life-bar]').forEach((btn,j)=>btn.setAttribute('aria-pressed',String(j===i)));
      root.querySelector('.life-month-info').innerHTML = `<b>${monthLabel(i+1)} · ${unit(m.km,'km')}</b>
        <span>${t(`${m.drives} 段行程`,`${m.drives} trips`)}</span>
        <span>${minutes(m.drive_minutes)}</span>
        <span>${t(`${m.charges} 次充电`,`${m.charges} charges`)} · ${unit(m.kwh,'kWh')}</span>`;
    }
    showMonth(monthWithMost);
    on(root, 'click', e=>{
      const btn=e.target.closest('button');
      if (!btn) return;
      if (btn.dataset.lifeBar != null) showMonth(Number(btn.dataset.lifeBar));
      if (btn.hasAttribute('data-life-poster')) {
        btn.disabled=true;
        savePoster(data).catch(()=>toast(t('分享图生成失败，请重试。','Could not save the poster. Please retry.')))
          .finally(()=>{btn.disabled=false;});
      }
    });
  }

  async function savePoster({year,summary:s,months,cities,highlights:h}) {
    // Deliberately draw a small allowlist of aggregate values. Never screenshot the dashboard.
    const canvas=document.createElement('canvas');
    canvas.width=1080;
    canvas.height=1440;
    const ctx=canvas.getContext('2d');
    const black='#132033', grey='#52647c', green='#007a61';
    const text=(value,x,y,size,{weight=500,color=black,width=900}={})=>{
      ctx.fillStyle=color;
      ctx.font=`${weight} ${size}px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif`;
      ctx.fillText(String(value),x,y,width);
    };
    ctx.fillStyle='#f3f6fa';
    ctx.fillRect(0,0,1080,1440);
    const gradient=ctx.createLinearGradient(0,0,1080,510);
    gradient.addColorStop(0,'#121a26');
    gradient.addColorStop(1,'#364e6f');
    ctx.fillStyle=gradient;
    ctx.fillRect(0,0,1080,490);
    ctx.fillStyle='#eb454a';
    ctx.fillRect(72,76,15,29);
    text('TESLA JOURNAL',106,102,30,{color:'#fff',weight:700});
    text(year,860,104,47,{color:'#fff',weight:600,width:146});
    text(t('这一年，我开了','My year on the road'),70,218,40,{color:'#c1d2e4'});
    text(unit(s.km,'km'),62,350,117,{color:'#fff',weight:700,width:940});
    text(t(`${s.days} 天出行    /    ${s.drives} 段行程`,`${s.drives} trips   /   ${s.days} days on the road`),
      74,429,34,{color:'#e6f0ff'});
    const stats=[
      [t('驾驶时间','Drive time'),minutes(s.drive_minutes)],
      [t('已确认城市','Known cities'),cities||'—'],
      [t('最远单程','Longest trip'),unit(h.longest?.km,'km')],
      [t('综合表显达成率','Range achievement'),unit(s.achievement,'%')],
      [t('充电次数','Charge sessions'),s.charges],
      [t('已记录充入电量','Recorded energy added'),unit(s.kwh,'kWh')]
    ];
    stats.forEach(([label,value],i)=>{
      const x=72+482*(i%2), y=576+137*Math.floor(i/2);
      text(label,x,y,30,{color:grey,width:425});
      const color=i===3 && s.achievement!=null ? (s.achievement>=100?green:'#b02934') : black;
      text(value,x,y+58,49,{color,weight:650,width:438});
    });
    text(t('每月里程 · km','Monthly distance · km'),72,1000,31,{weight:650});
    const max=Math.max(1,...months.map(m=>m.km||0));
    months.forEach((m,i)=>{
      const h=210*(m.km||0)/max, x=72+i*79;
      ctx.fillStyle=h===210?'#e33b42':'#54799e';
      ctx.fillRect(x,1268-h,52,h);
      text(pad(i+1),82+79*i,1315,25,{color:grey});
    });
    ctx.fillStyle='#c8d0da';
    ctx.fillRect(72,1268,921,2);
    text(t('仅统计已结束的行程与充电','Completed drives and charges only'),72,1394,24,{color:grey});
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    if (!blob) throw new Error('Canvas export failed');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download=`Tesla-Journal-${year}.png`;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }

  function render(view, data, root, reload) {
    destroy();
    controller=new AbortController();
    const renderers={calendar,places,stations,yearbook};
    renderers[view](data,root,reload);
  }
  window.JournalLife={render,destroy};
})();
