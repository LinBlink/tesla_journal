"""Read-only calendar, footprints, charge cycles and yearbook for Tesla Journal.

Business timestamps are UTC without tzinfo. Dates shown to the driver and period
boundaries use Beijing time. Map points are coarsened here, before leaving the
server. None of the views contact the car or a geocoder.
"""
from bisect import bisect_left
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from math import asin, cos, floor, radians, sin, sqrt
import re

from journal_energy import CHARGING_OVERLAP, achievement, finite as _number


BJ = timezone(timedelta(hours=8))
UTC = timezone.utc
GRID = 10  # 0.1 degree cells
STATION_RADIUS_M = 150
MUNICIPALITIES = {'北京', '天津', '上海', '重庆', '香港', '澳门'}


def _utc_midnight(year, month=1):
    return datetime(year, month, 1, tzinfo=BJ).astimezone(UTC).replace(tzinfo=None)


def _local_day(at):
    if at.tzinfo is None:
        at = at.replace(tzinfo=UTC)
    return at.astimezone(BJ).date()


def _total(rows, field, decimals=2):
    """Do not turn unknown amounts into zeros."""
    known = [r[field] for r in rows if r.get(field) is not None]
    return round(sum(known), decimals) if known else None


def _period(q, key, today):
    default = today.strftime('%Y-%m' if key == 'month' else '%Y')
    value = q.get(key, [default])[0]
    pattern = r'[0-9]{4}-(?:0[1-9]|1[0-2])' if key == 'month' else r'[0-9]{4}'
    if not re.fullmatch(pattern, value) or not 2000 <= int(value[:4]) <= today.year or value > default:
        raise ValueError('参数超出范围')
    return value


def _span(car, start, end):
    """Works only with the fixed local SQL alias x."""
    clauses, args = ['x.car_id=%s', 'x.start_date IS NOT NULL'], [car]
    if start is not None:
        clauses.append('x.start_date >= %s')
        args.append(start)
    if end is not None:
        clauses.append('x.start_date < %s')
        args.append(end)
    return ' AND '.join(clauses), args


def _events(c, car, start, end, attach_scores, *, anniversary=False):
    # A calendar needs just this month and the same month in prior years.
    where, params = _span(car, None if anniversary else start, end)
    if anniversary:
        where += " AND extract(month FROM x.start_date + interval '8 hours') = %s"
        params.append(_local_day(start).month)
    else:
        where += ' AND x.end_date IS NOT NULL'
    drives = c.execute(f"""
        SELECT d.id, d.start_date, d.end_date, d.distance, d.duration_min, d.custom_name,
               d.start_rated_range_km, d.end_rated_range_km, {CHARGING_OVERLAP} AS charging
        FROM drives d WHERE {where.replace('x.', 'd.')} AND d.distance >= 1 ORDER BY d.start_date, d.id
    """, params).fetchall()
    if drives and attach_scores is not None:
        attach_scores(c, drives, car)
    charges = c.execute(f"""
        SELECT x.id, x.start_date, x.end_date, x.duration_min, x.charge_energy_added, x.cost,
               x.start_battery_level, x.end_battery_level
        FROM charging_processes x WHERE {where} ORDER BY x.start_date, x.id
    """, params).fetchall()
    updates = c.execute(f"""
        SELECT x.id, x.start_date, x.end_date, x.version
        FROM updates x WHERE {where} ORDER BY x.start_date, x.id
    """, params).fetchall()
    events = []
    for kind, rows in (('drives', drives), ('charging', charges), ('updates', updates)):
        for r in rows:
            e = dict(kind=kind, id=r['id'], day=_local_day(r['start_date']).isoformat(),
                     at=r['start_date'], complete=r['end_date'] is not None)
            if kind == 'drives':
                a, b = _number(r['start_rated_range_km']), _number(r['end_rated_range_km'])
                e.update(km=_number(r['distance']), minutes=_number(r['duration_min']),
                         rated=a-b if achievement(r) is not None else None,
                         score=r.get('drive_score') if r['distance'] >= 5 and e['complete'] else None,
                         title=r['custom_name'])
            elif kind == 'charging':
                e.update(kwh=_number(r['charge_energy_added']), minutes=_number(r['duration_min']),
                         cost=_number(r['cost']), start_pct=r['start_battery_level'],
                         end_pct=r['end_battery_level'])
            else:
                e['version'] = r['version']
            events.append(e)
    return sorted(events, key=lambda e: e['at'])


def _summary(events):
    drives = [e for e in events if e['kind'] == 'drives']
    charges = [e for e in events if e['kind'] == 'charging']
    rated = [e for e in drives if e['complete'] and e.get('rated')]
    return {
        'drives': len(drives), 'charges': len(charges), 'updates': len(events)-len(drives)-len(charges),
        'days': len({e['day'] for e in drives}), 'km': _total(drives, 'km') if drives else 0,
        'drive_minutes': _total(drives, 'minutes'), 'charge_minutes': _total(charges, 'minutes'),
        'kwh': _total(charges, 'kwh') if charges else 0,
        'metered': sum(e.get('kwh') is not None for e in charges),
        'cost': _total(charges, 'cost'), 'priced': sum(e.get('cost') is not None for e in charges),
        'achievement': (round(100*sum(e['km'] for e in rated)/sum(e['rated'] for e in rated), 1)
                        if rated else None),
        'rated_count': len(rated)
    }


def _calendar(events, month, today):
    current = [e for e in events if e['day'].startswith(month)]
    days, memories = defaultdict(list), defaultdict(list)
    for e in events:
        # Only share a leap day with another leap year.
        if e['day'].startswith(month):
            days[e['day']].append(e)
        elif int(e['day'][:4]) < int(month[:4]):
            memories[e['day'][5:]].append(e)
    return dict(month=month, today=today.isoformat(), summary=_summary(current),
                days=days, memories=memories)


def _region(row):
    """Use administrative fields only. Townships and streets are not cities."""
    state = (row.get('state') or '').strip()
    city = ''
    if state.removesuffix('市').removesuffix('特别行政区') in MUNICIPALITIES:
        city = state
    for key in ('state_district', 'city', 'county'):
        value = (row.get(key) or '').strip()
        if not city and value.endswith(('市', '自治州', '地区', '盟')):
            city = value
    if not city:
        value = (row.get('city') or '').strip()
        if value and not value.endswith(('镇', '乡', '街道', '村', '区', '县', '旗', '路')):
            city = value
    county = (row.get('county') or '').strip()
    if not county and (row.get('city') or '').endswith(('区', '县', '旗')):
        county = row['city'].strip()
    if county == city or county.endswith(('镇', '乡', '街道', '村')):
        county = ''
    return state, city, county


def _coords(row):
    lat, lon = _number(row.get('lat')), _number(row.get('lon'))
    if lat is None or lon is None or not (-90 <= lat < 90 and -180 <= lon < 180) or (lat == lon == 0):
        return None
    return lat, lon


def _cell_center(i, j):
    return [round((i+.5)/GRID, 2), round((j+.5)/GRID, 2)]


def _endpoints(c, car, start, end):
    where, args = _span(car, start, end)
    return c.execute(f"""
        SELECT x.id, e.at, e.side, a.state, a.state_district, a.city, a.county,
               CASE WHEN p.latitude IS NOT NULL AND p.longitude IS NOT NULL
                    THEN p.latitude ELSE a.latitude END AS lat,
               CASE WHEN p.latitude IS NOT NULL AND p.longitude IS NOT NULL
                    THEN p.longitude ELSE a.longitude END AS lon
        FROM drives x
        CROSS JOIN LATERAL (VALUES
            ('from',x.start_date,x.start_address_id,x.start_position_id),
            ('to',x.end_date,x.end_address_id,x.end_position_id)
        ) AS e(side,at,addr_id,pos_id)
        LEFT JOIN addresses a ON a.id=e.addr_id
        LEFT JOIN positions p ON p.id=e.pos_id AND p.car_id=x.car_id
        WHERE {where} AND x.end_date IS NOT NULL AND x.distance >= 1
        ORDER BY e.at, x.id
    """, args).fetchall()


def _footprints(endpoints):
    states, counties, cities = set(), set(), {}
    missing = 0
    for r in endpoints:
        state, city, county = _region(r)
        if state:
            states.add(state)
        if county:
            counties.add((state, city, county))
        if not city:
            missing += 1
            if not county:
                continue
        group = cities.setdefault((state, city, '' if city else county), {
            'city': city, 'area': city or county, 'state': state, 'days': set(), 'drives': set(),
            'districts': set(), 'cells': Counter(), 'arrivals': 0,
        })
        group['days'].add(_local_day(r['at']).isoformat())
        group['drives'].add(r['id'])
        group['arrivals'] += r['side'] == 'to'
        group['last_id'] = r['id']
        if county:
            group['districts'].add(county)
        coords = _coords(r)
        if coords:
            group['cells'][tuple(floor(v*GRID) for v in coords)] += 1
    ranked = []
    for g in cities.values():
        cells = g.pop('cells').most_common(1)
        days = g.pop('days')
        ranked.append({**g, 'first': min(days), 'last': max(days), 'days': len(days),
                       'drives': len(g['drives']), 'districts': sorted(g['districts']),
                       'center': _cell_center(*cells[0][0]) if cells else None})
    ranked.sort(key=lambda g: (g['days'], g['drives'], g['last']), reverse=True)
    return {'states': len(states), 'places': ranked, 'cities': sum(bool(g['city']) for g in ranked),
            'districts': len(counties),
            'endpoints': len(endpoints), 'unresolved': missing}


def _grid_cells(c, car, start, end):
    # Compare first appearances to earlier history before applying the lower
    # date bound. A pass through a cell does not imply a stop in a named city.
    where, params = _span(car, None, end)
    lower = start or datetime.min
    rows = c.execute(f"""
        SELECT floor(p.latitude * {GRID})::int AS i, floor(p.longitude * {GRID})::int AS j,
               min(x.start_date) AS first_visit,
               count(DISTINCT x.id) FILTER (WHERE x.start_date >= %s) AS n
        FROM drives x JOIN positions p ON p.drive_id=x.id AND p.car_id=x.car_id
        WHERE {where} AND x.end_date IS NOT NULL AND x.distance >= 1
          AND p.latitude >= -90 AND p.latitude < 90 AND p.longitude >= -180 AND p.longitude < 180
          AND NOT (p.latitude=0 AND p.longitude=0)
        GROUP BY 1,2 HAVING max(x.start_date) >= %s
        ORDER BY n DESC, i, j
    """, [lower, *params, lower]).fetchall()
    return {'cell_count': len(rows), 'new_cells': sum(r['first_visit'] >= lower for r in rows),
            'cells': [[*_cell_center(r['i'], r['j']), r['n'], r['first_visit'] >= lower]
                      for r in rows[:2500]]}


def _distance(a, b):
    lat, lon = map(radians, a)
    lat2, lon2 = map(radians, b)
    h = sin((lat2-lat)/2)**2 + cos(lat)*cos(lat2)*sin((lon2-lon)/2)**2
    return 12742000*asin(sqrt(min(1, h)))


def _group_stations(rows):
    """Prefer a named fence, then the nearest *fixed* anchor. Avoid chain merges."""
    fences, addresses, anchors, sites = {}, {}, {}, {}
    for r in rows:
        fence, addr, point = r['geofence_id'], r['address_id'], _coords(r)
        sid = None
        if fence is not None:
            sid = fences.setdefault(fence, r['id'])
        elif point:
            dist, nearest = min(((_distance(point, ref), k) for k, ref in anchors.items()),
                                default=(float('inf'), None))
            sid = nearest if dist <= STATION_RADIUS_M else r['id']
            anchors.setdefault(sid, point)
            if addr is not None:
                addresses.setdefault(addr, sid)
        elif addr is not None:
            sid = addresses.setdefault(addr, r['id'])
        r['site'] = sid
        if sid is not None and sid not in sites:
            state, city, county = _region(r)
            # A street address or arbitrary nearest POI is not a station name.
            name = (r.get('poi') or '').strip()
            if not re.search('充电|超充|超级充|补能|[Cc]harg', name):
                name = None
            sites[sid] = dict(id=sid, name=r.get('fence') or name, area=county or city or state,
                              city=city, fence=fence is not None)
    return sites


def _station_metrics(sessions):
    # Match the energy ledger. Recorded fees and sessions eligible to set
    # a unit price are different counts, and an explicit zero fee is valid.
    metered = [s for s in sessions if s['complete'] and s['kwh'] is not None and s['kwh'] > 0]
    priced = [s for s in metered if s['cost'] is not None and s['cost'] >= 0]
    timed = [s for s in metered if s['minutes'] is not None and s['minutes'] > 0]
    return {
        'count': len(sessions), 'kwh': _total(sessions, 'kwh'),
        'metered': sum(s['kwh'] is not None for s in sessions),
        'minutes': _total(sessions, 'minutes'), 'cost': _total(sessions, 'cost'),
        'priced': sum(s['cost'] is not None for s in sessions),
        'price': (sum(s['cost'] for s in priced)/sum(s['kwh'] for s in priced)
                  if priced else None),
        'avg_kw': (round(60*sum(s['kwh'] for s in timed)/sum(s['minutes'] for s in timed), 2)
                   if timed else None),
        'peak_kw': max((s['peak_kw'] for s in sessions if s['peak_kw'] is not None), default=None),
        'last': sessions[-1]['at'] if sessions else None
    }


def _cycle(current, following, latest, drives, starts):
    """Pair consecutive boundaries, even when the next session is outside the filter."""
    begin = current['end_date']
    if begin is None:
        return None
    after = following is not None
    boundary = following['start_date'] if after else latest and latest['date']
    if boundary is None or boundary < begin or begin < current['start_date']:
        return None
    span = drives[bisect_left(starts, begin):bisect_left(starts, boundary)]
    trips = [d for d in span if d['start_date'] <= d['end_date'] <= boundary]
    before_range = _number(current['end_rated_range_km'])
    end_range = _number(following['start_rated_range_km'] if after else latest['rated_battery_range_km'])
    before_pct = current['end_battery_level']
    end_pct = following['start_battery_level'] if after else latest['battery_level']
    minutes = (boundary-begin).total_seconds()/60
    same_stop = (after and current['site'] is not None and current['site'] == following['site']
                 and minutes <= 20 and not span and before_pct is not None and end_pct is not None
                 and abs(before_pct-end_pct) <= 2)
    return {
        'start': begin, 'end': boundary, 'minutes': round(minutes), 'ongoing': not after,
        'next_id': following['id'] if after else None, 'possible_split': same_stop,
        'start_pct': before_pct, 'end_pct': end_pct,
        'range_used': (round(before_range-end_range, 2)
                       if before_range is not None and end_range is not None else None),
        'km': round(sum(float(t['distance']) for t in trips), 2),
        'drive_minutes': _total(trips, 'duration_min'), 'trips': [t['id'] for t in trips],
        'partial_trips': len(span)-len(trips)
    }


def _stations(c, car, start, end):
    # Use all historical anchors so a change to the date filter cannot rename a site.
    rows = c.execute("""
        SELECT x.id, x.start_date, x.end_date, x.duration_min, x.charge_energy_added, x.cost,
               x.start_battery_level, x.end_battery_level, x.start_rated_range_km, x.end_rated_range_km,
               x.geofence_id, x.address_id, g.name AS fence, a.state, a.state_district, a.city, a.county,
               a.name AS poi,
               CASE WHEN p.latitude IS NOT NULL AND p.longitude IS NOT NULL
                    THEN p.latitude ELSE a.latitude END AS lat,
               CASE WHEN p.latitude IS NOT NULL AND p.longitude IS NOT NULL
                    THEN p.longitude ELSE a.longitude END AS lon,
               (SELECT max(q.charger_power) FROM charges q
                WHERE q.charging_process_id=x.id AND q.charger_power>0) AS peak_kw
        FROM charging_processes x
        LEFT JOIN addresses a ON a.id=x.address_id
        LEFT JOIN geofences g ON g.id=x.geofence_id
        LEFT JOIN positions p ON p.id=x.position_id AND p.car_id=x.car_id
        WHERE x.car_id=%s AND x.start_date IS NOT NULL ORDER BY x.start_date, x.id
    """, (car,)).fetchall()
    selected = [i for i, r in enumerate(rows)
                if (not start or r['start_date'] >= start) and (not end or r['start_date'] < end)]
    if not selected:
        return {'sites': [], 'sessions': [], 'summary': _station_metrics([]), 'unlocated': 0}
    sites = _group_stations(rows)
    latest = c.execute("""
        SELECT date, battery_level, rated_battery_range_km FROM positions
        WHERE car_id=%s AND date IS NOT NULL ORDER BY date DESC,id DESC LIMIT 1
    """, (car,)).fetchone()
    last = selected[-1]
    until = rows[last+1]['start_date'] if last+1 < len(rows) else latest and latest['date']
    where, params = _span(car, rows[selected[0]]['start_date'], until)
    drives = c.execute(f"""
        SELECT x.id,x.start_date,x.end_date,x.distance,x.duration_min
        FROM drives x WHERE {where} AND x.end_date IS NOT NULL AND x.distance>=1
        ORDER BY x.start_date, x.id
    """, params).fetchall()
    starts = [d['start_date'] for d in drives]
    sessions, groups = [], defaultdict(list)
    for i in selected:
        r = rows[i]
        following = rows[i+1] if i+1 < len(rows) else None
        s = dict(id=r['id'], site=r['site'], at=r['start_date'], complete=r['end_date'] is not None,
                 kwh=_number(r['charge_energy_added']), cost=_number(r['cost']),
                 peak_kw=_number(r['peak_kw']), minutes=_number(r['duration_min']),
                 start_pct=r['start_battery_level'], end_pct=r['end_battery_level'],
                 cycle=_cycle(r, following, latest, drives, starts))
        sessions.append(s)
        groups[r['site']].append(s)
    ranked = [{**sites[key], **_station_metrics(group)}
              for key, group in groups.items() if key is not None]
    ranked.sort(key=lambda s: (s['count'], s['last']), reverse=True)
    return {'sites': ranked, 'sessions': sessions[::-1], 'summary': _station_metrics(sessions),
            'unlocated': len(groups[None])}


def _music(c, car, start, end):
    """Count distinct observed tracks, never approximate listening time from cache hits."""
    rows = c.execute("""
        WITH source AS (
            SELECT endpoint, source_time, received_at,
                   COALESCE(payload->'response',payload)#>'{vehicle_state,media_info}' AS info,
                   COALESCE(payload->'response',payload)#>>'{vehicle_state,timestamp}' AS stamp,
                   payload->>'MediaNowPlayingTitle' AS title, payload->>'MediaNowPlayingArtist' AS artist,
                   payload->>'MediaPlaybackStatus' AS state
            FROM raw_responses
            WHERE car_id=%s AND status BETWEEN 200 AND 299
              AND ((endpoint='fleet_telemetry' AND payload ? 'MediaNowPlayingTitle')
                   OR endpoint IN ('vehicle_data','vehicle_data_cached'))
        ), observed AS (
            SELECT COALESCE(title,info->>'now_playing_title') AS title,
                   COALESCE(artist,info->>'now_playing_artist') AS artist,
                   COALESCE(state,info->>'media_playback_status') AS state,
                   CASE WHEN stamp ~ '^[0-9]{13}$' THEN to_timestamp(stamp::double precision/1000)
                        WHEN stamp ~ '^[0-9]{10}$' THEN to_timestamp(stamp::double precision)
                        WHEN endpoint='vehicle_data_cached' THEN source_time
                        ELSE COALESCE(source_time,received_at) END AS observed_at
            FROM source WHERE title IS NOT NULL OR info ? 'now_playing_title'
        )
        SELECT DISTINCT title,artist,state FROM observed WHERE observed_at >= %s AND observed_at < %s
    """, (car, start.replace(tzinfo=UTC), end.replace(tzinfo=UTC))).fetchall()
    skip = {'', 'not provided', 'unavailable', '未连接设备', 'no device connected'}
    tracks = set()
    for row in rows:
        title = (row['title'] or '').strip().casefold()
        artist = (row['artist'] or '').strip().casefold()
        status = (row['state'] or '').casefold()
        if title in skip or status.endswith(('paused', 'stopped', 'unavailable')):
            continue
        tracks.add((title, artist if artist not in skip else ''))
    return len(tracks)


def _highlights(events):
    drives = [e for e in events if e['kind'] == 'drives']
    charges = [e for e in events if e['kind'] == 'charging']
    scored = [e for e in drives if e.get('score') is not None]
    updates = [e for e in events if e['kind'] == 'updates']
    daily = Counter()
    for e in drives:
        daily[e['day']] += e['km']
    best_day = daily.most_common(1)
    result = {'scored': len(scored)}
    if best_day:
        result.update(best_day=best_day[0][0], day_km=round(best_day[0][1], 2))
    if scored:
        result.update(top_score=max(scored, key=lambda e: (e['score'], e['km'])),
                      avg_score=round(sum(e['score'] for e in scored)/len(scored), 1))
    if drives:
        result.update(first=drives[0], longest=max(drives, key=lambda e: e['km']))
    if charges:
        result['first_charge'] = charges[0]
    result['versions'] = updates
    return result


def _yearbook(c, car, year, today, attach_scores):
    start, end = _utc_midnight(year), _utc_midnight(year+1)
    events = _events(c, car, start, end, attach_scores)
    footprints = _footprints(_endpoints(c, car, start, end))
    calendar = defaultdict(list)
    for e in events:
        calendar[int(e['day'][5:7])].append(e)
    return {
        'year': year, 'current_year': today.year, 'summary': _summary(events),
        'months': [_summary(calendar[m]) for m in range(1, 13)],
        'highlights': _highlights(events), 'tracks': _music(c, car, start, end),
        'cities': footprints['cities'], 'states': footprints['states'],
        'districts': footprints['districts'], 'unresolved': footprints['unresolved'],
    }


def report(c, car, view, start, end, q, attach_scores=None):
    today = datetime.now(BJ).date()
    if view == 'calendar':
        key = _period(q, 'month', today)
        year, month = map(int, key.split('-'))
        start = _utc_midnight(year, month)
        end = _utc_midnight(year + month//12, month%12+1)
        events = _events(c, car, start, end, attach_scores, anniversary=True)
        return _calendar(events, key, today)
    if view == 'places':
        return {**_footprints(_endpoints(c, car, start, end)), **_grid_cells(c, car, start, end)}
    if view == 'stations':
        return _stations(c, car, start, end)
    if view == 'yearbook':
        return _yearbook(c, car, int(_period(q, 'year', today)), today, attach_scores)
    raise ValueError('未知记录类型')
