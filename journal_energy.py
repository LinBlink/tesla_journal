"""Read-only battery accounting for Tesla Journal.

Positions are assembled snapshots. With Fleet Telemetry a new GPS update can
carry old power; only actual current frames are evidence of new power.
All timestamps passed to this module are naive UTC, as in positions.date.
"""
from bisect import bisect_left, bisect_right
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from math import isfinite
from statistics import median

from comfort import comfort_report, efficiency, utc

CHARGING_OVERLAP = """EXISTS (
    SELECT 1 FROM charging_processes plug
    WHERE plug.car_id=d.car_id
      AND plug.start_date < COALESCE(d.end_date, now() AT TIME ZONE 'UTC')
      AND COALESCE(plug.end_date, now() AT TIME ZONE 'UTC') > d.start_date
)"""
# No extrapolation across gaps. Production medians are 30 s (current)
# and 60 s (voltage). Vehicle API position snapshots are independent.
CURRENT_GAP = 45
VOLTAGE_AGE = 90
SNAPSHOT_GAP = 15
CHINA = timezone(timedelta(hours=8))


def finite(n):
    if isinstance(n, bool):
        return None
    try:
        value = float(n)
        return value if isfinite(value) else None
    except (ValueError, TypeError, OverflowError):
        return None


def clock_ms(date):
    return round(utc(date).timestamp() * 1000)


def day_of(ts):
    return utc(ts).astimezone(CHINA).date().isoformat()


def date_clause(start, end, name='d.start_date'):
    parts, args = [], []
    for op, limit in (('>=', start), ('<', end)):
        if limit is not None:
            parts.append(f' AND {name} {op} %s')
            args.append(limit)
    return ''.join(parts), args


def trips(c, car, start=None, end=None, drive_id=None):
    cond, args = date_clause(start, end)
    if drive_id is not None:
        cond += ' AND d.id=%s'
        args.append(drive_id)
    else:
        cond += ' AND d.end_date IS NOT NULL AND d.distance>=1'
    return c.execute(f"""
        SELECT d.id,d.start_date,d.end_date,d.distance,d.duration_min,
               d.start_rated_range_km,d.end_rated_range_km,d.custom_name,
               d.start_km,d.end_km,d.source,d.end_reason,d.speed_max,
               COALESCE(ga.name,a.name,a.road,a.display_name) AS origin,
               CASE WHEN d.end_date IS NOT NULL THEN
                 COALESCE(gb.name,b.name,b.road,b.display_name) END AS destination,
               ps.latitude AS lat1, ps.longitude AS lon1, pe.latitude AS lat2, pe.longitude AS lon2,
               ps.outside_temp AS temperature, pe.date AS last_at,
               {CHARGING_OVERLAP} AS charging
        FROM drives d LEFT JOIN positions ps ON ps.id=d.start_position_id AND ps.car_id=d.car_id
          LEFT JOIN positions pe ON pe.id=d.end_position_id AND pe.car_id=d.car_id
          LEFT JOIN geofences ga ON ga.id=d.start_geofence_id
          LEFT JOIN geofences gb ON gb.id=d.end_geofence_id
          LEFT JOIN addresses a ON a.id=d.start_address_id
          LEFT JOIN addresses b ON b.id=d.end_address_id
        WHERE d.car_id=%s {cond} ORDER BY d.start_date,d.id
    """, [car, *args]).fetchall()


def achievement(d):
    first, last = finite(d['start_rated_range_km']), finite(d['end_rated_range_km'])
    km = finite(d['distance'])
    if (not d['end_date'] or d['charging'] or first is None or last is None
            or first <= last or not km or km <= 0):
        return None
    return km / (first - last) * 100


def range_totals(drives):
    valid = [(d, achievement(d)) for d in drives]
    valid = [(d, rate) for d, rate in valid if rate is not None]
    km = sum(float(d['distance']) for d, _ in valid)
    used = sum(float(d['start_rated_range_km']) - float(d['end_rated_range_km']) for d, _ in valid)
    return {
        'valid': len(valid), 'distance_km': km, 'used_km': used,
        'combined_pct': 100 * km / used if used else None,
        'average_pct': sum(rate for _, rate in valid) / len(valid) if valid else None,
    }


def power_samples(rows):
    """Return genuine readings (timestamp, kW, max span). Zero voltage breaks pairing."""
    voltages, currents, power = {}, {}, {}
    for row in rows:
        at = row['date']
        if row['source'] == 'fleet_telemetry':
            if row['has_voltage']:
                voltages[at] = finite(row['volts'])
            if row['has_current']:
                currents[at] = finite(row['amps']) if row.get('allowed', True) else None
        elif row['source'] in ('fleet_api', 'teslamate_import'):
            kw = finite(row['power'])
            if kw is not None and abs(kw) <= 1500:
                power[at] = (kw, SNAPSHOT_GAP)
    times = sorted(voltages)
    for at, amps in currents.items():
        if amps is None or abs(amps) > 2500 or not times:
            power[at] = (None, CURRENT_GAP)
            continue
        idx = bisect_left(times, at)
        near = min(times[max(0, idx-1):idx+1], key=lambda t: abs(t-at))
        volts = voltages[near]
        valid = (abs((near-at).total_seconds()) <= VOLTAGE_AGE and
                 volts is not None and 100 <= volts <= 1100)
        # This car reports discharge current with a negative sign.
        kw = -amps * volts / 1000 if valid else None
        power[at] = (kw if kw is not None and abs(kw) <= 1500 else None, CURRENT_GAP)
    return [(at, *power[at]) for at in sorted(power)]


def split_kwh(p, q, seconds):
    """Exact positive and negative areas of a piecewise-linear power trace."""
    scale = seconds / 7200
    if p * q >= 0:
        return max(p+q, 0) * scale, max(-p-q, 0) * scale
    # Split at the actual zero crossing, not halfway between two samples.
    width = abs(q - p)
    return max(p, q)**2 / width * scale, min(p, q)**2 / width * scale


def values(discharge, regen, covered, seconds, count, km):
    valid = covered > 0
    net = discharge - regen if valid else None
    coverage = min(covered / seconds, 1) if seconds > 0 else 0
    return {
        'samples': count, 'duration_s': seconds, 'covered_s': covered,
        'coverage_pct': 100 * coverage, 'distance_km': km,
        'discharge_kwh': discharge if valid else None, 'regen_kwh': regen if valid else None,
        'net_kwh': net, 'regen_pct': 100 * regen / discharge if discharge > 0 else None,
        # Do not inflate observed energy by dividing by coverage.
        'kwh_per_100km': 100 * net / km if valid and coverage >= .90 and km > 0 else None,
    }


def integrate(d, rows, *, detail=False):
    start, end = d['start_date'], d['end_date'] or d['last_at'] or d['start_date']
    duration = max(0., (end-start).total_seconds())
    samples = [] if d['charging'] else power_samples(rows)
    ordered = [(t, v, g) for t, v, g in samples if start <= t <= end]
    discharge = regen = covered = 0.
    spans, gaps = [], []
    for (a, p, p_gap), (b, q, q_gap) in zip(ordered, ordered[1:]):
        dt = (b-a).total_seconds()
        if p is None or q is None or not 0 < dt <= min(p_gap, q_gap):
            continue
        used, back = split_kwh(p, q, dt)
        discharge += used
        regen += back
        covered += dt
        gaps.append(dt)
        if detail:
            spans.append([clock_ms(a), clock_ms(b), round(p, 3), round(q, 3)])
    n = sum(v is not None for _, v, _ in ordered)
    result = values(discharge, regen, covered, duration, n, float(d['distance'] or 0))
    result.update(median_gap_s=median(gaps) if gaps else None, charging_overlap=d['charging'],
                  rate_pct=achievement(d), drive_id=d['id'])
    if detail:
        result['spans'] = spans
    return result


def by_drive(c, car, drives, *, detail=False):
    """Query actual signals in batches, never turn a repeated GPS value into a meter."""
    results = {}
    for offset in range(0, len(drives), 150):
        batch = drives[offset:offset+150]
        frames = defaultdict(list)
        for row in c.execute("""
            SELECT p.drive_id, p.date, p.power, p.source,
                   r.payload ? 'PackVoltage' AS has_voltage,
                   r.payload ? 'PackCurrent' AS has_current,
                   r.payload->>'PackVoltage' AS volts, r.payload->>'PackCurrent' AS amps,
                   COALESCE(r.payload->>'DetailedChargeState','') NOT IN
                     ('DetailedChargeStateCharging','DetailedChargeStateStarting','Charging','Starting')
                   AND COALESCE(r.payload->>'Gear','') NOT IN ('P','ShiftStateP') AS allowed
            FROM positions p LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
            WHERE p.car_id=%s AND p.drive_id=ANY(%s)
              AND (p.source IN ('teslamate_import','fleet_api') OR
                  (r.endpoint='fleet_telemetry' AND r.status=200
                   AND r.payload ?| ARRAY['PackVoltage','PackCurrent']))
            ORDER BY p.drive_id,p.date,p.id
        """, (car, [d['id'] for d in batch])):
            frames[row['drive_id']].append(row)
        for d in batch:
            results[d['id']] = integrate(d, frames[d['id']], detail=detail)
    return results


def combine(measurements):
    rows = list(measurements)
    def total(key):
        return sum(row[key] or 0 for row in rows)
    result = values(total('discharge_kwh'), total('regen_kwh'), total('covered_s'),
                    total('duration_s'), total('samples'), total('distance_km'))
    # A long, well-sampled slow trip can hide a short unmetered highway
    # trip in a time-weighted average. Don't include its km in an intensity.
    if any(row['kwh_per_100km'] is None for row in rows):
        result['kwh_per_100km'] = None
    result.update(count=len(rows), measured_count=sum(r['covered_s'] > 0 for r in rows),
                  charging_overlaps=sum(r['charging_overlap'] for r in rows))
    return result


def drive_energy(c, car, drive_id):
    drives = trips(c, car, drive_id=drive_id)
    if not drives:
        raise ValueError('未找到该行程')
    return by_drive(c, car, drives, detail=True)[drive_id]


def period_energy(c, car, start, end):
    drives = trips(c, car, start, end)
    return combine(by_drive(c, car, drives).values())

def km_between(a, b):
    from math import cos, radians, hypot
    if any(v is None for v in (*a, *b)):
        return None
    y, x = map(float, a)
    u, v = map(float, b)
    return 111.2 * hypot(y-u, (x-v) * cos(radians((y+u)/2)))


def charge_rows(c, car, start=None, end=None):
    cond, args = date_clause(start, end, 's.start_date')
    return c.execute(f"""
        SELECT s.id,s.start_date,s.end_date,s.charge_energy_added,s.cost,
               s.start_rated_range_km,s.end_rated_range_km,
               COALESCE(g.name,a.name,a.road,a.display_name) AS location,
               p.odometer, p.latitude, p.longitude, p.outside_temp
        FROM charging_processes s
        LEFT JOIN positions p ON p.id=s.position_id AND p.car_id=s.car_id
        LEFT JOIN addresses a ON a.id=s.address_id
        LEFT JOIN geofences g ON g.id=s.geofence_id
        WHERE s.car_id=%s {cond}
        ORDER BY s.start_date,s.id
    """, [car, *args]).fetchall()


def stationary_windows(drives, charges, latest, start, end):
    """Measure between adjacent activity boundaries. A charge interrupts a stop."""
    events = []
    for d in drives:
        events.append((d['start_date'], d['end_date'], {
            'id': d['id'], 'kind': 'drives',
            'a': (d['start_km'], d['lat1'], d['lon1'], d['start_rated_range_km']),
            'b': (d['end_km'], d['lat2'], d['lon2'], d['end_rated_range_km']),
            'name': d['destination']}))
    for s in charges:
        loc = s['odometer'], s['latitude'], s['longitude']
        events.append((s['start_date'], s['end_date'], {
            'id': s['id'], 'kind': 'charging',
            'a': (*loc, s['start_rated_range_km']), 'b': (*loc, s['end_rated_range_km']),
            'name': s['location']}))
    if latest and latest['date']:
        events.append((latest['date'], None, {
            'kind': 'latest', 'id': None,
            'a': (latest['odometer'], latest['latitude'], latest['longitude'],
                  latest['rated_battery_range_km'])}))
    events.sort(key=lambda e: e[0])
    stops = []
    prev = None
    for at, finish, event in events:
        if prev:
            left, before = prev
            if left is None:
                break  # still on a trip or plugged in
            if at < left:
                if finish and finish > left:
                    prev = finish, event
                continue
            hours = (at-left).total_seconds()/3600
            if hours >= .5 and (start is None or left >= start) and (end is None or left < end):
                km1, y1, x1, r1 = map(finite, before['b'])
                km2, y2, x2, r2 = map(finite, event['a'])
                moved = km2-km1 if km1 is not None and km2 is not None else None
                dist = km_between((y1,x1),(y2,x2))
                reason = None
                # Sub-kilometre moves are not retained as drives. Reject gaps
                # with evidence of movement instead of labelling them drain.
                if moved is None or abs(moved) > .5 or (dist is not None and dist > .4):
                    reason = 'motion' if moved is not None else 'odometer'
                elif r1 is None or r2 is None or min(r1, r2) < 0:
                    reason = 'range'
                loss = r1-r2 if reason is None else None
                stops.append({'start': left, 'end': at, 'hours': hours,
                              'start_km': r1, 'end_km': r2, 'location': before.get('name'),
                              'loss_km': loss, 'km_per_hour': loss/hours if loss is not None else None,
                              'reason': reason, 'partial': event['kind'] == 'latest',
                              'kind': before['kind'], 'id': before['id'],
                              'next_drive': event['id'] if event['kind'] == 'drives' else None})
        prev = finish, event
    return stops


def parking_context(c, car, stops):
    if not stops:
        return
    first, last = stops[0]['start'], stops[-1]['end']
    signals = c.execute("""
        SELECT COALESCE(source_time, received_at) AT TIME ZONE 'UTC' AS at,
               payload->>'SentryMode' AS sentry, payload->>'HvacPower' AS hvac,
               payload->>'DetailedChargeState' AS charger, payload->>'Gear' AS gear,
               payload->>'VehicleSpeed' AS speed
        FROM raw_responses WHERE car_id=%s AND endpoint='fleet_telemetry' AND status=200
          AND received_at BETWEEN %s AND %s
          AND payload ?| ARRAY['SentryMode','HvacPower','DetailedChargeState','Gear','VehicleSpeed']
        ORDER BY 1,id
    """, (car, utc(first), utc(last)+timedelta(minutes=5))).fetchall()
    times = [s['at'] for s in signals]
    states = c.execute("""
        SELECT state,start_date FROM states
        WHERE car_id=%s AND start_date BETWEEN %s AND %s AND state IN ('online','asleep')
        ORDER BY start_date,id
    """, (car, first, last)).fetchall()
    state_times = [s['start_date'] for s in states]
    pos = c.execute("""
        SELECT date, odometer, speed, is_climate_on
        FROM positions
        WHERE car_id=%s AND date >= %s AND date <= %s
          AND (speed IS NOT NULL OR is_climate_on IS TRUE OR odometer IS NOT NULL)
        ORDER BY date,id
    """, (car, first, last)).fetchall()
    pos_times = [p['date'] for p in pos]
    for stop in stops:
        a, b = stop['start'], stop['end']
        flags, hvac = set(), False
        pos_edge = pos[bisect_left(pos_times, a):bisect_right(pos_times, b)]
        pos_slice = [p for p in pos_edge if a < p['date'] < b]
        odos = [finite(p['odometer']) for p in pos_edge]
        odos = [o for o in odos if o is not None]
        odo_span = (max(odos) - min(odos)) if len(odos) >= 2 else 0.0
        if odo_span > .5 or any((finite(p['speed']) or 0) > 5 for p in pos_slice):
            stop.update(reason='motion', loss_km=None, km_per_hour=None)
        if any(bool(p['is_climate_on']) for p in pos_slice):
            hvac = True
        settle = a + timedelta(seconds=60)
        finish = b - timedelta(seconds=10)
        for s in signals[bisect_left(times,a):bisect_left(times,b)]:
            val = s['sentry']
            if val in ('SentryModeStateOff','false','0'):
                flags.add('off')
            elif val in ('SentryModeStateArmed','SentryModeStateAware','SentryModeStatePanic','true','1'):
                flags.add('armed')
            elif val == 'SentryModeStateIdle':
                flags.add('idle')
            hvac |= s['hvac'] in ('HvacPowerStateOn','true','1')
            if s['charger'] in ('DetailedChargeStateCharging','Charging'):
                stop.update(reason='charge', loss_km=None, km_per_hour=None)
            spd_kmh = (finite(s['speed']) or 0) * 1.609344
            if spd_kmh > 5 and a < s['at'] < b:
                stop.update(reason='motion', loss_km=None, km_per_hour=None)
            # Sub-kilometre deleted moves may creep under 5 km/h or shift Gear without high speed.
            if s['gear'] in ('D','R','ShiftStateD','ShiftStateR') and settle <= s['at'] < finish:
                if spd_kmh > 2 or odo_span > .1:
                    stop.update(reason='motion', loss_km=None, km_per_hour=None)
        # States such as offline do not prove sleep. Only use explicit evidence.
        sleep = None
        wakes = 0
        sleeping = False
        for st in states[bisect_left(state_times, a):bisect_left(state_times, b)]:
            if st['state'] == 'asleep':
                sleeping = True
                if sleep is None:
                    sleep = (st['start_date']-a).total_seconds()/60
            elif sleeping:
                wakes += 1
                sleeping = False
        sentry = ('mixed' if 'off' in flags and len(flags)>1 else
                  'armed' if 'armed' in flags else next(iter(flags), None))
        stop.update(sentry=sentry, hvac=hvac, first_sleep_min=sleep,
                    wakes=wakes if sleep is not None else None)


def parking_projection(stops, snapshot):
    """Extrapolate a historical hourly drop, keeping observed gains at zero.

    Only completed, measured long stops ending by the snapshot are evidence.
    The current parked interval must not train its own projection.
    """
    at = (snapshot or {}).get('date')
    rated = finite((snapshot or {}).get('rated_battery_range_km'))
    if not at or rated is None or rated < 0:
        return None
    sample = [st for st in stops if st['loss_km'] is not None and not st['partial']
              and st['end'] <= at and st['hours'] >= 4]
    hours = sum(st['hours'] for st in sample)
    result = {'at':at, 'rated_km':rated, 'count':len(sample), 'hours':hours}
    if len(sample) >= 3 and hours >= 24:
        rates = [max(0., st['km_per_hour']) for st in sample]
        result.update(rate=median(rates), low=quantile(rates,.25), high=quantile(rates,.75))
    return result


def parking(c, car, start=None, end=None, *, drives=None, charges=None):
    if drives is None:
        drives = trips(c, car)
    if charges is None:
        charges = charge_rows(c, car)
    # Include an unfinished trip as a closing boundary only.
    active = c.execute("""SELECT id FROM drives WHERE car_id=%s AND end_date IS NULL
                          ORDER BY start_date DESC LIMIT 1""", (car,)).fetchone()
    if active:
        drives = [*drives, *trips(c, car, drive_id=active['id'])]
    last = c.execute("""
        SELECT p.date,p.odometer,p.latitude,p.longitude,p.rated_battery_range_km
        FROM positions p LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
        WHERE p.car_id=%s AND p.rated_battery_range_km IS NOT NULL AND p.odometer IS NOT NULL
          AND (p.source IN ('teslamate_import','fleet_api') OR
               (p.source='fleet_telemetry' AND r.payload ? 'RatedRange'))
        ORDER BY p.date DESC,p.id DESC LIMIT 1
    """,(car,)).fetchone()
    # Comparisons should not disappear when the user narrows the date picker.
    lookback = start-timedelta(days=90) if start and start.year>1 else None
    rows = stationary_windows(drives, charges, last, lookback, end)
    parking_context(c, car, rows)
    valid = [s for s in rows if s['loss_km'] is not None]
    base, source = efficiency(c, car, utc(rows[-1]['end']) if rows else datetime.now(timezone.utc))
    prior = []
    for st in valid:
        prior = [p for p in prior if st['start']-p['start'] <= timedelta(days=90)]
        if start and st['start']<start:
            prior.append(st)
            continue
        st['equivalent_kwh'] = st['loss_km'] * base
        st['unusual'] = False
        # Intentional accessory loads (cabin HVAC/preheating or active Sentry) are not idle vampire drain.
        if not st.get('hvac') and st.get('sentry') not in ('armed', 'mixed'):
            peers = [p['km_per_hour'] for p in prior if p['end'] <= st['start']
                     and not p.get('hvac') and p.get('sentry') not in ('armed', 'mixed')
                     and .5 <= p['hours']/st['hours'] <= 2 and not p['partial']]
            if len(peers) >= 4:
                st['baseline'] = med = median(peers)
                spread = median(abs(value - med) for value in peers)
                st['unusual'] = (st['loss_km'] >= 4 and st['km_per_hour'] > med + max(.3, spread*3))
        prior.append(st)
    rows = [s for s in rows if start is None or s['start']>=start]
    valid = [s for s in rows if s['loss_km'] is not None]
    total = sum(s['loss_km'] for s in valid) if valid else None
    hours = sum(s['hours'] for s in valid)
    groups = []
    for field in ('sentry','location'):
        grouped = defaultdict(list)
        for st in valid:
            if st[field]:
                grouped[st[field]].append(st)
        for name, items in grouped.items():
            group_hours = sum(s['hours'] for s in items)
            groups.append({'field':field, 'name': name, 'count':len(items), 'hours':group_hours,
                           'rate':sum(s['loss_km'] for s in items)/group_hours})
    snapshot = last
    if last and end and last['date'] >= end:
        snapshot = c.execute("""
            SELECT p.date,p.rated_battery_range_km
            FROM positions p LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
            WHERE p.car_id=%s AND p.date<%s AND p.rated_battery_range_km IS NOT NULL
              AND (p.source IN ('teslamate_import','fleet_api') OR
                   (p.source='fleet_telemetry' AND r.payload ? 'RatedRange'))
            ORDER BY p.date DESC,p.id DESC LIMIT 1
        """, (car,end)).fetchone()
    return {'rows':list(reversed(rows)), 'total_hours':hours, 'count':len(rows),
            'projection':parking_projection(valid,snapshot),
            'measured_count':len(valid), 'total_loss_km':total,
            'rate':total/hours if hours else None, 'equivalent_kwh':total*base if hours else None,
            'kwh_per_km':base,'efficiency_source':source,
            'groups':sorted(groups,key=lambda item:-item['hours'])}

def brief(d, energy):
    return {'id':d['id'], 'at':d['start_date'], 'name':d['custom_name'], 'origin':d['origin'],
            'destination':d['destination'], 'distance':float(d['distance'] or 0),
            'minutes':finite(d['duration_min']), 'rate':achievement(d), 'end_reason':d.get('end_reason'),
            'temperature':finite(d['temperature']), 'energy':energy}


def bill(c, car, start=None, end=None):
    """Independent ledgers avoid adding accessories to pack energy a second time."""
    drives = trips(c, car, start, end)
    powers = by_drive(c, car, drives)
    by_day = defaultdict(list)
    for d in drives:
        by_day[day_of(d['start_date'])].append(powers[d['id']])
    charges = charge_rows(c, car, start, end)
    stops = parking(c, car, start, end)
    now = datetime.now(timezone.utc)
    until = min(now, utc(end)) if end else now
    if not start:
        earliest = c.execute("""SELECT min(received_at) AS at FROM raw_responses
            WHERE car_id=%s AND endpoint IN ('fleet_telemetry','vehicle_data','vehicle_data_cached')""",
            (car,)).fetchone()['at']
    else:
        earliest = utc(start)
    cabin = comfort_report(c, car, min(earliest or until, until), until, event_limit=1)
    basis = cabin['kwh_per_km']
    ranges = range_totals(drives)
    ranges['equivalent_kwh'] = ranges['used_km']*basis if ranges['valid'] else None
    ranges['equivalent_per_100'] = (100 * ranges['equivalent_kwh']/ranges['distance_km']
                                    if ranges['distance_km'] else None)
    total = combine(powers.values())
    kwh = [float(s['charge_energy_added']) for s in charges if s['charge_energy_added'] is not None]
    paid = [float(s['cost']) for s in charges if s['cost'] is not None]
    paid_kwh = [(float(s['cost']),float(s['charge_energy_added'])) for s in charges
                 if s['cost'] is not None and s['charge_energy_added'] and
                 s['charge_energy_added'] > 0 and s['end_date'] is not None and s['cost'] >= 0]
    unit_cost = (sum(cost for cost,k in paid_kwh) / sum(k for cost,k in paid_kwh)
                 if paid_kwh else None)
    previous = None
    if start and end and (start-datetime.min) >= (end-start):
        prior = trips(c, car, start-(end-start), start)
        if prior:
            previous = {'range':range_totals(prior), 'count':len(prior),
                        'distance_km':sum(float(d['distance']) for d in prior)}
    return {'power':total,'range':ranges, 'previous':previous, 'kwh_per_km':basis,
            'efficiency_source':cabin['efficiency_source'],
            'charges':{'count':len(charges),'kwh':sum(kwh) if kwh else None,
                       'cost':sum(paid) if paid else None,'known_cost':len(paid),
                       'unit_cost':unit_cost, 'priced_charges':len(paid_kwh),
                       'known_kwh':len(kwh)},
            'parking':{k:stops[k] for k in ('total_loss_km','total_hours','count','measured_count','equivalent_kwh')},
            'comfort':{k:cabin[k] for k in ('energy_kwh','range_km','event_count','equipment')},
            'days':[{'date':k, **combine(v)} for k,v in by_day.items()],
            'rows':[brief(d,powers[d['id']]) for d in reversed(drives)]}


def quantile(values, fraction):
    ordered = sorted(values)
    pos = fraction*(len(ordered)-1)
    i = int(pos)
    return ordered[i] + (ordered[min(i+1, len(ordered)-1)]-ordered[i])*(pos-i)


def personal_factor(items):
    return range_totals(items)['combined_pct']/100


def scenario(key, items, rated):
    n = len(items)
    out = {'key':key, 'count':n, 'distance_km':sum(float(d['distance']) for d in items)}
    if n < 3:
        return out
    rates = [achievement(d)/100 for d in items]
    factor = personal_factor(items)
    out.update(factor_pct=100*factor)
    if rated is not None:
        out.update(estimate_km=rated*factor, low_km=rated*quantile(rates, .25),
                   high_km=rated*quantile(rates, .75))
    return out


def eligible_forecast(d):
    rate = achievement(d)
    return (rate is not None and 25 <= rate <= 200 and d['distance'] >= 5 and
            d['duration_min'] is not None and d['duration_min'] > 0 and
            d['end_reason'] != 'observation_gap')


def forecast(c, car, start=None, end=None):
    now = datetime.now(timezone.utc).replace(tzinfo=None)
    until = min(now, end) if end else now
    condition, args = date_clause(None, until, 'p.date')
    snapshot = c.execute(f"""
        SELECT p.date, p.battery_level, p.rated_battery_range_km, p.outside_temp
        FROM positions p LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
        WHERE p.car_id=%s AND p.rated_battery_range_km IS NOT NULL {condition}
         AND (p.source IN ('teslamate_import','fleet_api','fleet_cached') OR
              (p.source='fleet_telemetry' AND r.payload ? 'RatedRange'))
        ORDER BY p.date DESC,p.id DESC LIMIT 1
    """, [car, *args]).fetchone() or {}
    ds = trips(c, car, start, until)
    selected = [d for d in ds if d['end_date'] <= until and eligible_forecast(d)]
    rated = finite(snapshot.get('rated_battery_range_km'))
    temp = finite(snapshot.get('outside_temp'))
    recent = selected[-30:]
    matched = [d for d in selected if temp is not None and d['temperature'] is not None
               and abs(float(d['temperature']) - temp) <= 5]
    def avg_speed(d):
        return float(d['distance']) * 60 / d['duration_min']
    rows = [scenario('recent',recent,rated), scenario('similar',matched,rated),
            scenario('slow',[d for d in selected if avg_speed(d) < 30],rated),
            scenario('fast',[d for d in selected if avg_speed(d) >= 60],rated),
            scenario('cold',[d for d in selected if d['temperature'] is not None and d['temperature'] < 5],rated),
            scenario('mild',[d for d in selected if d['temperature'] is not None and 15 <= d['temperature'] <= 25],rated)]
    # Backtest each trip with earlier observations only. The error is on trip
    # distance for a known rated-range drop, not accuracy on a full pack.
    errors = []
    for i in range(5, len(selected)):
        d = selected[i]
        change = float(d['start_rated_range_km'])-float(d['end_rated_range_km'])
        estimate = change*personal_factor(selected[max(0,i-30):i])
        errors.append(abs(estimate-float(d['distance']))/float(d['distance'])*100)
    return {'snapshot':snapshot, 'scenarios':rows, 'excluded':len(ds)-len(selected),
            'eligible':len(selected), 'tests':len(errors), 'median_error_pct':median(errors) if errors else None}
