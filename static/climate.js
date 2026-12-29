/* Measured environmental context is separate from the accessory estimate. */
(() => {
  'use strict';
  const english = document.documentElement.lang === 'en';
  const t = (zh,en) => english ? en : zh;
  const n = (value,digits=1) => Number.isFinite(value) ? value.toFixed(digits) : '—';
  const signed = (value,digits=1) => (value > 0 ? '+' : '') + n(value,digits);
  const format = new Intl.DateTimeFormat(english ? 'en-GB' : 'zh-CN',{
    timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false
  });
  const time = at => at && Number.isFinite(Date.parse(at)) ? format.format(new Date(at)) : '—';

  function temperatures(ctx) {
    const env = ctx.environment;
    const stats = [];
    if (env) {
      stats.push([t('车内温度','Cabin'),n(env.inside_c)+' °C'],
        [t('车外温度','Outside'),n(env.outside_c)+' °C'],
        [t('车内 − 车外','Inside − outside'),signed(env.difference_c)+' °C']);
    }
    if (ctx.conditioning_samples) stats.push([t('预调节标志为开 / 有效帧','Preconditioning flag on / frames'),
      n(ctx.conditioning_frames,0) + ' / ' + n(ctx.conditioning_samples,0)]);
    if (!stats.length) return '';
    return `<div class="jc-stats">${stats.map(([name,value]) =>
      `<div><span>${name}</span><strong>${value}</strong></div>`).join('')}</div>`;
  }

  function changes(ctx) {
    if (!ctx.segments?.length) return `<p class="j-muted">${t('暂未连续记录到空调开启期间的车内温度变化。',
      'No continuous cabin temperature readings while climate control was on.')}</p>`;
    const shown = n(ctx.segments.length,0), total = n(ctx.segment_count,0);
    const title = t(`实测温变 · 最近 ${shown} / ${total} 段`,`Observed changes · Latest ${shown} of ${total}`);
    const counts = t(`全部片段中升温 ${n(ctx.warming,0)} 段，降温 ${n(ctx.cooling,0)} 段，按至少 1 °C 的温变统计。`,
      `Across all intervals, ${n(ctx.warming,0)} warmed and ${n(ctx.cooling,0)} cooled by at least 1 °C.`);
    return `<div class="jc-caption"><h3>${title}</h3><span class="j-muted">${counts}</span></div>
      <ul class="jc-changes">${ctx.segments.map(item => {
        const kind = item.change_c >= 1 ? 'warm' : item.change_c <= -1 ? 'cool' : '';
        return `<li><time>${time(item.start)}</time>
          <span>${n(item.seconds/60)} min · ${n(item.readings,0)} ${t('帧','samples')}</span>
          <span>${n(item.initial_c)} → ${n(item.final_c)} °C</span>
          <b class="${kind}">${signed(item.change_c)} °C</b></li>`;
      }).join('')}</ul>
      <p class="j-muted">${t('仅取空调开启期间的真实车内温度，首末读数间隔至少 1 分钟，相邻读数间隔不超过 3 分钟。时长仅覆盖可观察的温变过程。',
        'Uses measured cabin temperatures while climate control was on. Each interval spans at least one minute, with gaps up to three minutes. Times cover only the observed readings.')}</p>`;
  }

  function powerReference(power) {
    if (!power) return '';
    const pair = power.match;
    const details = pair ? `<p class="j-muted">${t('相近车外温度 ','Outside temperature ')}${n(pair.low_c)}–${n(pair.high_c)} °C</p>
      <div class="jc-stats">${['on','off'].map(state =>
        `<div><span>${state==='on'?t('空调开启','Climate on'):t('空调关闭','Climate off')}</span>
          <strong>${n(pair[state+'_kw'],2)} kW</strong>
          <small>${n(pair[state+'_days'],0)} ${t('天','days')} · ${n(pair[state+'_frames'],0)} ${t('帧','frames')}</small></div>`).join('')}
        <div><span>${t('开启 − 关闭','On − off')}</span><strong>${signed(pair.difference_kw,2)} kW</strong></div>
      </div>
      <p class="j-muted">${t(`开启组采样在空调上报开启状态后 ${n(pair.after_on_s[0],0)}–${n(pair.after_on_s[1],0)} 秒，可能集中在初始调温阶段。整车功率还受其他负载影响，差值不能代表空调独立功率，未计入副耗电估算。`,
        `Readings in the on group came ${n(pair.after_on_s[0],0)}–${n(pair.after_on_s[1],0)} seconds after a climate-on report, often during initial temperature adjustment. Other loads also affect total power. This difference is excluded from the AC energy estimate.`)}</p>`
      : `<p class="j-muted">${t(`合格驻车功率采样共 ${n(power.on_frames,0)} 帧空调开启、${n(power.off_frames,0)} 帧关闭。相近气温下两组样本尚不足以比较。`,
          `Qualifying parked readings include ${n(power.on_frames,0)} with climate on and ${n(power.off_frames,0)} with it off. Too few comparable readings at similar temperatures.`)}</p>`;
    return `<div class="jc-power"><h3>${t('驻车整车功率参考','Whole-vehicle power while parked')}</h3>${details}
      <p class="j-muted">${t('仅比较 P 挡、零车速、未插枪、电池加热和预调节标志均关闭时的读数，排除观测到空调切换后的 15 秒。以实测电流和 90 秒内的电压计算，状态有效期为 2 分钟。车外温差不超过 3 °C 的两组各需至少 3 天、5 帧，先取每天中位数再取跨日中位数。',
        'Uses fresh discharging or zero current and voltage up to 90 seconds old. Park, zero speed, unplugged, battery heating off and preconditioning disabled must be confirmed within two minutes. Excludes the first 15 seconds after observed transitions. Each group needs five frames from at least three days within 3 °C. Each date contributes its median.')}</p>
      </div>`;
  }

  function render(ctx) {
    if (!ctx || (!ctx.environment && !ctx.conditioning_samples && !ctx.segment_count &&
        !ctx.power?.on_frames && !ctx.power?.off_frames)) return '';
    const frames = ctx.environment?.frames;
    const copy = frames ? t(`温度与温差分别取 ${n(frames,0)} 组同帧读数的中位数。`,
        `Temperatures and differences are separate medians from ${n(frames,0)} simultaneous readings.`) : '';
    const signal = ctx.conditioning_samples ? t('预调节按状态帧统计，不能换算为启动次数。',
      ' Preconditioning counts reported frames. Activation counts remain unknown.') : '';
    return `<section class="j-panel jc-context"><div class="j-head"><div>
      <h2>${t('空调与实测温度','Climate and measured temperatures')}</h2>
      <p>${copy}${signal}</p></div></div>
      ${temperatures(ctx)}${changes(ctx)}${powerReference(ctx.power)}</section>`;
  }
  window.JournalClimate = {render};
})();
