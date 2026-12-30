"""Official China Fleet API collector and password-gated vehicle control worker."""
import os,json,time,math,base64,sys,ssl,hmac,hashlib,socket,threading,urllib.request,urllib.error
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from datetime import datetime,timezone,timedelta
from email.utils import parsedate_to_datetime
from urllib.parse import parse_qs,urlsplit
from cryptography.fernet import Fernet
from psycopg.types.json import Jsonb
from fleet_catalog import ENDPOINTS,CONDITIONAL_ENDPOINTS
from fleet_store import close_offline_drives,connect,archive,heartbeat,ingest_snapshot,transition,now
from drive_naming import auto_name_pending
from geocode import resolve_pending_addresses
from vehicle_control import build_command_request
from automation_engine import ensure_automation_schema, evaluate_rule, notify_automation_event

API='https://fleet-api.prd.cn.vn.cloud.tesla.cn'
AUTH='https://auth.tesla.cn/oauth2/v3/token'
DEFAULT_CLIENT_ID='8c24b8b4-c9c7-4225-a38b-3da0e59cd15c'
TOKEN_PATH=Path('/state/tokens.enc')
CONTROL_PROXY_URL=os.environ.get('CONTROL_PROXY_URL','https://tesla-http-proxy:4443').rstrip('/')
CONTROL_PORT=int(os.environ.get('COLLECTOR_CONTROL_PORT','8082'))
OAUTH_BRIDGE_URL=os.environ.get('OAUTH_BRIDGE_URL','').rstrip('/')
OAUTH_BRIDGE_SECRET=os.environ.get('OAUTH_BRIDGE_SECRET','')
OAUTH_CALLBACK=os.environ.get('OAUTH_CALLBACK','https://yjsws.cn/oauth/callback')
TOKEN_LOCK=threading.Lock()
class BudgetPause(Exception):pass
class AuthorizationPause(Exception):pass

def token_claims(token):
 try:return json.loads(base64.urlsafe_b64decode(token.split('.')[1]+'==='))
 except Exception:return {}
def token_scopes(token):
 claims=token_claims(token)
 scopes=claims.get('scp',claims.get('scope',[]))
 return scopes.split() if isinstance(scopes,str) else list(scopes or [])
def save_tokens(tokens):
 cipher=Fernet(os.environ['TOKEN_KEY'].encode());TOKEN_PATH.parent.mkdir(parents=True,exist_ok=True)
 temp=TOKEN_PATH.with_suffix('.tmp');temp.write_bytes(cipher.encrypt(json.dumps(tokens).encode()));os.chmod(temp,0o600);os.replace(temp,TOKEN_PATH)
def load_tokens():return json.loads(Fernet(os.environ['TOKEN_KEY'].encode()).decrypt(TOKEN_PATH.read_bytes()))
def settings(c):return c.execute('SELECT settings FROM collector_settings WHERE id=1').fetchone()['settings']
def set_pause(c,reason):
 c.execute("UPDATE collector_settings SET settings=settings || %s,updated_at=now() WHERE id=1",(Jsonb({'enabled':False,'mode':reason}),));heartbeat(c,reason)
def clear_auth_pause(c):
 c.execute("UPDATE collector_settings SET settings=(settings - 'backoff_until') || %s,updated_at=now() WHERE id=1 AND settings->>'mode'='authorization_required' AND COALESCE((settings->>'budget_verified')::boolean,false)",(Jsonb({'enabled':True,'mode':'running'}),))
def status(c,car,endpoint,state,code=None,message=None,delay=1800,success=False):
 c.execute('''INSERT INTO endpoint_status(car_id,endpoint,state,last_attempt,last_success,next_attempt,http_status,message,failures)
  VALUES(%s,%s,%s,now(),CASE WHEN %s THEN now() ELSE NULL END,now()+%s*interval '1 second',%s,%s,CASE WHEN %s THEN 0 ELSE 1 END)
  ON CONFLICT(car_id,endpoint) DO UPDATE SET state=excluded.state,last_attempt=excluded.last_attempt,
  last_success=COALESCE(excluded.last_success,endpoint_status.last_success),next_attempt=excluded.next_attempt,http_status=excluded.http_status,message=excluded.message,
  failures=CASE WHEN %s THEN 0 ELSE endpoint_status.failures+1 END''',(car,endpoint,state,success,delay,code,message,success,success))
def reserve(c,endpoint,car,validation=False):
 with c.transaction():
  cfg=c.execute('SELECT settings FROM collector_settings WHERE id=1 FOR UPDATE').fetchone()['settings']
  if not validation and (not cfg.get('enabled') or not cfg.get('budget_verified')):raise BudgetPause(cfg.get('mode','paused_budget'))
  # UTC accounting uses a rolling 24-hour window, avoiding reset-boundary bursts.
  used=c.execute("SELECT count(*) AS n FROM api_usage WHERE category='request' AND requested_at>now()-interval '24 hours'").fetchone()['n']
  if used>=min(int(cfg.get('daily_request_limit',160)),160):raise BudgetPause('daily_limit')
  return c.execute('INSERT INTO api_usage(endpoint,car_id) VALUES(%s,%s) RETURNING id',(endpoint,car)).fetchone()['id']
class Client:
 def __init__(self,c):self.c=c;self.opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
 def tokens(self,refresh=False):
  with TOKEN_LOCK:
   t=load_tokens();claims=token_claims(t['access_token'])
   if refresh or claims.get('exp',0)<time.time()+300:
    import urllib.parse
    cid=os.environ.get('TESLA_CLIENT_ID') or DEFAULT_CLIENT_ID
    req=urllib.request.Request(AUTH,data=urllib.parse.urlencode({'grant_type':'refresh_token','client_id':cid,'client_secret':os.environ['TESLA_CLIENT_SECRET'],'refresh_token':t['refresh_token']}).encode(),headers={'Content-Type':'application/x-www-form-urlencoded'})
    try:
     with self.opener.open(req,timeout=30) as r:new=json.load(r)
    except urllib.error.HTTPError as e:
     if e.code in (400,401,403):set_pause(self.c,'authorization_required');raise AuthorizationPause('Refresh rejected')
     raise
    if not new.get('access_token'):raise AuthorizationPause('Refresh response incomplete')
    new.setdefault('refresh_token',t['refresh_token']);save_tokens(new);t=new
   return t
 def request(self,entry,car=None,validation=False):
  carid=car['id'] if car else 0;name=entry['name'];token=self.tokens();claims=token_claims(token['access_token']);scopes=claims.get('scp',claims.get('scope',[]))
  if isinstance(scopes,str):scopes=scopes.split()
  if entry.get('scope') and entry['scope'] not in scopes:
   status(self.c,carid,name,'missing_scope',message=entry['scope'],delay=86400);return None
  ident=reserve(self.c,name,carid,validation)
  path=entry['path'].format(vin=car['vin'] if car else '')
  data=json.dumps({'vins':[car['vin']]}).encode() if entry.get('method')=='POST' else None
  req=urllib.request.Request(API+path,data=data,headers={'Authorization':'Bearer '+token['access_token'],'Content-Type':'application/json','User-Agent':'TeslaJournal/2.0'})
  started=time.monotonic()
  try:
   try:
    with self.opener.open(req,timeout=35) as r:code=r.status;headers=dict(r.headers);body=r.read()
   except urllib.error.HTTPError as e:code=e.code;headers=dict(e.headers);body=e.read()
   try:payload=json.loads(body)
   except (ValueError,UnicodeDecodeError):payload={'error':'non_json_response','body_length':len(body)}
   safeheaders={k.lower():v for k,v in headers.items() if 'ratelimit' in k.lower() or k.lower() in ('retry-after','date','x-request-id')}
   self.c.execute('UPDATE api_usage SET status=%s WHERE id=%s',(code,ident))
   rid=archive(self.c,carid,name,payload,code,safeheaders)
   delay=entry['interval']
   if code==200:
    status(self.c,carid,name,'ok',code,delay=delay,success=True)
    response=payload.get('response',payload)
    if name in ('vehicle_data','vehicle_data_cached') and isinstance(response,dict):ingest_snapshot(self.c,carid,response,rid,cached=name.endswith('_cached'))
    if name=='vehicle' and isinstance(response,dict) and response.get('state') in ('online','asleep','offline'):transition(self.c,carid,response['state'],now())
    if name=='fleet_telemetry_config' and isinstance(response,dict) and not response.get('key_paired'):status(self.c,carid,name,'key_required',code,delay=delay,success=True)
    return response
   error=str(payload.get('error',''))[:120] if isinstance(payload,dict) else 'request_failed'
   if code==402 or 'billing' in error.lower() or 'payment' in error.lower():set_pause(self.c,'tesla_budget_limit');raise BudgetPause('tesla_budget_limit')
   if code==401:set_pause(self.c,'authorization_required');raise AuthorizationPause('API authorization rejected')
   if code==429:
    delay=max(900,retry_delay(safeheaders));status(self.c,carid,name,'rate_limited',code,'Tesla rate limit',delay=delay)
    # A global backoff prevents parallel endpoints from continuing after a quota response.
    self.c.execute("UPDATE collector_settings SET settings=settings || %s WHERE id=1",(Jsonb({'backoff_until':(now()+timedelta(seconds=delay)).isoformat()}),))
    raise BudgetPause('rate_limited')
   label={403:'forbidden',404:'not_available',408:'vehicle_asleep',412:'not_supported',429:'rate_limited'}.get(code,'api_error')
   status(self.c,carid,name,label,code,error,delay=604800 if code in (403,404,412) else max(delay,900))
   return None
  except (urllib.error.URLError,TimeoutError,OSError):
   self.c.execute('UPDATE api_usage SET status=0 WHERE id=%s',(ident,));status(self.c,carid,name,'network_error',message='Connection failed',delay=900);return None
def retry_delay(headers):
 delays=[]
 for key,value in headers.items():
  if key=='retry-after' or ('ratelimit' in key and key.endswith('reset')):
   try:
    n=float(value);delays.append(n-time.time() if n>1e9 else n)
   except ValueError:
    try:delays.append((parsedate_to_datetime(value)-now()).total_seconds())
    except (ValueError,TypeError):pass
 return max([60,*delays])
def due(c,entry,carid):
 row=c.execute('SELECT next_attempt FROM endpoint_status WHERE car_id=%s AND endpoint=%s',(carid,entry['name'])).fetchone()
 return not row or row['next_attempt'] is None or row['next_attempt']<=now()
def run_automation_rule(c,rule_row,carid,trigger_source='scheduler',respect_cooldown=True,force=False):
 ev=evaluate_rule(c,rule_row,carid,respect_cooldown=respect_cooldown)
 c.execute('UPDATE automation_rules SET last_evaluated_at=now() WHERE id=%s',(rule_row['id'],))
 if not force and not ev['matched']:
  if trigger_source!='scheduler':
   c.execute('INSERT INTO automation_runs(rule_id,car_id,trigger_source,matched,ok,detail,actions) VALUES(%s,%s,%s,%s,%s,%s,%s)',(rule_row['id'],carid,trigger_source,False,False,Jsonb(ev),Jsonb([])))
  return False,{'ok':False,'matched':False,'evaluation':ev,'actions':[]}
 if trigger_source=='scheduler' and not force:
  recent_fail=c.execute("SELECT 1 FROM automation_runs WHERE rule_id=%s AND trigger_source='scheduler' AND matched=true AND ok=false AND created_at>now()-interval '3 minutes' LIMIT 1",(rule_row['id'],)).fetchone()
  if recent_fail:return False,{'ok':False,'matched':True,'backoff':True,'evaluation':ev,'actions':[]}
 rule=rule_row.get('rule_json') or {}
 action_results=[]
 all_ok=True
 if not _vehicle_is_awake(c,carid):
  wcode,wres=execute_control_command(c,carid,'wake_up',{})
  wok=bool(wres.get('ok'))
  action_results.append({'command':'wake_up','ok':wok,'status':wcode,'reason':wres.get('reason','')})
  if not wok:all_ok=False
 if all_ok:
  for act in rule.get('actions',[]):
   acode,ares=execute_control_command(c,carid,act.get('command',''),act.get('params') or {})
   aok=bool(ares.get('ok'))
   if not aok:all_ok=False
   action_results.append({'command':act.get('command',''),'params':act.get('params') or {},'ok':aok,'status':acode,'reason':ares.get('reason') or ares.get('message') or ''})
 c.execute('INSERT INTO automation_runs(rule_id,car_id,trigger_source,matched,ok,detail,actions) VALUES(%s,%s,%s,%s,%s,%s,%s)',(rule_row['id'],carid,trigger_source,bool(ev['matched'] or force),all_ok,Jsonb(ev),Jsonb(action_results)))
 if all_ok or any(a.get('ok') and a.get('command')!='wake_up' for a in action_results):
  c.execute('UPDATE automation_rules SET last_triggered_at=now(), trigger_count=trigger_count+1, updated_at=now() WHERE id=%s',(rule_row['id'],))
 try:
  n_ok,n_code,n_msg=notify_automation_event(c,carid,rule_row.get('name') or rule.get('name') or f"规则 #{rule_row['id']}",trigger_source,all_ok,action_results,ev.get('snapshot') or {})
  if not n_ok and n_msg!='ntfy_disabled':print('Automation ntfy error:',rule_row['id'],n_code,n_msg,flush=True)
 except Exception as ne:
  print('Automation ntfy error:',rule_row['id'],type(ne).__name__,flush=True)
 return all_ok,{'ok':all_ok,'matched':bool(ev['matched'] or force),'evaluation':ev,'actions':action_results}

def evaluate_active_automations(c):
 rules=c.execute("SELECT * FROM automation_rules WHERE status='active' ORDER BY id").fetchall()
 for r in rules:
  try:
   run_automation_rule(c,r,r['car_id'],trigger_source='scheduler',respect_cooldown=True,force=False)
  except Exception as e:
   print('Automation eval error:',r['id'],type(e).__name__,flush=True)

def cycle(c,client):
 close_offline_drives(c,now())
 resolve_pending_addresses(c)
 try:
  auto_name_pending(c)
 except Exception as e:
  print('Drive auto-name error:',type(e).__name__,flush=True)
 evaluate_active_automations(c)
 cfg=settings(c)
 if not cfg.get('enabled') or not cfg.get('budget_verified'):
  heartbeat(c,cfg.get('mode','paused_budget'),{'budget_verified':bool(cfg.get('budget_verified')),'paid_limit_cny':int(cfg.get('paid_limit_cny',0) or 0)});return
 if cfg.get('backoff_until') and datetime.fromisoformat(cfg['backoff_until'])>now():heartbeat(c,'rate_limited');return
 cars=c.execute('SELECT id,vin FROM cars ORDER BY id').fetchall()
 claims=token_claims(client.tokens()['access_token']);heartbeat(c,'running',{'scopes':claims.get('scp',claims.get('scope',[])),'cars':len(cars)})
 for entry in ENDPOINTS:
  targets=cars if entry.get('vehicle',True) else [None]
  for car in targets:
   carid=car['id'] if car else 0
   if not due(c,entry,carid):continue
   if entry.get('live'):
    row=c.execute("SELECT value FROM field_values WHERE car_id=%s AND endpoint='vehicle' AND path='state' AND received_at>now()-interval '35 minutes'",(carid,)).fetchone()
    if not row or row['value']!='online':
     status(c,carid,entry['name'],'sleep_preserved',message='Vehicle is not confirmed online; no wake requested',delay=1800);continue
   client.request(entry,car);time.sleep(1)
 for e in CONDITIONAL_ENDPOINTS:
  if due(c,{'name':e['name']},0):status(c,0,e['name'],'conditional',message=e['reason'],delay=86400)
def ensure_control_schema(c):
 c.execute('''CREATE TABLE IF NOT EXISTS control_logs(
  id BIGSERIAL PRIMARY KEY,car_id BIGINT NOT NULL DEFAULT 1,command TEXT NOT NULL,
  params JSONB NOT NULL DEFAULT '{}',status INTEGER NOT NULL DEFAULT 0,
  ok BOOLEAN NOT NULL DEFAULT false,reason TEXT,response JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
 );
 CREATE INDEX IF NOT EXISTS control_logs_car_time ON control_logs(car_id,created_at DESC,id DESC);
 CREATE TABLE IF NOT EXISTS control_faces(
  id BIGSERIAL PRIMARY KEY,label TEXT NOT NULL DEFAULT '车主本人',
  descriptors JSONB NOT NULL,sample_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),last_used_at TIMESTAMPTZ
 );
 CREATE TABLE IF NOT EXISTS nav_favorites(
  id BIGSERIAL PRIMARY KEY,car_id BIGINT NOT NULL DEFAULT 1,
  name TEXT NOT NULL,address TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,longitude DOUBLE PRECISION,
  source TEXT NOT NULL DEFAULT 'manual',is_favorite BOOLEAN NOT NULL DEFAULT true,
  use_count INTEGER NOT NULL DEFAULT 0,last_sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
 );
 CREATE INDEX IF NOT EXISTS nav_favorites_car_idx ON nav_favorites(car_id,is_favorite DESC,use_count DESC,id DESC);
 DO $grant$
 BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='journal_reader') THEN
   GRANT SELECT ON control_logs,control_faces,nav_favorites TO journal_reader;
  END IF;
 END;
 $grant$;''')

FACE_MATCH_THRESHOLD=0.50

def _norm_descriptor(vec):
 if not isinstance(vec,list) or len(vec)!=128:raise ValueError('无效的人脸特征向量')
 vals=[float(x) for x in vec]
 if not all(math.isfinite(x) for x in vals):raise ValueError('人脸特征数据无效')
 norm=math.sqrt(sum(x*x for x in vals))
 if norm<0.2 or norm>5.0:raise ValueError('人脸特征质量不足，请重新采集')
 return [round(x/norm,6) for x in vals]

def face_status(c):
 rows=c.execute('SELECT id,label,sample_count,created_at,last_used_at FROM control_faces ORDER BY id').fetchall()
 return {
  'enrolled_count':len(rows),
  'profiles':[{
   'id':r['id'],'label':r['label'],'sample_count':r['sample_count'],
   'created_at':r['created_at'].isoformat(),
   'last_used_at':r['last_used_at'].isoformat() if r['last_used_at'] else None,
  } for r in rows]
 }

def face_enroll(c,label,descriptors):
 if not isinstance(descriptors,list) or not (1<=len(descriptors)<=6):
  return 400,{'ok':False,'error':'invalid_samples','message':'请采集 1 到 6 组有效人脸样本'}
 try:
  clean_vecs=[_norm_descriptor(v) for v in descriptors]
 except (TypeError,ValueError) as e:
  return 400,{'ok':False,'error':'invalid_descriptor','message':str(e)}
 clean_label=(str(label or '车主本人').strip()[:32]) or '车主本人'
 row=c.execute('INSERT INTO control_faces(label,descriptors,sample_count) VALUES(%s,%s,%s) RETURNING id,label,sample_count,created_at',(clean_label,Jsonb(clean_vecs),len(clean_vecs))).fetchone()
 st=face_status(c)
 return 200,{'ok':True,'profile':{'id':row['id'],'label':row['label'],'sample_count':row['sample_count'],'created_at':row['created_at'].isoformat()},**st}

def face_delete(c,face_id):
 row=c.execute('DELETE FROM control_faces WHERE id=%s RETURNING id',(int(face_id),)).fetchone()
 if not row:return 404,{'ok':False,'error':'face_not_found','message':'未找到该人脸档案'}
 return 200,{'ok':True,**face_status(c)}

def nav_list(c,carid):
 ensure_control_schema(c)
 favs=c.execute('SELECT id,car_id,name,address,latitude AS lat,longitude AS lon,source,is_favorite,use_count,last_sent_at,created_at,updated_at FROM nav_favorites WHERE car_id=%s ORDER BY is_favorite DESC,use_count DESC,updated_at DESC,id DESC',(carid,)).fetchall()
 hist=c.execute("SELECT id,command,params,status,ok,reason,created_at FROM control_logs WHERE car_id=%s AND command IN ('navigation_gps_request','share') ORDER BY id DESC LIMIT 12",(carid,)).fetchall()
 lat,lon=latest_coords(c,carid)
 st=c.execute('SELECT state FROM states WHERE car_id=%s ORDER BY start_date DESC LIMIT 1',(carid,)).fetchone()
 return {
  'favorites':[{**r,'last_sent_at':r['last_sent_at'].isoformat() if r['last_sent_at'] else None,'created_at':r['created_at'].isoformat(),'updated_at':r['updated_at'].isoformat()} for r in favs],
  'history':[{**r,'created_at':r['created_at'].isoformat()} for r in hist],
  'car_coords':{'lat':lat,'lon':lon},
  'online_state':(st or {}).get('state','unknown'),
 }

def nav_save(c,carid,data):
 ensure_control_schema(c)
 item_id=int(data.get('id') or 0)
 if item_id>0:
  cur=c.execute('SELECT * FROM nav_favorites WHERE id=%s AND car_id=%s',(item_id,carid)).fetchone()
  if not cur:return 404,{'ok':False,'error':'not_found','message':'未找到该目的地'}
  name=(str(data['name']).strip()[:80] if 'name' in data else cur['name'])
  if not name:return 400,{'ok':False,'error':'invalid_name','message':'目的地名称不能为空'}
  address=(str(data['address']).strip()[:200] if 'address' in data else cur['address'])
  lat=float(data['lat']) if data.get('lat') is not None else cur['latitude']
  lon=float(data['lon']) if data.get('lon') is not None else cur['longitude']
  is_fav=bool(data['is_favorite']) if 'is_favorite' in data else cur['is_favorite']
  row=c.execute('UPDATE nav_favorites SET name=%s,address=%s,latitude=%s,longitude=%s,is_favorite=%s,updated_at=now() WHERE id=%s AND car_id=%s RETURNING id,car_id,name,address,latitude AS lat,longitude AS lon,source,is_favorite,use_count,last_sent_at,created_at,updated_at',(name,address,lat,lon,is_fav,item_id,carid)).fetchone()
 else:
  name=str(data.get('name') or '').strip()[:80]
  if not name:return 400,{'ok':False,'error':'invalid_name','message':'请填写目的地名称'}
  address=str(data.get('address') or name).strip()[:200]
  lat=float(data['lat']) if data.get('lat') not in (None,'') else None
  lon=float(data['lon']) if data.get('lon') not in (None,'') else None
  source=str(data.get('source') or 'manual')[:32]
  is_fav=bool(data.get('is_favorite',True))
  row=c.execute('INSERT INTO nav_favorites(car_id,name,address,latitude,longitude,source,is_favorite) VALUES(%s,%s,%s,%s,%s,%s,%s) RETURNING id,car_id,name,address,latitude AS lat,longitude AS lon,source,is_favorite,use_count,last_sent_at,created_at,updated_at',(carid,name,address,lat,lon,source,is_fav)).fetchone()
 item={**row,'last_sent_at':row['last_sent_at'].isoformat() if row['last_sent_at'] else None,'created_at':row['created_at'].isoformat(),'updated_at':row['updated_at'].isoformat()}
 return 200,{'ok':True,'item':item,**nav_list(c,carid)}

def nav_delete(c,carid,item_id):
 ensure_control_schema(c)
 row=c.execute('DELETE FROM nav_favorites WHERE id=%s AND car_id=%s RETURNING id',(int(item_id),carid)).fetchone()
 if not row:return 404,{'ok':False,'error':'not_found','message':'未找到该目的地'}
 return 200,{'ok':True,**nav_list(c,carid)}

def nav_send(c,carid,data):
 ensure_control_schema(c)
 lat=data.get('lat');lon=data.get('lon')
 address=str(data.get('address') or '').strip()[:200]
 name=str(data.get('name') or '').strip()[:80]
 fav_id=int(data.get('fav_id') or 0)
 prefer_addr=bool(data.get('prefer_address'))
 if not prefer_addr and lat not in (None,'') and lon not in (None,''):
  cmd='navigation_gps_request'
  params={'lat':float(lat),'lon':float(lon),'order':1}
 elif address or name:
  cmd='share'
  params={'address':address or name}
 else:
  return 400,{'ok':False,'error':'missing_destination','message':'请提供具体地点或坐标'}
 code,res=execute_control_command(c,carid,cmd,params,auto_wake=True)
 if not res.get('ok') and cmd=='navigation_gps_request' and (address or name):
  code,res=execute_control_command(c,carid,'share',{'address':address or name},auto_wake=True)
 if res.get('ok') and fav_id>0:
  c.execute('UPDATE nav_favorites SET use_count=use_count+1,last_sent_at=now(),updated_at=now() WHERE id=%s AND car_id=%s',(fav_id,carid))
 return code,{**res,'destination_name':name or address,'destination_address':address}

def face_verify(c,descriptor):
 try:
  probe=_norm_descriptor(descriptor)
 except (TypeError,ValueError) as e:
  return 400,{'ok':False,'error':'invalid_descriptor','message':str(e)}
 rows=c.execute('SELECT id,label,descriptors FROM control_faces ORDER BY id').fetchall()
 if not rows:
  return 403,{'ok':False,'enrolled_count':0,'error':'尚未录入授权人脸，请先通过控制密码录入人脸'}
 best_dist=99.0;best_row=None;best_cos=-1.0
 for r in rows:
  for sample in (r['descriptors'] or []):
   if not isinstance(sample,list) or len(sample)!=128:continue
   cos=sum(a*float(b) for a,b in zip(probe,sample))
   dist=math.sqrt(max(0.0,2.0-2.0*cos))
   if dist<best_dist:best_dist=dist;best_row=r;best_cos=cos
 sim=max(0,min(99,round(max(0.0,best_cos)*100)))
 if best_row and best_dist<=FACE_MATCH_THRESHOLD:
  c.execute('UPDATE control_faces SET last_used_at=now() WHERE id=%s',(best_row['id'],))
  return 200,{'ok':True,'matched':True,'profile_id':best_row['id'],'label':best_row['label'],'distance':round(best_dist,4),'similarity':sim,'enrolled_count':len(rows)}
 time.sleep(.3)
 return 403,{'ok':False,'matched':False,'distance':round(best_dist,4),'similarity':sim,'enrolled_count':len(rows),'error':f'人脸未匹配（相似度 {sim}%），请正对镜头并保持光线充足重试'}

def proxy_reachable():
 try:
  u=urlsplit(CONTROL_PROXY_URL)
  host=u.hostname or 'tesla-http-proxy';port=u.port or 4443
  with socket.create_connection((host,port),timeout=1.5):return True
 except OSError:return False

def oauth_bridge_call(action,payload=None):
 if not OAUTH_BRIDGE_URL or not OAUTH_BRIDGE_SECRET:
  raise RuntimeError('oauth_bridge_unconfigured')
 body=json.dumps({'action':action,**(payload or {})}).encode()
 ts=str(int(time.time()))
 sig=hmac.new(OAUTH_BRIDGE_SECRET.encode(),f'{ts}.'.encode()+body,hashlib.sha256).hexdigest()
 req=urllib.request.Request(OAUTH_BRIDGE_URL,data=body,headers={'Content-Type':'application/json','X-Bridge-Ts':ts,'X-Bridge-Sig':sig})
 opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
 with opener.open(req,timeout=15) as r:return json.loads(r.read())

def latest_coords(c,carid):
 row=c.execute('SELECT latitude,longitude FROM positions WHERE car_id=%s AND latitude IS NOT NULL AND longitude IS NOT NULL ORDER BY date DESC,id DESC LIMIT 1',(carid,)).fetchone()
 return (float(row['latitude']),float(row['longitude'])) if row else (0.0,0.0)

def record_control_log(c,carid,command,params,status_code,ok,reason,resp_payload):
 c.execute('INSERT INTO control_logs(car_id,command,params,status,ok,reason,response) VALUES(%s,%s,%s,%s,%s,%s,%s)',(carid,command,Jsonb(params or {}),status_code,bool(ok),reason,Jsonb(resp_payload if isinstance(resp_payload,dict) else {'raw':str(resp_payload)})))

def control_status(c,carid):
 scopes=[];token_ok=False
 try:
  with TOKEN_LOCK:tok=load_tokens()
  scopes=token_scopes(tok.get('access_token',''));token_ok=bool(tok.get('access_token'))
 except Exception:pass
 fs=c.execute("SELECT payload FROM raw_responses WHERE endpoint='fleet_status' ORDER BY id DESC LIMIT 1").fetchone()
 key_paired=False
 if fs and isinstance(fs['payload'],dict):
  resp=fs['payload'].get('response',fs['payload'])
  key_paired=bool(resp.get('key_paired_vins'))
 logs=c.execute('SELECT id,command,params,status,ok,reason,created_at FROM control_logs WHERE car_id=%s ORDER BY id DESC LIMIT 20',(carid,)).fetchall()
 fs_info=face_status(c)
 return {
  'token_ok':token_ok,'scopes':scopes,
  'has_vehicle_cmds':'vehicle_cmds' in scopes,
  'has_charging_cmds':'vehicle_charging_cmds' in scopes,
  'key_paired':key_paired,'proxy_ok':proxy_reachable(),
  'oauth_bridge_ready':bool(OAUTH_BRIDGE_URL and OAUTH_BRIDGE_SECRET),
  'server_time':now().isoformat(),
  'face_enrolled_count':fs_info['enrolled_count'],
  'face_profiles':fs_info['profiles'],
  'history':[{**r,'created_at':r['created_at'].isoformat()} for r in logs],
 }

def sync_vehicle_data(c,carid):
 car=c.execute('SELECT id,vin FROM cars WHERE id=%s',(carid,)).fetchone()
 if not car:return 404,{'ok':False,'error':'vehicle_not_found','message':'未找到车辆'}
 entry=next(e for e in ENDPOINTS if e['name']=='vehicle_data')
 client=Client(c)
 try:
  res=client.request(entry,car)
 except BudgetPause as e:
  return 429,{'ok':False,'error':'budget_paused','message':f'当前采集配额限制：{e}'}
 except AuthorizationPause as e:
  return 401,{'ok':False,'error':'authorization_required','message':str(e)}
 except FileNotFoundError:
  return 401,{'ok':False,'error':'authorization_required','message':'缺少有效授权令牌'}
 if res is None:
  row=c.execute("SELECT state,http_status,message FROM endpoint_status WHERE car_id=%s AND endpoint='vehicle_data'",(carid,)).fetchone()
  code=(row or {}).get('http_status') or 502
  msg=(row or {}).get('message') or (row or {}).get('state') or '同步车端状态失败'
  return (408 if code==408 else 502),{'ok':False,'status':code,'reason':msg,'message':msg}
 return 200,{'ok':True,'status':200,'synced_at':now().isoformat(),'blocks':sorted(res.keys()) if isinstance(res,dict) else []}

def _vehicle_is_awake(c,carid):
 row=c.execute('SELECT state FROM states WHERE car_id=%s ORDER BY start_date DESC LIMIT 1',(carid,)).fetchone()
 return bool(row and row['state'] in ('online','driving','charging'))

def _is_sleep_error(code,reason='',body=None):
 text=f"{reason or ''} {json.dumps(body,ensure_ascii=False) if isinstance(body,dict) else (body or '')}".lower()
 return code==408 or any(k in text for k in ('offline','asleep','vehicle_asleep','vehicle unavailable'))

def _send_control_request(c,carid,car,tok,command,payload,spec,path,log=True):
 ident=c.execute("INSERT INTO api_usage(endpoint,car_id,category) VALUES(%s,%s,'control') RETURNING id",('control:'+command,carid)).fetchone()['id']
 if spec['signed']:
  target=CONTROL_PROXY_URL+path
  ctx=ssl.create_default_context();ctx.check_hostname=False;ctx.verify_mode=ssl.CERT_NONE
  opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),urllib.request.HTTPSHandler(context=ctx))
 else:
  target=API+path
  opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
 req=urllib.request.Request(target,data=json.dumps(payload).encode(),headers={'Authorization':'Bearer '+tok['access_token'],'Content-Type':'application/json','User-Agent':'TeslaJournal/2.0'},method='POST')
 try:
  try:
   with opener.open(req,timeout=20) as r:code=r.status;raw_body=r.read()
  except urllib.error.HTTPError as e:code=e.code;raw_body=e.read()
  try:body=json.loads(raw_body)
  except (ValueError,UnicodeDecodeError):body={'error':raw_body.decode('utf-8','replace')[:240]}
  c.execute('UPDATE api_usage SET status=%s WHERE id=%s',(code,ident))
  resp=body.get('response',body) if isinstance(body,dict) else {}
  if command=='wake_up' and code==200:
   ok=True;reason=resp.get('state','') if isinstance(resp,dict) else ''
   if reason in ('online','asleep','offline'):transition(c,carid,reason,now())
  else:
   ok=code==200 and (bool(resp.get('result',True)) if isinstance(resp,dict) else True)
   reason=(resp.get('reason') if isinstance(resp,dict) else None) or (body.get('error') if isinstance(body,dict) else None) or ''
  if log:record_control_log(c,carid,command,payload,code,ok,str(reason)[:240],body)
  return (200 if ok else (code if code>=400 else 502)),{'ok':ok,'status':code,'command':command,'reason':str(reason),'response':body}
 except (urllib.error.URLError,TimeoutError,OSError) as e:
  c.execute('UPDATE api_usage SET status=0 WHERE id=%s',(ident,))
  msg=str(getattr(e,'reason',e))[:200]
  if log:record_control_log(c,carid,command,payload,0,False,msg,{})
  return 503,{'ok':False,'error':'control_proxy_unavailable','message':msg}

def ensure_vehicle_awake(c,carid,car,tok,timeout_sec=32):
 wake_spec,wake_path,wake_payload=build_command_request('wake_up',{},car['vin'])
 code,res=_send_control_request(c,carid,car,tok,'wake_up',wake_payload,wake_spec,wake_path,log=True)
 if not res.get('ok'):return False,res
 if res.get('reason')=='online':return True,res
 deadline=time.monotonic()+timeout_sec
 last_res=res
 while time.monotonic()<deadline:
  for _ in range(4):
   if time.monotonic()>=deadline:break
   time.sleep(1)
   if _vehicle_is_awake(c,carid):
    return True,{'ok':True,'status':200,'command':'wake_up','reason':'online','response':{'response':{'state':'online'}}}
  if time.monotonic()>=deadline:break
  code,last_res=_send_control_request(c,carid,car,tok,'wake_up',wake_payload,wake_spec,wake_path,log=False)
  if not last_res.get('ok'):return False,last_res
  if last_res.get('reason')=='online':return True,last_res
 timeout_msg='自动唤醒超时，车辆仍处于休眠或离线状态'
 record_control_log(c,carid,'wake_up',{},408,False,timeout_msg,last_res.get('response') or {})
 return False,{'ok':False,'status':408,'command':'wake_up','reason':timeout_msg,'response':last_res.get('response') or {}}

def execute_control_command(c,carid,command,raw_params,auto_wake=True):
 car=c.execute('SELECT id,vin,name FROM cars WHERE id=%s',(carid,)).fetchone()
 if not car:return 404,{'ok':False,'error':'vehicle_not_found','message':'未找到车辆'}
 params=dict(raw_params) if isinstance(raw_params,dict) else {}
 if command=='window_control' and (params.get('lat') in (None,0,'') or params.get('lon') in (None,0,'')):
  lat,lon=latest_coords(c,carid);params['lat']=lat;params['lon']=lon
 try:
  spec,path,payload=build_command_request(command,params,car['vin'])
 except ValueError as e:
  return 400,{'ok':False,'error':'invalid_params','message':str(e)}
 client=Client(c)
 try:
  tok=client.tokens()
 except Exception as e:
  return 401,{'ok':False,'error':'authorization_required','message':str(e)}
 scopes=token_scopes(tok['access_token'])
 req_scope=spec.get('scope')
 if req_scope and req_scope not in scopes:
  record_control_log(c,carid,command,payload,403,False,'missing_scope:'+req_scope,{})
  return 403,{'ok':False,'error':'missing_scope','scope':req_scope,'message':f'当前授权缺少 {req_scope} 权限，请先在控制页完成授权升级。'}
 if command=='wake_up':
  sent_at=now().isoformat()
  if not auto_wake:
   code,wres=_send_control_request(c,carid,car,tok,command,payload,spec,path,log=True)
   wres['sent_at']=sent_at
   return code,wres
  awake,wres=ensure_vehicle_awake(c,carid,car,tok)
  wres['sent_at']=sent_at
  return (200 if awake else (wres.get('status') or 408)),wres
 woke=False
 if auto_wake and not _vehicle_is_awake(c,carid):
  awake,wres=ensure_vehicle_awake(c,carid,car,tok)
  if not awake:
   record_control_log(c,carid,command,payload,408,False,'自动唤醒超时，未下发指令',wres.get('response') or {})
   return 408,{'ok':False,'status':408,'command':command,'reason':'自动唤醒超时，车辆仍处于休眠或离线状态','wake':wres}
  woke=True
  time.sleep(1.5)
 sent_at=now().isoformat()
 out_code,res=_send_control_request(c,carid,car,tok,command,payload,spec,path,log=True)
 if auto_wake and not res.get('ok') and _is_sleep_error(res.get('status',0),res.get('reason',''),res.get('response')):
  awake,wres=ensure_vehicle_awake(c,carid,car,tok)
  if awake:
   woke=True
   time.sleep(1.5)
   sent_at=now().isoformat()
   out_code,res=_send_control_request(c,carid,car,tok,command,payload,spec,path,log=True)
 res['sent_at']=sent_at
 if woke:res['auto_woke']=True
 return out_code,res
class ControlHandler(BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def _send(self,code,obj):
  b=json.dumps(obj,ensure_ascii=False).encode()
  self.send_response(code);self.send_header('Content-Type','application/json; charset=utf-8');self.send_header('Content-Length',str(len(b)));self.end_headers();self.wfile.write(b)
 def do_GET(self):
  u=urlsplit(self.path);q=parse_qs(u.query);carid=int(q.get('car',['1'])[0] or 1)
  if u.path=='/status':
   with connect() as c:return self._send(200,control_status(c,carid))
  if u.path=='/face/status':
   with connect() as c:return self._send(200,face_status(c))
  if u.path=='/nav/list':
   with connect() as c:return self._send(200,nav_list(c,carid))
  return self._send(404,{'error':'not_found'})
 def do_POST(self):
  u=urlsplit(self.path);n=int(self.headers.get('Content-Length','0') or 0)
  try:data=json.loads(self.rfile.read(min(n,65536)) or b'{}')
  except (ValueError,UnicodeDecodeError):return self._send(400,{'error':'invalid_json'})
  if u.path=='/nav/save':
   carid=int(data.get('car') or 1)
   with connect() as c:code,res=nav_save(c,carid,data)
   return self._send(code,res)
  if u.path=='/nav/delete':
   carid=int(data.get('car') or 1)
   with connect() as c:code,res=nav_delete(c,carid,data.get('id') or 0)
   return self._send(code,res)
  if u.path=='/nav/send':
   carid=int(data.get('car') or 1)
   with connect() as c:code,res=nav_send(c,carid,data)
   return self._send(code,res)
  if u.path=='/face/enroll':
   with connect() as c:code,res=face_enroll(c,data.get('label'),data.get('descriptors'))
   return self._send(code,res)
  if u.path=='/face/delete':
   with connect() as c:code,res=face_delete(c,data.get('id') or 0)
   return self._send(code,res)
  if u.path=='/face/verify':
   with connect() as c:code,res=face_verify(c,data.get('descriptor'))
   return self._send(code,res)
  if u.path=='/command':
   carid=int(data.get('car') or 1)
   with connect() as c:code,res=execute_control_command(c,carid,data.get('command',''),data.get('params'))
   return self._send(code,res)
  if u.path=='/sync':
   carid=int(data.get('car') or 1)
   with connect() as c:code,res=sync_vehicle_data(c,carid)
   return self._send(code,res)
  if u.path=='/automation/run':
   carid=int(data.get('car') or 1);rid=int(data.get('id') or 0);force=bool(data.get('force',True))
   with connect() as c:
    row=c.execute('SELECT * FROM automation_rules WHERE id=%s AND car_id=%s',(rid,carid)).fetchone()
    if not row:return self._send(404,{'ok':False,'error':'rule_not_found','message':'未找到该自动化规则'})
    all_ok,res=run_automation_rule(c,row,carid,trigger_source='manual',respect_cooldown=False,force=force)
   return self._send(200 if all_ok else 502,res)
  if u.path=='/oauth/start':
   try:res=oauth_bridge_call('issue',{'scope':'openid offline_access vehicle_device_data vehicle_location vehicle_cmds vehicle_charging_cmds'})
   except Exception as e:return self._send(503,{'ok':False,'error':'oauth_bridge_failed','message':str(e)})
   return self._send(200,{'ok':True,**res})
  if u.path=='/oauth/exchange':
   state_id=str(data.get('state','') or '').strip()
   if not state_id:return self._send(400,{'ok':False,'error':'missing_state'})
   try:
    claimed=oauth_bridge_call('claim',{'state':state_id})
    code_val=claimed.get('code')
    if not code_val:return self._send(409,{'ok':False,'error':claimed.get('error') or 'not_authorized_yet','message':'尚未在 Tesla 官网完成授权，请先点击链接并确认授权。'})
    import urllib.parse
    cid=os.environ.get('TESLA_CLIENT_ID') or DEFAULT_CLIENT_ID
    req=urllib.request.Request(AUTH,data=urllib.parse.urlencode({'grant_type':'authorization_code','client_id':cid,'client_secret':os.environ['TESLA_CLIENT_SECRET'],'code':code_val,'audience':API,'redirect_uri':OAUTH_CALLBACK}).encode(),headers={'Content-Type':'application/x-www-form-urlencoded'})
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req,timeout=30) as r:tok=json.load(r)
    if not tok.get('access_token'):return self._send(502,{'ok':False,'error':'token_exchange_incomplete'})
    with TOKEN_LOCK:save_tokens(tok)
    scopes=token_scopes(tok['access_token'])
    with connect() as c:
     c.execute("DELETE FROM endpoint_status WHERE state='missing_scope'")
     clear_auth_pause(c)
     heartbeat(c,'running',{'scopes':scopes})
    return self._send(200,{'ok':True,'scopes':scopes,'has_vehicle_cmds':'vehicle_cmds' in scopes,'has_charging_cmds':'vehicle_charging_cmds' in scopes})
   except urllib.error.HTTPError as e:
    err_body=e.read().decode('utf-8','replace')[:240]
    print('OAuth exchange HTTP error:',e.code,err_body,flush=True)
    return self._send(e.code,{'ok':False,'error':'oauth_exchange_http_error','message':f'Tesla OAuth HTTP {e.code}: {err_body}'})
   except Exception as e:
    return self._send(503,{'ok':False,'error':'oauth_exchange_failed','message':str(e)})
  return self._send(404,{'error':'not_found'})

def main():
 threading.Thread(target=lambda:ThreadingHTTPServer(('0.0.0.0',CONTROL_PORT),ControlHandler).serve_forever(),daemon=True).start()
 while True:
  try:
   with connect() as c:
    if not c.execute('SELECT pg_try_advisory_lock(7823434) AS locked').fetchone()['locked']:raise RuntimeError('Collector already running')
    ensure_control_schema(c)
    ensure_automation_schema(c)
    client=Client(c)
    while True:
     try:cycle(c,client)
     except BudgetPause as e:heartbeat(c,str(e))
     except AuthorizationPause:heartbeat(c,'authorization_required')
     except FileNotFoundError:heartbeat(c,'authorization_required')
     except Exception as e:heartbeat(c,'error',{'type':type(e).__name__});print('Collector cycle error:',type(e).__name__,flush=True)
     time.sleep(30)
  except Exception as e:print('Collector reconnect:',type(e).__name__,flush=True);time.sleep(15)
if __name__=='__main__':
 if '--seed' in sys.argv:
  t=json.load(sys.stdin);save_tokens(t);print('Encrypted token state installed')
 elif '--validate-cached' in sys.argv:
  with connect() as c:
   client=Client(c);car=c.execute('SELECT id,vin FROM cars ORDER BY id LIMIT 1').fetchone()
   result=client.request(next(e for e in ENDPOINTS if e['name']=='vehicle_data_cached'),car,validation=True)
   if result is None:raise SystemExit('Cached validation failed')
   print('Direct official API response archived; blocks:',','.join(result))
 else:main()
