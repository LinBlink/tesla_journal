"""Transactional tests against the independent PostgreSQL database; all writes roll back."""
from datetime import datetime,timezone,timedelta
from psycopg.types.json import Jsonb
from fleet_store import connect,position_values,archive,ingest_snapshot
import collector
from collector import reserve,BudgetPause,retry_delay,set_pause,clear_auth_pause,_is_sleep_error,execute_control_command,run_automation_rule
import automation_engine
from automation_engine import evaluate_rule, normalize_ntfy_url, get_ntfy_settings, save_ntfy_settings, notify_automation_event
from telemetry import telemetry_to_snapshot,merge_activity
from assistant import strip_thinking,bj

def run():
 assert retry_delay({'retry-after':'120'})==120
 assert strip_thinking('<think>internal thought</think>\n\nHello')=='Hello'
 assert bj(datetime(2026,12,1,16,0))=='2026-12-02 00:00:00'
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
   # A stale driving gear and subsequent sparse charging frames may overlap
   # after a vehicle API poll. Charging must close the trip at its previous point.
   sample['drive_state'].update(timestamp=1893456200000,shift_state='D',speed=12)
   sample['vehicle_state'].update(odometer=1002)
   ingest_snapshot(c,car,sample,rid)
   sample['drive_state'].update(timestamp=1893456320000)
   sample['vehicle_state'].update(odometer=1004)
   ingest_snapshot(c,car,sample,rid)
   for i,mode in enumerate(('Starting','Charging','Complete','Disconnected')):
    sample['drive_state'].update(timestamp=1893456380000+i*10000)
    sample['charge_state'].update(charging_state=mode)
    ingest_snapshot(c,car,sample,rid,source='fleet_telemetry',drive_evidence=False)
   closed=c.execute('SELECT * FROM drives WHERE car_id=%s ORDER BY id DESC LIMIT 1',(car,)).fetchone()
   assert closed['end_reason']=='plugged_in' and closed['duration_min']==2
   assert c.execute('SELECT count(*) AS n FROM drives WHERE car_id=%s',(car,)).fetchone()['n']==2
   assert c.execute('SELECT current_drive FROM collector_vehicle WHERE car_id=%s',(car,)).fetchone()['current_drive'] is None
   sample['drive_state'].update(timestamp=1893456460000)
   ingest_snapshot(c,car,sample,rid,source='fleet_telemetry',drive_evidence=True)
   assert c.execute('SELECT current_drive FROM collector_vehicle WHERE car_id=%s',(car,)).fetchone()['current_drive']
   # Only a fresh parked odometer may bridge the final 100 m at plug-in.
   other=29999
   base=1893457000000
   ctx={}
   def add(ms,**fields):
    evidence,charging=merge_activity(ctx,fields)
    snap=telemetry_to_snapshot(ctx,base+ms)
    raw=archive(c,other,'fleet_telemetry',fields,source='fleet_telemetry')
    ingest_snapshot(c,other,snap,raw,source='fleet_telemetry',drive_evidence=evidence,
                    charge_evidence=charging,fresh_odometer='Odometer' in fields)
   add(0,Gear='D',Odometer=500,VehicleSpeed=20,RatedRange=110)
   add(100000,Odometer=500+.95/1.609344,RatedRange=109)
   add(108000,Gear='P',VehicleSpeed=0,Odometer=500+1.05/1.609344,
       DetailedChargeState='DetailedChargeStateStarting',RatedRange=111)
   row=c.execute('SELECT * FROM drives WHERE car_id=%s',(other,)).fetchone()
   assert row and abs(row['distance']-1.05)<.00001 and row['end_reason']=='plugged_in'
   assert abs(float(row['end_rated_range_km'])-109*1.609344)<.006
   add(120000,DetailedChargeState='DetailedChargeStateCharging')
   add(160000,RatedRange=112)
   add(200000,Gear='D')
   assert c.execute('SELECT current_drive FROM collector_vehicle WHERE car_id=%s',(other,)).fetchone()['current_drive'] is None
   add(202000,VehicleSpeed=6)
   row=c.execute('SELECT * FROM collector_vehicle WHERE car_id=%s',(other,)).fetchone()
   assert row['current_drive'] and not row['current_charge']
   row=c.execute('''SELECT c.end_date<=d.start_date AS ended,c.end_reason FROM charging_processes c
      JOIN drives d ON c.car_id=d.car_id AND d.end_date IS NULL WHERE c.car_id=%s''',(other,)).fetchone()
   assert row['ended'] and row['end_reason']=='drive_started'
   # A real, simultaneous charging signal takes precedence over stale motion.
   add(250000,Gear='D',VehicleSpeed=12,DetailedChargeState='DetailedChargeStateCharging')
   add(250000+46*60000,OutsideTemp=10)
   row=c.execute('SELECT * FROM collector_vehicle WHERE car_id=%s',(other,)).fetchone()
   assert not row['current_drive'] and not row['current_charge']
   secret=archive(c,car,'test',{'access_token':'test-secret','response':{'zero':0,'unknown':None}})
   record=c.execute('SELECT payload FROM raw_responses WHERE id=%s',(secret,)).fetchone()['payload'];assert 'access_token' not in record
   c.execute("UPDATE collector_settings SET settings=%s WHERE id=1",(Jsonb({'enabled':True,'budget_verified':True,'daily_request_limit':160,'mode':'running'}),))
   set_pause(c,'authorization_required');clear_auth_pause(c)
   restored=c.execute('SELECT settings FROM collector_settings WHERE id=1').fetchone()['settings']
   assert restored['enabled'] is True and restored['mode']=='running'
   c.execute("UPDATE collector_settings SET settings=%s WHERE id=1",(Jsonb({'enabled':False,'budget_verified':False,'daily_request_limit':160,'mode':'authorization_required'}),))
   clear_auth_pause(c)
   kept=c.execute('SELECT settings FROM collector_settings WHERE id=1').fetchone()['settings']
   assert kept['enabled'] is False
   assert _is_sleep_error(408) and _is_sleep_error(500, 'vehicle unavailable: vehicle is offline or asleep') and not _is_sleep_error(200, 'ok')
   c2=30001
   c.execute("INSERT INTO cars(id,eid,vid,vin) VALUES(%s,%s,%s,'LRW3E7EU4TEST0001') ON CONFLICT(id) DO NOTHING",(c2,c2,c2))
   c.execute("INSERT INTO states(car_id,state,start_date) VALUES(%s,'offline',now())",(c2,))
   orig_tok=collector.Client.tokens;orig_send=collector._send_control_request;orig_awake=collector.ensure_vehicle_awake;orig_scopes=collector.token_scopes
   orig_sleep=collector.time.sleep;calls=[]
   try:
    collector.time.sleep=lambda _s:None
    collector.Client.tokens=lambda self,refresh=False:{'access_token':'dummy'}
    collector.token_scopes=lambda _t:['vehicle_device_data','vehicle_cmds','vehicle_charging_cmds']
    def fake_awake(conn,cid,car_row,tok,timeout_sec=32):
     calls.append(('wake',cid));return True,{'ok':True,'status':200,'command':'wake_up','reason':'online'}
    def fake_send(conn,cid,car_row,tok,cmd,pl,sp,pa,log=True):
     calls.append(('cmd',cmd));return 200,{'ok':True,'status':200,'command':cmd,'reason':'','response':{'response':{'result':True}}}
    collector.ensure_vehicle_awake=fake_awake;collector._send_control_request=fake_send
    st_code,st_res=execute_control_command(c,c2,'auto_conditioning_start',{})
    assert st_code==200 and st_res.get('ok') and st_res.get('auto_woke') is True and calls==[('wake',c2),('cmd','auto_conditioning_start')]
   finally:
    collector.Client.tokens=orig_tok;collector._send_control_request=orig_send;collector.ensure_vehicle_awake=orig_awake;collector.token_scopes=orig_scopes;collector.time.sleep=orig_sleep
   automation_engine.ensure_automation_schema(c)
   c.execute("INSERT INTO positions(car_id,date,latitude,longitude,outside_temp,speed) VALUES(%s,now(),32.013562,119.181277,0.5,0)",(c2,))
   sample_rule={'name':'测试','cooldown_min':720,'wake_if_asleep':True,'schedule':{'days':[1,2,3,4,5,6,7],'start_time':'00:00','end_time':'23:59'},'conditions':[{'type':'location_name','lat':32.013221,'lon':119.180104,'radius_m':250,'name':'恒大御景居'},{'type':'outside_temp','op':'<=','value':8.0}],'actions':[{'command':'auto_conditioning_start','params':{}}]}
   rid_rule=c.execute("INSERT INTO automation_rules(car_id,name,rule_json,status) VALUES(%s,'test',%s,'active') RETURNING id",(c2,Jsonb(sample_rule))).fetchone()['id']
   row_rule=c.execute('SELECT * FROM automation_rules WHERE id=%s',(rid_rule,)).fetchone()
   orig_exec=collector.execute_control_command;orig_notify=collector.notify_automation_event;rule_ntfy=[]
   try:
    collector.execute_control_command=lambda conn,cid,cmd,p,auto_wake=True:(408,{'ok':False,'status':408,'reason':'timeout'})
    collector.notify_automation_event=lambda conn,cid,rname,src,ok,acts,snap=None:(rule_ntfy.append((rname,ok)),(True,200,'ok'))[1]
    ok_r,_=run_automation_rule(c,row_rule,c2,trigger_source='scheduler',respect_cooldown=True,force=False)
    assert not ok_r and c.execute('SELECT last_triggered_at,trigger_count FROM automation_rules WHERE id=%s',(rid_rule,)).fetchone()['trigger_count']==0
    ok_skip,res_skip=run_automation_rule(c,row_rule,c2,trigger_source='scheduler',respect_cooldown=True,force=False)
    assert not ok_skip and res_skip.get('backoff') is True and len(rule_ntfy)==1 and rule_ntfy[0][1] is False
   finally:
    collector.execute_control_command=orig_exec;collector.notify_automation_event=orig_notify
   assert normalize_ntfy_url('64.204.27.192/locrianfifth')=='http://64.204.27.192/locrianfifth'
   saved_n=save_ntfy_settings(c,c2,'64.204.27.192/locrianfifth',True)
   assert saved_n['ntfy_url']=='http://64.204.27.192/locrianfifth' and get_ntfy_settings(c,c2)['ntfy_enabled'] is True
   ntfy_calls=[]
   orig_ntfy_send=automation_engine.send_ntfy_notification
   try:
    automation_engine.send_ntfy_notification=lambda u,t,m,priority='default',tags=None,timeout=8:(ntfy_calls.append((u,t,priority)),(True,200,'ok'))[1]
    n_ok,n_code,_=notify_automation_event(c,c2,'测试规则','scheduler',False,[{'command':'auto_conditioning_start','ok':False,'reason':'timeout'}],{'outside_temp':1.0,'battery_level':50})
    assert n_ok and n_code==200 and len(ntfy_calls)==1 and ntfy_calls[0][2]=='high'
   finally:
    automation_engine.send_ntfy_notification=orig_ntfy_send
 print('PASS: request cap and pause, unit conversion, deduplication, drive and charge boundaries, cached samples and token exclusion. Test data rolled back.')
if __name__=='__main__':run()
