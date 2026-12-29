"""Vehicle-backed AI reminders with verified automatic completion."""
import json
import re
import time
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb
from journal_health import pressure_days, pressure_todos
from journal_energy import parking


WHEELS = ('fl', 'fr', 'rl', 'rr')
SOC_FIELDS = ('Soc', 'BatteryLevel', 'charge_state.usable_battery_level', 'charge_state.battery_level')
LIMIT_FIELDS = ('ChargeLimitSoc', 'charge_state.charge_limit_soc')
CHARGE_FIELDS = ('DetailedChargeState', 'charge_state.charging_state')
VERSION_FIELDS = ('Version', 'vehicle_state.car_version')
UPDATE_STATUS = 'vehicle_state.software_update.status'
UPDATE_VERSION = 'vehicle_state.software_update.version'
PRESSURE_TARGETS = ('vehicle_state.tpms_rcp_front_value', 'vehicle_state.tpms_rcp_rear_value')
PRESSURE_FIELDS = {wheel: 'TpmsPressure' + wheel.title() for wheel in WHEELS}
_retry_after = {}
_pressure_cache = {}
_parking_cache = {}


def todo_signals(c, car_id):
    paths = (*SOC_FIELDS, *LIMIT_FIELDS, *CHARGE_FIELDS, *VERSION_FIELDS,
             UPDATE_STATUS, UPDATE_VERSION, *PRESSURE_TARGETS, *PRESSURE_FIELDS.values())
    entries = c.execute('''
        SELECT path, value, COALESCE(source_time, received_at) AS at
        FROM field_values
        WHERE car_id=%s AND valid AND path=ANY(%s)
          AND endpoint IN ('fleet_telemetry', 'vehicle_data', 'vehicle_data_cached')
          AND (endpoint<>'vehicle_data_cached' OR source_time IS NOT NULL)
        ORDER BY COALESCE(source_time, received_at) DESC
    ''', (car_id, list(paths))).fetchall()
    signals = {}
    for entry in entries:
        signals.setdefault(entry['path'], (entry['value'], entry['at']))
    return signals


def latest(signals, fields):
    return max((signals[key] for key in fields if key in signals), key=lambda item: item[1],
               default=(None, None))


def measurement(value, low, high):
    if isinstance(value, bool):
        return None
    try:
        value = float(value)
    except (TypeError, ValueError):
        return None
    return value if low <= value <= high else None


def software_version(value):
    match = re.match(r'^\d+\.\d+\.\d+(?:\.\d+)?', str(value or '').strip())
    return match.group(0) if match else None


def version_order(value):
    return tuple(map(int, value.split('.')))


def todo_changes(signals, previous, now):
    changes = {}

    def add(key, at, evidence):
        recent = previous.get(key)
        if at and (not recent or (recent['completed_at'] and at > recent['completed_at'])):
            changes[key] = ('create', at, evidence, None)

    def active(key):
        item = previous.get(key)
        return item if item and item['completed_at'] is None else None

    def complete(key, at, evidence):
        item = active(key)
        if item and at and at > item['observed_at']:
            changes[key] = ('complete', at, evidence, item['id'])

    def fresh(at, days):
        return at is not None and now - timedelta(days=days) <= at <= now

    soc, soc_at = latest(signals, SOC_FIELDS)
    target, _ = latest(signals, LIMIT_FIELDS)
    charge, charge_at = latest(signals, CHARGE_FIELDS)
    soc, target = measurement(soc, 0, 100), measurement(target, 1, 100)
    charge = str(charge or '').removeprefix('DetailedChargeState')
    charging = charge == 'Charging' and fresh(charge_at, 1) and soc_at and charge_at >= soc_at - timedelta(hours=4)
    if soc is not None and fresh(soc_at, 2):
        pending = active('charge')
        if pending:
            goal = pending['evidence'].get('target') or target
            if goal is not None and soc >= goal:
                complete('charge', soc_at, {'value': soc, 'target': goal})
            elif (fresh(charge_at, 2) and charge == 'Complete' and charge_at > pending['observed_at']
                  and soc_at > pending['observed_at'] and soc > pending['evidence']['value']
                  and (target is None or soc >= target)):
                complete('charge', max(soc_at, charge_at), {'value': soc, 'target': target})
        elif (soc < 30 and (target is None or soc < target)) or (charging and target is not None and soc < target):
            add('charge', soc_at, {'value': soc, 'target': target, 'charging': bool(charging)})

    for wheel in WHEELS:
        k = 'tire_' + wheel
        pressure, pressure_at = latest(signals, (PRESSURE_FIELDS[wheel],))
        target, _ = latest(signals, (PRESSURE_TARGETS[wheel.startswith('r')],))
        pressure, target = measurement(pressure, .5, 5.5), measurement(target, 1.5, 5)
        if pressure is None or target is None or not fresh(pressure_at, 3):
            continue
        pending = active(k)
        if pending:
            if round(pressure - pending['evidence']['value'], 3) >= .15 and round(abs(pressure - target), 3) <= .15:
                complete(k, pressure_at, {'value': pressure, 'target': target})
        elif round(target - pressure, 3) >= .25:
            add(k, pressure_at, {'value': pressure, 'target': target})

    installed, installed_at = latest(signals, VERSION_FIELDS)
    pending_version, update_at = latest(signals, (UPDATE_VERSION,))
    status, status_at = latest(signals, (UPDATE_STATUS,))
    installed, pending_version = software_version(installed), software_version(pending_version)
    if installed and fresh(installed_at, 30):
        pending = active('software')
        if pending:
            if version_order(installed) >= version_order(pending['evidence']['target']):
                complete('software', installed_at, {'value': installed, 'target': pending['evidence']['target']})
        elif pending_version and status in ('available', 'scheduled', 'downloading', 'installing') and fresh(update_at, 7) and fresh(status_at, 7):
            if version_order(pending_version) > version_order(installed):
                add('software', update_at, {'value': installed, 'target': pending_version})
    return changes


def trend_changes(c, car_id, signals, previous, now, changes):
    eligible, readings = {}, []
    for wheel in WHEELS:
        pressure, at = latest(signals, (PRESSURE_FIELDS[wheel],))
        target, _ = latest(signals, (PRESSURE_TARGETS[wheel.startswith('r')],))
        pressure, target = measurement(pressure, .5, 5.5), measurement(target, 1.5, 5)
        if pressure is None or target is None or not at or not now - timedelta(days=3) <= at <= now:
            continue
        low = 'tire_' + wheel
        if low in changes or (low in previous and previous[low]['completed_at'] is None):
            continue
        eligible[wheel] = (pressure, target)
        readings.append(at)
    if not eligible:
        return {}
    # A new review every minute does not require another month-long archive scan.
    signature = (max(readings), now.date())
    if _pressure_cache.get(car_id, (None,))[0] != signature:
        _pressure_cache[car_id] = signature, pressure_days(c, car_id, now)
    return pressure_todos(_pressure_cache[car_id][1], eligible, previous, now)


def parking_change(rows, previous, now):
    """Only completed, measurable stops can create or clear a parking reminder."""
    key = 'parking_loss'
    prior = previous.get(key)
    pending = prior and not prior['completed_at']
    stops = [r for r in rows if not r['partial'] and r['loss_km'] is not None
             and r['hours'] >= 2 and 'baseline' in r
             and not r.get('hvac') and r.get('sentry') not in ('armed', 'mixed')]
    if not stops:
        return {}
    latest_stop = stops[0]
    at = latest_stop['end'].replace(tzinfo=timezone.utc)
    if not now-timedelta(days=3) <= at <= now:
        return {}
    evidence = {'loss':round(latest_stop['loss_km'],2), 'hours':round(latest_stop['hours'],2),
                'rate':round(latest_stop['km_per_hour'],3), 'normal':round(latest_stop['baseline'],3)}
    if not pending:
        if latest_stop['unusual'] and (not prior or at > prior['completed_at']):
            return {key: ('create', at, evidence, None)}
        return {}
    # Two later stops must both be comparable with the triggering stop.
    ref = prior['evidence']
    peers = [s for s in stops if s['start'].replace(tzinfo=timezone.utc) >= prior['observed_at']
             and .5 <= s['hours']/ref['hours'] <= 2]
    if (len(peers) >= 2 and peers[0] is latest_stop and
            all(not s['unusual'] and s['km_per_hour'] <= ref['normal']+.3 for s in peers[:2])):
        evidence['previous_rate'] = round(peers[1]['km_per_hour'],3)
        return {key: ('complete', at, evidence, prior['id'])}
    return {}


def parking_changes(c, car_id, previous, now):
    signature = c.execute("""
        SELECT (SELECT max(end_date) FROM drives WHERE car_id=%s) AS drive,
               (SELECT max(end_date) FROM charging_processes WHERE car_id=%s) AS plug
    """, (car_id, car_id)).fetchone()
    if _parking_cache.get(car_id,(None,))[0] != signature:
        start = now.replace(tzinfo=None)-timedelta(days=60)
        _parking_cache[car_id] = signature, parking(c, car_id, start, None)['rows']
    return parking_change(_parking_cache[car_id][1], previous, now)


def review_todos(c, car_id, call_ai):
    if time.monotonic() < _retry_after.get(car_id, 0):
        return
    prior = c.execute('''
        SELECT DISTINCT ON (task_key) id, task_key, observed_at, evidence, completed_at
        FROM ai_vehicle_todos WHERE car_id=%s ORDER BY task_key,id DESC
    ''', (car_id,)).fetchall()
    previous = {item['task_key']: item for item in prior}
    signals, now = todo_signals(c, car_id), datetime.now(timezone.utc)
    changes = todo_changes(signals, previous, now)
    try:
        changes.update(trend_changes(c, car_id, signals, previous, now, changes))
    except Exception as error:
        # Historical diagnostics must never prevent the existing reminders.
        print('Pressure history unavailable:', type(error).__name__, flush=True)
    try:
        changes.update(parking_changes(c, car_id, previous, now))
    except Exception as error:
        print('Parking history unavailable:', type(error).__name__, flush=True)
    if not changes:
        return

    proposed = []
    for key, (action, at, evidence, _) in changes.items():
        proposal = {'key': key, 'action': action, 'evidence': evidence, 'observed_at': at.isoformat()}
        if action == 'complete':
            item = previous[key]
            proposal['trigger'] = {**item['evidence'], 'observed_at': item['observed_at'].isoformat()}
        proposed.append(proposal)
    system = (
        'Review the vehicle evidence. A charge task tracks low or ongoing charge until the battery reaches its goal. '
        'A tire task tracks low measured pressure until a newer reading confirms recovery. '
        'A pressure_trend task tracks a sustained single-wheel decline versus the other wheels. '
        'Two new parked readings on distinct days close to the target and historical wheel gap verify recovery. '
        'A software task tracks an available update until a newer installed version confirms it. '
        'A parking_loss task flags a high drop in indicated range in km relative to similar stops. '
        'For completion, the latest rate and previous_rate must be from two newer comparable stops '
        'within 0.3 km/h above the initial normal rate or lower. '
        'For each supplied item, create means add the task and complete means verify it with new telemetry. '
        'Reply with only {"actions":[{"key":"the supplied key","action":"the supplied action"}]}. '
        'Copy each verified key and action exactly. Do not add keys, free text, or vehicle commands.'
    )
    try:
        text, model = call_ai(system, [{'role': 'user', 'content': json.dumps(proposed, ensure_ascii=False)}], max_tokens=320)
        fenced = re.fullmatch(r'```(?:json)?\s*(.*?)\s*```', text.strip(), flags=re.S | re.I)
        result = json.loads(fenced[1] if fenced else text)['actions']
        returned = {item['key']: item['action'] for item in result}
        expected = {key: row[0] for key, row in changes.items()}
        if len(result) != len(expected) or returned != expected:
            raise ValueError('Unexpected vehicle todo decisions')
    except Exception:
        _retry_after[car_id] = time.monotonic() + 10 * 60
        raise

    with c.transaction():
        for key, (action, at, evidence, task_id) in changes.items():
            if action == 'create':
                c.execute('''
                    INSERT INTO ai_vehicle_todos(car_id,task_key,observed_at,evidence,model)
                    VALUES(%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING
                ''', (car_id, key, at, Jsonb(evidence), model))
            else:
                c.execute('''
                    UPDATE ai_vehicle_todos SET completed_at=%s,completion=%s,completion_model=%s
                    WHERE car_id=%s AND id=%s AND completed_at IS NULL AND observed_at<%s
                ''', (at, Jsonb(evidence), model, car_id, task_id, at))


def list_todos(c, car_id):
    return c.execute('''
        SELECT task_key,observed_at,evidence,completed_at,completion
        FROM ai_vehicle_todos
        WHERE car_id=%s AND (completed_at IS NULL OR completed_at >= now()-interval '7 days')
        ORDER BY (completed_at IS NOT NULL), COALESCE(completed_at,observed_at) DESC,id DESC LIMIT 12
    ''', (car_id,)).fetchall()
