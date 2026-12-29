"""Estimate cabin accessory energy from observed vehicle states."""
from bisect import bisect_right
from collections import defaultdict
from datetime import timedelta, timezone
from statistics import median

from fleet_store import numeric, stamp


# Values are illustrative load bands in kW, not measurements or Tesla specifications.
ON_HVAC = ((0.2, 4.0),)
SEAT_HEAT = ((0.01, 0.025), (0.02, 0.045), (0.035, 0.065))
SEAT_FAN = ((0.004, 0.012), (0.006, 0.018), (0.008, 0.025))
WHEEL_HEAT = ((0.015, 0.035), (0.025, 0.050), (0.035, 0.065))
DEVICES = {
    'hvac': ('HvacPower', 'is_climate_on', ON_HVAC),
    'seat_fl': ('SeatHeaterLeft', 'seat_heater_left', SEAT_HEAT),
    'seat_fr': ('SeatHeaterRight', 'seat_heater_right', SEAT_HEAT),
    'seat_rl': ('SeatHeaterRearLeft', 'seat_heater_rear_left', SEAT_HEAT),
    'seat_rc': ('SeatHeaterRearCenter', 'seat_heater_rear_center', SEAT_HEAT),
    'seat_rr': ('SeatHeaterRearRight', 'seat_heater_rear_right', SEAT_HEAT),
    'fan_fl': ('ClimateSeatCoolingFrontLeft', 'seat_fan_front_left', SEAT_FAN),
    'fan_fr': ('ClimateSeatCoolingFrontRight', 'seat_fan_front_right', SEAT_FAN),
    'wheel': ('HvacSteeringWheelHeatLevel', 'steering_wheel_heat_level', WHEEL_HEAT),
    'front_defrost': ('DefrostMode', 'is_front_defroster_on', ()),
    'rear_defrost': ('RearDefrostEnabled', 'is_rear_defroster_on', ((0.10, 0.25),)),
    'battery_heat': ('BatteryHeaterOn', None, ()),
}
FLEET_FIELDS = [entry[0] for entry in DEVICES.values()]
LOOKBACK = timedelta(hours=6)
FLEET_GAP = timedelta(minutes=3)
SNAPSHOT_GAP = timedelta(minutes=8)
REFERENCE_KWH_PER_KM = 0.16


def utc(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def level(value):
    if isinstance(value, (int, bool)) and 0 <= value <= 3:
        return int(value)
    if isinstance(value, str):
        value = value.lower()
        if value in ('0', 'false', 'off', 'hvacpowerstateoff', 'defrostmodestateoff'):
            return 0
        if value in ('1', 'true', 'on', 'hvacpowerstateon', 'defrostmodestatenormal', 'defrostmodestatemax'):
            return 1
        if value in ('2', '3'):
            return int(value)
    return None


def read_signals(c, car_id, start, end):
    data = {key: {'telemetry': {}, 'snapshot': {}} for key in DEVICES}
    rows = c.execute('''
        SELECT id, endpoint, COALESCE(source_time, received_at) AS at, payload
        FROM raw_responses
        WHERE car_id=%s AND received_at >= %s AND received_at <= %s AND status=200
          AND ((endpoint='fleet_telemetry' AND payload ?| %s)
               OR (endpoint IN ('vehicle_data','vehicle_data_cached')
                   AND (payload->'response' ? 'climate_state' OR payload ? 'climate_state')))
        ORDER BY received_at,id
    ''', (car_id, start, end + LOOKBACK, FLEET_FIELDS))
    for row in rows:
        payload = row['payload']
        if not isinstance(payload, dict):
            continue
        if row['endpoint'] == 'fleet_telemetry':
            source, at = 'telemetry', row['at']
        else:
            source = 'snapshot'
            body = payload.get('response', payload) or {}
            if not isinstance(body, dict):
                continue
            payload = body.get('climate_state') or {}
            if not isinstance(payload, dict):
                continue
            # Cached snapshots may arrive long after the last vehicle observation.
            at = stamp(payload.get('timestamp'))
        if at is None or not start <= at <= end:
            continue
        for key, (fleet_field, snapshot_field, _) in DEVICES.items():
            field = fleet_field if source == 'telemetry' else snapshot_field
            if field in payload:
                data[key][source][at] = level(payload[field])
            elif source == 'snapshot' and key == 'wheel' and 'steering_wheel_heater' in payload:
                data[key][source][at] = level(payload['steering_wheel_heater'])
            elif source == 'snapshot' and key == 'battery_heat':
                charge = body.get('charge_state') or {}
                charge_at = stamp(charge.get('timestamp'))
                if 'battery_heater_on' in charge and charge_at and start <= charge_at <= end:
                    data[key][source][charge_at] = level(charge['battery_heater_on'])
    return data


def connected_periods(c, car_id, start, end):
    rows = c.execute('''
        SELECT min(at) AS first_at, max(at) AS last_at
        FROM (
            SELECT COALESCE(source_time, received_at) AS at
            FROM raw_responses WHERE car_id=%s AND endpoint='fleet_telemetry' AND status=200
              AND received_at BETWEEN %s AND %s
        ) live
        WHERE at BETWEEN %s AND %s
        GROUP BY date_trunc('minute', at) ORDER BY min(at)
    ''', (car_id, start, end + FLEET_GAP, start, end))
    periods = []
    for row in rows:
        first, last = row['first_at'], row['last_at']
        if periods and first - periods[-1][1] <= FLEET_GAP:
            periods[-1] = (periods[-1][0], last)
        else:
            periods.append((first, last))
    return periods


def event(at, mode, value, source):
    return {'at': at, 'mode': mode, 'level': value, 'source': source}


def change_mode(previous, value):
    if not value:
        return 'off'
    return 'level' if previous else 'on'


def telemetry_spans(entries, periods, start, end):
    spans, events = [], []
    ordered = sorted(entries.items())
    index = 0
    for first, last in periods:
        previous, at = None, first
        while index < len(ordered) and ordered[index][0] < first:
            index += 1
        while index < len(ordered) and ordered[index][0] <= last:
            changed, value = ordered[index]
            index += 1
            if previous is not None and min(end, changed) > max(start, at):
                spans.append((max(start, at), min(end, changed), previous))
            if changed >= start and value is not None and value != previous:
                if previous is not None or value:
                    mode = 'observed' if previous is None else change_mode(previous, value)
                    events.append(event(changed, mode, value, 'telemetry'))
            previous, at = value, changed
        if previous is not None and min(end, last) > max(start, at):
            spans.append((max(start, at), min(end, last), previous))
    return spans, events


def uncovered(start, end, spans, starts):
    index = max(0, bisect_right(starts, start) - 1)
    for i in range(index, len(spans)):
        left, right, _ = spans[i]
        if left >= end:
            break
        if right <= start:
            continue
        if left > start:
            yield start, left
        start = min(end, right)
    if start < end:
        yield start, end


def combine_sources(samples, periods, start, end):
    live, events = telemetry_spans(samples['telemetry'], periods, start, end)
    starts = [left for left, _, _ in live]
    spans = list(live)
    previous, at = None, start
    for changed, value in sorted(samples['snapshot'].items()):
        if value is not None and previous == value and changed - at <= SNAPSHOT_GAP:
            spans.extend((left, right, value) for left, right in
                         uncovered(max(start, at), min(end, changed), live, starts))
        if changed >= start and value is not None and value != previous:
            i = bisect_right(starts, changed) - 1
            if (i < 0 or changed >= live[i][1]) and (previous is not None or value):
                mode = 'observed' if previous is None else change_mode(previous, value)
                events.append(event(changed, mode, value, 'snapshot'))
        previous, at = value, changed
    if any(left == start and value > 0 for left, _, value in spans) and not any(e['at'] == start for e in events):
        events.append(event(start, 'already_on', next(value for left, _, value in spans
                                                     if left == start and value > 0), 'boundary'))
    return spans, events


def efficiency(c, car, end):
    rows = c.execute('''
        SELECT payload->'EnergyRemaining' AS energy, payload->'RatedRange' AS rated_range
        FROM raw_responses
        WHERE car_id=%s AND endpoint='fleet_telemetry' AND status=200
          AND received_at BETWEEN %s AND %s
          AND payload ?& ARRAY['EnergyRemaining','RatedRange']
        ORDER BY received_at DESC,id DESC LIMIT 24
    ''', (car, end - timedelta(days=60), end))
    ratios = []
    for row in rows:
        energy, km = numeric(row['energy']), numeric(row['rated_range'], 1.609344)
        if energy and km and km > 20 and 0.08 <= energy/km <= 0.35:
            ratios.append(energy/km)
    return (median(ratios), 'vehicle') if ratios else (REFERENCE_KWH_PER_KM, 'reference')


# The context is descriptive. Never replace the accessory estimate with the
# whole vehicle's battery power, even while parked.
STATE_AGE = timedelta(seconds=120)
VOLTAGE_AGE = timedelta(seconds=90)
SWITCH_GRACE = timedelta(seconds=15)
CLIMATE_FIELDS = ('InsideTemp', 'OutsideTemp', 'HvacPower', 'Gear', 'VehicleSpeed',
                  'PackCurrent', 'PackVoltage', 'BatteryHeaterOn', 'DetailedChargeState',
                  'ACChargingPower', 'DCChargingPower', 'PreconditioningEnabled')


def _climate_frames(c, car, start, end):
    query = """
        SELECT COALESCE(source_time,received_at) AS at, payload
        FROM raw_responses
        WHERE car_id=%s AND endpoint='fleet_telemetry' AND status=200
          AND COALESCE(source_time,received_at) >= %s AND COALESCE(source_time,received_at) < %s
          AND payload ?| %s::text[] ORDER BY at,id
    """
    with c.cursor() as cur:
        for row in cur.stream(query, (car, start - STATE_AGE, end, list(CLIMATE_FIELDS))):
            if isinstance(row['payload'], dict):
                yield row['at'], row['payload']


def _sample(value, low, high):
    try:
        n = numeric(value) if not isinstance(value, bool) else None
    except OverflowError:
        return None
    return n if n is not None and low <= n <= high else None


def _parked_power(state, frame, at):
    def fresh(key, age=STATE_AGE):
        if key in state:
            measured_at, value = state[key]
            if timedelta(0) <= at - measured_at <= age:
                return value
        return None

    # Current must be newly measured. Other signals can be asynchronous.
    # An invalid state update clears the preceding value rather than reviving it.
    amps = _sample(frame.get('PackCurrent'), -2000, 0)
    volts = _sample(fresh('PackVoltage', VOLTAGE_AGE), 1, 1200)
    hvac = level(fresh('HvacPower'))
    outside = _sample(fresh('OutsideTemp'), -70, 70)
    if None in (amps, volts, hvac, outside):
        return None
    if fresh('Gear') not in ('ShiftStateP', 'P') or _sample(fresh('VehicleSpeed'), 0, 300) != 0:
        return None
    if fresh('DetailedChargeState') not in ('DetailedChargeStateDisconnected', 'Disconnected'):
        return None
    if level(fresh('BatteryHeaterOn')) != 0 or level(fresh('PreconditioningEnabled')) != 0:
        return None
    # Startup frames can report a switch and a current from different sides
    # of the transition. Allow time for independent signals to catch up.
    if hvac and at - state['HvacPower'][0] < SWITCH_GRACE:
        return None
    if '_switch' in state and at - state['_switch'] < SWITCH_GRACE:
        return None
    if any((numeric(fresh(key)) or 0) > 0 for key in ('ACChargingPower', 'DCChargingPower')):
        return None
    return at.astimezone(timezone(timedelta(hours=8))).date(), bool(hvac), round(outside, 1), -volts * amps / 1000


def _power_reference(samples):
    """Find the most supported 3°C window, giving each local date one vote."""
    result = {'on_frames': 0, 'off_frames': 0, 'match': None}
    by_temp = defaultdict(list)
    for day, hvac, outside, kw, signal_age in samples:
        result['on_frames' if hvac else 'off_frames'] += 1
        by_temp[outside].append((day, hvac, kw, signal_age))
    best = None
    for low in sorted(by_temp):
        groups = {True: defaultdict(list), False: defaultdict(list)}
        on_ages = []
        high = low
        for temp, readings in by_temp.items():
            if low <= temp <= low + 3:
                high = max(high, temp)
                for day, hvac, kw, age in readings:
                    groups[hvac][day].append(kw)
                    if hvac:
                        on_ages.append(age)
        on, off = groups[True], groups[False]
        counts = [sum(map(len, group.values())) for group in (on, off)]
        if min(len(on), len(off)) < 3 or min(counts) < 5:
            continue
        quality = min(len(on), len(off)), min(counts), -(high - low)
        if best is None or quality > best:
            best = quality
            active, base = [median(median(day) for day in group.values()) for group in (on, off)]
            result['match'] = {'low_c': low, 'high_c': high, 'on_frames': counts[0],
                               'off_frames': counts[1], 'on_days': len(on), 'off_days': len(off),
                               'on_kw': round(active, 3), 'off_kw': round(base, 3),
                               'after_on_s': [round(min(on_ages)), round(max(on_ages))],
                               'difference_kw': round(active - base, 3)}
    return result


def climate_context(frames, live, start, end):
    """Use same-frame ambient pairs and observed changes within live HVAC spans."""
    on = []
    for left, right, value in live:
        if value:
            if on and on[-1][1] == left:
                on[-1] = (on[-1][0], right)
            else:
                on.append((left, right))
    state, paired, samples, changes = {}, [], [], []
    run = None
    i = 0
    conditioning_frames = conditioning_samples = 0
    for at, frame in frames:
        if 'HvacPower' in frame and 'HvacPower' in state:
            prior_at, prior_mode = state['HvacPower']
            if at - prior_at <= STATE_AGE and level(frame['HvacPower']) != level(prior_mode):
                state['_switch'] = at
        for key in CLIMATE_FIELDS:
            if key in frame:
                state[key] = (at, frame[key])
        if not start <= at < end:
            continue
        if 'PackCurrent' in frame:
            sample = _parked_power(state, frame, at)
            if sample:
                samples.append((*sample, (at - state['HvacPower'][0]).total_seconds()))
        preconditioning = level(frame.get('PreconditioningEnabled'))
        if preconditioning in (0, 1):
            conditioning_samples += 1
            conditioning_frames += preconditioning
        inside = _sample(frame.get('InsideTemp'), -70, 100)
        outside = _sample(frame.get('OutsideTemp'), -70, 70)
        if inside is None:
            continue
        if outside is not None:
            paired.append((inside, outside))
        while i < len(on) and at >= on[i][1]:
            i += 1
        if i >= len(on) or at < on[i][0]:
            continue
        if run is None or run['index'] != i or at - run['last'] > FLEET_GAP:
            run = {'index': i, 'first': at, 'initial': inside, 'readings': 0}
            changes.append(run)
        run.update(last=at, final=inside, readings=run['readings'] + 1)

    segments = []
    for run in changes:
        seconds = (run['last'] - run['first']).total_seconds()
        if seconds >= 60:
            segments.append({'start': run['first'], 'end': run['last'], 'seconds': round(seconds),
                             'initial_c': round(run['initial'], 1), 'final_c': round(run['final'], 1),
                             'change_c': round(run['final'] - run['initial'], 1), 'readings': run['readings']})
    environment = None
    if paired:
        environment = {'frames': len(paired), 'inside_c': round(median(i for i, o in paired), 1),
                       'outside_c': round(median(o for i, o in paired), 1),
                       'difference_c': round(median(i - o for i, o in paired), 1)}
    return {'environment': environment, 'conditioning_frames': conditioning_frames,
            'conditioning_samples': conditioning_samples,
            'power': _power_reference(samples), 'segments': list(reversed(segments[-10:])),
            'segment_count': len(segments), 'warming': sum(s['change_c'] >= 1 for s in segments),
            'cooling': sum(s['change_c'] <= -1 for s in segments)}


def comfort_report(c, car, start, end, *, event_limit=None, with_context=False):
    start, end = utc(start), utc(end)
    basis, basis_source = efficiency(c, car, end)
    signals = read_signals(c, car, start - LOOKBACK, end)
    periods = connected_periods(c, car, start - LOOKBACK, end)
    equipment, events, total = [], [], None
    hvac_spans = []
    unbounded_active = False
    for key, (_, _, loads) in DEVICES.items():
        spans, device_events = combine_sources(signals[key], periods, start, end)
        if key == 'hvac':
            # Keep explicit zeroes and leave every gap unpainted on the map.
            for left, right, value in sorted(spans):
                first, last = round(left.timestamp() * 1000), round(right.timestamp() * 1000)
                if first < last:
                    hvac_spans.append([first, last, value])
        observed_in_range = any(start <= at <= end and value is not None
                                for samples in signals[key].values() for at, value in samples.items())
        if not spans and not device_events and not observed_in_range:
            continue
        elapsed = [(value, (right-left).total_seconds()) for left, right, value in spans]
        observed = sum(seconds for _, seconds in elapsed)
        active = sum(seconds for value, seconds in elapsed if value)
        observed_active_only = not active and any(e['level'] > 0 for e in device_events)
        unbounded_active |= bool(loads and observed_active_only)
        energy = None
        if loads and observed and not observed_active_only:
            energy = [0.0, 0.0]
            for value, seconds in elapsed:
                if value:
                    watts = loads[min(value, len(loads))-1]
                    energy[0] += watts[0]*seconds/3600
                    energy[1] += watts[1]*seconds/3600
            total = [a+b for a,b in zip(total or (0, 0), energy)]
        equipment.append({'key': key, 'observed_seconds': round(observed),
                          'active_seconds': None if observed_active_only else round(active),
                          'energy_kwh': energy, 'range_km': [v/basis for v in energy] if energy is not None else None})
        events.extend({'key': key, **e} for e in device_events)
    events.sort(key=lambda e: e['at'])
    if total is not None and total[1] == 0 and unbounded_active:
        total = None
    result = {'start': start, 'end': end, 'equipment': equipment, 'hvac_spans': hvac_spans,
              'energy_kwh': total, 'range_km': [v/basis for v in total] if total is not None else None,
              'kwh_per_km': basis, 'efficiency_source': basis_source, 'event_count': len(events),
              'events': events[-event_limit:] if event_limit else events}
    if with_context:
        live, _ = telemetry_spans(signals['hvac']['telemetry'], periods, start, end)
        result['context'] = climate_context(_climate_frames(c, car, start, end), live, start, end)
    return result
