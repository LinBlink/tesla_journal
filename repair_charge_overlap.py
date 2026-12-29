"""Repair a derived Fleet Telemetry trip whose start fell inside a charging session.

The command defaults to a rollback-only preview. A confirmed gear change,
an actual location, and an odometer are required. No telemetry payload or
charging sample is rewritten. Run with the collector credentials on a backup
before applying a fix to the live journal.
"""
import argparse
import json
from datetime import timedelta

from fleet_store import MIN_RECORDED_DRIVE_KM, connect
from journal_energy import km_between


def repair(c, car, drive_id):
    """Caller supplies the transaction. Refuse ambiguous charge/drive overlaps."""
    d = c.execute("""
        SELECT * FROM drives WHERE car_id=%s AND id=%s AND source='fleet_telemetry'
          AND end_date IS NOT NULL FOR UPDATE
    """, (car,drive_id)).fetchone()
    if not d:
        raise ValueError('A completed telemetry drive is required')
    sessions = c.execute("""
        SELECT id,start_date,end_date FROM charging_processes
        WHERE car_id=%s AND start_date < %s AND COALESCE(end_date,'infinity') > %s
        ORDER BY start_date
    """, (car,d['end_date'],d['start_date'])).fetchall()
    if not sessions:
        return {'changed':False,'drive_id':drive_id}
    if len(sessions)!=1 or not sessions[0]['end_date']:
        raise ValueError('Multiple or unfinished charges overlap this trip')
    plug = sessions[0]
    if not plug['start_date'] <= d['start_date'] < plug['end_date'] < d['end_date']:
        raise ValueError('Only a trip beginning during charging can be corrected')
    shift = c.execute("""
        SELECT p.id,p.date,p.rated_battery_range_km,p.odometer
        FROM positions p JOIN raw_responses r ON p.raw_id=r.id AND r.car_id=p.car_id
        WHERE p.car_id=%s AND p.drive_id=%s AND p.date >= %s
          AND p.source='fleet_telemetry' AND r.endpoint='fleet_telemetry'
          AND r.payload->>'Gear' IN ('ShiftStateD','ShiftStateR','D','R')
        ORDER BY p.date,p.id LIMIT 1
    """,(car,drive_id,plug['end_date'])).fetchone()
    if not shift or shift['date']-plug['end_date']>timedelta(minutes=10):
        raise ValueError('No confirmed departure soon after charging')
    fix = c.execute("""
        SELECT p.id, p.date,p.latitude,p.longitude
        FROM positions p JOIN raw_responses r ON p.raw_id=r.id AND r.car_id=p.car_id
        WHERE p.car_id=%s AND p.drive_id=%s AND p.date BETWEEN %s AND %s
          AND r.endpoint='fleet_telemetry' AND r.payload->'Location' ?& ARRAY['latitude','longitude']
          AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL
        ORDER BY p.date,p.id LIMIT 1
    """, (car,drive_id,shift['date'],shift['date']+timedelta(seconds=30))).fetchone()
    # The sparse odometer on the gear frame may still be the value before parking.
    parked = c.execute("""
        SELECT p.odometer,p.latitude,p.longitude FROM positions p
        JOIN raw_responses r ON p.raw_id=r.id AND r.car_id=p.car_id
        WHERE p.car_id=%s AND p.date BETWEEN %s AND %s AND p.speed=0
          AND p.odometer IS NOT NULL AND p.latitude IS NOT NULL AND p.longitude IS NOT NULL
          AND (p.source='fleet_api' OR (p.source='fleet_telemetry'
               AND r.payload ?& ARRAY['Odometer','VehicleSpeed','Location']))
        ORDER BY p.date DESC,p.id DESC LIMIT 1
    """, (car,plug['start_date'],plug['end_date'])).fetchone()
    if not fix or not parked:
        raise ValueError('Missing GPS or stationary odometer evidence')
    diff = km_between((fix['latitude'],fix['longitude']),(parked['latitude'],parked['longitude']))
    if diff is None or diff>.15:
        raise ValueError('First driving location differs from the parked sample')
    if d['end_km'] is None or d['start_km'] is None or abs(d['start_km']-parked['odometer'])>1:
        raise ValueError('Odometer disagreement exceeds the correction limit')
    distance = round(d['end_km']-parked['odometer'],6)
    if distance<MIN_RECORDED_DRIVE_KM or shift['date']>=d['end_date']:
        raise ValueError('No qualifying trip remains')
    # A positive speed update between disconnection and the first observed gear
    # makes the true start ambiguous. Retain the original for manual review.
    if c.execute("""
        SELECT 1 FROM positions p JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
        WHERE p.car_id=%s AND p.drive_id=%s AND p.date<%s
          AND ((r.payload ? 'VehicleSpeed' OR p.source='fleet_api') AND p.speed>0
               OR r.payload->>'Gear' IN ('ShiftStateD','ShiftStateR','D','R'))
        LIMIT 1
    """,(car,drive_id,shift['date'])).fetchone():
        raise ValueError('Earlier movement observed')
    addr = c.execute("""
        SELECT id FROM addresses
        WHERE abs(latitude-%s)<=.001 AND abs(longitude-%s)<=.001
        ORDER BY (latitude-%s)^2+(longitude-%s)^2,id LIMIT 1
    """, (fix['latitude'],fix['longitude'],fix['latitude'],fix['longitude'])).fetchone()
    detached = c.execute("""
        UPDATE positions SET drive_id=NULL
        WHERE car_id=%s AND drive_id=%s AND date<%s
    """,(car,drive_id,shift['date'])).rowcount
    if not detached:
        raise ValueError('No parked snapshots to detach')
    row = c.execute("""
        UPDATE drives d SET start_date=%s, start_position_id=%s, start_address_id=%s,
             start_km=%s,start_rated_range_km=%s,distance=%s,
             duration_min=extract(epoch from (d.end_date-%s))/60,
             speed_max=x.speed_max,power_max=x.power_max,power_min=x.power_min
        FROM (SELECT max(speed) AS speed_max,max(power) FILTER(WHERE power>0) AS power_max,
                      min(power) FILTER(WHERE power<0) AS power_min
              FROM positions WHERE car_id=%s AND drive_id=%s) x
        WHERE d.car_id=%s AND d.id=%s AND d.start_date=%s AND d.end_date=%s
        RETURNING d.id,d.distance,d.duration_min,d.start_rated_range_km,d.end_rated_range_km
    """,(shift['date'],fix['id'],addr['id'] if addr else None,parked['odometer'],
         shift['rated_battery_range_km'],distance,shift['date'],car,drive_id,car,drive_id,
         d['start_date'],d['end_date'])).fetchone()
    if row is None:
        raise ValueError('Trip changed concurrently')
    if c.execute("SELECT to_regclass('ai_insights') AS cache").fetchone()['cache']:
        c.execute("""UPDATE ai_insights SET data_signature=NULL, drive_score=NULL,
                   drive_deductions=NULL WHERE car_id=%s AND scope_key=%s""",
                  (car, f'drive:{drive_id}'))
    return {'changed':True, 'drive_id':d['id'], 'charge_id':plug['id'], 'unlinked':detached,
            'minutes':round(row['duration_min'],2), 'distance_km':row['distance'],
            'moved_start_seconds':round((shift['date']-d['start_date']).total_seconds(),1),
            'has_address':bool(addr)}


if __name__=='__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--car', type=int, required=True)
    args.add_argument('--drive', type=int, required=True)
    args.add_argument('--apply', action='store_true')
    options = args.parse_args()
    with connect() as connection:
        with connection.transaction(force_rollback=not options.apply):
            result = repair(connection, options.car, options.drive)
        print(json.dumps({'applied': options.apply, **result}))
