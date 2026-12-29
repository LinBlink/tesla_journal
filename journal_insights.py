"""Read-only driving history queries, Beijing calendar reports and AI evidence.

Natural-language dates select bounded parameters for fixed SQL statements.
Model responses are never interpreted as SQL, filters, record IDs or links.
"""
import calendar
import hashlib
import json
import math
import re
from bisect import bisect_left
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from itertools import groupby
from statistics import median
from zoneinfo import ZoneInfo

from comfort import comfort_report
from journal_energy import (CHARGING_OVERLAP, achievement, by_drive, combine, drive_energy, km_between,
                            parking, range_totals, trips)


ZONE = ZoneInfo('Asia/Shanghai')
DRIVE_SCORE_PREFIX = 'v10|'
DAY = timedelta(days=1)
FIRST_DAY = date(2000, 1, 1)
PERIODS = ('day', 'week', 'month')
POWER_FIELDS = ('discharge_kwh', 'regen_kwh', 'net_kwh', 'coverage_pct', 'kwh_per_100km',
                'distance_km', 'samples')


def free_model(model):
    return model == 'openrouter/free' or model.endswith(':free')


def speed_change(before, after, seconds):
    """The score and hotspot search must agree on valid intervals and thresholds."""
    if not 1 <= seconds <= 15:
        return None, None
    delta = float(after) - float(before)
    rate = delta / seconds / 3.6
    if delta <= -15 and rate <= -2:
        return '强减速', rate
    if delta >= 15 and rate >= 1.8:
        return '急加速', rate
    return None, rate


def as_utc(local):
    return local.replace(tzinfo=ZONE).astimezone(timezone.utc).replace(tzinfo=None)


def as_local(utc):
    return utc.replace(tzinfo=timezone.utc).astimezone(ZONE).replace(tzinfo=None)


def midnight(day):
    return datetime.combine(day, datetime.min.time())


def shift_month(day, step):
    year, month = divmod(day.year * 12 + day.month - 1 + step, 12)
    month += 1
    return day.replace(year=year, month=month, day=min(day.day, calendar.monthrange(year, month)[1]))


@dataclass(frozen=True)
class Window:
    """Local start inclusive, local end exclusive. SQL receives naive UTC."""
    start: datetime
    end: datetime

    @property
    def bounds(self):
        return as_utc(self.start), as_utc(self.end)

    @property
    def label(self):
        if self.start == self.end:
            return self.start.strftime('%Y-%m-%d %H:%M')
        if self.start.time() == self.end.time() == datetime.min.time():
            left = self.start.strftime('%Y-%m-%d')
            right = (self.end - DAY).strftime('%Y-%m-%d')
            return left if left == right else f'{left} – {right}'
        left = self.start.strftime('%Y-%m-%d %H:%M')
        right = self.end.strftime('%H:%M' if self.start.date() == self.end.date() else '%Y-%m-%d %H:%M')
        return f'{left} – {right}'


def calendar_window(period, anchor):
    if period == 'day':
        start, end = anchor, anchor + DAY
    elif period == 'week':
        start = anchor - DAY * anchor.weekday()
        end = start + DAY * 7
    elif period == 'month':
        start = anchor.replace(day=1)
        end = shift_month(start, 1)
    elif period == 'year':
        start = anchor.replace(month=1, day=1)
        end = start.replace(year=start.year + 1)
    elif period == 'quarter':
        start = anchor.replace(month=(anchor.month - 1) // 3 * 3 + 1, day=1)
        end = shift_month(start, 3)
    else:
        raise ValueError('无效的时间范围')
    return Window(midnight(start), midnight(end))


def comparable(period, current, now):
    prior = calendar_window(period, (current.start - DAY).date())
    if now < current.end:
        elapsed = max(timedelta(), now - current.start)
        return Window(current.start, current.start + elapsed), Window(prior.start, min(prior.end, prior.start + elapsed))
    return current, prior


def rounded(value, places=2):
    if value is not None and math.isfinite(float(value)):
        return round(float(value), places)
    return None


def _total(rows, field):
    values = [float(r[field]) for r in rows if r[field] is not None]
    return rounded(sum(values)) if values else None


def _power_summary(raw):
    return {key: rounded(raw.get(key), 3) for key in POWER_FIELDS}


def trip_energy(c, car, drive_id):
    return _power_summary(drive_energy(c, car, drive_id))


def _parking_summary(c, car, window):
    raw = parking(c, car, *window.bounds)
    return {key: rounded(raw.get(key), 2) for key in ('total_loss_km', 'total_hours', 'count', 'measured_count')}


def trip_rows(c, car, window):
    rows = trips(c, car, *window.bounds)
    if not rows:
        return []
    keys = [f"drive:{d['id']}" for d in rows if d['distance'] >= 5]
    scores = {r['scope_key']: r['drive_score'] for r in c.execute('''
        SELECT scope_key,drive_score FROM ai_insights
        WHERE car_id=%s AND scope_key=ANY(%s) AND data_signature LIKE %s
          AND (drive_score=100 OR nullif(btrim(drive_deductions),'') IS NOT NULL)
    ''', (car, keys, DRIVE_SCORE_PREFIX + '%'))} if keys else {}
    for row in rows:
        row['rated_pct'] = achievement(row)
        row['score'] = scores.get(f"drive:{row['id']}") if row['rated_pct'] is not None else None
        if row['duration_min'] is None:
            row['duration_min'] = max(0, (row['end_date'] - row['start_date']).total_seconds() / 60)
    return rows[::-1]


def charge_rows(c, car, window):
    return c.execute('''
        SELECT id,start_date,end_date,duration_min,charge_energy_added,cost,start_battery_level,end_battery_level
        FROM charging_processes
        WHERE car_id=%s AND start_date>=%s AND start_date<%s AND end_date IS NOT NULL
        ORDER BY start_date DESC,id DESC
    ''', (car, *window.bounds)).fetchall()


def aggregate(drives, charges):
    valid = range_totals(drives)
    scores = [d['score'] for d in drives if d['score'] is not None]
    return {
        'drive_count': len(drives),
        'distance_km': _total(drives, 'distance') or 0,
        'minutes': _total(drives, 'duration_min') or 0,
        'speed_max': rounded(max((d['speed_max'] for d in drives if d['speed_max'] is not None), default=None), 1),
        'rated_count': valid['valid'],
        'rated_pct': rounded(valid['combined_pct'], 1),
        'mean_score': rounded(sum(scores) / len(scores), 1) if scores else None,
        'score_count': len(scores),
        'eligible_count': sum(d['distance'] >= 5 for d in drives),
        'charge_count': len(charges),
        'charge_kwh': _total(charges, 'charge_energy_added'),
        'charge_known': sum(d['charge_energy_added'] is not None for d in charges),
        'cost': _total(charges, 'cost'),
        'cost_known': sum(d['cost'] is not None for d in charges),
    }


def _entry(row, kind):
    return {
        'kind': kind, 'id': row['id'], 'at': as_local(row['start_date']).strftime('%Y-%m-%d %H:%M'),
        'minutes': rounded(row['duration_min'], 1), 'distance': rounded(row.get('distance')),
        'rated_pct': rounded(row.get('rated_pct'), 1), 'score': row.get('score'),
        'charge_kwh': rounded(row.get('charge_energy_added')),
    }


def _period_facts(c, car, window, *, entries=False):
    drives, charges = trip_rows(c, car, window), charge_rows(c, car, window)
    facts = aggregate(drives, charges)
    if drives:
        facts['power'] = _power_summary(combine(by_drive(c, car, drives).values()))
    facts['parking'] = _parking_summary(c, car, window) if window.end > window.start else {}
    if not entries:
        return facts
    items = [_entry(r, 'drives') for r in drives] + [_entry(r, 'charging') for r in charges]
    return facts, sorted(items, key=lambda r: (r['at'], r['id']), reverse=True)


def report_findings(current, prior):
    """Use absolute changes and require enough observations for comparisons."""
    notes = []
    if min(current['rated_count'], prior['rated_count']) >= 3:
        change = round(current['rated_pct'] - prior['rated_pct'], 1)
        if abs(change) >= 10:
            notes.append({'kind': 'rated', 'delta': change})
    if min(current['score_count'], prior['score_count']) >= 3:
        change = round(current['mean_score'] - prior['mean_score'], 1)
        if abs(change) >= 5:
            notes.append({'kind': 'score', 'delta': change})
    now_park, old_park = current.get('parking') or {}, prior.get('parking') or {}
    rates = []
    for p in (now_park, old_park):
        if ((p.get('measured_count') or 0) >= 3 and p['measured_count'] == p['count']
                and (p.get('total_hours') or 0) >= 6 and p.get('total_loss_km') is not None):
            rates.append(p['total_loss_km'] / p['total_hours'])
    if len(rates) == 2 and rates[0] >= max(.2, rates[1] * 1.3) and rates[0] - rates[1] >= .1:
        notes.append({'kind': 'park', 'delta': round(rates[0] - rates[1], 2)})
    if current['eligible_count'] > current['score_count']:
        notes.append({'kind': 'unscored', 'count': current['eligible_count'] - current['score_count']})
    if current['drive_count'] and ((current.get('power') or {}).get('coverage_pct') or 0) < 80:
        notes.append({'kind': 'partial'})
    return notes


def report(c, car, view, start, end, q, *, now=None):
    """Calendar report, independent of the dashboard's rolling date selector."""
    now = now or datetime.now(ZONE).replace(tzinfo=None)
    today = now.date()
    period = q.get('period', ['week'])[0]
    language = 'en' if q.get('lang') == ['en'] else 'zh'
    anchor = date.fromisoformat(q.get('date', [today.isoformat()])[0])
    if period not in PERIODS or not FIRST_DAY <= anchor <= today:
        raise ValueError('无效的报告日期')
    full = calendar_window(period, anchor)
    window, prior = comparable(period, full, now)
    current, entries = _period_facts(c, car, window, entries=True)
    previous = _period_facts(c, car, prior)
    findings = report_findings(current, previous)
    origin = full.start.date().isoformat()
    scope = f'report:{car}:{period}:{origin}:{language}'
    digest = {'scope': scope, 'current': current, 'previous': previous, 'findings': findings,
              'partial_period': window.end < full.end}
    # Exclude the changing clock labels so an ongoing report can reuse its text.
    signature = 'report-v1|' + hashlib.sha256(json.dumps(digest, sort_keys=True).encode()).hexdigest()
    return {
        **digest, 'signature': signature, 'period': period, 'date': anchor.isoformat(),
        'today': today.isoformat(), 'first_date': origin, 'days': (full.end - full.start).days,
        'before': (full.start.date() - DAY).isoformat() if full.start.date() > FIRST_DAY else None,
        'after': full.end.date().isoformat() if full.end.date() <= today else None,
        'label': window.label, 'prior_label': prior.label, 'entries': entries,
    }


def report_spec(c, car, scope):
    match = re.fullmatch(r'report:(\d+):(day|week|month):(\d{4}-\d{2}-\d{2}):(zh|en)', scope)
    if not match or match.group(1) != str(car):
        raise ValueError('无效的用车报告')
    _, period, anchor, lang = match.groups()
    data = report(c, car, 'reports', None, None, {'period': [period], 'date': [anchor], 'lang': [lang]})
    if data['scope'] != scope or not (data['current']['drive_count'] or data['current']['charge_count']
                                     or data['current']['parking'].get('measured_count')):
        raise ValueError('当前时间段暂无可解读记录')
    payload = {k: data[k] for k in ('label', 'prior_label', 'current', 'previous', 'findings', 'partial_period')}
    names = {'day': '日报', 'week': '周报', 'month': '月报'}
    title = f'Driving report · {anchor}' if lang == 'en' else f'用车{names[period]} · {anchor}'
    return title, json.dumps(payload, ensure_ascii=False), data['signature'], lang


def report_prompt(lang):
    return (
        'Write in English. Use at most 90 words. ' if lang == 'en' else '请使用简体中文，控制在 160 字以内。'
    ) + (
        '按所给期间与上期的统计写一段用车报告。先指出一项最值得留意的变化，然后给出与数据匹配的建议。'
        '只使用已记录的事实，勿虚构原因、驾驶责任、实时路况或故障。缺失数字代表未知。'
        'rated_pct 指累计里程除以累计表显消耗的百分比。power 数值仅为覆盖部分的电池端估算，'
        '禁止把缺采样当作零或把停车时表显变化直接当作实际耗电。样本少、覆盖不足时说明局限。'
        '不要输出标题、表格、引用或链接。'
    )


# Dated questions are routed to a small allow-list of statistics. Unknown
# phrasing falls back to normal chat instead of inventing a date or a filter.
_NUM = r'(?:\d{1,4}|[一二两三四五六七八九十百零]{1,6})'
_DATES = re.compile(
    rf'(?:最近|近|过去|过去的|前面)(?:这)?{_NUM}个?(?:天|日|周|星期|月|年)'
    rf'|(?:last|past)\s+{_NUM}\s+(?:day|week|month|year)s?\b'
    r'|(?:(?:\d{4}年|今年|去年|前年))?\d{1,2}月(?:\d{1,2}[日号]?)?'
    r'|(?<!\d)\d{4}[-./]\d{1,2}(?:[-./]\d{1,2})?(?!\d)'
    r'|(?<!\d)\d{4}年|(?<!\d)\d{1,2}[日号]'
    r'|(?:本|这|上|上上)?(?:周|星期)[一二三四五六日天末](?!共)'
    r'|(?:本|这|上|上上)个?(?:星期|周|月|季度)|(?:今|去|前|本|这)年'
    r'|今天|今日|昨天|昨日|前天|前日|昨晚|今早|今晚|本日|本季度|冬[天季]|夏[天季]'
    r'|(?:this|last)\s+(?:day|week|month|quarter|year)\b|today\b|yesterday\b'
    r'|所有历史|全部历史|全部时间|全程历史|有记录以来|提车以来|至今|总共|一共|累计|历史上|all time\b',
    re.I,
)
_COUNT = re.compile(rf'(?:最近|近|过去|上|前)的?这?({_NUM})?个?(?:次|段|趟)|(?:last|latest)\s+(\d+)?\s*(?:trips?|drives?|charges?)\b', re.I)
_TOPICS = {
    'drive': r'行程|路程|里程|行驶|跑了|开了|开车|驾驶|车速|公里|车程|趟|通勤|目的地|去[过了]|trip|driv|mileag|kilomet|\bkm\b',
    'rated': r'达成|表显|续航兑现|rated range|range (?:efficiency|achievement)',
    'score': r'评分|打分|驾驶分|得分|最高分|最低分|score',
    'charge': r'充[了过入满电多少几]|补能|电费|费用|charg(?:e|ing)|cost',
    'power': r'能耗|电耗|耗电|用电|回收|放电|费电|省电|百公里|消耗|净电|用了多少电|energy|regen|consumption',
    'parking': r'驻车|停车|停放|掉电|哨兵|park(?:ing|ed)|phantom drain',
    'comfort': r'空调|暖风|制冷|座椅|方向盘加热|除霜|副耗电|hvac|\bac\b|comfort|seat heat|air condition',
}
_ADVICE = re.compile(r'为什么|原因|建议|分析|解读|改善|表现|怎么样|改进|如何|why|advice|analyse|analyze|improve', re.I)
_QUERY = re.compile(r'多少|几[次公里天趟度段]|哪[个次段趟天些]|最[多少长短远低高快慢费省好差]|统计|总计|合计|累计|排行|异常掉电|掉电异常|how (?:much|many|far|long)|which|highest|lowest|most|total', re.I)
_RANK = re.compile(r'哪[个次段趟]|最[多长远高快费好少短低慢省差]|排行|排名|highest|lowest|longest|farthest|fastest|most|best|worst', re.I)


def _num(text):
    if text.isdigit():
        return int(text)
    total = part = 0
    for letter in text.replace('两', '二'):
        if letter in '十百':
            total += (part or 1) * (100 if letter == '百' else 10)
            part = 0
        else:
            part = '零一二三四五六七八九'.index(letter)
    return total + part


def _token_window(token, now, reference):
    today = now.date()
    lookup = {'today': '今天', 'yesterday': '昨天', 'last day': '昨天', 'this day': '今天',
              'this week': '本周', 'last week': '上周', 'this month': '本月', 'last month': '上月',
              'this quarter': '本季度', 'last quarter': '上季度', 'this year': '今年', 'last year': '去年'}
    token = lookup.get(token.lower(), token.lower())
    rolling = re.fullmatch(rf'(?:最近|近|过去的?|前面|past|last)\s*这?({_NUM})个?\s*(天|日|周|星期|月|年|days?|weeks?|months?|years?)', token)
    if rolling:
        n, unit = _num(rolling[1]), rolling[2]
        if n < 1:
            raise ValueError('查询天数必须为正')
        end = today + DAY
        if unit in ('天', '日', 'day', 'days', '周', '星期', 'week', 'weeks'):
            start = end - DAY * n * (7 if unit in ('周', '星期', 'week', 'weeks') else 1)
        else:
            start = shift_month(end, -n * (12 if unit in ('年', 'year', 'years') else 1))
        return Window(midnight(start), midnight(end))
    if token in ('今天', '今日', '本日', '昨天', '昨日', '前天', '前日'):
        return calendar_window('day', today - DAY * {'今': 0, '本': 0, '昨': 1, '前': 2}[token[0]])
    if token in ('昨晚', '今早', '今晚'):
        base = midnight(today - DAY if token == '昨晚' else today)
        if token == '今早':
            return Window(base + timedelta(hours=5), base + timedelta(hours=12))
        return Window(base + timedelta(hours=18), min(now, base + timedelta(hours=30)))
    relative = re.fullmatch(r'(本|这|上|上上)?个?(星期|周|月|季度)([一二三四五六日天末])?', token)
    if relative:
        n = {'上': 1, '上上': 2}.get(relative[1], 0)
        if relative[2] in ('周', '星期'):
            week = calendar_window('week', today - DAY * (7 * n))
            if relative[3] == '末':
                return Window(week.start + DAY * 5, week.end)
            if relative[3]:
                day = '一二三四五六日'.index(relative[3].replace('天', '日'))
                return calendar_window('day', week.start.date() + DAY * day)
            return week
        quarterly = relative[2] == '季度'
        return calendar_window('quarter' if quarterly else 'month', shift_month(today, -n * (3 if quarterly else 1)))
    if token[0] in '冬夏':
        month = 12 if token[0] == '冬' else 6
        start = date(today.year - int(today.month < month), month, 1)
        return Window(midnight(start), midnight(shift_month(start, 3)))
    if re.fullmatch(r'(?:\d{4}|[今去前本这])年', token):
        year = int(token[:-1]) if token[0].isdigit() else today.year - {'去': 1, '前': 2}.get(token[0], 0)
        return calendar_window('year', date(year, 1, 1))
    explicit = re.fullmatch(r'(?:(\d{4}|[今去前])(?:年|[./-]))?(\d{1,2})(?:(?:月|[./-])(\d{1,2})?[日号]?)?', token)
    if explicit:
        year = explicit[1]
        year = (int(year) if year.isdigit() else today.year - '今去前'.index(year)) if year else reference.year
        anchor = date(year, int(explicit[2]), int(explicit[3] or 1))
        return calendar_window('day' if explicit[3] else 'month', anchor)
    if re.fullmatch(r'\d{1,2}[日号]', token):
        return calendar_window('day', reference.replace(day=int(token[:-1])))
    return Window(midnight(FIRST_DAY), midnight(today + DAY))


def question_windows(text, now):
    """Return one custom interval or two comparison intervals in Beijing time."""
    text = re.sub(r'([一二两三四五六七八九十]{1,3})(?=[月日号])', lambda m: str(_num(m[0])), text)
    tokens = list(_DATES.finditer(text))
    all_words = ('总共', '一共', '累计', '历史上', '至今', 'all time')
    specifics = [m for m in tokens if m[0].lower() not in all_words]
    if specifics:
        tokens = specifics
    if not tokens:
        if re.search(r'上半年|下半年|周末|工作日|礼拜|季度|小时内|年前|个月前|天前|[一二三四五六七八九十]+月', text):
            raise ValueError('请给出明确的查询日期')
        recent = ('最近' in text or '近期' in text) and not _COUNT.search(text)
        first = _token_window('最近30天' if recent else '有记录以来', now, now.date())
        return [Window(first.start, now)]
    if len(tokens) > 2:
        raise ValueError('请一次查询一个范围或比较两个时段')
    first = _token_window(tokens[0][0], now, now.date())
    windows = [first]
    if len(tokens) == 2:
        join = text[tokens[0].end():tokens[1].start()]
        is_range = bool(re.fullmatch(r'\s*(?:到|至|~|～|—|–|-|through|to)\s*', join, re.I))
        other = _token_window(tokens[1][0], now, first.start.date() if is_range else now.date())
        windows = [Window(first.start, other.end)] if is_range else [first, other]
    elif re.search(r'以来|至今|到现在|到今天|since', text, re.I):
        windows = [Window(first.start, midnight(now.date() + DAY))]
    elif re.search(r'同比|环比|上期', text):
        days = (first.end - first.start).days
        months = 12 if '同比' in text or days >= 365 else 3 if days >= 89 else 1 if days >= 28 else 0
        past = Window(shift_month(first.start, -months), shift_month(first.end, -months)) if months else Window(first.start - DAY * days, first.start)
        windows.append(past)
    if any(w.end <= w.start or w.start.date() < FIRST_DAY or w.start > now for w in windows):
        raise ValueError('请检查日期是否有效、起止顺序是否正确')
    if len(windows) == 2 and (re.search(r'同期|同比|环比|上期', text) or windows[0].end > now):
        left, right = windows
        if left.start <= now < left.end and left.start > right.start:
            windows = [Window(left.start, now), Window(right.start, min(right.end, right.start + (now-left.start)))]
    return [Window(w.start, min(w.end, now)) for w in windows]

def _fmt(value, digits=2):
    if value is None:
        return '—'
    result = f"{float(value):,.{digits}f}"
    return result.rstrip('0').rstrip('.') if digits else result


def _ref(kind, row):
    return {'kind': kind, 'id': int(row['id'])}


def _known(count, n):
    return f'（已记录 {count}/{n} 次）' if count < n else ''


def _energy_text(facts, en=False):
    if en:
        if facts.get('net_kwh') is None:
            return 'Insufficient power samples to estimate driving energy.'
        result = (f"Estimated over {_fmt(facts.get('coverage_pct'), 1)}% of driving time · "
                  f"discharged **{_fmt(facts.get('discharge_kwh'))} kWh**, "
                  f"regenerated **{_fmt(facts.get('regen_kwh'))} kWh**, "
                  f"net **{_fmt(facts['net_kwh'])} kWh**.")
        if facts.get('kwh_per_100km') is not None:
            result += f" About {_fmt(facts['kwh_per_100km'])} kWh/100 km."
        return result
    if facts.get('net_kwh') is None:
        return '有效功率样本不足，无法估算行驶耗电。'
    message = (f"功率采样覆盖 {_fmt(facts.get('coverage_pct'), 1)}%，"
               f"覆盖时段估算放电 **{_fmt(facts.get('discharge_kwh'))} kWh**、"
               f"回收 **{_fmt(facts.get('regen_kwh'))} kWh**、"
               f"净耗电 **{_fmt(facts['net_kwh'])} kWh**。")
    if facts.get('kwh_per_100km') is not None:
        message += f"按行驶里程折合约 {_fmt(facts['kwh_per_100km'])} kWh/100 km。"
    else:
        message += '未折算为全程百公里电耗。'
    return message


def _comfort_text(c, car, window, text, en=False):
    data = comfort_report(c, car, *window.bounds, event_limit=1)
    filters = []
    for match, prefix in ((r'空调|暖风|制冷|hvac|\bac\b|air condition', 'hvac'), (r'座椅|seat heat', 'seat_'),
                          (r'座椅通风', 'fan_'), (r'方向盘', 'wheel'), (r'除霜', 'rear_defrost')):
        if re.search(match, text, re.I):
            filters.append(prefix)
    if 'fan_' in filters and '加热' not in text:
        filters.remove('seat_')
    if 'seat_' in filters:
        for name, location in [('主驾', 'fl'), ('副驾', 'fr'), ('左后', 'rl'), ('右后', 'rr'), ('后排', 'r')]:
            if name in text:
                filters[filters.index('seat_')] = 'seat_' + location
                break
    devices = [e for e in data['equipment'] if not filters or e['key'].startswith(tuple(filters))]
    observed = [e for e in devices if e['energy_kwh'] is not None]
    if not observed:
        return ('Insufficient samples to determine device duration or range impact.' if en else
                '未取得能确认持续时长的设备采样，耗电与续航影响未知。')
    energy = [sum(e['energy_kwh'][i] for e in observed) for i in (0, 1)]
    if not filters:
        energy = data['energy_kwh']
    if not energy or (not energy[1] and any(e['active_seconds'] is None for e in devices)):
        return 'Only isolated observations. Energy is unknown.' if en else '设备仅有零散开关记录，无法可靠估算耗电。'
    km = [v/data['kwh_per_km'] for v in energy]
    if en:
        return (f"Estimated **{_fmt(energy[0], 3)}–{_fmt(energy[1], 3)} kWh**, equivalent to "
                f"**{_fmt(km[0])}–{_fmt(km[1])} km** of rated range. Only observed intervals are included.")
    elapsed = ''
    if len(observed) == 1:
        elapsed = f"可确认的开启时间约 {_fmt(observed[0]['active_seconds']/60, 1)} 分钟。"
    return (f"{elapsed}已覆盖时段估算耗电 **{_fmt(energy[0], 3)}–{_fmt(energy[1], 3)} kWh**，"
            f"约合表显续航 **{_fmt(km[0])}–{_fmt(km[1])} km**。无独立电表，缺采样时间未计入。")


def _parking_answer(c, car, window, text, en, count=None):
    facts = parking(c, car, *window.bounds)
    rows = facts['rows'][:count]
    measured_rows = [p for p in rows if p['loss_km'] is not None]
    unusual = [s for s in measured_rows if s.get('unusual')]
    candidates = unusual or sorted(measured_rows, key=lambda s: s['loss_km'], reverse=True)
    refs = [_ref(r['kind'], r) for r in candidates[:3] if r.get('kind') in ('drives','charging') and r.get('id')]
    if count:
        facts = {'count': len(rows), 'measured_count': len(measured_rows),
                 'total_loss_km': sum(p['loss_km'] for p in measured_rows),
                 'total_hours': sum(p['hours'] for p in measured_rows)}
    measured = int(facts.get('measured_count') or 0)
    count = int(facts.get('count') or 0)
    if not count:
        return ('No identifiable parking stops.' if en else '该时段没有可识别的驻车记录。'), []
    if not measured or facts['total_loss_km'] is None:
        return ('Missing start or end range. Drain is unknown.' if en else
                f'共 {count} 段驻车，缺少有效的表显起止读数，掉电未知。'), []
    hours = _fmt(facts['total_hours'])
    loss = facts['total_loss_km']
    change = _fmt(abs(loss))
    if en:
        message = (f"{measured}/{count} parking stops with readings · {hours} h. Rated range "
                   f"{'decreased' if loss >= 0 else 'increased'} by **{change} km**. "
                   'Temperature can also affect this value. Sentry use is not separately metered.')
    else:
        message = (f"共 {count} 段驻车，其中 {measured} 段可比较，合计约 {hours} 小时。"
                   f"表显续航净{'减少' if loss >= 0 else '增加'} **{change} km**。"
                   '表显变化受温度等因素影响，不能据此单独计算哨兵耗电。')
    if unusual:
        message += (f" {len(unusual)} stops showed unusually high loss." if en else
                    f"有 {len(unusual)} 段较历史同类停车明显偏高。")
    elif '异常' in text:
        compared = sum(s.get('baseline') is not None for s in measured_rows)
        message += f'有 {compared} 段可与同类历史比较，未发现明显偏高。' if compared else '同类历史样本不足，暂无法判断是否异常。'
    return message, refs


def _ranked(rows, field, descending, unit, kind, en=False):
    valid = [row for row in rows if row.get(field) is not None]
    if not valid:
        return ('Insufficient comparable data.' if en else '缺少可比较的有效记录。'), []
    ranked = sorted(valid, key=lambda r: r[field], reverse=descending)
    best = ranked[0]
    name = '行程' if kind == 'drives' else '充电'
    qualifier = '最高' if descending else '最低'
    metric = {
        'distance': '里程', 'score': '驾驶评分', 'rated_pct': '表显达成率', 'speed_max': '峰值车速',
        'duration_min': '时长', 'charge_energy_added': '充入电量', 'cost': '费用', 'net_kwh': '净耗电',
        'kwh_per_100km': '百公里电耗', 'regen_kwh': '回收电量',
    }[field]
    date_str = as_local(best['start_date']).strftime('%Y-%m-%d %H:%M')
    if en:
        metric = {'rated_pct': 'range achievement', 'distance': 'trip distance', 'score': 'score',
                  'speed_max': 'peak speed', 'duration_min': 'duration', 'cost': 'cost',
                  'kwh_per_100km': 'energy per 100 km', 'regen_kwh': 'regeneration',
                  'net_kwh': 'net energy', 'charge_energy_added': 'energy added'}[field]
        unit = {' 元':' CNY', ' 分钟':' min', ' 分':' pts'}.get(unit, unit)
        name = 'Trip' if kind == 'drives' else 'Charge'
        message = (f"**{name} #{best['id']}** ({date_str}) had the {'highest' if descending else 'lowest'} "
                   f"{metric} at **{_fmt(best[field])}{unit}** across {len(valid)} comparable records.")
        return message, [_ref(kind, best)]
    message = (f"{len(valid)} 条可比记录中，{metric}{qualifier}的是 **{name} #{best['id']}**"
               f"（{date_str}），为 **{_fmt(best[field])}{unit}**。")
    if field in ('net_kwh', 'kwh_per_100km', 'regen_kwh'):
        message += '仅比较功率采样覆盖至少 90% 的估算记录。'
    return message, [_ref(kind, best)]


def _charge_text(charges, text, rank, descending, en):
    if not charges:
        return ('No completed charges matched.' if en else '没有符合条件的已结束充电记录。'), []
    if rank:
        metric, unit = 'charge_energy_added', ' kWh'
        if re.search(r'费用|电费|钱|cost', text, re.I):
            metric, unit = 'cost', ' 元'
        elif re.search(r'时长|多久|最长|最短|duration', text, re.I):
            metric, unit = 'duration_min', ' 分钟'
        return _ranked(charges, metric, descending, unit, 'charging', en)
    info = aggregate([], charges)
    n = info['charge_count']
    duration = sum((r['end_date']-r['start_date']).total_seconds() for r in charges
                   if r.get('start_date') and r.get('end_date')) / 60
    if en:
        summary = f"**{n} completed charges**. "
        if duration:
            summary += f"Total duration {_fmt(duration, 1)} min. "
        if info['charge_known']:
            summary += f"Energy added **{_fmt(info['charge_kwh'])} kWh** ({info['charge_known']}/{n} measured). "
        else:
            summary += "No energy readings. "
        if info['cost_known']:
            summary += f"Recorded cost **{_fmt(info['cost'])} CNY** ({info['cost_known']}/{n} recorded)."
        else:
            summary += 'Costs unavailable.'
        return summary, [_ref('charging', d) for d in charges[:3]]
    kwh = ('未记录充入电量' if not info['charge_known'] else
           f"已充入 **{_fmt(info['charge_kwh'])} kWh**{_known(info['charge_known'], n)}")
    cost = ('未记录费用' if not info['cost_known'] else
            f"已记录费用 **{_fmt(info['cost'])} 元**{_known(info['cost_known'], n)}")
    elapsed = f"合计约 {_fmt(duration, 1)} 分钟，" if duration else ''
    return f"已结束充电 **{n} 次**，{elapsed}{kwh}，{cost}。", [_ref('charging', d) for d in charges[:3]]


def _drive_text(c, car, rows, topics, text, rank, descending, en):
    if not rows:
        return ('No completed trips matched.' if en else '没有符合条件的已结束行程。'), []
    power = by_drive(c, car, rows) if 'power' in topics else None
    if rank:
        field, unit = 'distance', ' km'
        if 'rated' in topics:
            field, unit = 'rated_pct', '%'
        elif 'score' in topics:
            field, unit = 'score', ' 分'
        elif re.search(r'车速|最快|速度|speed|fastest', text, re.I):
            field, unit = 'speed_max', ' km/h'
        elif re.search(r'时长|用时|耗时|多久|时间|duration', text, re.I):
            field, unit = 'duration_min', ' 分钟'
        elif power:
            if '回收' in text or 'regen' in text.lower():
                field, unit = 'regen_kwh', ' kWh'
            elif re.search(r'百公里|最省电|最费电|效率|per 100', text, re.I):
                field, unit = 'kwh_per_100km', ' kWh/100 km'
            else:
                field, unit = 'net_kwh', ' kWh'
            rows = [{**r, field: power[r['id']].get(field)} for r in rows if (power[r['id']]['coverage_pct'] or 0) >= 90]
        return _ranked(rows, field, descending, unit, 'drives', en)
    facts = aggregate(rows, [])
    n = facts['drive_count']
    if en:
        message = (f"**{n} completed {'trip' if n == 1 else 'trips'}** · **{_fmt(facts['distance_km'])} km** · "
                   f"{_fmt(facts['minutes'], 1)} min.")
        if 'rated' in topics or 'score' in topics or n == 1:
            message += (f" Weighted range achievement **{_fmt(facts['rated_pct'], 1)}%** ({facts['rated_count']}/{n} valid)."
                        if facts['rated_count'] else ' No valid range readings.')
        if 'score' in topics or n == 1:
            message += (f" Mean score **{_fmt(facts['mean_score'], 1)}/100** ({facts['score_count']} scored)."
                        if facts['score_count'] else ' No verified score.')
        if power:
            message += ' ' + _energy_text(combine(power.values()), True)
        return message, [_ref('drives', d) for d in rows[:3]]
    content = [
        f"已结束行程 **{n} 段**，累计 **{_fmt(facts['distance_km'])} km**，约 {_fmt(facts['minutes'], 1)} 分钟。"
    ]
    if 'rated' in topics or 'score' in topics or n == 1:
        if facts['rated_count']:
            content.append(f"综合表显达成率 **{_fmt(facts['rated_pct'], 1)}%**，纳入 {facts['rated_count']}/{n} 段有效行程。")
        else:
            content.append('没有可计算综合达成率的表显记录。')
    if 'score' in topics or (n == 1 and facts['score_count']):
        content.append((f"平均驾驶评分 **{_fmt(facts['mean_score'], 1)} 分**，共 {facts['score_count']} 段已评分。"
                        if facts['score_count'] else '未找到有效评分，行程应至少 5 km 且两维度数据充足。'))
    if re.search(r'车速|速度|时速|均速|speed', text, re.I):
        if facts['minutes'] > 0:
            content.append(f"按行程总时长计算，平均速度 {_fmt(facts['distance_km']*60/facts['minutes'], 1)} km/h。")
        if facts['speed_max'] is not None:
            content.append(f"峰值车速 {_fmt(facts['speed_max'], 1)} km/h。")
    if power:
        content.append(_energy_text(combine(power.values())))
    return ''.join(content), [_ref('drives', d) for d in rows[:3]]


def _destinations(rows):
    places = []
    for row in reversed(rows):
        name = re.sub(r'[\r\n*<>#\[\]()]', ' ', row.get('destination') or row.get('custom_name') or '').strip()[:40]
        if name:
            places.append(f"#{row['id']} {name}")
    if not places:
        return '暂无可用的终点地名。'
    return ('最近 10 个终点依次为 ' if len(places) > 10 else '已记录的终点依次为 ') + ' → '.join(places[-10:]) + '。'


def _commute_answer(c, car, window, text):
    """Use matched route profiles, never impute historical traffic conditions."""
    from journal_routes import report as routes
    groups = routes(c, car, *window.bounds, lambda *args: None)['groups']
    hours = range(15, 23) if '下班' in text else range(5, 12) if '上班' in text else range(24)
    choices = []
    for group in groups:
        buckets = defaultdict(list)
        for row in group['rows']:
            hour = as_local(row['at']).hour
            if hour in hours and row.get('wait_min') is not None:
                buckets[hour].append(row)
        # Each compared departure hour must be represented by repeat observations.
        slots = [(median(r['wait_min'] for r in rows), h, rows)
                 for h, rows in buckets.items() if len(rows) >= 2]
        if len(slots) >= 2:
            choices.append((sum(len(slot[2]) for slot in slots), slots))
    if not choices:
        return '同向常用路线的样本不足。至少需要两个出发小时各有 2 段可比较的低速记录。', []
    count, slots = max(choices, key=lambda item: item[0])
    slow, fast = max(slots), min(slots)
    if round(slow[0], 1) == round(fast[0], 1):
        return '常走路线各时段的低速时长中位数接近，暂时看不出明确差别。', []
    message = (f'按 {hours.start:02d}–{hours.stop:02d} 时最常走的同向路线统计，共 {count} 段。'
               f'**{slow[1]:02d} 点**出发的低速时长中位数最高，约 {_fmt(slow[0],1)} 分钟。'
               f'**{fast[1]:02d} 点**最低，约 {_fmt(fast[0],1)} 分钟。'
               '低于 5 km/h 的时间包含红灯和等待，无法据此确认通勤目的或道路拥堵。')
    return message, [_ref('drives', slot[2][0]) for slot in (slow, fast)]


def _decelerations(rows):
    positions, times, events = [], [], []
    last = None
    for row in rows:
        if row['gps'] and row['latitude'] is not None and row['longitude'] is not None:
            point = float(row['latitude']), float(row['longitude'])
            if point != (0, 0) and abs(point[0]) <= 90 and abs(point[1]) <= 180:
                positions.append(point)
                times.append(row['date'])
        if not row['fresh'] or row['speed'] is None or not 0 <= row['speed'] <= 300:
            continue
        if last:
            gap = row['date'] - last['date']
            if speed_change(last['speed'], row['speed'], gap.total_seconds())[0] == '强减速':
                events.append((last['date'] + gap / 2, last['date']))
        last = row
    for middle, started in events:
        if not times:
            return
        i = bisect_left(times, middle)
        closest = min(range(max(i-1, 0), min(i+1, len(times))), key=lambda j: abs(times[j]-middle))
        if abs(times[closest]-middle) <= timedelta(seconds=5):
            yield positions[closest], started


def _braking_answer(c, car, window):
    # Stream one trip at a time so long-term searches never load the entire
    # position archive in the 256 MiB assistant process.
    groups = []
    with c.transaction(), c.cursor(name='journal_brake_history') as cursor:
        cursor.execute('''
            SELECT p.drive_id,p.date,p.speed,p.latitude,p.longitude,
               p.source IN ('fleet_api','teslamate_import') OR
                 jsonb_typeof(r.payload->'VehicleSpeed') IN ('number','string') AS fresh,
               p.source IN ('fleet_api','teslamate_import') OR
                 jsonb_typeof(r.payload->'Location')='object' AS gps
            FROM drives d JOIN positions p ON p.drive_id=d.id AND p.car_id=d.car_id
            LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
            WHERE d.car_id=%s AND d.start_date>=%s AND d.start_date<%s
              AND d.distance>=1 AND d.end_date IS NOT NULL AND p.date BETWEEN d.start_date AND d.end_date
            ORDER BY p.drive_id,p.date,p.id
        ''', (car, *window.bounds))
        for drive_id, rows in groupby(cursor, key=lambda row: row['drive_id']):
            for point, at in _decelerations(rows):
                nearby = next((items for center, items in groups if km_between(center, point) <= .15), None)
                if nearby is None:
                    nearby = {}
                    groups.append((point, nearby))
                nearby[drive_id] = at
    if not groups or max(len(items) for _, items in groups) < 2:
        return '未找到至少两段行程都有强减速且定位充分的相同区域。速度采样不代表每次实际制动。', []
    point, items = max(groups, key=lambda group: len(group[1]))
    names = c.execute('''
        SELECT DISTINCT a.road,a.latitude,a.longitude FROM drives d
        JOIN addresses a ON a.id IN (d.start_address_id,d.end_address_id)
        WHERE d.car_id=%s AND a.road IS NOT NULL AND a.latitude BETWEEN %s AND %s
          AND a.longitude BETWEEN %s AND %s
    ''', (car, point[0]-.002, point[0]+.002, point[1]-.003, point[1]+.003))
    nearest = min(((km_between(point,(r['latitude'],r['longitude'])),r['road']) for r in names),
                  default=(1, ''))
    road = re.sub(r'[\r\n*<>#\[\]()]', ' ', nearest[1]).strip()[:36] if nearest[0] <= .15 else ''
    place = f'{road}附近' if road else '同一片区域'
    samples = sorted(items.items(), key=lambda item: item[1], reverse=True)
    at = as_local(samples[0][1]).strftime('%Y-%m-%d %H:%M:%S')
    message = (f'在{place}约 150 米范围内，**{len(items)} 段行程**有强减速记录。'
               f'最近一次在行程 #{samples[0][0]}，时间为 {at}。'
               '车速变化只能定位大致路段，无法确认精确路口、刹车动作或原因。')
    return message, [{'kind':'drives','id':drive} for drive, _ in samples[:3]]


def _answer_window(c, car, window, topics, text, count, record_id, en):
    if 'braking' in topics:
        message, refs = _braking_answer(c, car, window)
        return [message], refs
    if 'commute' in topics:
        message, refs = _commute_answer(c, car, window, text)
        return [message], refs
    rank = bool(_RANK.search(text))
    descending = not bool(re.search(r'最低|最少|最短|最慢|最省|最差|lowest|least|shortest|worst', text, re.I))
    wants_trip = bool(topics & {'drive', 'score', 'rated', 'power'})
    if ('comfort' in topics or 'parking' in topics) and not re.search(r'行程|驾驶|每公里|trip|drive', text, re.I):
        wants_trip = False
    if 'charge' in topics and not topics & {'drive', 'score', 'rated'}:
        wants_trip = False
    rows = trip_rows(c, car, window) if wants_trip else []
    charges = charge_rows(c, car, window) if 'charge' in topics else []
    if record_id:
        rows = [r for r in rows if r['id'] == record_id]
        charges = [r for r in charges if r['id'] == record_id]
    if count:
        rows, charges = rows[:count], charges[:count]
    lines, refs = [], []
    if wants_trip:
        message, items = _drive_text(c, car, rows, topics, text, rank, descending, en)
        lines.append(message)
        refs.extend(items)
        if rows and re.search(r'去[了过]|哪些地方|目的地|visited|where', text, re.I):
            lines.append(_destinations(rows))
            refs = [_ref('drives', d) for d in rows[:10]]
    if 'charge' in topics:
        message, items = _charge_text(charges, text, rank, descending, en)
        lines.append(message)
        refs.extend(items)
    if 'parking' in topics:
        message, items = _parking_answer(c, car, window, text, en, count)
        lines.append(message)
        refs.extend(items)
    if 'comfort' in topics:
        if wants_trip and (record_id or count == 1):
            if len(rows) == 1:
                row = rows[0]
                lines.append(_comfort_text(c, car, Window(as_local(row['start_date']), as_local(row['end_date'])), text, en))
        else:
            lines.append(('Entire period including parking. ' if en else '整个时段（含驻车）') + _comfort_text(c, car, window, text, en))
    return lines, refs


def history_answer(c, car, message, previous='', *, now=None):
    """Local exact answers first. Only an optional interpretation uses a model."""
    now = now or datetime.now(ZONE).replace(tzinfo=None)
    text = message.strip()
    if len(text) > 600:
        return None
    text = re.sub(r'(?<=[\u4e00-\u9fff0-9])\s+(?=[\u4e00-\u9fff0-9])', '', text)
    en = not re.search(r'[\u4e00-\u9fff]', text)
    topics = {key for key, pattern in _TOPICS.items() if re.search(pattern, text, re.I)}
    if re.search('急刹|强刹|强减速|急减速', text) and re.search('哪里|哪[个里条些]|路口|经常|路段', text):
        topics.add('braking')
    if re.search('最堵|最不堵|低速等待|堵车|出发.*省时', text):
        topics.add('commute')
    if not topics and previous and _DATES.search(text) and len(text) <= 22:
        topics = {key for key, pattern in _TOPICS.items() if re.search(pattern, previous[:600], re.I)}
    if not topics:
        return None
    count_match = _COUNT.search(text)
    id_match = re.search(r'(?:行程|充电|trip|drive|charge)\s*#\s*(\d{1,10})', text, re.I)
    if not (count_match or id_match or _DATES.search(text) or _QUERY.search(text)
            or topics & {'braking', 'commute'}):
        return None
    if re.search(r'(?:今|现)在|当前|还能开|剩[余多]|预计|预测|需要充|能开多远|多久充满|还要多久', text) and not count_match:
        return None
    since_charge = re.search(r'(?:上次|上一次|最近一次)(充满电?|充电)(?:结束)?(?:之?后|以来)', text)
    count = _num(count_match[1] or count_match[2] or '1') if count_match else None
    record_id = int(id_match[1]) if id_match else None
    prefix, refs = '', []
    if since_charge:
        full = since_charge[1].startswith('充满')
        last = c.execute('''
            SELECT id,end_date FROM charging_processes WHERE car_id=%s AND end_date IS NOT NULL
              AND (NOT %s OR end_battery_level>=100) ORDER BY end_date DESC,id DESC LIMIT 1
        ''', (car, full)).fetchone()
        if not last:
            return {'content': '没有已结束且达到 100% 的充电记录。' if full else '没有已结束的充电记录。', 'refs': []}
        topics.discard('charge')
        topics.add('drive')
        count = None
        windows = [Window(as_local(last['end_date']), now)]
        refs.append(_ref('charging', last))
        prefix = f"充电 #{last['id']} 结束后 · "
    else:
        try:
            windows = question_windows(text, now)
        except (ValueError, OverflowError):
            return {'content': ('Please use a range like 2026-01-01 to 2026-01-31 or last week.' if en else
                                '日期或时间范围无法确认。请用「2026-01-01 到 2026-01-31」或「上周」这样的格式。'), 'refs': []}
    if count is not None and not 1 <= count <= 500:
        return {'content': '按次数查询支持 1 至 500 次。较长历史可改用日期范围。', 'refs': []}
    parts = []
    for window in windows:
        label = ('All records' if en else '全部历史记录') if window.start.date() == FIRST_DAY else window.label
        lines, items = _answer_window(c, car, window, topics, text, count, record_id, en)
        if not lines:
            return None
        if count and not record_id:
            label += f' · Latest {count}' if en else f' · 最近 {count} 次'
        if record_id:
            label += f' · #{record_id}'
        zone = ' (Beijing time)' if en else '（北京时间）'
        parts.append(f'**{prefix}{label}**{zone}\n' + '\n'.join(lines))
        refs.extend(items)
    return {'content': '\n\n'.join(parts), 'refs': refs[:12],
            'advise': not en and not topics & {'braking','commute'} and bool(_ADVICE.search(text))
                      and not re.search(r'去[了过]|目的地|哪些地方|where', text, re.I)}
