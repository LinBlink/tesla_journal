"""Read-only TeslaMate journal, served alongside the original stack."""
import base64
import csv
import hashlib
import hmac
import io
import json
import mimetypes
import os
import secrets
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from email.utils import parsedate_to_datetime
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row
from fleet_catalog import ENDPOINTS,CONDITIONAL_ENDPOINTS

ROOT = Path(__file__).parent
LABELS = json.loads((ROOT / 'labels.json').read_text(encoding='utf-8'))
EN_LABELS = json.loads((ROOT / 'labels.en.json').read_text(encoding='utf-8'))
EN_ERRORS = {
    '未找到接口':'Endpoint not found', '请求来源不匹配':'Request origin does not match',
    '无效请求':'Invalid request', '用户名或密码不正确':'Incorrect username or password',
    '参数格式不正确':'Invalid parameter format', '数据读取暂时不可用，请稍后刷新':'Data is temporarily unavailable. Please refresh later.',
    '服务暂时不可用':'Service temporarily unavailable', '页面不存在':'Page not found',
    '请先登录':'Please sign in', '接口不存在':'Endpoint not found',
    '参数超出范围':'Parameter out of range', '开始日期需早于结束日期':'Start date must not be later than end date',
    '未知记录类型':'Unknown record type',
}
ZONE = ZoneInfo('Asia/Shanghai')
PASSWORD = os.environ['DASHBOARD_PASSWORD']
SESSION_SECRET = os.environ['SESSION_SECRET'].encode()
DATASETS = {
    'positions': ('positions p', 'p.*', 'p.date', 'p.car_id', 'p.date DESC,p.id DESC'),
    'drives': ('drives d LEFT JOIN addresses a ON a.id=d.start_address_id LEFT JOIN addresses b ON b.id=d.end_address_id LEFT JOIN geofences ga ON ga.id=d.start_geofence_id LEFT JOIN geofences gb ON gb.id=d.end_geofence_id', 'd.*,COALESCE(ga.name,a.display_name) AS start_location,COALESCE(gb.name,b.display_name) AS end_location', 'd.start_date', 'd.car_id', 'd.start_date DESC,d.id DESC'),
    'charging': ('charging_processes c LEFT JOIN addresses a ON a.id=c.address_id LEFT JOIN geofences g ON g.id=c.geofence_id', 'c.*,COALESCE(g.name,a.display_name) AS location', 'c.start_date', 'c.car_id', 'c.start_date DESC,c.id DESC'),
    'charges': ('charges q JOIN charging_processes c ON c.id=q.charging_process_id', 'q.*', 'q.date', 'c.car_id', 'q.date DESC,q.id DESC'),
    'states': ('states s', 's.*', 's.start_date', 's.car_id', 's.start_date DESC,s.id DESC'),
    'updates': ('updates u', 'u.*', 'u.start_date', 'u.car_id', 'u.start_date DESC,u.id DESC'),
    'geofences': ('geofences g', 'g.*', 'g.inserted_at', None, 'g.name,g.id'),
}

def encode(value):
    if isinstance(value, Decimal): return float(value)
    if isinstance(value, datetime): return value.replace(tzinfo=timezone.utc).isoformat() if value.tzinfo is None else value.isoformat()
    if isinstance(value, date): return value.isoformat()
    raise TypeError(type(value).__name__)

def db():
    c = psycopg.connect(host=os.environ.get('DATABASE_HOST','database'), dbname=os.environ.get('DATABASE_NAME','teslamate'), user=os.environ['DATABASE_USER'], password=os.environ['DATABASE_PASS'], connect_timeout=5, autocommit=True, row_factory=dict_row)
    c.execute("SET default_transaction_read_only=on")
    c.execute("SET statement_timeout='15s'")
    c.execute("SET TIME ZONE 'UTC'")
    return c

def number(query, key, default, minimum=1, maximum=2147483647):
    v = int(query.get(key,[str(default)])[0])
    if not minimum <= v <= maximum: raise ValueError('参数超出范围')
    return v

def bounds(q):
    result = []
    for field in ('from','to'):
        text=q.get(field,[''])[0]
        d = datetime.combine(date.fromisoformat(text), datetime.min.time(), ZONE) if text else None
        if d and field=='to': d += timedelta(days=1)
        result.append(d.astimezone(timezone.utc).replace(tzinfo=None) if d else None)
    if result[0] and result[1] and result[0]>=result[1]: raise ValueError('开始日期需早于结束日期')
    return result

def where(q, column, car_column):
    clauses=[];values=[]
    if car_column:
        clauses.append(car_column+'=%s');values.append(number(q,'car',1))
    if car_column is not None:
        start,end=bounds(q)
        if start: clauses.append(column+'>=%s');values.append(start)
        if end: clauses.append(column+'<%s');values.append(end)
    return ' AND '.join(clauses) or 'TRUE',values

def record_query(kind,q):
    if kind not in DATASETS: raise ValueError('未知记录类型')
    source,fields,column,car_column,order=DATASETS[kind]
    cond,params=where(q,column,car_column)
    if q.get('drive') and kind=='positions':cond+=' AND p.drive_id=%s';params.append(number(q,'drive',1))
    if q.get('session') and kind=='charges':cond+=' AND q.charging_process_id=%s';params.append(number(q,'session',1))
    sql=f'SELECT {fields} FROM {source} WHERE {cond} ORDER BY {order}'
    search=q.get('q',[''])[0].strip()[:120]
    if search:
        sql='SELECT * FROM ('+sql+') r WHERE row_to_json(r)::text ILIKE %s';params.append('%'+search+'%')
    return sql,params

ALERT_ZH={
    'ADSP_w053_audioSystemUnavailable':'音频系统不可用（喇叭或提示音可能无法正常工作）/ 若未恢复请预约服务',
    'APP_w009_aebFault':'自动紧急制动（AEB）暂不可用 / 下次行驶时可能恢复',
    'APP_w050_aeb_event':'自动紧急制动（AEB）已触发',
    'APP_w206_autosteerNotEnabled':'自动辅助转向未启用 / 请前往辅助驾驶设置开启',
    'APP_w207_autosteerUnavailable':'自动辅助转向暂时不可用',
    'APP_w210_camObstrcted':'自动辅助转向暂时不可用 / 前置摄像头视野受限',
    'APP_w216_driverOverriding':'驾驶员正在踩下加速踏板 / 车辆不会自动制动',
    'APP_w222_accCameraBlind':'巡航控制不可用 / 前置摄像头视野受限',
    'APP_w224_accCameraCalibration':'巡航控制暂不可用 / 请继续行驶以完成摄像头校准',
    'APP_w262_apeCalibMode':'辅助驾驶功能暂不可用 / 下次行驶时可能恢复',
    'APP_w264_lssFault':'车道偏离防避功能暂不可用 / 下次行驶时可能恢复',
    'APP_w269_autopilotLimited':'辅助驾驶功能受限 / 下次行驶时可能恢复',
    'APP_w304_lssCamBlockedStatus':'摄像头被遮挡或受强光干扰 / 请清洁摄像头或等待恢复',
    'CP_a004_proximityRationality':'未识别到充电设备 / 请重试或更换其他充电设备',
    'CP_a054_cableNotSecured':'充电口锁止未扣紧 / 请将充电枪插到底或检查异物',
    'DI_a164_brakeOverride':'同时踩下加速与制动踏板 / 电机动力已切断',
    'DI_a172_accelPressedInNP':'在 P 挡或 N 挡踩下加速踏板',
    'DI_a173_bothPedalsPressed':'同时踩下加速与制动踏板 / 电机动力已降低',
    'DI_a175_crsNotAvailable':'巡航控制不可用',
    'DI_a189_garageShiftWithPedal':'低速/泊车换挡提示（请踩制动踏板换挡）',
    'DI_a191_brakeShiftReq':'换挡时请踩下制动踏板',
    'DI_a222_vdcDisabled':'车身稳定控制系统已关闭 / 请谨慎驾驶',
    'DI_a223_tractionControlDisabled':'牵引力控制系统已关闭 / 请谨慎驾驶',
    'EPBL_a245_serviceModeActive':'左后驻车制动处于维修模式 / 按 P 挡按钮退出',
    'EPBR_a245_serviceModeActive':'右后驻车制动处于维修模式 / 按 P 挡按钮退出',
    'GTW_w396_alreadyInReverse':'车辆已处于倒挡（R）',
    'GTW_w397_alreadyInDrive':'车辆已处于前进挡（D）',
    'RCM2_a002_airbagsUnArmed':'安全约束系统故障，需预约服务 / 安全气囊已禁用',
    'UI_a002_DoorOpen':'车门未关好',
    'UI_a018_SlipStartOn':'脱困模式（Slip Start）已开启',
    'UI_a161_ECallTemporarilyUnavailable':'紧急呼叫功能暂不可用 / 如持续出现请检查网络连接',
    'VCLEFT_a182_emergencyLatchRel':'使用了左侧车门应急机械拉手 / 可能损伤车窗饰条',
    'VCRIGHT_a182_emergencyLatchRel':'使用了右侧车门应急机械拉手 / 可能损伤车窗饰条',
    'VCSEC_a260_prsntPhoneKeyDisconnected':'手机蓝牙钥匙连接已断开',
}
def translate_alert(name,raw_text,lang='zh'):
    if lang=='en':return raw_text or name
    if name in ALERT_ZH:return ALERT_ZH[name]
    if not raw_text or raw_text==name:return f'车辆告警提示（{name}）'
    return raw_text

def _parse_alert_dt(val):
    if not val:return None
    if isinstance(val,datetime):
        dt_val=val.replace(tzinfo=timezone.utc) if val.tzinfo is None else val.astimezone(timezone.utc)
        return dt_val if dt_val.year>=2000 else None
    s=str(val).strip()
    if not s:return None
    try:
        dt_val=datetime.fromisoformat(s.replace('Z','+00:00'))
        dt_val=dt_val.replace(tzinfo=timezone.utc) if dt_val.tzinfo is None else dt_val.astimezone(timezone.utc)
        return dt_val if dt_val.year>=2000 else None
    except ValueError:
        pass
    try:
        dt_val=parsedate_to_datetime(s).astimezone(timezone.utc)
        return dt_val if dt_val.year>=2000 else None
    except (ValueError,TypeError):
        return None

def vehicle_alerts(c,car,lang='zh'):
    tel_map={}
    trows=c.execute("SELECT payload,max(received_at) AS received_at FROM raw_responses WHERE car_id=%s AND endpoint='fleet_telemetry_alerts' GROUP BY payload ORDER BY received_at DESC LIMIT 1000",(car,)).fetchall()
    for tr in trows:
        p=tr['payload'] if isinstance(tr['payload'],dict) else {}
        sub=str(p.get('sub') or '').split('/')[0]
        if not sub:continue
        raw_pl=p.get('payload')
        entries=raw_pl if isinstance(raw_pl,list) else ([raw_pl] if isinstance(raw_pl,dict) else [])
        for ap in entries:
            if not isinstance(ap,dict):continue
            started=_parse_alert_dt(ap.get('StartedAt'))
            if started is None:continue
            ended=_parse_alert_dt(ap.get('EndedAt'))
            auds={str(x).strip().lower() for x in (ap.get('Audiences') or []) if str(x).strip()}
            key=(sub,int(started.timestamp()))
            cur=tel_map.get(key)
            if cur:
                if ended and (cur['ended_at'] is None or ended>cur['ended_at']):cur['ended_at']=ended
                cur['audiences']=sorted(set(cur['audiences'])|auds)
            else:
                tel_map[key]={'name':sub,'user_text':translate_alert(sub,sub,lang),'user_text_en':sub,'audiences':sorted(auds),'time':started,'ended_at':ended,'source':'fleet_telemetry'}

    extra_items=[];seen_ra=set()
    row=c.execute("SELECT value,received_at FROM field_values WHERE car_id=%s AND endpoint='recent_alerts' AND path='recent_alerts'",(car,)).fetchone()
    if row and isinstance(row['value'],list):
        for a in row['value']:
            if not isinstance(a,dict):continue
            name=str(a.get('name') or '')
            if not name:continue
            ra_time=_parse_alert_dt(a.get('time'))
            raw_text=a.get('user_text') or name
            auds=sorted({str(x).strip().lower() for x in (a.get('audiences') or []) if str(x).strip()})
            matched=False
            if ra_time:
                ra_ts=ra_time.timestamp()
                for item in tel_map.values():
                    if item['name']!=name:continue
                    cmp_ts=(item['ended_at'] or item['time']).timestamp()
                    if abs(cmp_ts-ra_ts)<=15 or abs(item['time'].timestamp()-ra_ts)<=15:
                        item['user_text_en']=raw_text
                        item['user_text']=translate_alert(name,raw_text,lang)
                        item['audiences']=sorted(set(item['audiences'])|set(auds))
                        matched=True
                        break
            if matched:continue
            rkey=(name,int(ra_time.timestamp()) if ra_time else str(a.get('time') or ''))
            if rkey in seen_ra:continue
            seen_ra.add(rkey)
            t_val=ra_time or row['received_at']
            extra_items.append({'name':name,'user_text':translate_alert(name,raw_text,lang),'user_text_en':raw_text,'audiences':auds,'time':t_val,'ended_at':ra_time,'source':'fleet_api'})

    items=list(tel_map.values())+extra_items
    for it in items:
        it['active']=bool(it['source']=='fleet_telemetry' and it.get('ended_at') is None)
        it['duration_sec']=max(0,int(round((it['ended_at']-it['time']).total_seconds()))) if (it.get('ended_at') and it.get('time') and it['ended_at']>=it['time']) else None
    items.sort(key=lambda x:x['time'].timestamp() if hasattr(x['time'],'timestamp') else 0,reverse=True)
    return items

_MEDIA_SKIP={'','not provided','unavailable','未连接设备','no device connected'}

def _clean_media_str(v):
    s=str(v or '').strip()
    return '' if s.lower() in _MEDIA_SKIP else s

def listening_events(c,car,start=None,end=None,drive_id=None):
    clauses=['car_id=%s',"endpoint IN ('vehicle_data','vehicle_data_cached','fleet_telemetry')",
             '(payload::text ILIKE %s OR payload::text ILIKE %s)']
    params=[car,'%now_playing%','%MediaNowPlaying%']
    if start is not None:
        s_utc=start.replace(tzinfo=timezone.utc) if start.tzinfo is None else start
        clauses.append('COALESCE(source_time,received_at)>=%s');params.append(s_utc)
    if end is not None:
        e_utc=end.replace(tzinfo=timezone.utc) if end.tzinfo is None else end
        clauses.append('COALESCE(source_time,received_at)<%s');params.append(e_utc)
    rows=c.execute(f"SELECT id,endpoint,COALESCE(source_time,received_at) AS at,payload FROM raw_responses WHERE {' AND '.join(clauses)} ORDER BY COALESCE(source_time,received_at) ASC,id ASC LIMIT 1200",params).fetchall()
    drives_rows=c.execute('''SELECT d.id,d.start_date,d.end_date,d.custom_name,COALESCE(ga.name,a.display_name) AS start_location,COALESCE(gb.name,b.display_name) AS end_location
        FROM drives d LEFT JOIN addresses a ON a.id=d.start_address_id LEFT JOIN addresses b ON b.id=d.end_address_id
        LEFT JOIN geofences ga ON ga.id=d.start_geofence_id LEFT JOIN geofences gb ON gb.id=d.end_geofence_id
        WHERE d.car_id=%s ORDER BY d.start_date DESC LIMIT 200''',(car,)).fetchall()
    events=[]
    for r in rows:
        p=r['payload'] if isinstance(r['payload'],dict) else {}
        if r['endpoint']=='fleet_telemetry':
            title=_clean_media_str(p.get('MediaNowPlayingTitle'))
            artist=_clean_media_str(p.get('MediaNowPlayingArtist'))
            album=_clean_media_str(p.get('MediaNowPlayingAlbum'))
            source=str(p.get('MediaPlaybackSource') or '').strip()
            station=_clean_media_str(p.get('MediaNowPlayingStation'))
            status=str(p.get('MediaPlaybackStatus') or '').strip()
            elapsed_ms=p.get('MediaNowPlayingElapsed');duration_ms=p.get('MediaNowPlayingDuration')
            bt='';vol=p.get('MediaAudioVolume')
            loc=p.get('Location') if isinstance(p.get('Location'),dict) else {}
            lat=loc.get('latitude');lon=loc.get('longitude')
        else:
            resp=p.get('response',p) if isinstance(p,dict) else {}
            mi=((resp.get('vehicle_state') or {}).get('media_info') or {}) if isinstance(resp,dict) else {}
            ds=(resp.get('drive_state') or {}) if isinstance(resp,dict) else {}
            title=_clean_media_str(mi.get('now_playing_title'))
            artist=_clean_media_str(mi.get('now_playing_artist'))
            album=_clean_media_str(mi.get('now_playing_album'))
            source=str(mi.get('now_playing_source') or '').strip()
            station=_clean_media_str(mi.get('now_playing_station'))
            status=str(mi.get('media_playback_status') or '').strip()
            elapsed_ms=mi.get('now_playing_elapsed');duration_ms=mi.get('now_playing_duration')
            bt=str(mi.get('a2dp_source_name') or '').strip();vol=mi.get('audio_volume')
            lat=ds.get('latitude');lon=ds.get('longitude')
        if not title:continue
        at_dt=r['at'].astimezone(timezone.utc) if getattr(r['at'],'tzinfo',None) else r['at'].replace(tzinfo=timezone.utc)
        at_naive=at_dt.replace(tzinfo=None)
        matched_drive=None
        for dr in drives_rows:
            sd=dr['start_date'];ed=dr['end_date'] or datetime.now(timezone.utc).replace(tzinfo=None)
            if sd and (sd-timedelta(minutes=2))<=at_naive<=(ed+timedelta(minutes=2)):
                matched_drive=dr;break
        pos_drive_id=matched_drive['id'] if matched_drive else None
        if lat is None or lon is None:
            near=c.execute('SELECT latitude,longitude,drive_id FROM positions WHERE car_id=%s AND latitude IS NOT NULL AND date BETWEEN %s AND %s ORDER BY abs(extract(epoch from date-%s)) LIMIT 1',(car,at_naive-timedelta(minutes=15),at_naive+timedelta(minutes=15),at_naive)).fetchone()
            if near:
                lat=near['latitude'];lon=near['longitude']
                if pos_drive_id is None:pos_drive_id=near.get('drive_id')
        if drive_id is not None and pos_drive_id!=drive_id:
            if not (start and end):continue
        item={
            'id':r['id'],'date':at_dt,'title':title,'artist':artist,'album':album,
            'source':source,'station':station,'status':status or 'Playing',
            'elapsed_ms':elapsed_ms,'duration_ms':duration_ms,'bluetooth':bt,'volume':vol,
            'latitude':float(lat) if lat is not None else None,'longitude':float(lon) if lon is not None else None,
            'drive_id':pos_drive_id,
            'drive_label':(matched_drive.get('custom_name') or matched_drive.get('end_location') or matched_drive.get('start_location')) if matched_drive else None,
        }
        if events:
            prev=events[-1]
            same_track=prev['title'].lower()==title.lower() and prev['artist'].lower()==artist.lower()
            close_time=abs((at_dt-prev['date']).total_seconds())<=600 and prev['drive_id']==pos_drive_id
            if same_track and close_time:
                if (status=='Playing' and prev['status']!='Playing') or ((elapsed_ms or 0)>(prev.get('elapsed_ms') or 0)):
                    events[-1]=item
                continue
        events.append(item)
    return events

def listening_api(c,q):
    car=number(q,'car',1)
    start,end=bounds(q)
    events=listening_events(c,car,start=start,end=end)
    search=q.get('q',[''])[0].strip().lower()
    if search:
        events=[e for e in events if search in f"{e['title']} {e['artist']} {e['album']} {e['source']} {e['drive_label'] or ''}".lower()]
    unique_tracks=len({(e['title'].lower(),e['artist'].lower()) for e in events})
    src_counts={}
    for e in events:
        if e['source']:src_counts[e['source']]=src_counts.get(e['source'],0)+1
    top_source=max(src_counts,key=src_counts.get) if src_counts else None
    rows=list(reversed(events))
    return {'rows':rows,'total':len(rows),'unique_tracks':unique_tracks,'top_source':top_source}

def drive_replay(c,q,lang='zh'):
    car=number(q,'car',1);did=number(q,'drive',1)
    drive=c.execute('''SELECT d.*,COALESCE(ga.name,a.display_name) AS start_location,COALESCE(gb.name,b.display_name) AS end_location
        FROM drives d LEFT JOIN addresses a ON a.id=d.start_address_id LEFT JOIN addresses b ON b.id=d.end_address_id
        LEFT JOIN geofences ga ON ga.id=d.start_geofence_id LEFT JOIN geofences gb ON gb.id=d.end_geofence_id
        WHERE d.id=%s AND d.car_id=%s''',(did,car)).fetchone()
    if not drive:raise ValueError('未找到该行程')
    pts=c.execute('''SELECT id,date,latitude,longitude,speed,power,battery_level,rated_battery_range_km,odometer,outside_temp,inside_temp,elevation,tpms_pressure_fl,tpms_pressure_fr,tpms_pressure_rl,tpms_pressure_rr
        FROM positions WHERE car_id=%s AND drive_id=%s ORDER BY date,id''',(car,did)).fetchall()
    end_bound=drive['end_date'] or datetime.now(timezone.utc).replace(tzinfo=None)
    states=c.execute('''SELECT id,state,start_date,end_date FROM states
        WHERE car_id=%s AND start_date <= %s + interval '2 minutes'
        AND COALESCE(end_date, now() AT TIME ZONE 'UTC') >= %s - interval '2 minutes'
        ORDER BY start_date,id''',(car,end_bound,drive['start_date'])).fetchall()
    s_utc=drive['start_date'].replace(tzinfo=timezone.utc)-timedelta(minutes=2)
    e_utc=end_bound.replace(tzinfo=timezone.utc)+timedelta(minutes=2)
    alerts=[a for a in vehicle_alerts(c,car,lang) if a.get('time') and s_utc <= (a['time'].replace(tzinfo=timezone.utc) if a['time'].tzinfo is None else a['time']) <= e_utc]
    alerts.sort(key=lambda x:x['time'].timestamp())
    media_events=listening_events(c,car,start=s_utc,end=e_utc,drive_id=did)
    return {'drive':drive,'points':pts,'total':len(pts),'states':states,'alerts':alerts,'media_events':media_events}

def charge_replay(c,q):
    car=number(q,'car',1);sid=number(q,'session',1)
    session=c.execute('''SELECT c.*,COALESCE(g.name,a.display_name) AS location
        FROM charging_processes c LEFT JOIN addresses a ON a.id=c.address_id LEFT JOIN geofences g ON g.id=c.geofence_id
        WHERE c.id=%s AND c.car_id=%s''',(sid,car)).fetchone()
    if not session:raise ValueError('未找到该充电记录')
    pts=c.execute('''WITH numbered AS (
        SELECT id,date,battery_level,charger_power,charger_voltage,charger_actual_current,charge_energy_added,rated_battery_range_km,outside_temp,
        row_number() OVER(ORDER BY date,id) AS rn,count(*) OVER() AS n
        FROM charges WHERE charging_process_id=%s
        ) SELECT * FROM numbered WHERE mod(rn-1,GREATEST(1,ceil(n/600.0)::bigint))=0 OR rn=n ORDER BY rn''',(sid,)).fetchall()
    rows=c.execute('''SELECT id,date,battery_level,charger_power,charger_voltage,charger_actual_current,charge_energy_added
        FROM charges WHERE charging_process_id=%s ORDER BY date DESC,id DESC LIMIT 100''',(sid,)).fetchall()
    total=pts[0]['n'] if pts else len(rows)
    return {'session':session,'points':pts,'rows':rows,'total':total}

def vehicle_telemetry(c,car):
    paths=[
        'Gear','Locked','SentryMode','DetailedChargeState','ChargeLimitSoc','ChargePortDoorOpen',
        'EnergyRemaining','PackVoltage','PackCurrent','HvacPower','PreconditioningEnabled',
        'BrickVoltageMax','BrickVoltageMin','ModuleTempMax','ModuleTempMin',
        'DoorState.DriverFront','DoorState.DriverRear','DoorState.PassengerFront','DoorState.PassengerRear',
        'DoorState.TrunkFront','DoorState.TrunkRear','TpmsPressureFl','TpmsPressureFr','TpmsPressureRl','TpmsPressureRr',
        'Version','ACChargingPower','DCChargingPower','TimeToFullCharge','GpsHeading',
        'drive_state.shift_state','drive_state.heading','vehicle_state.locked','vehicle_state.sentry_mode',
        'vehicle_state.df','vehicle_state.dr','vehicle_state.pf','vehicle_state.pr','vehicle_state.ft','vehicle_state.rt',
        'vehicle_state.fd_window','vehicle_state.fp_window','vehicle_state.rd_window','vehicle_state.rp_window',
        'vehicle_state.car_version','vehicle_state.dashcam_state','vehicle_state.dashcam_clip_save_available',
        'vehicle_state.is_user_present','vehicle_state.center_display_state','vehicle_state.valet_mode',
        'vehicle_state.service_mode','vehicle_state.speed_limit_mode.active','vehicle_state.speed_limit_mode.current_limit_mph',
        'vehicle_state.tpms_rcp_front_value','vehicle_state.tpms_rcp_rear_value',
        'vehicle_state.tpms_soft_warning_fl','vehicle_state.tpms_soft_warning_fr','vehicle_state.tpms_soft_warning_rl','vehicle_state.tpms_soft_warning_rr',
        'vehicle_state.tpms_hard_warning_fl','vehicle_state.tpms_hard_warning_fr','vehicle_state.tpms_hard_warning_rl','vehicle_state.tpms_hard_warning_rr',
        'vehicle_state.media_info.now_playing_title','vehicle_state.media_info.now_playing_artist',
        'vehicle_state.media_info.now_playing_album','vehicle_state.media_info.now_playing_source',
        'vehicle_state.media_info.media_playback_status','vehicle_state.media_info.now_playing_elapsed',
        'vehicle_state.media_info.now_playing_duration','vehicle_state.media_info.audio_volume',
        'vehicle_state.media_info.a2dp_source_name',
        'vehicle_state.software_update.version','vehicle_state.software_update.download_perc','vehicle_state.software_update.install_perc',
        'charge_state.charging_state','charge_state.charge_limit_soc','charge_state.charge_port_door_open',
        'climate_state.driver_temp_setting','climate_state.passenger_temp_setting','climate_state.is_climate_on',
        'climate_state.seat_heater_left','climate_state.seat_heater_right','climate_state.seat_heater_rear_left','climate_state.seat_heater_rear_right',
        'climate_state.seat_fan_front_left','climate_state.seat_fan_front_right','climate_state.steering_wheel_heater',
        'climate_state.steering_wheel_heat_level','climate_state.is_front_defroster_on','climate_state.is_rear_defroster_on',
        'climate_state.cabin_overheat_protection','climate_state.side_mirror_heaters','climate_state.wiper_blade_heater',
        'vehicle_config.exterior_color','vehicle_config.wheel_type','vehicle_config.driver_assist',
        'vehicle_config.rear_drive_unit','vehicle_config.has_seat_cooling','vehicle_config.roof_color',
    ]
    rows=c.execute("SELECT endpoint,path,value,received_at FROM field_values WHERE car_id=%s AND endpoint IN ('fleet_telemetry','vehicle_data') AND path=ANY(%s)",(car,paths)).fetchall()
    ft={};vd={};updated=None
    for r in rows:
        target=ft if r['endpoint']=='fleet_telemetry' else vd
        target[r['path']]=r['value']
        if r['received_at'] and (updated is None or r['received_at']>updated):updated=r['received_at']
    rn_rows=c.execute("SELECT path,value FROM field_values WHERE car_id=%s AND endpoint='release_notes'",(car,)).fetchall()
    rn={r['path']:r['value'] for r in rn_rows}
    fs_rows=c.execute("SELECT path,value FROM field_values WHERE car_id IN (0,%s) AND endpoint='fleet_status'",(car,)).fetchall()
    fs={r['path']:r['value'] for r in fs_rows}
    def fs_suffix(sfx):
        for k,v in fs.items():
            if k.endswith('.'+sfx):return v
        return None
    def pick(*keys):
        for k in keys:
            if k in ft and ft[k] is not None:return ft[k]
        for k in keys:
            if k in vd and vd[k] is not None:return vd[k]
        return None
    def bval(*keys):
        v=pick(*keys)
        if v is None:return None
        if isinstance(v,bool):return v
        if isinstance(v,(int,float)):return v!=0
        s=str(v).strip().lower()
        if s in ('false','off','0','','none','disconnected','sentrymodestateoff','hvacpowerstateoff','detailedchargestatedisconnected'):return False
        if s in ('true','on','1'):return True
        return True
    raw_gear=pick('Gear','drive_state.shift_state')
    gear=str(raw_gear).replace('ShiftState','') if raw_gear else None
    if gear in ('None','Invalid'):gear=None
    raw_chg=pick('DetailedChargeState','charge_state.charging_state')
    chg=str(raw_chg).replace('DetailedChargeState','') if raw_chg else None
    raw_sentry=pick('SentryMode','vehicle_state.sentry_mode')
    sentry=None if raw_sentry is None else (False if str(raw_sentry) in ('SentryModeStateOff','False','false','0') or raw_sentry is False else True)
    raw_hvac=pick('HvacPower','climate_state.is_climate_on')
    hvac=None if raw_hvac is None else (False if str(raw_hvac) in ('HvacPowerStateOff','False','false','0') or raw_hvac is False else True)
    bmax=pick('BrickVoltageMax');bmin=pick('BrickVoltageMin')
    bdiff=round(abs(float(bmax)-float(bmin))*1000,1) if (bmax is not None and bmin is not None) else None
    spd_lim_mph=pick('vehicle_state.speed_limit_mode.current_limit_mph')
    nc_row=c.execute("SELECT payload,received_at FROM raw_responses WHERE car_id=%s AND endpoint='nearby_charging_sites' AND status=200 ORDER BY received_at DESC LIMIT 1",(car,)).fetchone()
    nearby=None
    if nc_row and isinstance(nc_row.get('payload'),dict):
        resp=nc_row['payload'].get('response') or {}
        if isinstance(resp,dict) and (resp.get('superchargers') or resp.get('destination_charging')):
            nearby={'superchargers':resp.get('superchargers') or [],'destinations':resp.get('destination_charging') or [],'updated_at':nc_row['received_at']}
    return {
        'gear':gear,
        'locked':bval('Locked','vehicle_state.locked'),
        'sentry_mode':sentry,
        'charge_state':chg,
        'charge_limit_soc':pick('ChargeLimitSoc','charge_state.charge_limit_soc'),
        'charge_port_open':bval('ChargePortDoorOpen','charge_state.charge_port_door_open'),
        'energy_remaining':pick('EnergyRemaining'),
        'pack_voltage':pick('PackVoltage'),
        'pack_current':pick('PackCurrent'),
        'brick_v_max':bmax,
        'brick_v_min':bmin,
        'brick_diff_mv':bdiff,
        'module_temp_min':pick('ModuleTempMin'),
        'module_temp_max':pick('ModuleTempMax'),
        'ac_power':pick('ACChargingPower'),
        'dc_power':pick('DCChargingPower'),
        'time_to_full_charge':pick('TimeToFullCharge'),
        'hvac_on':hvac,
        'preconditioning':bval('PreconditioningEnabled'),
        'driver_temp':pick('climate_state.driver_temp_setting'),
        'passenger_temp':pick('climate_state.passenger_temp_setting'),
        'tpms_fl':pick('TpmsPressureFl'),
        'tpms_fr':pick('TpmsPressureFr'),
        'tpms_rl':pick('TpmsPressureRl'),
        'tpms_rr':pick('TpmsPressureRr'),
        'doors':{
            'df':bval('DoorState.DriverFront','vehicle_state.df'),
            'dr':bval('DoorState.DriverRear','vehicle_state.dr'),
            'pf':bval('DoorState.PassengerFront','vehicle_state.pf'),
            'pr':bval('DoorState.PassengerRear','vehicle_state.pr'),
            'ft':bval('DoorState.TrunkFront','vehicle_state.ft'),
            'rt':bval('DoorState.TrunkRear','vehicle_state.rt'),
        },
        'windows':{
            'fd':bval('vehicle_state.fd_window'),
            'fp':bval('vehicle_state.fp_window'),
            'rd':bval('vehicle_state.rd_window'),
            'rp':bval('vehicle_state.rp_window'),
        },
        'media':{
            'title':pick('vehicle_state.media_info.now_playing_title'),
            'artist':pick('vehicle_state.media_info.now_playing_artist'),
            'album':pick('vehicle_state.media_info.now_playing_album'),
            'source':pick('vehicle_state.media_info.now_playing_source'),
            'status':pick('vehicle_state.media_info.media_playback_status'),
            'elapsed_ms':pick('vehicle_state.media_info.now_playing_elapsed'),
            'duration_ms':pick('vehicle_state.media_info.now_playing_duration'),
            'volume':pick('vehicle_state.media_info.audio_volume'),
            'bluetooth':pick('vehicle_state.media_info.a2dp_source_name'),
        },
        'comfort':{
            'seat_fl':pick('climate_state.seat_heater_left'),
            'seat_fr':pick('climate_state.seat_heater_right'),
            'seat_rl':pick('climate_state.seat_heater_rear_left'),
            'seat_rr':pick('climate_state.seat_heater_rear_right'),
            'fan_fl':pick('climate_state.seat_fan_front_left'),
            'fan_fr':pick('climate_state.seat_fan_front_right'),
            'wheel_heater':bval('climate_state.steering_wheel_heater'),
            'wheel_heat_level':pick('climate_state.steering_wheel_heat_level'),
            'front_defrost':bval('climate_state.is_front_defroster_on'),
            'rear_defrost':bval('climate_state.is_rear_defroster_on'),
            'overheat_protection':pick('climate_state.cabin_overheat_protection'),
            'mirror_heaters':bval('climate_state.side_mirror_heaters'),
            'wiper_heater':bval('climate_state.wiper_blade_heater'),
        },
        'safety':{
            'dashcam_state':pick('vehicle_state.dashcam_state'),
            'dashcam_clip_available':bval('vehicle_state.dashcam_clip_save_available'),
            'is_user_present':bval('vehicle_state.is_user_present'),
            'center_display_state':pick('vehicle_state.center_display_state'),
            'valet_mode':bval('vehicle_state.valet_mode'),
            'service_mode':bval('vehicle_state.service_mode'),
            'speed_limit_active':bval('vehicle_state.speed_limit_mode.active'),
            'speed_limit_kmh':round(float(spd_lim_mph)*1.60934,0) if spd_lim_mph is not None else None,
            'tpms_rcp_front':pick('vehicle_state.tpms_rcp_front_value'),
            'tpms_rcp_rear':pick('vehicle_state.tpms_rcp_rear_value'),
            'tpms_warn':any(bool(pick(f'vehicle_state.tpms_{lvl}_{pos}')) for lvl in ('soft_warning','hard_warning') for pos in ('fl','fr','rl','rr')),
        },
        'ota':{
            'deployed_version':rn.get('deployed_version') or pick('Version','vehicle_state.car_version'),
            'staged_version':rn.get('staged_version'),
            'pending_version':str(pick('vehicle_state.software_update.version') or '').strip() or None,
            'download_perc':pick('vehicle_state.software_update.download_perc'),
            'install_perc':pick('vehicle_state.software_update.install_perc'),
            'release_notes':rn.get('release_notes') if isinstance(rn.get('release_notes'),list) else [],
        },
        'heading':pick('GpsHeading','drive_state.heading'),
        'version':pick('Version','vehicle_state.car_version'),
        'exterior_color':pick('vehicle_config.exterior_color'),
        'wheel_type':pick('vehicle_config.wheel_type'),
        'driver_assist':pick('vehicle_config.driver_assist'),
        'rear_drive_unit':pick('vehicle_config.rear_drive_unit'),
        'has_seat_cooling':bval('vehicle_config.has_seat_cooling'),
        'roof_color':pick('vehicle_config.roof_color'),
        'total_keys':fs_suffix('total_number_of_keys'),
        'fleet_telemetry_version':fs_suffix('fleet_telemetry_version'),
        'nearby_chargers':nearby,
        'updated_at':updated,
    }

def battery_health(c,car):
    rows=c.execute(
        "SELECT COALESCE(source_time,received_at) AS at,payload FROM raw_responses "
        "WHERE car_id=%s AND endpoint='fleet_telemetry' "
        "AND (payload ? 'BrickVoltageMax' OR payload ? 'ModuleTempMax' OR payload ? 'PackVoltage' OR payload ? 'EnergyRemaining') "
        "ORDER BY received_at DESC,id DESC LIMIT 200",(car,)
    ).fetchall()
    pts=[]
    for r in reversed(rows):
        p=r['payload'] if isinstance(r['payload'],dict) else {}
        bmax=p.get('BrickVoltageMax');bmin=p.get('BrickVoltageMin')
        diff=round(abs(float(bmax)-float(bmin))*1000,1) if (bmax is not None and bmin is not None) else None
        pts.append({
            'date':r['at'],
            'brick_v_max':bmax,'brick_v_min':bmin,'brick_diff_mv':diff,
            'module_temp_max':p.get('ModuleTempMax'),'module_temp_min':p.get('ModuleTempMin'),
            'pack_voltage':p.get('PackVoltage'),'pack_current':p.get('PackCurrent'),
            'energy_remaining':p.get('EnergyRemaining'),'battery_level':p.get('BatteryLevel') or p.get('Soc'),
        })
    return {'points':pts,'total':len(pts)}

def driving_heatmap(c,q):
    cond,params=where(q,'date','car_id')
    rows=c.execute(f'''WITH numbered AS (
        SELECT latitude,longitude,speed,row_number() OVER(ORDER BY date,id) AS rn,count(*) OVER() AS n
        FROM positions WHERE {cond} AND latitude IS NOT NULL AND longitude IS NOT NULL
        ) SELECT latitude,longitude,speed FROM numbered WHERE mod(rn-1,GREATEST(1,ceil(n/3000.0)::bigint))=0 OR rn=n ORDER BY rn''',params).fetchall()
    dcond,dparams=where(q,'start_date','car_id')
    stats=c.execute(f'''SELECT count(*) AS drives_count,COALESCE(sum(distance),0) AS total_km,
        COALESCE(max(distance),0) AS max_trip_km,COALESCE(max(speed_max),0) AS max_speed,
        COALESCE(sum(ascent),0) AS total_ascent FROM drives WHERE {dcond}''',dparams).fetchone()
    elev=c.execute(f'SELECT max(elevation) AS max_elevation FROM positions WHERE {cond}',params).fetchone()
    return {'points':[[r['latitude'],r['longitude'],r['speed']] for r in rows],'total':len(rows),'milestones':{**(stats or {}),'max_elevation':(elev or {}).get('max_elevation')}}

def summary(c,q,lang='zh'):
    car=number(q,'car',1)
    latest=c.execute('SELECT * FROM positions WHERE car_id=%s ORDER BY date DESC,id DESC LIMIT 1',(car,)).fetchone()
    state=c.execute('SELECT * FROM states WHERE car_id=%s ORDER BY start_date DESC,id DESC LIMIT 1',(car,)).fetchone()
    totals={}
    for kind,table,column in [('positions','positions','date'),('drives','drives','start_date'),('charging','charging_processes','start_date'),('states','states','start_date'),('updates','updates','start_date')]:
        cond,params=where(q,column,'car_id')
        totals[kind]=c.execute(f'SELECT count(*) AS count FROM {table} WHERE {cond}',params).fetchone()['count']
    cond,params=where(q,'start_date','car_id')
    drive=c.execute(f'SELECT COALESCE(sum(distance),0) AS distance,COALESCE(sum(duration_min),0) AS duration_min,max(speed_max) AS max_speed FROM drives WHERE {cond}',params).fetchone()
    charging=c.execute(f'SELECT COALESCE(sum(charge_energy_added),0) AS energy,sum(cost) AS cost,COALESCE(sum(duration_min),0) AS duration_min FROM charging_processes WHERE {cond}',params).fetchone()
    history=c.execute('SELECT min(date) AS first,max(date) AS latest,count(*) AS total FROM positions WHERE car_id=%s',(car,)).fetchone()
    lifetime_drive=c.execute('SELECT count(*) AS drives_count,COALESCE(sum(distance),0) AS drive_distance,COALESCE(sum(duration_min),0) AS drive_duration_min FROM drives WHERE car_id=%s',(car,)).fetchone()
    lifetime_charge=c.execute('SELECT count(*) AS charge_count,COALESCE(sum(charge_energy_added),0) AS charge_energy,sum(cost) AS charge_cost FROM charging_processes WHERE car_id=%s',(car,)).fetchone()
    lifetime_odo=c.execute('SELECT odometer FROM positions WHERE car_id=%s AND odometer IS NOT NULL ORDER BY date DESC,id DESC LIMIT 1',(car,)).fetchone()
    lifetime={**(lifetime_drive or {}),**(lifetime_charge or {}),'odometer':(lifetime_odo or {}).get('odometer')}
    recent_drives_sql,dp=record_query('drives',q)
    recent_charge_sql,cp=record_query('charging',q)
    alerts=vehicle_alerts(c,car,lang)
    trip_names=[r['custom_name'] for r in c.execute("SELECT custom_name FROM drives WHERE car_id=%s AND custom_name IS NOT NULL AND btrim(custom_name)<>'' GROUP BY custom_name ORDER BY max(id) DESC LIMIT 20",(car,)).fetchall()]
    return dict(latest=latest,state=state,telemetry=vehicle_telemetry(c,car),counts=totals,drive=drive,charging=charging,history=history,lifetime=lifetime,trip_names=trip_names,recent_drives=c.execute(recent_drives_sql+' LIMIT 4',dp).fetchall(),recent_charging=c.execute(recent_charge_sql+' LIMIT 4',cp).fetchall(),alerts=alerts,alerts_total=len(alerts),server_time=datetime.now(timezone.utc))

def series(c,q):
    cond,params=where(q,'date','car_id')
    did=number(q,'drive',1) if q.get('drive') else None
    if did is not None:cond+=' AND drive_id=%s';params.append(did)
    rows=c.execute(f'''WITH numbered AS (
        SELECT id,date,drive_id,battery_level,rated_battery_range_km,odometer,outside_temp,inside_temp,speed,power,latitude,longitude,tpms_pressure_fl,tpms_pressure_fr,tpms_pressure_rl,tpms_pressure_rr,
        row_number() OVER(ORDER BY date,id) AS rn,count(*) OVER() AS n FROM positions WHERE {cond}
        ) SELECT * FROM numbered WHERE mod(rn-1,GREATEST(1,ceil(n/1200.0)::bigint))=0 OR rn=n ORDER BY rn''',params).fetchall()
    tpms_rows=c.execute(f'''WITH numbered AS (
        SELECT id,date,tpms_pressure_fl,tpms_pressure_fr,tpms_pressure_rl,tpms_pressure_rr,outside_temp,
        row_number() OVER(ORDER BY date,id) AS rn,count(*) OVER() AS n FROM positions
        WHERE {cond} AND (tpms_pressure_fl IS NOT NULL OR tpms_pressure_fr IS NOT NULL OR tpms_pressure_rl IS NOT NULL OR tpms_pressure_rr IS NOT NULL)
        ) SELECT * FROM numbered WHERE mod(rn-1,GREATEST(1,ceil(n/800.0)::bigint))=0 OR rn=n ORDER BY rn''',params).fetchall()
    start,end=bounds(q)
    media_events=listening_events(c,number(q,'car',1),start=start,end=end,drive_id=did)
    return {'points':rows,'total':rows[0]['n'] if rows else 0,'tpms_points':tpms_rows,'tpms_total':tpms_rows[0]['n'] if tpms_rows else 0,'media_events':media_events}

def session_value():
    payload=str(int(time.time())+43200)+'.'+secrets.token_hex(12)
    return payload+'.'+hmac.new(SESSION_SECRET,payload.encode(),hashlib.sha256).hexdigest()

def raw_filter(q):
    clauses=['(car_id=%s OR car_id=0)'];params=[number(q,'car',1)]
    start,end=bounds(q)
    if start:clauses.append('received_at>=%s');params.append(start.replace(tzinfo=timezone.utc))
    if end:clauses.append('received_at<%s');params.append(end.replace(tzinfo=timezone.utc))
    if q.get('endpoint'):clauses.append('endpoint=%s');params.append(q['endpoint'][0][:100])
    if q.get('q'):clauses.append('payload::text ILIKE %s');params.append('%'+q['q'][0][:120]+'%')
    return ' AND '.join(clauses),params

def collector_api(c,path,q):
    car=number(q,'car',1)
    if path=='/api/collector':
        cfg=c.execute('SELECT settings,updated_at FROM collector_settings WHERE id=1').fetchone()
        health=c.execute('SELECT * FROM collector_health ORDER BY component').fetchall()
        usage=c.execute("SELECT count(*) FILTER (WHERE category='request') AS requests,count(*) FILTER (WHERE category='telemetry_signal') AS telemetry_signals FROM api_usage WHERE requested_at>now()-interval '24 hours'").fetchone()
        counts=c.execute('SELECT count(*) AS responses,max(received_at) AS last_received FROM raw_responses WHERE car_id IN (0,%s)',(car,)).fetchone()
        return {'policy':cfg,'health':health,'usage':usage,'archive':counts,'endpoints':c.execute('SELECT * FROM endpoint_status WHERE car_id IN (0,%s) ORDER BY endpoint',(car,)).fetchall(),'catalog':ENDPOINTS+CONDITIONAL_ENDPOINTS,'migration':c.execute('SELECT * FROM migration_log ORDER BY completed_at DESC').fetchall()}
    if path=='/api/fields':
        args=[car];cond='car_id IN (0,%s)'
        if q.get('endpoint'):cond+=' AND endpoint=%s';args.append(q['endpoint'][0][:100])
        if q.get('q'):cond+=' AND (path ILIKE %s OR value::text ILIKE %s)';args.extend(['%'+q['q'][0][:120]+'%']*2)
        page=number(q,'page',1,1,10000000);size=number(q,'size',50,1,250)
        count=c.execute('SELECT count(*) AS n FROM field_values WHERE '+cond,args).fetchone()['n']
        rows=c.execute('SELECT * FROM field_values WHERE '+cond+' ORDER BY endpoint,path LIMIT %s OFFSET %s',args+[size,(page-1)*size]).fetchall()
        return {'rows':rows,'total':count,'page':page,'size':size}
    if path=='/api/raw':
        cond,args=raw_filter(q);page=number(q,'page',1,1,10000000);size=number(q,'size',25,1,100)
        count=c.execute('SELECT count(*) AS n FROM raw_responses WHERE '+cond,args).fetchone()['n']
        rows=c.execute('SELECT id,car_id,endpoint,received_at,source_time,status,source,octet_length(payload::text) AS bytes FROM raw_responses WHERE '+cond+' ORDER BY received_at DESC,id DESC LIMIT %s OFFSET %s',args+[size,(page-1)*size]).fetchall()
        return {'rows':rows,'total':count,'page':page,'size':size}
    if path=='/api/raw-detail':
        return c.execute('SELECT * FROM raw_responses WHERE id=%s AND car_id IN (0,%s)',(number(q,'id',0),car)).fetchone() or {'error':'Record not found'}
    return None

class Handler(BaseHTTPRequestHandler):
    server_version='TeslaJournal/1.0'

    def log_message(self,fmt,*args):
        # Do not log query strings, credentials, or precise positions.
        print(self.command,urlsplit(self.path).path,flush=True)

    def authenticated(self):
        try:
            cookies=SimpleCookie();cookies.load(self.headers.get('Cookie',''))
            token=cookies['journal_session'].value
            expiry,nonce,signature=token.split('.')
            payload=expiry+'.'+nonce
            return int(expiry)>time.time() and hmac.compare_digest(signature,hmac.new(SESSION_SECRET,payload.encode(),hashlib.sha256).hexdigest())
        except (KeyError,ValueError):return False

    def send_headers(self,status,kind,length=None,extras=None):
        self.send_response(status)
        self.send_header('Content-Type',kind)
        if length is not None:self.send_header('Content-Length',str(length))
        self.send_header('Cache-Control',(extras or {}).get('Cache-Control','no-store'))
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.is.autonavi.com https://*.tesla.cn; worker-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        for k,v in (extras or {}).items():
            if k!='Cache-Control':self.send_header(k,v)
        self.end_headers()

    def respond(self,data,status=200,extras=None):
        if isinstance(data,dict) and 'error' in data and parse_qs(urlsplit(self.path).query).get('lang')==['en']:
            data={**data,'error':EN_ERRORS.get(data['error'],data['error'])}
        content=json.dumps(data,default=encode,ensure_ascii=False).encode()
        self.send_headers(status,'application/json; charset=utf-8',len(content),extras)
        self.wfile.write(content)

    def proxy_ai(self, method='GET', raw_body=None):
        target = 'http://assistant:8081/ai/' + self.path[len('/api/ai/'):]
        req = urllib.request.Request(target, data=raw_body, headers={'Content-Type': 'application/json'}, method=method)
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(req, timeout=55) as r:
                body = r.read()
                self.send_headers(r.status, 'application/json; charset=utf-8', len(body))
                self.wfile.write(body)
        except urllib.error.HTTPError as e:
            body = e.read()
            self.send_headers(e.code, 'application/json; charset=utf-8', len(body))
            self.wfile.write(body)
        except (urllib.error.URLError, TimeoutError, OSError):
            self.respond({'error': 'AI 助手服务暂不可用，请稍后重试'}, 503)

    def do_POST(self):
        path=urlsplit(self.path).path
        if path not in ('/api/login','/api/logout','/api/ai/chat','/api/ai/chat/clear','/api/ai/insight','/api/ai/drive-name'):return self.respond({'error':'未找到接口'},404)
        # Only same-origin browser requests may change the local session.
        origin=self.headers.get('Origin')
        if origin and urlsplit(origin).netloc!=self.headers.get('Host'):return self.respond({'error':'请求来源不匹配'},403)
        if path.startswith('/api/ai/'):
            if not self.authenticated():return self.respond({'error':'请先登录'},401)
            size=int(self.headers.get('Content-Length','0'))
            if size<0 or size>65536:return self.respond({'error':'无效请求'},400)
            body=self.rfile.read(size) if size else b'{}'
            return self.proxy_ai('POST', body)
        secure='; Secure' if self.headers.get('X-Forwarded-Proto')=='https' else ''
        if path=='/api/logout':return self.respond({'ok':True},extras={'Set-Cookie':'journal_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0'+secure})
        size=int(self.headers.get('Content-Length','0'))
        if size<1 or size>4096:return self.respond({'error':'无效请求'},400)
        try:data=json.loads(self.rfile.read(size))
        except (ValueError,UnicodeDecodeError):return self.respond({'error':'无效请求'},400)
        if not isinstance(data,dict):return self.respond({'error':'无效请求'},400)
        if hmac.compare_digest(str(data.get('username','')),'admin') and hmac.compare_digest(hashlib.sha256(str(data.get('password','')).encode()).digest(),hashlib.sha256(PASSWORD.encode()).digest()):
            self.respond({'ok':True},extras={'Set-Cookie':'journal_session='+session_value()+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200'+secure})
        else:
            time.sleep(.5)
            self.respond({'error':'用户名或密码不正确'},401)

    def do_GET(self):
        try:self.get()
        except (BrokenPipeError,ConnectionResetError):pass
        except (ValueError,OverflowError) as e:self.respond({'error':str(e) or '参数格式不正确'},400)
        except psycopg.Error:
            self.respond({'error':'数据读取暂时不可用，请稍后刷新'},503)
        except Exception as e:
            print('Request error:',type(e).__name__,flush=True)
            self.respond({'error':'服务暂时不可用'},500)

    def get(self):
        url=urlsplit(self.path);q=parse_qs(url.query)
        if not url.path.startswith('/api/'):
            files={
                '/':'index.html','/index.html':'index.html','/en':'index.en.html',
                '/app.js':'app.js','/app.en.js':'app.en.js','/language.js':'language.js',
                '/leaflet.js':'leaflet.js','/leaflet.css':'leaflet.css',
                '/model3-black.jpg':'model3-black.jpg','/model3-black.glb':'model3-black.glb','/model3-viewer.js':'model3-viewer.js',
                '/vendor/three/three.module.min.js':'vendor/three/three.module.min.js',
                '/vendor/three/GLTFLoader.js':'vendor/three/GLTFLoader.js',
                '/vendor/three/DRACOLoader.js':'vendor/three/DRACOLoader.js',
                '/vendor/three/OrbitControls.js':'vendor/three/OrbitControls.js',
                '/vendor/three/RoomEnvironment.js':'vendor/three/RoomEnvironment.js',
                '/vendor/three/BufferGeometryUtils.js':'vendor/three/BufferGeometryUtils.js',
                '/vendor/draco/draco_decoder.js':'vendor/draco/draco_decoder.js',
                '/vendor/draco/draco_decoder.wasm':'vendor/draco/draco_decoder.wasm',
                '/vendor/draco/draco_wasm_wrapper.js':'vendor/draco/draco_wasm_wrapper.js',
                '/style.css':'style.css','/tesla.css':'tesla.css',
            }
            if url.path not in files:return self.respond({'error':'页面不存在'},404)
            p=ROOT/'static'/files[url.path]
            if not p.is_file():return self.respond({'error':'页面不存在'},404)
            body=p.read_bytes()
            kind={'glb':'model/gltf-binary','wasm':'application/wasm','js':'application/javascript'}.get(p.suffix.lstrip('.')) or mimetypes.guess_type(p.name)[0] or 'application/octet-stream'
            extras={'Cache-Control':'public, max-age=604800'} if url.path.startswith('/vendor/') or url.path.endswith('.glb') else None
            self.send_headers(200,kind+('; charset=utf-8' if kind.startswith('text/') or kind in ('application/javascript',) else ''),len(body),extras);self.wfile.write(body);return
        if url.path=='/api/session':return self.respond({'authenticated':self.authenticated()})
        if not self.authenticated():return self.respond({'error':'请先登录'},401)
        if url.path.startswith('/api/ai/'):return self.proxy_ai('GET')
        lang='en' if q.get('lang')==['en'] else 'zh'
        labels=EN_LABELS if lang=='en' else LABELS
        with db() as c:
            if url.path in ('/api/collector','/api/fields','/api/raw','/api/raw-detail'):
                return self.respond(collector_api(c,url.path,q))
            if url.path=='/api/raw-export':
                cond,args=raw_filter(q)
                self.send_headers(200,'application/x-ndjson; charset=utf-8',extras={'Content-Disposition':'attachment; filename="tesla-raw-records.ndjson"'})
                with c.transaction():
                    with c.cursor(name='raw_export') as cursor:
                        cursor.execute('SELECT * FROM raw_responses WHERE '+cond+' ORDER BY received_at,id',args)
                        while rows:=cursor.fetchmany(100):
                            for row in rows:self.wfile.write((json.dumps(row,default=encode,ensure_ascii=False)+'\n').encode())
                return
            if url.path=='/api/bootstrap':
                cars=c.execute('SELECT id,name,model,marketing_name,trim_badging,right(vin,6) AS vin_suffix,exterior_color,wheel_type,efficiency FROM cars ORDER BY display_priority NULLS LAST,id').fetchall()
                return self.respond({'cars':cars,'labels':labels,'timezone':'Asia/Shanghai'})
            if url.path=='/api/summary':return self.respond(summary(c,q,lang))
            if url.path=='/api/alerts':
                alerts=vehicle_alerts(c,number(q,'car',1),lang)
                return self.respond({'rows':alerts,'total':len(alerts)})
            if url.path=='/api/drive-replay':return self.respond(drive_replay(c,q,lang))
            if url.path=='/api/charge-replay':return self.respond(charge_replay(c,q))
            if url.path=='/api/listening':return self.respond(listening_api(c,q))
            if url.path=='/api/battery-health':return self.respond(battery_health(c,number(q,'car',1)))
            if url.path=='/api/heatmap':return self.respond(driving_heatmap(c,q))
            if url.path=='/api/series':return self.respond(series(c,q))
            if url.path=='/api/health':return self.respond({'ok':c.execute('SELECT 1 AS v').fetchone()['v']==1})
            if url.path in ('/api/records','/api/export'):
                kind=q.get('kind',['positions'])[0];sql,params=record_query(kind,q)
                if url.path=='/api/export':
                    # A server-side cursor streams the export without loading the history into memory.
                    self.send_headers(200,'text/csv; charset=utf-8',extras={'Content-Disposition':f'attachment; filename="tesla-{kind}-{date.today()}.csv"'})
                    self.wfile.write(b'\xef\xbb\xbf')
                    with c.transaction():
                        with c.cursor(name='journal_export') as cursor:
                            cursor.execute(sql,params)
                            columns=[col.name for col in cursor.description]
                            buffer=io.StringIO();writer=csv.writer(buffer)
                            writer.writerow([labels.get(col,col) for col in columns])
                            self.wfile.write(buffer.getvalue().encode());buffer.seek(0);buffer.truncate(0)
                            while True:
                                rows=cursor.fetchmany(500)
                                if not rows:break
                                for row in rows:
                                    values=[]
                                    for col in columns:
                                        v=row[col]
                                        if isinstance(v,datetime):v=v.replace(tzinfo=timezone.utc).astimezone(ZONE).strftime('%Y-%m-%d %H:%M:%S')
                                        if isinstance(v,str) and v.startswith(('=','+','-','@','\t','\r')):v="'"+v
                                        values.append(v)
                                    writer.writerow(values)
                                self.wfile.write(buffer.getvalue().encode());buffer.seek(0);buffer.truncate(0)
                    return
                page=number(q,'page',1,1,10000000);size=number(q,'size',25,1,100)
                count=c.execute('SELECT count(*) AS n FROM ('+sql+') r',params).fetchone()['n']
                rows=c.execute(sql+' LIMIT %s OFFSET %s',params+[size,(page-1)*size]).fetchall()
                return self.respond({'rows':rows,'total':count,'page':page,'size':size})
            return self.respond({'error':'接口不存在'},404)

if __name__=='__main__':
    print('Tesla Journal listening on :8080',flush=True)
    ThreadingHTTPServer(('0.0.0.0',8080),Handler).serve_forever()
