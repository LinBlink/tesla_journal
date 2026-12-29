"""Fleet Telemetry MQTT consumer for independent vehicle data ingestion."""
import json
import math
import os
import sys
import threading
import time
from datetime import datetime, timezone

import paho.mqtt.client as mqtt
from fleet_store import archive, connect, heartbeat, ingest_snapshot, now, numeric, stamp, transition


SHIFT_MAP = {
    'ShiftStateP': 'P',
    'ShiftStateR': 'R',
    'ShiftStateN': 'N',
    'ShiftStateD': 'D',
    'P': 'P',
    'R': 'R',
    'N': 'N',
    'D': 'D',
}
PACK_SIGNAL_MAX_AGE = {'PackCurrent': 15, 'PackVoltage': 120}

CHARGE_MAP = {
    'DetailedChargeStateCharging': 'Charging',
    'DetailedChargeStateComplete': 'Complete',
    'DetailedChargeStateStopped': 'Stopped',
    'DetailedChargeStateDisconnected': 'Disconnected',
    'DetailedChargeStateNoPower': 'NoPower',
    'DetailedChargeStateStarting': 'Starting',
    'Charging': 'Charging',
    'Complete': 'Complete',
    'Stopped': 'Stopped',
    'Disconnected': 'Disconnected',
    'NoPower': 'NoPower',
    'Starting': 'Starting',
}


def _to_float(val):
    if val is None or isinstance(val, bool):
        return None
    try:
        value = float(val)
        return value if math.isfinite(value) else None
    except (TypeError, ValueError):
        return None


def _to_int(val):
    f = _to_float(val)
    return int(round(f)) if f is not None else None


def recent_pack_signals(signals, fields, at):
    for name in PACK_SIGNAL_MAX_AGE:
        if name in fields:
            signals[name] = (fields[name], at)
    return {
        name: value for name, (value, measured_at) in signals.items()
        if 0 <= (at - measured_at).total_seconds() <= PACK_SIGNAL_MAX_AGE[name]
    }


def pack_drive_power(fields):
    voltage = _to_float(fields.get('PackVoltage'))
    current = _to_float(fields.get('PackCurrent'))
    if voltage is None or voltage <= 0 or current is None:
        return None
    # This Fleet Telemetry stream reports discharge current as negative.
    return round(-voltage * current / 1000)


def merge_activity(ctx, fields):
    """Return evidence in this frame, separately from the merged MQTT state."""
    ctx.update(fields)
    fresh_charge = CHARGE_MAP.get(str(fields.get('DetailedChargeState') or fields.get('ChargeState')))
    if fresh_charge and 'DetailedChargeState' not in fields:
        ctx.pop('DetailedChargeState', None)
    fresh_gear = SHIFT_MAP.get(str(fields.get('Gear')))
    gear = SHIFT_MAP.get(str(ctx.get('Gear')))
    mph = _to_float(fields.get('VehicleSpeed')) or 0
    fresh_drive = fresh_gear in ('D', 'R', 'N') or mph > 0
    active_power = any((_to_float(fields.get(name)) or 0) > 0
                       for name in ('ACChargingPower','DCChargingPower','ChargerActualCurrent'))
    # A missing unplug event must not hide the next trip. A held speed or
    # held gear on its own cannot overrule a real charging signal.
    if (gear in ('D','R') and (mph > 3 or (fresh_gear and mph > 0))
            and not fresh_charge and not active_power):
        ctx.pop('DetailedChargeState', None)
        ctx.pop('ChargeState', None)
    return fresh_drive, fresh_charge == 'Charging' or active_power


def telemetry_to_snapshot(fields, ts_ms):
    """Map Fleet Telemetry field dictionary into the canonical snapshot structure."""
    loc = fields.get('Location') if isinstance(fields.get('Location'), dict) else {}
    gear_raw = fields.get('Gear')
    shift = SHIFT_MAP.get(str(gear_raw)) if gear_raw is not None else None
    charge_raw = fields.get('DetailedChargeState') or fields.get('ChargeState')
    charging_state = CHARGE_MAP.get(str(charge_raw)) if charge_raw is not None else None

    speed = _to_float(fields.get('VehicleSpeed'))
    odometer = _to_float(fields.get('Odometer'))
    soc = _to_float(fields.get('Soc'))
    if soc is None:
        soc = _to_float(fields.get('BatteryLevel'))

    power = pack_drive_power(fields) if shift in ('D', 'R', 'N') and charging_state != 'Charging' else None

    energy_added = _to_float(fields.get('DCChargingEnergyIn'))
    if energy_added is None:
        energy_added = _to_float(fields.get('ACChargingEnergyIn'))

    drive_state = {'timestamp': ts_ms}
    if loc.get('latitude') is not None:
        drive_state['latitude'] = _to_float(loc.get('latitude'))
    if loc.get('longitude') is not None:
        drive_state['longitude'] = _to_float(loc.get('longitude'))
    if speed is not None:
        drive_state['speed'] = speed
    if power is not None:
        drive_state['power'] = power
    if shift is not None:
        drive_state['shift_state'] = shift

    charge_state = {'timestamp': ts_ms}
    if soc is not None:
        charge_state['battery_level'] = round(soc)
        charge_state['usable_battery_level'] = round(soc)
    if fields.get('RatedRange') is not None:
        charge_state['battery_range'] = _to_float(fields.get('RatedRange'))
    if fields.get('EstBatteryRange') is not None:
        charge_state['est_battery_range'] = _to_float(fields.get('EstBatteryRange'))
    if fields.get('IdealBatteryRange') is not None:
        charge_state['ideal_battery_range'] = _to_float(fields.get('IdealBatteryRange'))
    if charging_state is not None:
        charge_state['charging_state'] = charging_state
    if energy_added is not None:
        charge_state['charge_energy_added'] = energy_added
    if fields.get('ChargeAmps') is not None or fields.get('ChargerActualCurrent') is not None:
        charge_state['charger_actual_current'] = _to_float(fields.get('ChargeAmps') if fields.get('ChargeAmps') is not None else fields.get('ChargerActualCurrent'))
    if fields.get('ChargerPhases') is not None:
        charge_state['charger_phases'] = _to_int(fields.get('ChargerPhases'))
    if fields.get('ChargerVoltage') is not None:
        charge_state['charger_voltage'] = _to_float(fields.get('ChargerVoltage'))
    if fields.get('ACChargingPower') is not None or fields.get('DCChargingPower') is not None:
        charge_state['charger_power'] = _to_float(fields.get('DCChargingPower') or fields.get('ACChargingPower'))
    if fields.get('BatteryHeaterOn') is not None:
        charge_state['battery_heater_on'] = bool(fields.get('BatteryHeaterOn'))

    climate_state = {'timestamp': ts_ms}
    if fields.get('OutsideTemp') is not None:
        climate_state['outside_temp'] = _to_float(fields.get('OutsideTemp'))
    if fields.get('InsideTemp') is not None:
        climate_state['inside_temp'] = _to_float(fields.get('InsideTemp'))
    if fields.get('HvacPower') is not None:
        climate_state['is_climate_on'] = str(fields.get('HvacPower')) not in ('HvacPowerStateOff', 'Off', 'false', 'False', '0')

    vehicle_state = {'timestamp': ts_ms}
    if odometer is not None:
        vehicle_state['odometer'] = odometer
    for src, dst in [
        ('TpmsPressureFl', 'tpms_pressure_fl'),
        ('TpmsPressureFr', 'tpms_pressure_fr'),
        ('TpmsPressureRl', 'tpms_pressure_rl'),
        ('TpmsPressureRr', 'tpms_pressure_rr'),
    ]:
        if fields.get(src) is not None:
            vehicle_state[dst] = _to_float(fields.get(src))
    if fields.get('Version') is not None:
        vehicle_state['car_version'] = str(fields.get('Version'))

    return {
        'state': 'online',
        'drive_state': drive_state,
        'charge_state': charge_state,
        'climate_state': climate_state,
        'vehicle_state': vehicle_state,
    }


class TelemetryIngestor:
    def __init__(self, topic_base='telemetry'):
        self.topic_base = topic_base
        self.lock = threading.Lock()
        self.pending = {}
        self.latest = {}
        self.pack_signals = {}
        self.cars = {}
        self.signals_since_beat = 0

    def refresh_cars(self, c):
        rows = c.execute('SELECT id, vin FROM cars ORDER BY id').fetchall()
        self.cars = {r['vin']: r['id'] for r in rows if r.get('vin')}
        for vin, car_id in self.cars.items():
            if vin not in self.latest:
                ctx = {}
                frows = c.execute(
                    "SELECT path, value FROM field_values WHERE car_id=%s AND endpoint='fleet_telemetry'",
                    (car_id,),
                ).fetchall()
                for fr in frows:
                    ctx[fr['path']] = fr['value']
                self.latest[vin] = ctx

    def on_topic(self, topic, payload_bytes):
        prefix = self.topic_base + '/'
        if not topic.startswith(prefix):
            return
        rest = topic[len(prefix):].split('/')
        if len(rest) < 2:
            return
        vin = rest[0]
        kind = rest[1]
        try:
            value = json.loads(payload_bytes.decode('utf-8'))
        except (ValueError, UnicodeDecodeError):
            value = payload_bytes.decode('utf-8', errors='replace')
        with self.lock:
            if kind == 'v' and len(rest) >= 3:
                field = '/'.join(rest[2:])
                entry = self.pending.setdefault(vin, {'fields': {}, 'events': [], 't': time.monotonic()})
                entry['fields'][field] = value
                self.signals_since_beat += 1
            else:
                entry = self.pending.setdefault(vin, {'fields': {}, 'events': [], 't': time.monotonic()})
                entry['events'].append({'kind': kind, 'sub': '/'.join(rest[2:]), 'payload': value, 'at': now()})
                self.signals_since_beat += 1

    def flush(self, c, force=False):
        cutoff = time.monotonic() - 0.8
        ready = {}
        with self.lock:
            for vin, item in list(self.pending.items()):
                if force or item['t'] <= cutoff:
                    ready[vin] = self.pending.pop(vin)
        if not ready:
            return 0
        self.refresh_cars(c)
        count = 0
        for vin, item in ready.items():
            car_id = self.cars.get(vin, 0)
            fields = item['fields']
            if fields:
                ts = now()
                rid = archive(c, car_id, 'fleet_telemetry', fields, 200, source='fleet_telemetry', source_time=ts)
                if car_id:
                    ctx = self.latest.setdefault(vin, {})
                    fresh_drive, fresh_charge = merge_activity(ctx, fields)
                    for name in PACK_SIGNAL_MAX_AGE:
                        ctx.pop(name, None)
                    ctx.update(recent_pack_signals(self.pack_signals.setdefault(vin, {}), fields, ts))
                    snap = telemetry_to_snapshot(ctx, int(ts.timestamp() * 1000))
                    # A charge or a gap can leave a stale drive gear in the
                    # merged context. Require a new shift or movement to start.
                    ingest_snapshot(c, car_id, snap, rid, cached=False,
                                    source='fleet_telemetry', drive_evidence=fresh_drive,
                                    charge_evidence=fresh_charge, fresh_odometer='Odometer' in fields)
                c.execute(
                    "INSERT INTO api_usage(endpoint, car_id, status, category) VALUES('fleet_telemetry', %s, 200, 'telemetry_signal')",
                    (car_id,),
                )
                count += len(fields)
            for ev in item['events']:
                ep = f"fleet_telemetry_{ev['kind']}"
                ev_time = stamp((ev['payload'] or {}).get('CreatedAt')) if isinstance(ev['payload'], dict) else ev['at']
                archive(c, car_id, ep, {'sub': ev['sub'], 'payload': ev['payload']}, 200, source='fleet_telemetry', source_time=ev_time or ev['at'])
                if car_id and ev['kind'] == 'connectivity' and isinstance(ev['payload'], dict):
                    st = ev['payload'].get('Status')
                    if st == 'CONNECTED':
                        transition(c, car_id, 'online', ev_time or ev['at'])
                    elif st in ('DISCONNECTED', 'OFFLINE'):
                        active = c.execute('SELECT current_drive, current_charge FROM collector_vehicle WHERE car_id=%s', (car_id,)).fetchone()
                        if not active or (not active['current_drive'] and not active['current_charge']):
                            transition(c, car_id, 'offline', ev_time or ev['at'])
                count += 1
        return count


def main():
    host = os.environ.get('MQTT_HOST', 'mosquitto')
    port = int(os.environ.get('MQTT_PORT', '1883'))
    user = os.environ.get('MQTT_USER', '')
    password = os.environ.get('MQTT_PASSWORD', '')
    topic_base = os.environ.get('MQTT_TOPIC_BASE', 'telemetry')

    ingestor = TelemetryIngestor(topic_base=topic_base)
    connected = {'ok': False}

    def on_connect(client, userdata, flags, reason_code, properties=None):
        connected['ok'] = (reason_code == 0)
        if connected['ok']:
            client.subscribe(f'{topic_base}/#', qos=1)
            print('Telemetry MQTT connected and subscribed', flush=True)
        else:
            print('Telemetry MQTT connect failed:', reason_code, flush=True)

    def on_disconnect(client, userdata, disconnect_flags, reason_code, properties=None):
        connected['ok'] = False

    def on_message(client, userdata, msg):
        ingestor.on_topic(msg.topic, msg.payload)

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id='tesla-journal-ingestor')
    if user:
        client.username_pw_set(user, password)
    client.on_connect = on_connect
    client.on_disconnect = on_disconnect
    client.on_message = on_message
    client.reconnect_delay_set(min_delay=2, max_delay=30)

    while True:
        try:
            with connect() as c:
                if not c.execute('SELECT pg_try_advisory_lock(7823435) AS locked').fetchone()['locked']:
                    raise RuntimeError('Telemetry ingestor already running')
                ingestor.refresh_cars(c)
                client.connect_async(host, port, keepalive=30)
                client.loop_start()
                last_beat = 0.0
                try:
                    while True:
                        ingestor.flush(c)
                        if time.monotonic() - last_beat >= 15:
                            state = 'running' if connected['ok'] else 'mqtt_disconnected'
                            heartbeat(c, state, {'mqtt': connected['ok'], 'signals': ingestor.signals_since_beat}, component='telemetry')
                            last_beat = time.monotonic()
                        time.sleep(0.4)
                finally:
                    ingestor.flush(c, force=True)
                    client.loop_stop()
                    client.disconnect()
        except Exception as e:
            print('Telemetry loop error:', type(e).__name__, e, flush=True)
            time.sleep(10)


def backfill_drive_power(c):
    signals = {}
    updates = []
    affected = set()
    with c.transaction():
        rows = c.execute('''
            SELECT r.car_id, r.source_time, r.payload, p.id AS position_id,
                   p.drive_id, p.speed, p.power, d.end_date
            FROM raw_responses r
            LEFT JOIN positions p ON p.raw_id=r.id AND p.source='fleet_telemetry'
            LEFT JOIN drives d ON d.id=p.drive_id
            WHERE r.endpoint='fleet_telemetry' AND r.source_time IS NOT NULL
              AND (r.payload ?| ARRAY['PackCurrent','PackVoltage']
                   OR (d.end_date IS NOT NULL AND (p.power IS NULL OR p.power=0)))
            ORDER BY r.car_id,r.source_time,r.id
        ''')
        for row in rows:
            pack = recent_pack_signals(signals.setdefault(row['car_id'], {}), row['payload'], row['source_time'])
            if row['end_date'] is None or row['power'] not in (None, 0):
                continue
            power = pack_drive_power(pack) if (row['speed'] or 0) > 0 else None
            if power != row['power']:
                updates.append((power, row['position_id']))
                affected.add(row['drive_id'])
        if updates:
            with c.cursor() as cursor:
                cursor.executemany('UPDATE positions SET power=%s WHERE id=%s AND (power IS NULL OR power=0)', updates)
            c.execute('''
                UPDATE drives d SET power_max=s.power_max, power_min=s.power_min
                FROM (
                    SELECT drive_id, max(power) FILTER (WHERE power>0) AS power_max,
                           min(power) FILTER (WHERE power<0) AS power_min
                    FROM positions WHERE drive_id=ANY(%s) GROUP BY drive_id
                ) s
                WHERE d.id=s.drive_id AND d.end_date IS NOT NULL
            ''', (list(affected),))
    return len(updates), len(affected)


if __name__ == '__main__':
    if sys.argv[1:] == ['--backfill-drive-power']:
        with connect() as c:
            samples, drives = backfill_drive_power(c)
            print(f'Recomputed {samples} telemetry power samples across {drives} drives.')
    else:
        main()
