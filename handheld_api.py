"""Scoped telemetry and route data for the handheld client."""
import base64
import math
import os
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

from fleet_store import numeric


WHEELS = {'fl': 'Fl', 'fr': 'Fr', 'rl': 'Rl', 'rr': 'Rr'}
MPH_TO_KMH = 1.609344
AMAP_KEY = os.environ.get('AMAP_WEB_SERVICE_KEY', '')


def live_snapshot(c, car, *, dingdong=False):
    now = datetime.now(timezone.utc)
    columns = ('VehicleSpeed', 'Gear', 'Soc', 'BatteryLevel', 'RatedRange', 'OutsideTemp', 'InsideTemp',
               'PackVoltage', 'PackCurrent', 'DetailedChargeState', 'vehicle_state.tpms_rcp_front_value',
               'vehicle_state.tpms_rcp_rear_value', 'TpmsSoftWarnings', 'TpmsHardWarnings',
               *(f'TpmsPressure{suffix}' for suffix in WHEELS.values()),
               *(f'vehicle_state.tpms_{level}_warning_{wheel}'
                 for level in ('soft', 'hard') for wheel in WHEELS))
    if dingdong:
        columns += ('Location.longitude', 'Location.latitude', 'GpsHeading',
                    'Locked', 'DoorState',
                    'vehicle_state.locked', 'vehicle_state.df', 'vehicle_state.dr',
                    'vehicle_state.pf', 'vehicle_state.pr', 'vehicle_state.ft', 'vehicle_state.rt')
    rows = c.execute('''
        SELECT path,value,COALESCE(source_time,received_at) AS at FROM field_values
        WHERE car_id=%s AND valid AND path=ANY(%s)
          AND endpoint IN ('fleet_telemetry','vehicle_data','vehicle_data_cached')
          AND (endpoint<>'vehicle_data_cached' OR source_time IS NOT NULL)
        ORDER BY COALESCE(source_time,received_at) DESC
    ''', (car, list(columns))).fetchall()
    values = {}
    for row in rows:
        if row['at'] <= now:
            values.setdefault(row['path'], (row['value'], row['at'].timestamp()))

    def value(key):
        return values.get(key, (None, None))[0]

    def timed(key, factor=1):
        raw, at = values.get(key, (None, None))
        return {'value': numeric(raw, factor), 'at': at}

    wheels = {}
    for key, suffix in WHEELS.items():
        pressure = timed('TpmsPressure' + suffix)
        axle = 'front' if key.startswith('f') else 'rear'
        pressure['target'] = numeric(value(f'vehicle_state.tpms_rcp_{axle}_value'))
        flags = ('FrontLeft', 'FrontRight', 'RearLeft', 'RearRight')[list(WHEELS).index(key)]
        for severity in ('hard', 'soft'):
            flag, at = values.get(f'vehicle_state.tpms_{severity}_warning_{key}', (False, None))
            enum, enum_at = values.get('Tpms' + severity.title() + 'Warnings', ([], None))
            if enum is not None and enum_at is not None and (at is None or enum_at > at):
                enum = enum if isinstance(enum, list) else [enum]
                flag = any(str(item).removeprefix('TireLocation') in (flags, key.upper(), suffix)
                           for item in enum)
                at = enum_at
            pressure[severity] = at if flag is True else None
        wheels[key] = pressure

    # A positions row can repeat earlier speed when an unrelated signal arrives.
    # Use the original speed messages for time-sensitive motion calculations.
    raw = c.execute('''
        SELECT COALESCE(source_time,received_at) AS at, payload->'VehicleSpeed' AS speed
        FROM raw_responses WHERE car_id=%s AND endpoint='fleet_telemetry'
          AND received_at >= %s AND payload ? 'VehicleSpeed'
        ORDER BY received_at DESC,id DESC LIMIT 150
    ''', (car, now - timedelta(seconds=55))).fetchall()
    measured = {}
    for row in raw:
        speed = numeric(row['speed'], MPH_TO_KMH)
        if speed is not None and 0 <= speed <= 330 and row['at'] <= now:
            measured[row['at'].timestamp()] = speed
    state = c.execute('''
        SELECT state FROM states WHERE car_id=%s ORDER BY start_date DESC,id DESC LIMIT 1
    ''', (car,)).fetchone() or {}
    heartbeat = c.execute('''
        SELECT received_at FROM raw_responses
        WHERE car_id=%s AND endpoint='fleet_telemetry' AND received_at >= %s
        ORDER BY received_at DESC,id DESC LIMIT 1
    ''', (car, now - timedelta(minutes=2))).fetchone()
    drive = c.execute('''
        SELECT id,start_date FROM drives WHERE car_id=%s AND end_date IS NULL
        ORDER BY start_date DESC,id DESC LIMIT 1
    ''', (car,)).fetchone()
    voltage, current = timed('PackVoltage'), timed('PackCurrent')
    max_age = max(now.timestamp() - reading['at'] if reading['at'] is not None else 999
                  for reading in (voltage, current))
    power = round(-voltage['value'] * current['value'] / 1000) if max_age <= 12 and all(
        reading['value'] is not None for reading in (voltage, current)) else None
    soc = max((timed(key) for key in ('Soc', 'BatteryLevel')),
              key=lambda reading: reading['at'] or 0)
    snapshot = {
        'server_time': now.timestamp(), 'state': state.get('state'),
        'telemetry_at': heartbeat['received_at'].timestamp() if heartbeat else None,
        'gear': str(value('Gear') or '').removeprefix('Gear').removeprefix('ShiftState') or None,
        'charge': str(value('DetailedChargeState') or '').removeprefix('DetailedChargeState') or None,
        'speed': timed('VehicleSpeed', MPH_TO_KMH), 'battery': soc, 'power': power,
        'range_km': timed('RatedRange', MPH_TO_KMH)['value'],
        'outside_temp': timed('OutsideTemp')['value'], 'inside_temp': timed('InsideTemp')['value'],
        'pressures': wheels, 'motion': sorted(measured.items()),
        'drive_id': drive['id'] if drive else None,
        'drive_started': drive['start_date'].replace(tzinfo=timezone.utc).timestamp() if drive else None,
    }
    if dingdong:
        snapshot['gear_at'] = values.get('Gear', (None, None))[1]
        snapshot['charge_at'] = values.get('DetailedChargeState', (None, None))[1]
        locked_val, locked_at = values.get('Locked', values.get('vehicle_state.locked', (None, None)))
        door_parts = []
        door_at = None
        for label, key in (('fl', 'vehicle_state.df'), ('rl', 'vehicle_state.dr'),
                           ('fr', 'vehicle_state.pf'), ('rr', 'vehicle_state.pr'),
                           ('frunk', 'vehicle_state.ft'), ('trunk', 'vehicle_state.rt')):
            dv, dt = values.get(key, (None, None))
            if dt is not None and (door_at is None or dt > door_at):
                door_at = dt
            if isinstance(dv, (int, float)) and dv > 0 or dv is True:
                door_parts.append(label)
        ds_val, ds_at = values.get('DoorState', (None, None))
        if ds_at is not None and (door_at is None or ds_at > door_at):
            door_at = ds_at
            if isinstance(ds_val, dict):
                door_parts = [k for k, v in ds_val.items() if v]
        snapshot['locked'] = locked_val
        snapshot['locked_at'] = locked_at
        snapshot['doors_open'] = door_parts
        snapshot['door_at'] = door_at
        snapshot['location'] = {key: timed(path) for key, path in (
            ('lon', 'Location.longitude'), ('lat', 'Location.latitude'), ('heading', 'GpsHeading'))}
    return snapshot


def route_points(c, car, drive, visibility):
    row = c.execute(f'''
        SELECT d.start_date,d.end_date FROM drives d
        WHERE d.car_id=%s AND d.id=%s AND {visibility}
    ''', (car, drive)).fetchone()
    if not row:
        return None
    points = c.execute('''
        WITH numbered AS (
            SELECT date,latitude,longitude,row_number() OVER (ORDER BY date,id) AS i,count(*) OVER () AS total
            FROM positions WHERE car_id=%s AND drive_id=%s
                AND latitude BETWEEN -85 AND 85 AND longitude BETWEEN -180 AND 180
                AND NOT (latitude=0 AND longitude=0)
        )
        SELECT date,latitude,longitude,total FROM numbered
        WHERE i=total OR mod(i-1,GREATEST(1,ceil(total/720.0)::bigint))=0 ORDER BY i
    ''', (car, drive)).fetchall()
    groups = []
    prev = None
    for point in points:
        if prev is None or point['date'] - prev > timedelta(seconds=90):
            groups.append([])
        location = [round(float(point['longitude']), 6), round(float(point['latitude']), 6)]
        if not groups[-1] or location != groups[-1][-1]:
            groups[-1].append(location)
        prev = point['date']
    return {'drive': drive, 'ended': row['end_date'] is not None,
            'total': points[0]['total'] if points else 0, 'groups': groups}


def gcj_point(lon, lat):
    if not (72.004 <= lon <= 137.8347 and .8293 <= lat <= 55.8271):
        return lon, lat
    x, y = lon - 105, lat - 35
    pi = math.pi
    wave = (20 * math.sin(6 * x * pi) + 20 * math.sin(2 * x * pi)) * 2 / 3
    dy = (-100 + 2*x + 3*y + .2*y*y + .1*x*y + .2*math.sqrt(abs(x)) + wave +
          (20*math.sin(y*pi) + 40*math.sin(y*pi/3) + 160*math.sin(y*pi/12) + 320*math.sin(y*pi/30)) * 2 / 3)
    dx = (300 + x + 2*y + .1*x*x + .1*x*y + .1*math.sqrt(abs(x)) + wave +
          (20*math.sin(x*pi) + 40*math.sin(x*pi/3) + 150*math.sin(x*pi/12) + 300*math.sin(x*pi/30)) * 2 / 3)
    radius, e2, radlat = 6378245, .006693421622965943, math.radians(lat)
    magic = 1 - e2 * math.sin(radlat)**2
    return (lon + math.degrees(dx * math.sqrt(magic) / (radius * math.cos(radlat))),
            lat + math.degrees(dy * magic**1.5 / (radius * (1 - e2))))


def static_route(route):
    groups = route['groups']
    if not AMAP_KEY or not groups or len(groups) > 4:
        return None

    def amap_position(point):
        return '{:.6f},{:.6f}'.format(*gcj_point(*point))

    paths = []
    for group in groups:
        count = min(len(group), 48)
        if count > 1:
            sampled = [group[round(i * (len(group) - 1) / (count - 1))] for i in range(count)]
            paths.append('5,0xC84E14,1,,:' + ';'.join(map(amap_position, sampled)))
    first, last = amap_position(groups[0][0]), amap_position(groups[-1][-1])
    options = {'key': AMAP_KEY, 'size': '600*280',
               'markers': f'mid,0x255699,S:{first}|mid,0xB23F24,E:{last}'}
    if paths:
        options['paths'] = '|'.join(paths)
    else:
        options.update(location=first, zoom=16)
    target = 'https://restapi.amap.com/v3/staticmap?' + urllib.parse.urlencode(options)
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(target, timeout=5) as response:
            image = response.read(450001)
        if image.startswith(b'\x89PNG\r\n\x1a\n') and len(image) <= 450000:
            return base64.b64encode(image).decode('ascii')
    except OSError:
        pass
    return None
