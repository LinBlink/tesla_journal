"""Read-only vehicle history and ingestion diagnostics.

Positions produced from the telemetry stream retain unrelated fields from
earlier messages. Pair physical measurements in the original frames instead.
All range bounds are naive UTC, [start, end). Calendar days use Shanghai time.
"""
from bisect import bisect_right
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from math import cos, hypot, isfinite, radians
from statistics import median


UTC = timezone.utc
LOCAL = timezone(timedelta(hours=8))
WHEELS = ('fl', 'fr', 'rl', 'rr')
PRESSURE = {wheel: 'TpmsPressure' + wheel.title() for wheel in WHEELS}


def _number(raw, low, high):
    if isinstance(raw, bool):
        return None
    try:
        n = float(raw)
    except (TypeError, ValueError, OverflowError):
        return None
    return n if isfinite(n) and low <= n <= high else None


def _middle(values, places=2):
    return round(median(values), places) if values else None


def _utc(value):
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def _window(column, start, end):
    """column is an internal SQL fragment, never a request parameter."""
    clauses, params = [], []
    if start:
        clauses.append(f'{column} >= %s')
        params.append(start)
    if end:
        clauses.append(f'{column} < %s')
        params.append(end)
    return ' AND '.join(clauses) or 'true', params


def _frames(c, car, start, end, signals):
    cond, params = _window('COALESCE(source_time,received_at)',
                           _utc(start) if start else None, _utc(end) if end else None)
    query = f"""
        SELECT COALESCE(source_time,received_at) AS at, payload FROM raw_responses
        WHERE car_id=%s AND endpoint='fleet_telemetry' AND status=200 AND {cond}
          AND payload ?| %s::text[]
        ORDER BY at,id
    """
    with c.cursor() as cur:
        for row in cur.stream(query, (car, *params, list(signals))):
            if isinstance(row['payload'], dict):
                yield row['at'], row['payload']


def _pair(frame, a, b, low, high):
    minimum = _number(frame.get(a), low, high)
    maximum = _number(frame.get(b), low, high)
    if minimum is not None and maximum is not None and minimum <= maximum:
        return minimum, maximum
    return None


def _battery_history(frames):
    """Daily medians and a like-for-like subset for long-term comparisons."""
    days = defaultdict(lambda: defaultdict(list))
    groups = defaultdict(lambda: defaultdict(list))
    previous = None
    observed = {'low': 0, 'high': 0, 'mid': 0}
    for at, p in frames:
        day = at.astimezone(LOCAL).date()
        volts = _pair(p, 'BrickVoltageMin', 'BrickVoltageMax', .5, 5.5)
        temps = _pair(p, 'ModuleTempMin', 'ModuleTempMax', -60, 120)
        if volts:
            days[day]['voltage'].append((volts[1] - volts[0]) * 1000)
        if temps:
            days[day]['temperature'].append(temps[1] - temps[0])
        soc = _number(p.get('Soc'), 0, 100)
        if soc is None:
            soc = _number(p.get('BatteryLevel'), 0, 100)
        if soc is None:
            continue
        # Do not turn a long parked interval without samples into observed
        # time at a given state of charge.
        band = 'low' if soc < 20 else 'high' if soc >= 90 else 'mid'
        if previous and previous[1] == band:
            elapsed = (at - previous[0]).total_seconds()
            if 0 < elapsed <= 300:
                observed[band] += elapsed
        previous = at, band
        if not 40 <= soc < 90:
            continue
        energy = _number(p.get('EnergyRemaining'), 1, 250)
        rated = _number(p.get('RatedRange'), 1, 1000)
        if rated is not None:
            days[day]['range'].append(rated * 1.609344 * 100 / soc)
        if energy is None:
            continue
        capacity = energy * 100 / soc
        days[day]['capacity'].append(capacity)
        temp = _number(p.get('ModuleTempMax'), -60, 120)
        if temp is not None:
            key = int(soc // 10 * 10), int(temp // 10 * 10)
            groups[key][day].append(capacity)

    daily = []
    for day, raw in sorted(days.items()):
        point = {'day': day.isoformat()}
        for key in ('voltage', 'temperature', 'capacity', 'range'):
            point[key] = _middle(raw[key])
            point[key + '_n'] = len(raw[key])
        for key in ('voltage', 'temperature'):
            point[key + '_max'] = round(max(raw[key]), 2) if raw[key] else None
        daily.append(point)

    # Weight every date equally so a single busy day cannot set the baseline.
    match = None
    if groups:
        key = max(groups, key=lambda k: (len(groups[k]), max(groups[k]), sum(map(len, groups[k].values()))))
        samples = [{'day': day.isoformat(), 'capacity': _middle(values), 'count': len(values)}
                   for day, values in sorted(groups[key].items())]
        match = {'soc': key[0], 'temperature': key[1], 'days': samples, 'change_pct': None}
        if len(samples) >= 6 and (max(groups[key]) - min(groups[key])).days >= 14:
            early = median(s['capacity'] for s in samples[:3])
            late = median(s['capacity'] for s in samples[-3:])
            match.update(early=early, late=late, change_pct=round((late / early - 1) * 100, 2))
    return {'days': daily, 'match': match, 'observed_s': {k: round(v) for k, v in observed.items()}}


def _sessions(c, car, start, end):
    """Classify sessions from live, unambiguous charging evidence only."""
    cond, params = _window('s.start_date', start, end)
    return c.execute(f"""
        SELECT s.id, s.start_date, s.end_date, s.start_battery_level AS initial,
               s.end_battery_level AS final,
               bool_or(q.fast_charger_present IS TRUE OR
                       (jsonb_typeof(r.payload->'DCChargingPower')='number'
                        AND (r.payload->'DCChargingPower') > '0'::jsonb)) AS dc,
               bool_or((q.fast_charger_present IS FALSE AND q.charger_power > 0) OR
                       (jsonb_typeof(r.payload->'ACChargingPower')='number'
                        AND (r.payload->'ACChargingPower') > '0'::jsonb)) AS ac,
               max(q.charger_power) FILTER (WHERE q.charger_power > 0
                    AND (q.source IS DISTINCT FROM 'fleet_telemetry'
                         OR r.payload ?| ARRAY['DCChargingPower','ACChargingPower'])) AS peak
        FROM charging_processes s
        LEFT JOIN charges q ON q.charging_process_id=s.id
        LEFT JOIN raw_responses r ON r.id=q.raw_id AND r.car_id=s.car_id
        WHERE s.car_id=%s AND s.end_date IS NOT NULL AND {cond}
        GROUP BY s.id
        ORDER BY s.start_date,s.id
    """, (car, *params)).fetchall()


def _charge_kind(row):
    if row['ac'] and not row['dc']:
        return 'ac'
    if row['dc'] and not row['ac']:
        return 'dc'
    return 'unknown'


def _charging_summary(sessions):
    counted, total = 0, 0
    counts = {'ac': 0, 'dc': 0, 'unknown': 0}
    for row in sessions:
        counts[_charge_kind(row)] += 1
        initial = _number(row['initial'], 0, 100)
        final = _number(row['final'], 0, 100)
        if initial is not None and final is not None and final > initial:
            counted += 1
            total += final - initial
    return {'types': counts, 'total': len(sessions), 'usable': counted,
            'cycles': round(total / 100, 3) if counted else None}


def _battery(c, car, start, end):
    signals = ('BrickVoltageMin', 'BrickVoltageMax', 'ModuleTempMin', 'ModuleTempMax',
               'Soc', 'BatteryLevel', 'EnergyRemaining', 'RatedRange')
    result = _battery_history(_frames(c, car, start, end, signals))
    result['charging'] = _charging_summary(_sessions(c, car, start, end))
    return result


def _pressure_history(frames, drives):
    """Take one set of simultaneous readings per local date.

    Prefer the first parked sample without a recorded drive in the last
    two hours. Other days remain visible but cannot trigger a trend alert.
    """
    days = {}
    latest = {}
    starts = [_utc(d['start_date']) for d in drives]
    for at, p in frames:
        values = {}
        for wheel, key in PRESSURE.items():
            pressure = _number(p.get(key), .5, 5.5)
            if pressure is not None:
                values[wheel] = round(pressure, 3)
                latest[wheel] = {'at': at, 'pressure': values[wheel]}
        if len(values) < 4:
            continue
        temp = _number(p.get('OutsideTemp'), -60, 70)
        day = at.astimezone(LOCAL).date().isoformat()
        parked = p.get('Gear') in ('ShiftStateP', 'P') and _number(p.get('VehicleSpeed'), 0, 300) == 0
        index = bisect_right(starts, at) - 1
        end = drives[index]['end_date'] if index >= 0 else None
        rested = parked and (index < 0 or (end is not None and at - _utc(end) >= timedelta(hours=2)))
        comparable = rested and temp is not None
        if day not in days or (comparable and not days[day]['comparable']):
            days[day] = {'at': at, 'day': day, 'temp': temp, 'comparable': comparable, **values}
    return {'days': list(days.values()), 'latest': latest}


def _tire_samples(c, car, start, end):
    cond, params = _window('start_date', None, end)
    if start:
        cond += ' AND (end_date IS NULL OR end_date >= %s)'
        params.append(start - timedelta(hours=2))
    drives = c.execute(f"""
        SELECT start_date, end_date FROM drives WHERE car_id=%s AND {cond} ORDER BY start_date,id
    """, (car, *params)).fetchall()
    return _pressure_history(_frames(c, car, start, end, PRESSURE.values()), drives)


def _relative(row, wheel):
    """Peer comparison controls for common-mode changes in the four tires."""
    return round(row[wheel] - median(row[w] for w in WHEELS if w != wheel), 3)


def _pressure_trends(days):
    eligible = [day for day in days if day['comparable']]
    if not eligible:
        return None
    last = eligible[-1]
    sample = [day for day in eligible if abs(day['temp'] - last['temp']) <= 3
              and last['at'] - day['at'] <= timedelta(days=30)]
    span = (last['at'] - sample[0]['at']).days
    usable = len(sample) >= 6 and span >= 7
    reference = sample[:3] if usable else sample[:1]
    wheels = {}
    if len(sample) >= 2:
        for w in WHEELS:
            initial = _middle([row[w] for row in reference], 3)
            peers = _middle([_relative(row, w) for row in reference], 3)
            change = round(last[w] - initial, 3)
            relative = round(_relative(last, w) - peers, 3)
            persistent = usable and all(round(row[w] - initial, 3) <= -.15
                                        and round(_relative(row, w) - peers, 3) <= -.10
                                        for row in sample[-2:])
            wheels[w] = {'initial': initial, 'baseline_gap': peers, 'value': last[w],
                         'change': change, 'relative': relative, 'watch': persistent}
    return {'from': sample[0]['at'], 'at': last['at'], 'days': len(sample),
            'span': span, 'temp': last['temp'], 'qualified': usable, 'wheels': wheels}


def _pressure_rises(days):
    """Only report an upward step if it persisted on another comparable day."""
    sample = [day for day in days if day['comparable']]
    events = []
    for a, b, followup in zip(sample, sample[1:], sample[2:]):
        if followup['at'] - a['at'] > timedelta(days=7):
            continue
        if max(abs(day['temp'] - a['temp']) for day in (b, followup)) > 3:
            continue
        rises = {w: round(b[w] - a[w], 3) for w in WHEELS
                 if round(min(b[w], followup[w]) - a[w], 3) >= .15}
        if rises:
            events.append({'from': a['at'], 'at': b['at'], 'verified_at': followup['at'], 'rises': rises})
    return events


def _tires(c, car, start, end):
    result = _tire_samples(c, car, start, end)
    targets = {}
    for row in c.execute("""
        SELECT path,value,COALESCE(source_time,received_at) AS at FROM field_values
        WHERE car_id=%s AND valid AND endpoint IN ('vehicle_data','vehicle_data_cached')
          AND path IN ('vehicle_state.tpms_rcp_front_value','vehicle_state.tpms_rcp_rear_value')
          AND (endpoint <> 'vehicle_data_cached' OR source_time IS NOT NULL)
        ORDER BY at DESC
    """, (car,)):
        target = _number(row['value'], 1.5, 5)
        if target is not None:
            axle = 'f' if 'front' in row['path'] else 'r'
            targets.setdefault(axle, {'target': target, 'at': row['at']})
    result.update(targets=targets, trend=_pressure_trends(result['days']), rises=_pressure_rises(result['days']))
    return result


def pressure_days(c, car, now):
    """For the existing AI todo review, fetch just the last month of evidence."""
    end = _utc(now).replace(tzinfo=None)
    return _tire_samples(c, car, end - timedelta(days=31), end)['days']


def pressure_todos(days, latest, previous, now):
    """Propose trend tasks, requiring two independent dates for either change."""
    changes = {}
    trend = _pressure_trends(days)
    if trend is None or not 0 <= (now - trend['at']).total_seconds() <= 3 * 86400:
        return changes
    for w, values in latest.items():
        key = 'pressure_trend_' + w
        previous_task = previous.get(key)
        current, target = values
        if previous_task and previous_task['completed_at'] is None:
            trigger = previous_task['evidence']
            observations = [day for day in days if day['comparable']
                            and day['at'] > previous_task['observed_at']]
            if len(observations) < 2 or abs(current - target) > .15:
                continue
            recovered = all(round(day[w] - trigger['value'], 3) >= .10
                            and round(abs(day[w] - target), 3) <= .15
                            and _relative(day, w) >= trigger['baseline_gap'] - .05
                            for day in observations[-2:])
            if recovered:
                evidence = {'value': observations[-1][w], 'target': target,
                            'relative': _relative(observations[-1], w), 'days': 2}
                changes[key] = ('complete', observations[-1]['at'], evidence, previous_task['id'])
            continue
        if previous_task and trend['at'] <= previous_task['completed_at']:
            continue
        wheel = trend['wheels'].get(w)
        if (wheel and wheel['watch'] and current < target and wheel['value'] < target
                and round(current - wheel['value'], 3) <= .05):
            evidence = {**wheel, 'days': trend['days'], 'span': trend['span'], 'target': target}
            changes[key] = ('create', trend['at'], evidence, None)
    return changes


def _version_windows(updates, start, end):
    periods = []
    for row in updates:
        version = str(row['version'] or '').strip().split(' ', 1)[0]
        at = row['at']
        if not version or at is None or at >= end:
            continue
        if periods and version == periods[-1]['version']:
            continue
        if periods:
            periods[-1]['to'] = at
        periods.append({'version': version, 'seen': at, 'from': max(at, start) if start else at, 'to': end})
    return [period for period in periods if period['to'] > period['from']]


def _version_drives(c, car, start, end):
    return c.execute("""
        WITH trips AS (
            SELECT id, start_date, end_date, distance, start_position_id, end_position_id,
                outside_temp_avg, start_rated_range_km - end_rated_range_km AS used
            FROM drives d WHERE car_id=%s AND start_date >= %s AND end_date <= %s
              AND start_date < end_date AND distance >= 1
              AND NOT EXISTS (
                  SELECT 1 FROM charging_processes s
                  WHERE s.car_id=d.car_id AND s.start_date < d.end_date
                    AND coalesce(s.end_date,d.end_date) > d.start_date)
        ), temperatures AS (
            SELECT p.drive_id, percentile_cont(0.5) WITHIN GROUP (ORDER BY p.outside_temp) AS ambient
            FROM positions p JOIN trips t ON t.id=p.drive_id
            LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
            WHERE p.car_id=%s AND p.outside_temp IS NOT NULL
              AND (p.source IN ('teslamate_import','fleet_api') OR r.payload ? 'OutsideTemp')
            GROUP BY p.drive_id
        )
        SELECT t.id, t.start_date, t.end_date, t.distance, t.used,
               coalesce(a.ambient, t.outside_temp_avg) AS ambient,
               s.latitude AS start_lat, s.longitude AS start_lon,
               e.latitude AS end_lat, e.longitude AS end_lon
        FROM trips t LEFT JOIN temperatures a ON a.drive_id=t.id
        LEFT JOIN positions s ON s.id=t.start_position_id AND s.car_id=%s
        LEFT JOIN positions e ON e.id=t.end_position_id AND e.car_id=%s
        ORDER BY t.start_date,t.id
    """, (car, start, end, car, car, car)).fetchall()


def _alerts(c, car, start, end):
    # A stream may replay active alerts at each connection. Count the start
    # of the same alert only once, regardless of later changes to its payload.
    events = c.execute("""
        SELECT DISTINCT split_part(payload->>'sub','/',1) AS name, a->>'StartedAt' AS at
        FROM raw_responses r
        CROSS JOIN LATERAL jsonb_array_elements(CASE
            WHEN jsonb_typeof(payload->'payload')='array' THEN payload->'payload'
            ELSE jsonb_build_array(payload->'payload') END) a
        WHERE car_id=%s AND endpoint='fleet_telemetry_alerts' AND received_at >= %s
          AND a ? 'StartedAt'
    """, (car, _utc(start)))
    seen = set()
    for row in events:
        if not row['name'] or not row['at']:
            continue
        try:
            at = datetime.fromisoformat(row['at'])
        except ValueError:
            try:
                at = parsedate_to_datetime(row['at'])
            except (ValueError, TypeError, OverflowError):
                continue
        at = _utc(at).replace(tzinfo=None, microsecond=0)
        if start <= at < end:
            seen.add((row['name'], at))
    return [at for name, at in seen]


def _distance(a, b, side):
    """Endpoint separation in meters for local (<500 m) comparisons."""
    lat1 = _number(a[side + '_lat'], -90, 90)
    lat2 = _number(b[side + '_lat'], -90, 90)
    lon1 = _number(a[side + '_lon'], -180, 180)
    lon2 = _number(b[side + '_lon'], -180, 180)
    if None in (lat1, lon1, lat2, lon2) or (lat1, lon1) == (0, 0) or (lat2, lon2) == (0, 0):
        return float('inf')
    return hypot(lat1 - lat2, (lon1 - lon2) * cos(radians((lat1 + lat2) / 2))) * 111_200


def _trip_summary(trips):
    valid = [row for row in trips if row['used'] is not None and row['used'] > 0]
    km = sum(float(row['distance']) for row in valid)
    used = sum(float(row['used']) for row in valid)
    seconds = sum((row['end_date'] - row['start_date']).total_seconds() for row in valid)
    return {'count': len(trips), 'usable': len(valid),
            'distance': round(sum(float(row['distance']) for row in trips), 1),
            'achievement': round(100 * km / used, 1) if used else None,
            'minutes_per_10km': round(seconds / (6 * km), 1) if km else None}


def _matched_routes(before, after, at):
    """One-to-one matches near an update. Never reuse a familiar commute."""
    def eligible(row):
        return (row['distance'] >= 5 and row['used'] is not None and row['used'] > 0
                and _number(row['ambient'], -60, 70) is not None)

    available = [row for row in before if eligible(row) and row['start_date'] >= at - timedelta(days=28)]
    pairs = []
    for new in after:
        if not eligible(new) or new['end_date'] > at + timedelta(days=28):
            continue
        matches = []
        for i, old in enumerate(available):
            distance = abs(float(new['distance']) / float(old['distance']) - 1)
            temperature = abs(float(new['ambient']) - float(old['ambient']))
            if distance > .150001 or temperature > 5:
                continue
            origin, destination = _distance(new, old, 'start'), _distance(new, old, 'end')
            if max(origin, destination) <= 500:
                matches.append((distance * 100 + temperature + (origin + destination) / 100, i))
        if matches:
            _, index = min(matches)
            pairs.append((available.pop(index), new))
    return {'count': len(pairs), 'before': _trip_summary([a for a, _ in pairs]),
            'after': _trip_summary([b for _, b in pairs]),
            'pairs': [{'before': a['id'], 'after': b['id'], 'km': round(float(b['distance']), 1),
                       'ambient_delta': round(float(b['ambient']) - float(a['ambient']), 1)}
                      for a, b in pairs]}


def _firmware(c, car, start, end):
    from journal_energy import parking

    end = min(end or datetime.max, datetime.now(UTC).replace(tzinfo=None))
    updates = c.execute("""
        SELECT version,end_date AS at FROM updates
        WHERE car_id=%s AND end_date < %s ORDER BY end_date,id
    """, (car, end)).fetchall()
    periods = _version_windows(updates, start, end)
    if not periods:
        return {'versions': []}
    first = periods[0]['from']
    drives = _version_drives(c, car, first, end)
    charging = _sessions(c, car, first, end)
    alerts = _alerts(c, car, first, end)
    idle = parking(c, car, first, end)['rows']
    sleeps = c.execute("""
        SELECT start_date,end_date FROM states WHERE car_id=%s AND state='asleep'
        AND start_date < %s AND end_date > %s
    """, (car, end, first)).fetchall()
    previous = None
    for p in periods:
        a, b = p['from'], p['to']
        elapsed_days = (b - a).total_seconds() / 86400
        trips = [row for row in drives if a <= row['start_date'] and row['end_date'] <= b]
        dc = [row['peak'] for row in charging if a <= row['start_date'] and row['end_date'] <= b
              and _charge_kind(row) == 'dc' and row['peak'] is not None]
        stops = [row for row in idle if a <= row['start'] and row['end'] <= b
                 and row['loss_km'] is not None and not row['partial']]
        hours = sum(row['hours'] for row in stops)
        asleep = sum((min(b, row['end_date']) - max(a, row['start_date'])).total_seconds()
                     for row in sleeps if row['start_date'] < b and row['end_date'] > a)
        seen_alerts = sum(a <= at < b for at in alerts)
        p.update(_trip_summary(trips), dc_sessions=len(dc), dc_peak=_middle(dc, 1),
                 parked_hours=round(hours, 1), parked_count=len(stops),
                 parked_rate=round(sum(row['loss_km'] for row in stops) / hours, 3) if hours else None,
                 asleep_hours=round(asleep / 3600, 1) if asleep else None,
                 alerts=seen_alerts, alerts_per_day=round(seen_alerts / elapsed_days, 2)
                 if elapsed_days >= 3 else None, comparison=None)
        if previous is not None:
            p['comparison'] = _matched_routes(previous, trips, a)
        previous = trips
    return {'versions': list(reversed(periods))}


def _pulse(now, health, state, signal, written, settings, used):
    """Separate a paused polling budget from MQTT and vehicle activity."""
    checks = {}

    def add(key, level, reason, at):
        checks[key] = {'level': level, 'reason': reason, 'at': at}

    def age(at):
        return max(0, (now - _utc(at)).total_seconds()) if at else float('inf')

    telemetry = health.get('telemetry', {})
    poller = health.get('collector', {})
    mqtt_at, poll_at = telemetry.get('heartbeat'), poller.get('heartbeat')
    if age(mqtt_at) > 90:
        add('mqtt', 'bad', 'stale', mqtt_at)
    elif not telemetry.get('mqtt') or telemetry['state'] != 'running':
        add('mqtt', 'bad', 'disconnected', mqtt_at)
    else:
        add('mqtt', 'good', 'connected', mqtt_at)

    poll_state = poller.get('state')
    if age(poll_at) > 180:
        add('collector', 'bad', 'stale', poll_at)
    elif poll_state == 'running':
        add('collector', 'good', 'running', poll_at)
    elif poll_state in ('daily_limit', 'paused_budget', 'rate_limited', 'tesla_budget_limit'):
        add('collector', 'idle' if poll_state == 'daily_limit' else 'warn', poll_state, poll_at)
    else:
        add('collector', 'bad', 'authorization_required' if poll_state == 'authorization_required' else 'error', poll_at)

    vehicle = state.get('state')
    if vehicle in ('offline', 'asleep'):
        add('stream', 'idle', vehicle, signal)
    elif vehicle in ('driving', 'charging'):
        grace = 120 if vehicle == 'driving' else 600
        quiet = age(signal)
        if quiet <= grace:
            add('stream', 'good', 'receiving', signal)
        elif age(state.get('start_date')) <= grace:
            add('stream', 'idle', 'waiting', signal)
        else:
            add('stream', 'bad' if quiet > grace * 3 else 'warn', 'missing', signal)
    elif age(signal) <= 180:
        add('stream', 'good', 'receiving', signal)
    else:
        # Even an online parked car may stay silent when no values change.
        add('stream', 'idle', 'waiting', signal)

    write = max((_utc(t) for t in (mqtt_at, poll_at, written) if t), default=None)
    if age(write) <= 180:
        add('database', 'good', 'writes', write)
    else:
        add('database', 'warn', 'readable', write)
    cap = min(160, int(_number(settings.get('daily_request_limit'), 0, 1e9) or 0))
    if not settings.get('enabled') or not settings.get('budget_verified') or not cap:
        add('budget', 'idle', 'paused_budget', now)
    elif used >= cap:
        add('budget', 'idle', 'daily_limit', now)
    else:
        add('budget', 'good', 'available', now)
    issues = [k for k, row in checks.items() if row['level'] in ('warn', 'bad')]
    return {'at': now, 'vehicle': vehicle, 'checks': checks, 'issues': issues, 'used': used,
            'limit': cap, 'remaining': max(0, cap - used)}


def _trip_diagnostics(rows, now):
    grouped = {}
    for row in rows:
        item = grouped.setdefault(row['drive_id'], {
            'id': row['drive_id'], 'start': row['start_date'], 'end': row['end_date'],
            'reason': row['end_reason'], 'gps': [], 'power': [], 'samples': 0,
        })
        if row['at'] is None or not item['start'] <= row['at'] <= (item['end'] or now):
            continue
        item['samples'] += 1
        for key in ('gps', 'power'):
            if row[key]:
                item[key].append(row['at'])
    for item in grouped.values():
        end = item['end'] or now
        item['issues'] = ['interrupted'] if item['reason'] == 'observation_gap' else []
        elapsed = (end - item['start']).total_seconds()
        for key in ('gps', 'power'):
            events = item[key]
            times = [item['start'], *events, end]
            gap = max((b - a).total_seconds() for a, b in zip(times, times[1:]))
            item[key] = len(events)
            item[key + '_gap'] = round(gap) if events else None
            if (not events and (item['end'] or elapsed > 180)) or gap > 180:
                item['issues'].append(key)
    return list(grouped.values())


def _monitor(c, car, compact):
    now = datetime.now(UTC)
    health = {row['component']: row for row in c.execute("""
        SELECT component,heartbeat,state,detail->'mqtt' AS mqtt FROM collector_health
        WHERE component IN ('telemetry','collector')
    """)}
    state = c.execute("""
        SELECT state,start_date FROM states WHERE car_id=%s ORDER BY start_date DESC,id DESC LIMIT 1
    """, (car,)).fetchone() or {}
    signal = c.execute("""
        SELECT max(received_at) AS at FROM field_values
        WHERE car_id=%s AND endpoint='fleet_telemetry' AND valid
    """, (car,)).fetchone()['at']
    written = c.execute("""
        SELECT max(received_at) AS at FROM raw_responses WHERE car_id=%s
    """, (car,)).fetchone()['at']
    settings = c.execute("SELECT settings FROM collector_settings WHERE id=1").fetchone()
    usage = c.execute("""
        SELECT count(*) FILTER (WHERE category='request') AS requests,
               count(*) FILTER (WHERE category='telemetry_signal' AND car_id=%s) AS frames
        FROM api_usage WHERE requested_at>now()-interval '24 hours'
    """, (car,)).fetchone()
    result = _pulse(now, health, state, signal, written, settings['settings'] if settings else {}, usage['requests'])
    if compact:
        return result
    result['frames'] = usage['frames']
    result['archive_at'] = written
    rows = c.execute("""
        WITH recent AS (
            SELECT id,start_date,end_date,end_reason FROM drives
            WHERE car_id=%s AND distance >= 1 ORDER BY start_date DESC,id DESC LIMIT 5
        )
        SELECT t.id AS drive_id, t.start_date, t.end_date, t.end_reason,p.date AS at,
               p.latitude BETWEEN -90 AND 90 AND p.longitude BETWEEN -180 AND 180
               AND (p.latitude <> 0 OR p.longitude <> 0)
               AND (p.source IN ('teslamate_import','fleet_api') OR
                    (r.payload->'Location' ?& ARRAY['latitude','longitude'])) AS gps,
               p.power IS NOT NULL AND
               (p.source IN ('teslamate_import','fleet_api') OR
                jsonb_typeof(r.payload->'PackCurrent')='number') AS power
        FROM recent t LEFT JOIN positions p ON p.drive_id=t.id AND p.car_id=%s
        LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
        ORDER BY t.start_date DESC,t.id DESC,p.date,p.id
    """, (car, car))
    result['drives'] = _trip_diagnostics(rows, now.replace(tzinfo=None))
    return result


def report(c, car, view, start, end):
    """All calls use the existing read-only connection, never a vehicle API."""
    if view in ('pulse', 'monitor'):
        return _monitor(c, car, view == 'pulse')
    readers = {'battery': _battery, 'tires': _tires, 'firmware': _firmware}
    if view not in readers:
        raise ValueError('未知记录类型')
    return readers[view](c, car, start, end)
