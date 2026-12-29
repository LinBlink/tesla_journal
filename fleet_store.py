"""Independent storage, lossless response archive and conservative derived sessions."""
import os,json,math,hashlib
from datetime import datetime,timezone,timedelta
from decimal import Decimal
import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

SESSION_GAP = timedelta(minutes=45)
MIN_RECORDED_DRIVE_KM = 1

def connect():
 c=psycopg.connect(host=os.environ.get('DATABASE_HOST','journal-db'),dbname=os.environ.get('DATABASE_NAME','journal'),user=os.environ['DATABASE_USER'],password=os.environ['DATABASE_PASS'],autocommit=True,row_factory=dict_row,connect_timeout=10)
 c.execute("SET TIME ZONE 'UTC'");return c
def now():return datetime.now(timezone.utc)
def stamp(value):
 if value is None:return None
 try:
  if isinstance(value,str) and not value.replace('.','',1).isdigit():return datetime.fromisoformat(value.replace('Z','+00:00')).astimezone(timezone.utc)
  n=float(value);return datetime.fromtimestamp(n/1000 if n>1e11 else n,timezone.utc)
 except (ValueError,TypeError,OverflowError):return None
def clean(value):
 if isinstance(value,dict):return {k:clean(v) for k,v in value.items() if k.lower() not in ('access_token','refresh_token','authorization','client_secret','id_token')}
 if isinstance(value,list):return [clean(v) for v in value]
 if isinstance(value,Decimal):return float(value)
 return value
def flatten(value,path=''):
 if isinstance(value,dict) and value:
  for k,v in value.items():yield from flatten(v,f'{path}.{k}' if path else k)
 else:yield path or '$',value
def archive(c,car_id,endpoint,payload,status=200,headers=None,source='fleet_api',source_time=None,dedupe=None):
 payload=clean(payload);received=now()
 with c.transaction():
  row=c.execute('INSERT INTO raw_responses(car_id,endpoint,status,payload,headers,source,source_time,dedupe_key) VALUES(%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT(dedupe_key) DO NOTHING RETURNING id',(car_id,endpoint,status,Jsonb(payload),Jsonb(headers or {}),source,source_time,dedupe)).fetchone()
  if not row:return None
  rid=row['id']
  if 200<=status<300:
   body=payload.get('response',payload) if isinstance(payload,dict) else payload
   for path,value in flatten(body):
    time=source_time
    if isinstance(body,dict):
     block=body.get(path.split('.')[0]);time=stamp(block.get('timestamp')) if isinstance(block,dict) and block.get('timestamp') is not None else time
    valid=value is not None and not (isinstance(value,dict) and value.get('invalid') is True)
    c.execute('''INSERT INTO field_values(car_id,endpoint,path,value,valid,source_time,received_at,raw_id) VALUES(%s,%s,%s,%s,%s,%s,%s,%s)
      ON CONFLICT(car_id,endpoint,path) DO UPDATE SET value=excluded.value,valid=excluded.valid,source_time=excluded.source_time,received_at=excluded.received_at,raw_id=excluded.raw_id
      WHERE COALESCE(excluded.source_time,excluded.received_at)>=COALESCE(field_values.source_time,field_values.received_at)''',(car_id or 0,endpoint,path,Jsonb(value),valid,time,received,rid))
 return rid
def heartbeat(c,state,detail=None,component='collector'):
 c.execute('INSERT INTO collector_health VALUES(%s,now(),%s,%s) ON CONFLICT(component) DO UPDATE SET heartbeat=excluded.heartbeat,state=excluded.state,detail=excluded.detail',(component,state,Jsonb(detail or {})))
def insert(c,table,values):
 keys=list(values)
 q=sql.SQL('INSERT INTO {} ({}) VALUES ({}) RETURNING id').format(sql.Identifier(table),sql.SQL(',').join(map(sql.Identifier,keys)),sql.SQL(',').join(sql.Placeholder() for _ in keys))
 return c.execute(q,list(values.values())).fetchone()['id']
def update(c,table,ident,values):
 if not values:return
 q=sql.SQL('UPDATE {} SET {} WHERE id=%s').format(sql.Identifier(table),sql.SQL(',').join(sql.SQL('{}=%s').format(sql.Identifier(k)) for k in values))
 c.execute(q,[*values.values(),ident])
def numeric(value,factor=1):
 try:
  n=float(value)*factor;return n if math.isfinite(n) else None
 except (TypeError,ValueError):return None
def position_values(data):
 charge=data.get('charge_state') or {};climate=data.get('climate_state') or {};drive=data.get('drive_state') or {};vehicle=data.get('vehicle_state') or {}
 times=[stamp(b.get('timestamp')) for b in (charge,climate,drive,vehicle) if isinstance(b,dict)]
 date=max((t for t in times if t),default=None)
 p={k:drive.get(k) for k in ['latitude','longitude','power']}
 p['speed']=numeric(drive.get('speed'),1.609344);p['odometer']=numeric(vehicle.get('odometer'),1.609344)
 for k in ['battery_level','usable_battery_level','battery_heater_on','battery_heater_no_power']:p[k]=charge.get(k)
 for k in ['outside_temp','inside_temp','fan_status','driver_temp_setting','passenger_temp_setting','is_climate_on','is_rear_defroster_on','is_front_defroster_on','battery_heater']:p[k]=climate.get(k)
 for k in ['tpms_pressure_fl','tpms_pressure_fr','tpms_pressure_rl','tpms_pressure_rr']:p[k]=vehicle.get(k)
 for source,target in [('ideal_battery_range','ideal_battery_range_km'),('battery_range','rated_battery_range_km'),('est_battery_range','est_battery_range_km')]:p[target]=numeric(charge.get(source),1.609344)
 p['date']=date.replace(tzinfo=None) if date else None
 return p,date
def transition(c,car_id,value,at):
 previous=c.execute('SELECT * FROM states WHERE car_id=%s ORDER BY start_date DESC,id DESC LIMIT 1',(car_id,)).fetchone()
 if previous and at.replace(tzinfo=None)<previous['start_date']:return
 if not previous or previous['state']!=value:
  if previous and not previous['end_date']:update(c,'states',previous['id'],{'end_date':at.replace(tzinfo=None)})
  insert(c,'states',{'car_id':car_id,'state':value,'start_date':at.replace(tzinfo=None)})


def finish_drive(c, car_id, drive_id, end_date, reason):
    drive = c.execute('''
        SELECT distance FROM drives
        WHERE id=%s AND car_id=%s AND end_date IS NULL FOR UPDATE
    ''', (drive_id, car_id)).fetchone()
    if drive is None:
        return
    distance = drive['distance']
    if distance is not None and round(distance, 6) < MIN_RECORDED_DRIVE_KM:
        c.execute('UPDATE positions SET drive_id=NULL WHERE car_id=%s AND drive_id=%s', (car_id, drive_id))
        c.execute('DELETE FROM drives WHERE id=%s AND car_id=%s', (drive_id, car_id))
    else:
        c.execute('UPDATE drives SET end_date=%s, end_reason=%s WHERE id=%s AND car_id=%s',
                  (end_date, reason, drive_id, car_id))


def close_offline_drives(c, at):
    """Close abandoned drive records at the last live sample after confirmed unavailability."""
    with c.transaction():
        rows = c.execute("""
            SELECT cv.car_id, cv.current_drive, cv.drive_last_time
            FROM collector_vehicle cv
            JOIN LATERAL (
                SELECT state, start_date FROM states WHERE car_id=cv.car_id
                ORDER BY start_date DESC, id DESC LIMIT 1
            ) latest ON true
            WHERE cv.current_drive IS NOT NULL AND cv.drive_last_time <= %s
              AND latest.state IN ('offline', 'asleep')
              AND latest.start_date > cv.drive_last_time AT TIME ZONE 'UTC'
              AND latest.start_date <= %s AT TIME ZONE 'UTC'
            FOR UPDATE OF cv SKIP LOCKED
        """, (at - SESSION_GAP, at)).fetchall()
        for row in rows:
            finish_drive(c, row['car_id'], row['current_drive'],
                         row['drive_last_time'].replace(tzinfo=None), 'observation_gap')
            c.execute('UPDATE collector_vehicle SET current_drive=NULL WHERE car_id=%s', (row['car_id'],))


def ingest_snapshot(c,car_id,data,raw_id,cached=False,source=None,*,drive_evidence=True,
                    charge_evidence=True,fresh_odometer=True):
 """Never manufacture samples without vehicle timestamps or infer trips from cached data."""
 p,at=position_values(data)
 if at is None:return
 tag=source or ('fleet_cached' if cached else 'fleet_api')
 with c.transaction():
  c.execute('INSERT INTO collector_vehicle(car_id) VALUES(%s) ON CONFLICT DO NOTHING',(car_id,))
  state=c.execute('SELECT * FROM collector_vehicle WHERE car_id=%s FOR UPDATE',(car_id,)).fetchone()
  if state['last_source_time'] and at<=state['last_source_time']:return
  p.update(car_id=car_id,raw_id=raw_id,source=tag)
  pid=insert(c,'positions',p)
  if not cached:
   drive=data.get('drive_state') or {};charge=data.get('charge_state') or {}
   charging=charge.get('charging_state')=='Charging'
   plugged=charge.get('charging_state') in ('Starting','Charging')
   driving=not plugged and drive.get('shift_state') in ('D','R','N')
   # A long observation gap must not merge two unrelated sessions.
   if state['current_drive'] and state['drive_last_time'] and at-state['drive_last_time']>SESSION_GAP:
    finish_drive(c,car_id,state['current_drive'],state['drive_last_time'].replace(tzinfo=None),'observation_gap')
    state['current_drive']=None
   if state['current_charge'] and state['charge_last_time'] and at-state['charge_last_time']>SESSION_GAP:
    update(c,'charging_processes',state['current_charge'],{'end_date':state['charge_last_time'].replace(tzinfo=None),'end_reason':'observation_gap'})
    state['current_charge']=None
   if state['current_charge'] and driving and drive_evidence:
    end=(state['charge_last_time'] or at).replace(tzinfo=None)
    update(c,'charging_processes',state['current_charge'],{'end_date':end,'end_reason':'drive_started'})
    state['current_charge']=None
   charging=charging and bool(state['current_charge'] or charge_evidence)
   # A sparse MQTT snapshot may still carry the previous D/R gear when
   # charging starts. Never attach a charging sample to a drive or open a
   # new one based solely on that cached gear.
   if plugged and state['current_drive']:
    # A final parked odometer can arrive together with the plug event.
    # Use only a fresh, plausible increment. Keep charge power and range out.
    if (fresh_odometer and p['odometer'] is not None and drive.get('shift_state')=='P'
        and state['drive_last_time'] and 0 < (at-state['drive_last_time']).total_seconds() <= 120):
     seconds=(at-state['drive_last_time']).total_seconds()
     c.execute('''UPDATE drives SET end_km=%s, distance=round((%s-start_km)::numeric,6)
          WHERE id=%s AND car_id=%s AND start_km IS NOT NULL AND end_km IS NOT NULL
          AND %s >= start_km AND %s-end_km BETWEEN 0 AND %s''',
          (p['odometer'],p['odometer'],state['current_drive'],car_id,p['odometer'],p['odometer'],
           min(.35,.02+seconds*.05)))
    finish_drive(c, car_id, state['current_drive'],
                 (state['drive_last_time'] or at).replace(tzinfo=None), 'plugged_in')
    state['current_drive']=None
   if driving and not state['current_drive'] and drive_evidence:
    state['current_drive']=insert(c,'drives',{'car_id':car_id,'start_date':p['date'],'start_position_id':pid,'start_km':p['odometer'],'start_rated_range_km':p['rated_battery_range_km'],'source':tag})
   if state['current_drive']:
    trip=c.execute('SELECT * FROM drives WHERE id=%s',(state['current_drive'],)).fetchone()
    v={'end_position_id':pid,'end_km':p['odometer'],'duration_min':max(0,(p['date']-trip['start_date']).total_seconds()/60),'end_rated_range_km':p['rated_battery_range_km']}
    if p['odometer'] is not None and trip['start_km'] is not None:v['distance']=round(max(0,p['odometer']-trip['start_km']),6)
    for k,fn in [('speed_max',max),('power_max',max),('power_min',min)]:
     sample=p['speed'] if k=='speed_max' else p['power'];old=trip[k]
     if sample is None or (k=='power_max' and sample<=0) or (k=='power_min' and sample>=0):continue
     v[k]=fn(old,sample) if old is not None else sample
    update(c,'drives',trip['id'],v);update(c,'positions',pid,{'drive_id':trip['id']})
    state['drive_last_time']=at
    if drive.get('shift_state') in ('P',None) and 'shift_state' in drive:
     finish_drive(c,car_id,trip['id'],p['date'],'parked')
     state['current_drive']=None
   if charging and not state['current_charge']:
    state['current_charge']=insert(c,'charging_processes',{'car_id':car_id,'start_date':p['date'],'position_id':pid,'start_battery_level':p['battery_level'],'start_rated_range_km':p['rated_battery_range_km'],'source':tag})
   if state['current_charge']:
    session=c.execute('SELECT * FROM charging_processes WHERE id=%s',(state['current_charge'],)).fetchone()
    v={'end_battery_level':p['battery_level'],'end_rated_range_km':p['rated_battery_range_km'],'duration_min':max(0,(p['date']-session['start_date']).total_seconds()/60),'charge_energy_added':charge.get('charge_energy_added')}
    if charge.get('charging_state') in ('Stopped','Complete','Disconnected','NoPower'):v.update(end_date=p['date'],end_reason=charge['charging_state'])
    update(c,'charging_processes',session['id'],v)
    cp={k:charge.get(k) for k in ['battery_level','usable_battery_level','charge_energy_added','charger_actual_current','charger_phases','charger_pilot_current','charger_power','charger_voltage','fast_charger_present','conn_charge_cable','fast_charger_brand','fast_charger_type','battery_heater_on','not_enough_power_to_heat']}
    cp.update(date=p['date'],charging_process_id=session['id'],outside_temp=p['outside_temp'],rated_battery_range_km=p['rated_battery_range_km'],ideal_battery_range_km=p['ideal_battery_range_km'],raw_id=raw_id,source=tag);insert(c,'charges',cp)
    state['charge_last_time']=at
    if 'end_date' in v:state['current_charge']=None
   transition(c,car_id,'charging' if charging else 'driving' if state['current_drive'] else data.get('state','online'),at)
  version=(data.get('vehicle_state') or {}).get('car_version')
  last=c.execute('SELECT version FROM updates WHERE car_id=%s ORDER BY start_date DESC,id DESC LIMIT 1',(car_id,)).fetchone()
  if version and (not last or version!=last['version']):insert(c,'updates',{'car_id':car_id,'version':version,'start_date':p['date'],'end_date':p['date']})
  c.execute('UPDATE collector_vehicle SET last_source_time=%s,last_position_id=%s,current_drive=%s,current_charge=%s,drive_last_time=%s,charge_last_time=%s WHERE car_id=%s',(at,pid,state['current_drive'],state['current_charge'],state['drive_last_time'],state['charge_last_time'],car_id))
