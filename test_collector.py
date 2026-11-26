"""Transactional tests against the independent PostgreSQL database; all writes roll back."""
from datetime import datetime,timezone,timedelta
from psycopg.types.json import Jsonb
from fleet_store import connect,position_values,archive,ingest_snapshot
from collector import reserve,BudgetPause,retry_delay
from telemetry import telemetry_to_snapshot
from assistant import strip_thinking,format_duration_ms

def run():
 assert retry_delay({'retry-after':'120'})==120
 assert strip_thinking('<think>internal thought</think>\n\nHello')=='Hello'
 assert '小时' in format_duration_ms(3600000)
 ts=telemetry_to_snapshot({'VehicleSpeed':50,'Odometer':100,'Soc':80,'Gear':'ShiftStateD','Location':{'latitude':31.2,'longitude':121.5},'OutsideTemp':22.5},1893456000000)
 tp,tat=position_values(ts);assert abs(tp['speed']-80.4672)<.0001 and abs(tp['odometer']-160.9344)<.0001 and tp['battery_level']==80 and tp['outside_temp']==22.5
 assert ts['drive_state']['shift_state']=='D'
 sample={'charge_state':{'timestamp':1893456000000,'battery_level':70,'battery_range':200},'drive_state':{'timestamp':1893456000000,'latitude':31,'longitude':121,'speed':10,'shift_state':'D'},'vehicle_state':{'timestamp':1893456000000,'odometer':1000},'climate_state':{}}
 p,at=position_values(sample);assert abs(p['speed']-16.09344)<.0001;assert p['inside_temp'] is None
 with connect() as c:
  with c.transaction(force_rollback=True):
   c.execute("UPDATE collector_settings SET settings=%s WHERE id=1",(Jsonb({'enabled':False,'budget_verified':False,'daily_request_limit':160}),))
   try:reserve(c,'test',30000)
   except BudgetPause:pass
   else:raise AssertionError('Paused budget allowed a request')
   used=c.execute("SELECT count(*) AS n FROM api_usage WHERE category='request' AND requested_at>now()-interval '24 hours'").fetchone()['n']
   c.execute("INSERT INTO api_usage(endpoint,car_id,status,category) VALUES('fleet_telemetry',30000,200,'telemetry_signal')")
   c.execute("UPDATE collector_settings SET settings=%s WHERE id=1",(Jsonb({'enabled':True,'budget_verified':True,'daily_request_limit':used+2}),))
   reserve(c,'test',30000);reserve(c,'test',30000)
   try:reserve(c,'test',30000)
   except BudgetPause:pass
   else:raise AssertionError('Request cap failed')
   car=30000;rid=archive(c,car,'vehicle_data',{'response':sample})
   ingest_snapshot(c,car,sample,rid)
   assert c.execute('SELECT count(*) AS n FROM drives WHERE car_id=%s',(car,)).fetchone()['n']==1
   ingest_snapshot(c,car,sample,rid)
   assert c.execute('SELECT count(*) AS n FROM positions WHERE car_id=%s',(car,)).fetchone()['n']==1
   sample['drive_state'].update(timestamp=1893456060000,shift_state='P',speed=0)
   sample['vehicle_state'].update(timestamp=1893456060000,odometer=1001)
   rid=archive(c,car,'vehicle_data',{'response':sample});ingest_snapshot(c,car,sample,rid)
   trip=c.execute('SELECT * FROM drives WHERE car_id=%s',(car,)).fetchone()
   assert trip['end_date'] is not None and abs(trip['distance']-1.609344)<.0001 and trip['duration_min']==1
   cached={'charge_state':{'timestamp':1893456120000,'battery_level':69}}
   rid=archive(c,car,'vehicle_data_cached',{'response':cached});ingest_snapshot(c,car,cached,rid,True)
   assert c.execute('SELECT count(*) AS n FROM drives WHERE car_id=%s',(car,)).fetchone()['n']==1
   latest=c.execute('SELECT * FROM positions WHERE car_id=%s ORDER BY date DESC LIMIT 1',(car,)).fetchone()
   assert latest['latitude'] is None and latest['speed'] is None
   secret=archive(c,car,'test',{'access_token':'test-secret','response':{'zero':0,'unknown':None}})
   record=c.execute('SELECT payload FROM raw_responses WHERE id=%s',(secret,)).fetchone()['payload'];assert 'access_token' not in record
 print('PASS: request cap and pause; unit conversion; deduplication; drive boundaries; cached samples; token exclusion. All test data rolled back.')
if __name__=='__main__':run()
