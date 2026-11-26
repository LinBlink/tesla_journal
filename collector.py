"""Official China Fleet API collector. No wake or vehicle control requests."""
import os,json,time,base64,sys,urllib.request,urllib.error
from pathlib import Path
from datetime import datetime,timezone,timedelta
from email.utils import parsedate_to_datetime
from cryptography.fernet import Fernet
from psycopg.types.json import Jsonb
from fleet_catalog import ENDPOINTS,CONDITIONAL_ENDPOINTS
from fleet_store import connect,archive,heartbeat,ingest_snapshot,transition,now
from geocode import resolve_pending_addresses

API='https://fleet-api.prd.cn.vn.cloud.tesla.cn'
AUTH='https://auth.tesla.cn/oauth2/v3/token'
TOKEN_PATH=Path('/state/tokens.enc')
class BudgetPause(Exception):pass
class AuthorizationPause(Exception):pass

def token_claims(token):
 try:return json.loads(base64.urlsafe_b64decode(token.split('.')[1]+'==='))
 except Exception:return {}
def save_tokens(tokens):
 cipher=Fernet(os.environ['TOKEN_KEY'].encode());TOKEN_PATH.parent.mkdir(parents=True,exist_ok=True)
 temp=TOKEN_PATH.with_suffix('.tmp');temp.write_bytes(cipher.encrypt(json.dumps(tokens).encode()));os.chmod(temp,0o600);os.replace(temp,TOKEN_PATH)
def load_tokens():return json.loads(Fernet(os.environ['TOKEN_KEY'].encode()).decrypt(TOKEN_PATH.read_bytes()))
def settings(c):return c.execute('SELECT settings FROM collector_settings WHERE id=1').fetchone()['settings']
def set_pause(c,reason):
 c.execute("UPDATE collector_settings SET settings=settings || %s,updated_at=now() WHERE id=1",(Jsonb({'enabled':False,'mode':reason}),));heartbeat(c,reason)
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
  t=load_tokens();claims=token_claims(t['access_token'])
  if refresh or claims.get('exp',0)<time.time()+300:
   import urllib.parse
   req=urllib.request.Request(AUTH,data=urllib.parse.urlencode({'grant_type':'refresh_token','client_id':os.environ['TESLA_CLIENT_ID'],'client_secret':os.environ['TESLA_CLIENT_SECRET'],'refresh_token':t['refresh_token']}).encode(),headers={'Content-Type':'application/x-www-form-urlencoded'})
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
def cycle(c,client):
 cfg=settings(c)
 if not cfg.get('enabled') or not cfg.get('budget_verified'):
  heartbeat(c,cfg.get('mode','paused_budget'),{'budget_verified':False,'paid_limit_cny':0});return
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
 resolve_pending_addresses(c)
def main():
 while True:
  try:
   with connect() as c:
    if not c.execute('SELECT pg_try_advisory_lock(7823434) AS locked').fetchone()['locked']:raise RuntimeError('Collector already running')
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
