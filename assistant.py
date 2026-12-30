"""Internal OpenRouter AI assistant service for vehicle summaries, trip/charge advice, and chat."""
import hashlib
import json
import math
import os
import re
import threading
import time
import urllib.error
import urllib.request
from bisect import bisect_left
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from email.utils import parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
import journal_insights
import automation_engine
from drive_naming import auto_name_drive, auto_name_pending, reconcile_unmatched
from vehicle_todos import list_todos, review_todos

ZONE = ZoneInfo('Asia/Shanghai')
OPEN_ROUTER_API_KEY = os.environ.get('OPEN_ROUTER_API_KEY', '')
OPEN_ROUTER_BASE = os.environ.get('OPEN_ROUTER_BASE_URL_OPENAI', 'https://openrouter.ai/api/v1').rstrip('/')
OPEN_ROUTER_MODEL = os.environ.get('OPEN_ROUTER_MODEL', 'openrouter/free')
DINGDONG_LLM_BASE = os.environ.get('DINGDONG_LLM_BASE_URL', '').rstrip('/')
DINGDONG_LLM_MODEL = os.environ.get('DINGDONG_LLM_MODEL', '').strip()
DINGDONG_LLM_API_KEY = os.environ.get('DINGDONG_LLM_API_KEY', '').strip()
FREE_NON_REASONING_MODEL = 'nvidia/nemotron-3.5-lightning:free'
FREE_REASONING_MODEL = 'particle-ai/particle-1:free'
FREE_SECONDARY_MODEL = 'baidu/ernie-5.5-flash-preview:free'
DRIVE_SCORE_PREFIX = journal_insights.DRIVE_SCORE_PREFIX
MIN_DRIVE_SCORE_KM = 5
LOCAL_SCORE_MODEL = 'Journal · 本地评估'
SUMMARY_SCOPES = ('state_summary', 'history_summary', 'charging_summary', 'weekly_digest')

STATE_INTERVAL = int(os.environ.get('AI_STATE_INTERVAL_SEC', '1800'))
HISTORY_INTERVAL = int(os.environ.get('AI_HISTORY_INTERVAL_SEC', '14400'))

_quota_lock = threading.Lock()
_quota_backoff = None
_gen_lock = threading.Lock()
_report_lock = threading.Lock()
_dingdong_lock = threading.Lock()
_dingdong_after = 0.0


def connect():
    c = psycopg.connect(
        host=os.environ.get('DATABASE_HOST', 'journal-db'),
        dbname=os.environ.get('DATABASE_NAME', 'journal'),
        user=os.environ['DATABASE_USER'],
        password=os.environ['DATABASE_PASS'],
        autocommit=True,
        row_factory=dict_row,
        connect_timeout=10,
    )
    c.execute("SET TIME ZONE 'UTC'")
    return c


def ensure_schema(c):
    c.execute('''
        CREATE TABLE IF NOT EXISTS ai_insights (
            scope_key TEXT PRIMARY KEY,
            car_id BIGINT NOT NULL DEFAULT 1,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            data_signature TEXT,
            model TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE ai_insights ADD COLUMN IF NOT EXISTS drive_score SMALLINT CHECK (drive_score BETWEEN 0 AND 100);
        ALTER TABLE ai_insights ADD COLUMN IF NOT EXISTS route_source TEXT;
        ALTER TABLE ai_insights ADD COLUMN IF NOT EXISTS drive_deductions TEXT;
        DO $grant$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='journal_reader') THEN
                IF NOT has_column_privilege('journal_reader','ai_insights','drive_deductions','SELECT')
                   OR NOT has_column_privilege('journal_reader','ai_insights','data_signature','SELECT') THEN
                    GRANT SELECT (scope_key, car_id, drive_score, drive_deductions, data_signature) ON ai_insights TO journal_reader;
                END IF;
            END IF;
        END;
        $grant$;
        CREATE TABLE IF NOT EXISTS ai_chat_messages (
            id BIGSERIAL PRIMARY KEY,
            car_id BIGINT NOT NULL DEFAULT 1,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE ai_chat_messages ADD COLUMN IF NOT EXISTS refs JSONB NOT NULL DEFAULT '[]';
        ALTER TABLE ai_chat_messages ADD COLUMN IF NOT EXISTS source TEXT;
        CREATE TABLE IF NOT EXISTS ai_quota_state (
            id INTEGER PRIMARY KEY CHECK(id=1),
            state JSONB NOT NULL DEFAULT '{}',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS ai_vehicle_todos (
            id BIGSERIAL PRIMARY KEY,
            car_id BIGINT NOT NULL,
            task_key TEXT NOT NULL,
            observed_at TIMESTAMPTZ NOT NULL,
            evidence JSONB NOT NULL,
            model TEXT NOT NULL,
            completed_at TIMESTAMPTZ,
            completion JSONB,
            completion_model TEXT,
            UNIQUE(car_id,task_key,observed_at)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS ai_vehicle_todos_one_open
            ON ai_vehicle_todos (car_id,task_key) WHERE completed_at IS NULL;
        INSERT INTO ai_quota_state(id, state) VALUES(1, '{}') ON CONFLICT DO NOTHING;
        ALTER TABLE drives ADD COLUMN IF NOT EXISTS custom_name TEXT;
        ALTER TABLE drives ADD COLUMN IF NOT EXISTS name_source TEXT;
        ALTER TABLE drives ADD COLUMN IF NOT EXISTS name_matched_drive_id BIGINT;
        ALTER TABLE drives ADD COLUMN IF NOT EXISTS name_updated_at TIMESTAMPTZ;
    ''')
    automation_engine.ensure_automation_schema(c)


def bj(dt):
    if dt is None:
        return None
    if isinstance(dt, (int, float)):
        dt = datetime.fromtimestamp(dt / 1000 if dt > 1e11 else dt, timezone.utc)
    elif isinstance(dt, str):
        dt = datetime.fromisoformat(dt.replace('Z', '+00:00'))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(ZONE).strftime('%Y-%m-%d %H:%M:%S')


def query_quota():
    if not OPEN_ROUTER_API_KEY:
        return {'available': False, 'quota_exceeded': True, 'reason': '未配置 OPEN_ROUTER_API_KEY'}
    with _quota_lock:
        if _quota_backoff and _quota_backoff['until'] > time.monotonic():
            return dict(_quota_backoff['quota'])
    return {'available': True, 'quota_exceeded': False}


def pause_openrouter(reason, headers, default_seconds):
    global _quota_backoff
    retry_after = headers.get('Retry-After', '')
    utc_now = datetime.now(timezone.utc)
    try:
        delay = int(retry_after)
    except ValueError:
        date = _parse_alert_dt(retry_after)
        delay = (date - utc_now).total_seconds() if date else default_seconds
    delay = max(1, min(86400, delay))
    recovery_at = datetime.fromtimestamp(utc_now.timestamp() + delay, timezone.utc).isoformat()
    quota = {'available': False, 'quota_exceeded': True, 'reason': reason, 'recovery_at': recovery_at}
    until = time.monotonic() + delay
    with _quota_lock:
        if not _quota_backoff or until > _quota_backoff['until']:
            _quota_backoff = {'quota': quota, 'until': until}
        return dict(_quota_backoff['quota'])


class QuotaError(Exception):
    def __init__(self, message, quota):
        super().__init__(message)
        self.quota = quota


class OpenRouterConnectionError(RuntimeError):
    pass


class OpenRouterProviderBusy(RuntimeError):
    def __init__(self, headers):
        super().__init__('OpenRouter 免费模型的上游额度暂不可用')
        self.headers = headers


def strip_thinking(text):
    if not text:
        return ''
    text = re.sub(r'<think>.*?</think>\s*', '', text, flags=re.S)
    text = re.sub(r'^<think>.*$', '', text, flags=re.S)
    return text.strip()


def check_openrouter_error(status, error, headers):
    metadata = error.get('metadata') or {}
    limit_source = metadata.get('limit_source') if isinstance(metadata, dict) else None
    if status == 429 and isinstance(limit_source, str) and limit_source.startswith('upstream_provider'):
        raise OpenRouterProviderBusy(headers)
    if status == 429:
        reason = 'OpenRouter 免费请求已被限流'
        raise QuotaError(reason, pause_openrouter(reason, headers, 300))
    if status == 503:
        reason = 'OpenRouter 免费模型暂时不可用'
        raise QuotaError(reason, pause_openrouter(reason, headers, 60))
    if status == 402:
        reason = 'OpenRouter 账户额度不足'
        raise QuotaError(reason, pause_openrouter(reason, headers, 1800))
    message = str(error.get('message') or '请求未完成')
    if OPEN_ROUTER_API_KEY:
        message = message.replace(OPEN_ROUTER_API_KEY, '[redacted]')
    raise RuntimeError(f'OpenRouter 请求失败 ({status}): {message[:180]}')


def call_openrouter(system_prompt, messages, max_tokens=900, drive_review=False):
    quota = query_quota()
    if quota.get('quota_exceeded'):
        raise QuotaError(quota['reason'], quota)

    budget = max(max_tokens, 1024)
    low_reasoning = {'effort': 'low', 'exclude': True}
    no_reasoning = {'enabled': False}
    if OPEN_ROUTER_MODEL == 'openrouter/free':
        if drive_review:
            attempts = ((FREE_NON_REASONING_MODEL, budget, no_reasoning),
                        (FREE_REASONING_MODEL, 3072, low_reasoning),
                        (FREE_SECONDARY_MODEL, 4096, None))
        else:
            attempts = ((OPEN_ROUTER_MODEL, max(budget, 1536), None),
                        (FREE_NON_REASONING_MODEL, budget, no_reasoning),
                        (FREE_REASONING_MODEL, 3072, low_reasoning))
        timeout = 16
    else:
        attempts = ((OPEN_ROUTER_MODEL, budget, low_reasoning), (OPEN_ROUTER_MODEL, budget * 2, low_reasoning))
        timeout = 23
    for index, (model, token_limit, reasoning) in enumerate(attempts):
        last = index == len(attempts) - 1
        try:
            text, reason, served_model = openrouter_completion(system_prompt, messages, model, token_limit, reasoning, timeout)
        except OpenRouterProviderBusy as error:
            if not last:
                continue
            raise QuotaError(str(error), pause_openrouter(str(error), error.headers, 60)) from error
        except OpenRouterConnectionError:
            if not last:
                continue
            raise
        if text and reason != 'length':
            return text, served_model
        if reason == 'content_filter':
            raise RuntimeError('OpenRouter 已过滤此回复，请调整输入后重试')
    if reason == 'length':
        raise RuntimeError('OpenRouter 的可用模型未能完成回复，请稍后重试')
    raise RuntimeError('OpenRouter 重试后仍未生成正文，请稍后重试')


def call_dingdong_local(system_prompt, messages, max_tokens=160, timeout=25):
    payload = {
        'model': DINGDONG_LLM_MODEL,
        'max_tokens': max_tokens,
        'temperature': 0.4,
        'messages': [{'role': 'system', 'content': system_prompt}, *messages],
    }
    headers = {'Content-Type': 'application/json'}
    if DINGDONG_LLM_API_KEY:
        headers['Authorization'] = f'Bearer {DINGDONG_LLM_API_KEY}'
    request = urllib.request.Request(
        f'{DINGDONG_LLM_BASE}/chat/completions',
        data=json.dumps(payload).encode('utf-8'),
        headers=headers,
        method='POST',
    )
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request, timeout=timeout) as response:
            data = json.load(response)
    except (urllib.error.URLError, TimeoutError, ValueError, OSError) as error:
        raise RuntimeError(f'本地模型连接失败: {error}') from error

    if not isinstance(data, dict):
        raise RuntimeError('本地模型返回了无效响应')
    for choice in data.get('choices') or []:
        if not isinstance(choice, dict):
            continue
        message = choice.get('message') or {}
        content = message.get('content') if isinstance(message, dict) else None
        text = strip_thinking(content) if isinstance(content, str) else ''
        if text:
            return text, data.get('model') or DINGDONG_LLM_MODEL
    raise RuntimeError('本地模型未生成有效内容')


def dingdong_note(context):
    global _dingdong_after
    use_local = bool(DINGDONG_LLM_BASE and DINGDONG_LLM_MODEL)
    can_openrouter = bool(
        OPEN_ROUTER_API_KEY
        and (OPEN_ROUTER_MODEL == 'openrouter/free' or OPEN_ROUTER_MODEL.endswith(':free'))
    )
    if not use_local and not can_openrouter:
        return {'error': 'ai_unavailable'}, 503
    if not isinstance(context, dict) or not (
        context.get('battery_percent') is not None or context.get('tires') or context.get('charge_state')
    ):
        return {'error': 'vehicle_data_pending'}, 409
    if not _dingdong_lock.acquire(blocking=False):
        return {'error': 'ai_busy'}, 429
    try:
        if time.monotonic() < _dingdong_after:
            return {'error': 'ai_busy'}, 429
        _dingdong_after = time.monotonic() + (8 if use_local else 90)
        prompt = (
            '你是 TeslaDingdong 特斯拉助手。车辆已挂 P 挡。依据输入数据给一句 40 字内的简体中文出发前建议。'
            '只用当前数据，空值代表未知。不要诊断故障，不要猜路况、限速或续航，不要保证安全。'
            '胎压目标仅作参考，轻微偏差不称为异常。若无明确行动，简短描述已读到的有效信息。'
            '只输出自然语言一句，不用标题、列表或 Markdown。'
        )
        user_msg = [{'role': 'user', 'content': json.dumps(context, ensure_ascii=False)}]
        source = '本地 AI' if use_local else 'OpenRouter'
        if use_local:
            try:
                text, _ = call_dingdong_local(prompt, user_msg)
            except RuntimeError as error:
                print(f'Dingdong local LLM failed: {error}', flush=True)
                if not can_openrouter:
                    return {'error': 'ai_unavailable'}, 503
                _dingdong_after = time.monotonic() + 90
                source = 'OpenRouter'
                text, _ = call_openrouter(prompt, user_msg)
        else:
            text, _ = call_openrouter(prompt, user_msg)
        text = ' '.join(text.split()).strip(' "\'*#-')
        if not text:
            return {'error': 'ai_unavailable'}, 503
        return {'advice': text[:76], 'source': source}, 200
    except QuotaError:
        return {'error': 'ai_busy'}, 429
    except RuntimeError:
        return {'error': 'ai_unavailable'}, 503
    finally:
        _dingdong_lock.release()


def openrouter_completion(system_prompt, messages, model, token_limit, reasoning, timeout):
    payload = {
        'model': model,
        'max_tokens': token_limit,
        'messages': [{'role': 'system', 'content': system_prompt}, *messages],
    }
    if reasoning is not None:
        payload['reasoning'] = reasoning
    request = urllib.request.Request(
        f'{OPEN_ROUTER_BASE}/chat/completions',
        data=json.dumps(payload).encode('utf-8'),
        headers={'Authorization': f'Bearer {OPEN_ROUTER_API_KEY}', 'Content-Type': 'application/json'},
        method='POST',
    )
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request, timeout=timeout) as response:
            data = json.load(response)
            headers = response.headers
    except urllib.error.HTTPError as error:
        with error:
            try:
                detail = json.load(error).get('error') or {}
            except (ValueError, AttributeError):
                detail = {}
            check_openrouter_error(error.code, detail if isinstance(detail, dict) else {}, error.headers)
    except (urllib.error.URLError, TimeoutError) as error:
        raise OpenRouterConnectionError('OpenRouter 连接失败，请稍后重试') from error
    except ValueError as error:
        raise RuntimeError('OpenRouter 返回了无效的响应') from error

    if not isinstance(data, dict):
        raise RuntimeError('OpenRouter 返回了无效的响应')
    error = data.get('error')
    if isinstance(error, dict):
        check_openrouter_error(error.get('code', 502), error, headers)
    served_model = data.get('model') or model
    reasons = []
    for choice in data.get('choices') or []:
        if not isinstance(choice, dict):
            continue
        error = choice.get('error')
        if isinstance(error, dict):
            check_openrouter_error(error.get('code', 502), error, headers)
        reason = choice.get('finish_reason')
        reasons.append(reason)
        message = choice.get('message') or {}
        content = message.get('content') if isinstance(message, dict) else None
        if isinstance(content, list):
            content = ''.join(part['text'] for part in content
                              if isinstance(part, dict) and part.get('type') in ('text', 'output_text')
                              and isinstance(part.get('text'), str))
        text = strip_thinking(content) if isinstance(content, str) else ''
        if text and reason not in ('length', 'content_filter', 'error', 'tool_calls'):
            return text, reason, served_model
    reason = next((reason for reason in ('content_filter', 'length') if reason in reasons), None)
    if reason == 'length':
        usage = data.get('usage') or {}
        print(f'OpenRouter output truncated: model={served_model}, completion_tokens={usage.get("completion_tokens")}', flush=True)
    return '', reason, served_model


def _parse_alert_dt(val):
    if not val:
        return None
    if isinstance(val, datetime):
        dt_val = val.replace(tzinfo=timezone.utc) if val.tzinfo is None else val.astimezone(timezone.utc)
        return dt_val if dt_val.year >= 2000 else None
    s = str(val).strip()
    if not s:
        return None
    try:
        dt_val = datetime.fromisoformat(s.replace('Z', '+00:00'))
        dt_val = dt_val.replace(tzinfo=timezone.utc) if dt_val.tzinfo is None else dt_val.astimezone(timezone.utc)
        return dt_val if dt_val.year >= 2000 else None
    except ValueError:
        pass
    try:
        dt_val = parsedate_to_datetime(s).astimezone(timezone.utc)
        return dt_val if dt_val.year >= 2000 else None
    except (ValueError, TypeError):
        return None


def recent_alerts(c, car_id, limit=20):
    tel_map = {}
    trows = c.execute(
        "SELECT payload, max(received_at) AS received_at FROM raw_responses "
        "WHERE car_id=%s AND endpoint='fleet_telemetry_alerts' GROUP BY payload ORDER BY received_at DESC LIMIT 1000",
        (car_id,),
    ).fetchall()
    for tr in trows:
        p = tr['payload'] if isinstance(tr['payload'], dict) else {}
        sub = str(p.get('sub') or '').split('/')[0]
        if not sub:
            continue
        raw_pl = p.get('payload')
        entries = raw_pl if isinstance(raw_pl, list) else ([raw_pl] if isinstance(raw_pl, dict) else [])
        for ap in entries:
            if not isinstance(ap, dict):
                continue
            started = _parse_alert_dt(ap.get('StartedAt'))
            if started is None:
                continue
            ended = _parse_alert_dt(ap.get('EndedAt'))
            auds = {str(x).strip().lower() for x in (ap.get('Audiences') or []) if str(x).strip()}
            key = (sub, int(started.timestamp()))
            cur = tel_map.get(key)
            if cur:
                if ended and (cur['ended_at'] is None or ended > cur['ended_at']):
                    cur['ended_at'] = ended
                cur['audiences'] = sorted(set(cur['audiences']) | auds)
            else:
                tel_map[key] = {'name': sub, 'user_text': sub, 'audiences': sorted(auds), 'time': started, 'ended_at': ended}

    extra = []
    seen_ra = set()
    row = c.execute(
        "SELECT value, received_at FROM field_values WHERE car_id=%s AND endpoint='recent_alerts' AND path='recent_alerts'",
        (car_id,),
    ).fetchone()
    if row and isinstance(row['value'], list):
        for a in row['value']:
            if not isinstance(a, dict):
                continue
            name = str(a.get('name') or '')
            if not name:
                continue
            ra_time = _parse_alert_dt(a.get('time'))
            raw_text = a.get('user_text') or name
            auds = sorted({str(x).strip().lower() for x in (a.get('audiences') or []) if str(x).strip()})
            matched = False
            if ra_time:
                ra_ts = ra_time.timestamp()
                for item in tel_map.values():
                    if item['name'] != name:
                        continue
                    cmp_ts = (item['ended_at'] or item['time']).timestamp()
                    if abs(cmp_ts - ra_ts) <= 15 or abs(item['time'].timestamp() - ra_ts) <= 15:
                        item['user_text'] = raw_text
                        item['audiences'] = sorted(set(item['audiences']) | set(auds))
                        matched = True
                        break
            if matched:
                continue
            rkey = (name, int(ra_time.timestamp()) if ra_time else str(a.get('time') or ''))
            if rkey in seen_ra:
                continue
            seen_ra.add(rkey)
            extra.append({'name': name, 'user_text': raw_text, 'audiences': auds, 'time': ra_time or row['received_at'], 'ended_at': ra_time})

    items = list(tel_map.values()) + extra
    for it in items:
        it['ended_bj'] = bj(it['ended_at']) if it.get('ended_at') else None
    items.sort(key=lambda x: x['time'].timestamp() if hasattr(x['time'], 'timestamp') else 0, reverse=True)
    return items[:limit]


def vehicle_context(c, car_id):
    car = c.execute('SELECT id, name, model, marketing_name, trim_badging, right(vin,6) AS vin_suffix FROM cars WHERE id=%s', (car_id,)).fetchone()
    latest = c.execute('SELECT * FROM positions WHERE car_id=%s ORDER BY date DESC, id DESC LIMIT 1', (car_id,)).fetchone()
    state = c.execute('SELECT * FROM states WHERE car_id=%s ORDER BY start_date DESC, id DESC LIMIT 1', (car_id,)).fetchone()
    drive_tot = c.execute('SELECT count(*) AS n, COALESCE(sum(distance),0) AS km, COALESCE(sum(duration_min),0) AS mins, max(speed_max) AS max_speed FROM drives WHERE car_id=%s', (car_id,)).fetchone()
    chg_tot = c.execute('SELECT count(*) AS n, COALESCE(sum(charge_energy_added),0) AS kwh, sum(cost) AS cost FROM charging_processes WHERE car_id=%s', (car_id,)).fetchone()
    drives = c.execute(
        '''SELECT d.id, d.start_date, d.end_date, d.distance, d.duration_min, d.speed_max, d.power_max, d.power_min,
                  d.start_rated_range_km, d.end_rated_range_km, d.outside_temp_avg, d.inside_temp_avg,
                  COALESCE(ga.name, a.display_name) AS start_location, COALESCE(gb.name, b.display_name) AS end_location
           FROM drives d
           LEFT JOIN addresses a ON a.id=d.start_address_id LEFT JOIN addresses b ON b.id=d.end_address_id
           LEFT JOIN geofences ga ON ga.id=d.start_geofence_id LEFT JOIN geofences gb ON gb.id=d.end_geofence_id
           WHERE d.car_id=%s ORDER BY d.start_date DESC LIMIT 10''',
        (car_id,),
    ).fetchall()
    charges = c.execute(
        '''SELECT q.id, q.start_date, q.end_date, q.start_battery_level, q.end_battery_level, q.charge_energy_added, q.duration_min, q.cost,
                  COALESCE(g.name, a.display_name) AS location
           FROM charging_processes q
           LEFT JOIN addresses a ON a.id=q.address_id LEFT JOIN geofences g ON g.id=q.geofence_id
           WHERE q.car_id=%s ORDER BY q.start_date DESC LIMIT 10''',
        (car_id,),
    ).fetchall()
    updates = c.execute('SELECT version, start_date FROM updates WHERE car_id=%s ORDER BY start_date DESC LIMIT 5', (car_id,)).fetchall()
    alerts = recent_alerts(c, car_id, 15)
    health = c.execute('SELECT component, state, heartbeat FROM collector_health ORDER BY component').fetchall()
    fv_rows = c.execute(
        "SELECT endpoint, path, value FROM field_values WHERE car_id=%s AND endpoint IN ('fleet_telemetry','vehicle_data') "
        "AND path = ANY(%s)",
        (car_id, [
            'Gear', 'Locked', 'SentryMode', 'DetailedChargeState', 'ChargeLimitSoc', 'ChargePortDoorOpen',
            'EnergyRemaining', 'PackVoltage', 'HvacPower', 'Version',
            'BrickVoltageMax', 'BrickVoltageMin', 'ModuleTempMax', 'ModuleTempMin',
            'TpmsPressureFl', 'TpmsPressureFr', 'TpmsPressureRl', 'TpmsPressureRr',
            'vehicle_state.locked', 'vehicle_state.sentry_mode', 'charge_state.charge_limit_soc',
            'vehicle_state.dashcam_state', 'vehicle_state.media_info.now_playing_title', 'vehicle_state.media_info.now_playing_artist',
            'climate_state.driver_temp_setting', 'vehicle_config.trim_badging', 'vehicle_config.driver_assist',
        ]),
    ).fetchall()
    live_ft = {}
    for r in fv_rows:
        if r['endpoint'] == 'fleet_telemetry' or r['path'] not in live_ft:
            live_ft[r['path']] = r['value']
    bmax = live_ft.get('BrickVoltageMax')
    bmin = live_ft.get('BrickVoltageMin')
    bdiff = round(abs(float(bmax) - float(bmin)) * 1000, 1) if (bmax is not None and bmin is not None) else None
    return {
        'now_bj': bj(datetime.now(timezone.utc)),
        'car': car,
        'latest_snapshot': {
            'time_bj': bj(latest['date']) if latest else None,
            'battery_level': latest.get('battery_level') if latest else None,
            'rated_range_km': latest.get('rated_battery_range_km') if latest else None,
            'odometer_km': latest.get('odometer') if latest else None,
            'outside_temp': latest.get('outside_temp') if latest else None,
            'inside_temp': latest.get('inside_temp') if latest else None,
            'speed_kmh': latest.get('speed') if latest else None,
            'tpms_bar': [
                live_ft.get('TpmsPressureFl') if live_ft.get('TpmsPressureFl') is not None else (latest.get('tpms_pressure_fl') if latest else None),
                live_ft.get('TpmsPressureFr') if live_ft.get('TpmsPressureFr') is not None else (latest.get('tpms_pressure_fr') if latest else None),
                live_ft.get('TpmsPressureRl') if live_ft.get('TpmsPressureRl') is not None else (latest.get('tpms_pressure_rl') if latest else None),
                live_ft.get('TpmsPressureRr') if live_ft.get('TpmsPressureRr') is not None else (latest.get('tpms_pressure_rr') if latest else None),
            ],
            'gear': live_ft.get('Gear'),
            'locked': live_ft.get('Locked') if 'Locked' in live_ft else live_ft.get('vehicle_state.locked'),
            'sentry': live_ft.get('SentryMode') if 'SentryMode' in live_ft else live_ft.get('vehicle_state.sentry_mode'),
            'charge_limit_soc': live_ft.get('ChargeLimitSoc') or live_ft.get('charge_state.charge_limit_soc'),
            'energy_remaining_kwh': live_ft.get('EnergyRemaining'),
            'pack_voltage_v': live_ft.get('PackVoltage'),
            'brick_diff_mv': bdiff,
            'module_temp_c': [live_ft.get('ModuleTempMin'), live_ft.get('ModuleTempMax')],
            'dashcam_state': live_ft.get('vehicle_state.dashcam_state'),
            'driver_assist': live_ft.get('vehicle_config.driver_assist'),
            'version': live_ft.get('Version'),
        },
        'vehicle_state': {'state': state.get('state') if state else None, 'since_bj': bj(state.get('start_date')) if state else None},
        'totals': {'drives': drive_tot, 'charging': chg_tot},
        'recent_drives': [{**d, 'start_bj': bj(d['start_date']), 'end_bj': bj(d['end_date'])} for d in drives],
        'recent_charging': [{**q, 'start_bj': bj(q['start_date']), 'end_bj': bj(q['end_date'])} for q in charges],
        'updates': [{**u, 'start_bj': bj(u['start_date'])} for u in updates],
        'recent_alerts': [{**a, 'time_bj': bj(a['time'])} for a in alerts],
        'collector_health': [{**h, 'heartbeat_bj': bj(h['heartbeat'])} for h in health],
    }


def scope_spec(c, car_id, scope_key):
    ctx = vehicle_context(c, car_id)
    fmt_rule = (
        '严格按以下规范 Markdown 模板输出，禁止任何开头寒暄或多余解释：\n'
        '> **核心结论**：用 1 句话点明最关键结论与核心数值（加粗重点数字）。\n\n'
        '### 关键数据与发现\n'
        '- **维度**：1-3 条精炼客观事实，每条 ≤ 24 字。\n\n'
        '### 分级建议\n'
        '输出 2-3 条可执行建议，每条必须以标签之一开头：`[优先处理]`（故障/安全/紧急补能）、`[优化建议]`（效率/习惯优化）、`[养护建议]`（电池/日常保养）、`[参考策略]`（低优/常规观察）：\n'
        '- **[标签]** 具体建议内容，每条 ≤ 28 字。'
    )
    if scope_key == 'state_summary':
        sig = f"v4|{ctx['latest_snapshot']['time_bj']}|{ctx['vehicle_state']['state']}|{len(ctx['recent_alerts'])}"
        prompt = (
            f'分析当前车辆状态（总字数 ≤ 180 字）。{fmt_rule}\n\n'
            + json.dumps({
                'now_bj': ctx['now_bj'],
                'car': ctx['car'],
                'latest_snapshot': ctx['latest_snapshot'],
                'vehicle_state': ctx['vehicle_state'],
                'recent_alerts': ctx['recent_alerts'][:8],
            }, default=str, ensure_ascii=False)
        )
        return '当前车辆状态总结与建议', prompt, sig, STATE_INTERVAL

    if scope_key == 'history_summary':
        sig = f"v4|{ctx['totals']['drives']['n']}|{ctx['totals']['drives']['km']}|{ctx['totals']['charging']['n']}|{len(ctx['updates'])}|{len(ctx['recent_alerts'])}"
        prompt = (
            f'总结车辆历史用车画像、驾驶/能耗规律与同类告警归纳（总字数 ≤ 200 字，禁止流水账）。{fmt_rule}\n\n'
            + json.dumps(ctx, default=str, ensure_ascii=False)
        )
        return '车辆历史情况总结与建议', prompt, sig, HISTORY_INTERVAL

    if scope_key == 'charging_summary':
        chg_alerts = [a for a in ctx['recent_alerts'] if a['name'].startswith('CP_') or 'charg' in (a['user_text'] or '').lower()]
        sig = f"v4|{ctx['totals']['charging']['n']}|{ctx['totals']['charging']['kwh']}|{len(chg_alerts)}|{ctx['latest_snapshot']['battery_level']}"
        prompt = (
            f'总结充电记录（若暂无充电会话需明确说明）、当前电量/电芯压差与 `CP_` 告警规律（总字数 ≤ 170 字）。{fmt_rule}\n\n'
            + json.dumps({
                'totals_charging': ctx['totals']['charging'],
                'recent_charging': ctx['recent_charging'],
                'latest_snapshot': ctx['latest_snapshot'],
                'charging_alerts': chg_alerts,
            }, default=str, ensure_ascii=False)
        )
        return '充电历史与养护建议', prompt, sig, HISTORY_INTERVAL

    if scope_key.startswith('charge:'):
        cid = int(scope_key.split(':', 1)[1])
        chg = c.execute(
            '''SELECT q.*, COALESCE(g.name, a.display_name) AS location
               FROM charging_processes q
               LEFT JOIN addresses a ON a.id=q.address_id LEFT JOIN geofences g ON g.id=q.geofence_id
               WHERE q.id=%s AND q.car_id=%s''',
            (cid, car_id),
        ).fetchone()
        if not chg:
            raise ValueError('未找到该充电记录')
        rows = c.execute('SELECT date, battery_level, charger_power, charger_voltage, charger_actual_current, charge_energy_added, outside_temp FROM charges WHERE charging_process_id=%s ORDER BY date', (cid,)).fetchall()
        sampled = rows[::max(1, len(rows) // 20)] if rows else []
        sig = f"v4|{chg['end_date']}|{chg['charge_energy_added']}|{len(rows)}"
        prompt = (
            f'针对充电 #{cid} 输出规范复盘（总字数 ≤ 160 字，覆盖地点、起止电量、充入量、时长、峰值功率与养护建议）。{fmt_rule}\n\n'
            + json.dumps({
                'charge': {**chg, 'start_bj': bj(chg['start_date']), 'end_bj': bj(chg['end_date'])},
                'samples': [{**r, 'time_bj': bj(r['date'])} for r in sampled],
            }, default=str, ensure_ascii=False)
        )
        return f'充电 #{cid} AI 总结与建议', prompt, sig, 86400 * 30

    if scope_key == 'weekly_digest':
        wk = c.execute(
            "SELECT count(*) AS drives, COALESCE(sum(distance),0) AS km, COALESCE(sum(duration_min),0) AS mins, max(speed_max) AS max_speed "
            "FROM drives WHERE car_id=%s AND start_date >= now() - interval '7 days'",
            (car_id,),
        ).fetchone()
        wk_chg = c.execute(
            "SELECT count(*) AS sessions, COALESCE(sum(charge_energy_added),0) AS kwh FROM charging_processes WHERE car_id=%s AND start_date >= now() - interval '7 days'",
            (car_id,),
        ).fetchone()
        sig = f"v4|{wk['drives']}|{wk['km']}|{wk_chg['sessions']}|{ctx['latest_snapshot'].get('brick_diff_mv')}|{len(ctx['recent_alerts'])}"
        prompt = (
            f'输出本周驾驶与能耗简报（总字数 ≤ 190 字，覆盖本周里程/时长/极速/充入电量、电芯压差与胎压安全、下周优化）。{fmt_rule}\n\n'
            + json.dumps({
                'week_drives': wk,
                'week_charging': wk_chg,
                'latest_snapshot': ctx['latest_snapshot'],
                'recent_alerts': ctx['recent_alerts'][:8],
            }, default=str, ensure_ascii=False)
        )
        return '本周驾驶与能耗简报', prompt, sig, HISTORY_INTERVAL

    raise ValueError('不支持的分析类型')


def drive_evidence(drive, rows):
    """Score only when both independent dimensions have enough observed data."""
    start_at, end_at = drive.get('start_date'), drive.get('end_date')
    duration = (end_at - start_at).total_seconds() if start_at and end_at else 0
    distance = float(drive.get('distance') or 0)
    rows = [p for p in rows if (not start_at or p['date'] >= start_at)
            and (not end_at or p['date'] <= end_at)]
    speeds = [p for p in rows if p['fresh_speed'] and p['speed'] is not None
              and 0 <= p['speed'] <= 300]
    intervals, observed = [], 0
    for a, b in zip(speeds, speeds[1:]):
        gap = (b['date'] - a['date']).total_seconds()
        if 1 <= gap <= 15:
            observed += gap
            if max(a['speed'], b['speed']) > 0:
                intervals.append((a, b, gap))
    coverage = min(1.0, observed / duration) if duration > 0 else 0
    smooth_supported = len(intervals) >= 5 and coverage >= .4

    pedal_times = []
    for row in rows:
        try:
            pedal = float(row.get('pedal'))
        except (TypeError, ValueError):
            continue
        if 95 <= pedal <= 100:
            pedal_times.append((row['date'], pedal))

    events = {'强减速': [], '急加速': [], '接近全油门': [
        (at, at, pedal, f'油门踏板 {pedal:g}%') for at, pedal in pedal_times
    ]}
    for a, b, gap in intervals:
        label, rate = journal_insights.speed_change(a['speed'], b['speed'], gap)
        if not label:
            continue
        if label == '急加速':
            i = bisect_left(pedal_times, (a['date'] - timedelta(seconds=3),))
            if i < len(pedal_times) and pedal_times[i][0] <= b['date'] + timedelta(seconds=3):
                continue
        evidence = f"{a['speed']:.0f}→{b['speed']:.0f} km/h（{gap:.1f} 秒，平均 {abs(rate):.1f} m/s²）"
        events[label].append((a['date'], b['date'], abs(rate), evidence))

    reasons, counts, missing = [], {}, []
    remaining = 60
    # Keep the short-trip weights. For longer journeys compare events per 20 km.
    weight = 20 / max(20, distance)
    for label, per_event in (('接近全油门', 8), ('强减速', 5), ('急加速', 5)):
        samples = events[label]
        count = 0
        last_end = None
        for start, end, _, _ in samples:
            if last_end is None or start > last_end + timedelta(seconds=3):
                count += 1
            last_end = end
        counts[label] = count
        if not count:
            continue
        deduction = min(remaining, max(1, math.floor(count * per_event * weight + .5)))
        if deduction:
            peak = max(samples, key=lambda event: event[2])
            scale = f'，按 20/{distance:.2f} km 折算' if weight < 1 else ''
            reasons.append(f'{label} {count} 次（{bj(peak[0])}，{peak[3]}），每次 {per_event} 分{scale}，扣 {deduction} 分。')
            remaining -= deduction

    achievement = None
    start_range, end_range = drive['start_rated_range_km'], drive['end_rated_range_km']
    if (not drive.get('charging_overlap') and start_range is not None and end_range is not None
            and start_range > end_range >= 0):
        consumed = float(start_range) - float(end_range)
        if consumed > 0:
            achievement = round(distance / consumed * 100, 1)
    efficiency_deduction = 0
    if achievement is not None and achievement < 100:
        efficiency_deduction = min(40, max(1, round((100 - achievement) * .4)))
        reasons.append(f'表显达成率 {achievement:.1f}%（行驶 {distance:.2f} km，表显消耗 {consumed:.2f} km），扣 {efficiency_deduction} 分。')

    if distance < MIN_DRIVE_SCORE_KM or not end_at:
        missing.append('仅为已结束且至少 5 公里的行程评分')
    if not smooth_supported:
        missing.append('需至少 5 组移动车速，连续车速采样覆盖至少 40%')
    if drive.get('charging_overlap'):
        missing.append('行程与充电记录重叠，表显变化无法归属')
    elif achievement is None:
        missing.append('起终点表显里程缺失或未下降')
    return {
        'score': None if missing else 40 + remaining - efficiency_deduction,
        'deductions': [] if missing else reasons,
        'missing': missing,
        'events': counts,
        'distance_km': round(distance, 2),
        'speed_coverage_pct': round(coverage * 100, 1),
        'effective_speed_intervals': len(intervals),
        'smooth_data_sufficient': smooth_supported,
        'rated_range_achievement_pct': achievement,
    }


def drive_insight_spec(c, car_id, scope_key):
    did = int(scope_key.split(':', 1)[1])
    drive = c.execute(f'''
        SELECT d.start_date,d.end_date,d.distance,d.start_rated_range_km,d.end_rated_range_km,
               {journal_insights.CHARGING_OVERLAP} AS charging_overlap
        FROM drives d WHERE d.id=%s AND d.car_id=%s
    ''', (did, car_id)).fetchone()
    if not drive:
        raise ValueError('未找到该行程')
    if drive['end_date'] is None or (drive['distance'] or 0) < MIN_DRIVE_SCORE_KM:
        raise ValueError('仅为已结束且至少 5 公里的行程评分')
    rows = c.execute('''
        SELECT p.date,p.speed,
               p.source IN ('fleet_api','teslamate_import')
                 OR (p.source='fleet_telemetry' AND jsonb_typeof(r.payload->'VehicleSpeed') IN ('number','string')) AS fresh_speed,
               CASE WHEN p.source='fleet_telemetry' THEN r.payload->>'PedalPosition' END AS pedal
        FROM positions p LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
        WHERE p.car_id=%s AND p.drive_id=%s ORDER BY p.date,p.id
    ''', (car_id, did)).fetchall()
    evidence = drive_evidence(drive, rows)
    prompt = json.dumps(evidence, ensure_ascii=False, separators=(',', ':'))
    sig = DRIVE_SCORE_PREFIX + hashlib.sha256(prompt.encode()).hexdigest()
    return f'行程 #{did} AI 总结与建议', evidence, sig, evidence['score'], '\n'.join(evidence['deductions']) or None


def _drive_note(evidence):
    text = (f"车速采样覆盖 {evidence['speed_coverage_pct']:.1f}%，"
            f"有效移动区间 {evidence['effective_speed_intervals']} 组。")
    if evidence['missing']:
        return text + '、'.join(evidence['missing']) + '，本次暂不评分。'
    return text + f"表显达成率 {evidence['rated_range_achievement_pct']:.1f}%。"


def _cache_keys(car_id, scope):
    """Read both naming schemes for this vehicle, including old single-car caches."""
    if scope in SUMMARY_SCOPES:
        return [scope, f'car:{car_id}:{scope}']
    return [scope]


def _cached_insight(c, car_id, scope):
    return c.execute('''
        SELECT * FROM ai_insights WHERE car_id=%s AND scope_key=ANY(%s)
        ORDER BY updated_at DESC,scope_key DESC LIMIT 1
    ''', (car_id, _cache_keys(car_id, scope))).fetchone()


def _public_insight(row, **extra):
    """Keep a storage-only car prefix out of the public API."""
    key = row['scope_key']
    suffix = key.removeprefix(f"car:{row['car_id']}:")
    return {**row, 'scope_key': suffix if suffix in SUMMARY_SCOPES else key,
            'updated_bj': bj(row['updated_at']), **extra}


def _save_insight(c, car_id, scope, previous, values):
    keys = _cache_keys(car_id, scope)
    if scope in SUMMARY_SCOPES:
        # Keep the key that belongs to this vehicle. On a fresh installation
        # only the first car can claim an unqualified legacy key.
        if previous:
            keys = [previous['scope_key']]
        elif c.execute('SELECT 1 FROM cars WHERE id<%s LIMIT 1', (car_id,)).fetchone():
            keys = keys[1:]
    for key in keys:
        # The unqualified key can already belong to a different car after an
        # import. PostgreSQL returns no row in that case; try the scoped key.
        saved = c.execute('''
            INSERT INTO ai_insights(scope_key, car_id, title, content, data_signature, model,
                                    drive_score, route_source, drive_deductions, updated_at)
            VALUES(%s, %s, %s, %s, %s, %s, %s, %s, %s, now())
            ON CONFLICT(scope_key) DO UPDATE SET title=excluded.title, content=excluded.content,
                data_signature=excluded.data_signature, model=excluded.model, drive_score=excluded.drive_score,
                route_source=excluded.route_source, drive_deductions=excluded.drive_deductions, updated_at=now()
            WHERE ai_insights.car_id=excluded.car_id
            RETURNING *
        ''', (key, car_id, *values)).fetchone()
        if saved:
            return saved
    raise ValueError('分析记录所属车辆不匹配')


def overview_insights(c, car_id):
    keys = [key for scope in SUMMARY_SCOPES for key in _cache_keys(car_id, scope)]
    summaries = {scope: None for scope in SUMMARY_SCOPES}
    for row in c.execute('''
        SELECT * FROM ai_insights WHERE car_id=%s AND scope_key=ANY(%s)
        ORDER BY updated_at DESC,scope_key DESC
    ''', (car_id, keys)):
        item = _public_insight(row)
        if summaries[item['scope_key']] is None:
            summaries[item['scope_key']] = item
    # Cache writes, rescoring and manual refreshes never change event order.
    drives = c.execute('''
        SELECT i.* FROM drives d JOIN ai_insights i
          ON i.car_id=d.car_id AND i.scope_key='drive:'||d.id
        WHERE d.car_id=%s AND d.end_date IS NOT NULL AND d.distance>=%s
          AND i.data_signature LIKE %s
        ORDER BY d.start_date DESC NULLS LAST,d.id DESC LIMIT 5
    ''', (car_id, MIN_DRIVE_SCORE_KM, DRIVE_SCORE_PREFIX + '%'))
    charges = c.execute('''
        SELECT i.* FROM charging_processes ch JOIN ai_insights i
          ON i.car_id=ch.car_id AND i.scope_key='charge:'||ch.id
        WHERE ch.car_id=%s ORDER BY ch.start_date DESC NULLS LAST,ch.id DESC LIMIT 5
    ''', (car_id,))
    return {**summaries, 'drive_insights': [_public_insight(row) for row in drives],
            'charge_insights': [_public_insight(row) for row in charges]}


def generate_insight(c, car_id, scope_key, force=False, *, local_only=False):
    is_drive = scope_key.startswith('drive:')
    is_report = scope_key.startswith('report:')
    drive_score = route_source = drive_deductions = None
    if is_drive:
        title, evidence, sig, drive_score, drive_deductions = drive_insight_spec(c, car_id, scope_key)
        route_source = 'vehicle'
        max_age = 86400 * 30
    elif is_report:
        with c.transaction():
            c.execute("SET TRANSACTION READ ONLY")
            c.execute("SET LOCAL statement_timeout='15s'")
            title, prompt, sig, language = journal_insights.report_spec(c, car_id, scope_key)
        # Only regenerate when the underlying statistics have changed.
        force, max_age = False, math.inf
    else:
        title, prompt, sig, max_age = scope_spec(c, car_id, scope_key)
    row = _cached_insight(c, car_id, scope_key)
    if not force and row:
        age = (datetime.now(timezone.utc) - row['updated_at']).total_seconds()
        if row['data_signature'] == sig and age < max_age:
            return _public_insight(row, cached=True)

    system = (
        '你是高效精炼的 Tesla Model 3 中文 AI 车务顾问。风格要求：\n'
        '1. 极度简洁、抓住重点，直给结论与可执行建议，严禁铺垫寒暄、严禁空话套话。\n'
        '2. 严格基于真实数据，不编造未记录指标，重要数值加粗。\n'
        '3. 严格按模板分段输出：`> **核心结论**：...`、`### 关键数据与发现`、`### 分级建议`，建议条目前必须使用 `[优先处理]`、`[优化建议]`、`[养护建议]`、`[参考策略]` 之一标记，不输出思考过程。'
    )
    max_tok = 380 if scope_key in SUMMARY_SCOPES else 320
    if is_drive:
        system = (
            '用中文简评这次行程的驾驶平顺度和表显达成率，最多两句、合计不超过120字。'
            '分数和扣分依据由系统计算，页面已单独展示。只根据这些数据给出一条简短建议。'
            '缺失或采样不足的指标只说明证据有限。强减速只描述车速变化，不推断是否踩刹车或驾驶责任。'
            'energy 仅是采样覆盖时段的电池放电、回充与净耗电估算，未参与评分，禁止外推全程或重复扣分。'
        )
        if not local_only and drive_score is not None:
            power = journal_insights.trip_energy(c, car_id, int(scope_key.split(':')[1]))
            prompt = json.dumps({**evidence, 'energy': power}, ensure_ascii=False, default=str)
    if is_report:
        if not journal_insights.free_model(OPEN_ROUTER_MODEL):
            raise ValueError('用车报告仅使用免费模型')
        system = journal_insights.report_prompt(language)
    if is_drive and (local_only or drive_score is None):
        text, model = _drive_note(evidence), LOCAL_SCORE_MODEL
    else:
        text, model = call_openrouter(system, [{'role': 'user', 'content': prompt}], max_tokens=max_tok,
                                      drive_review=is_drive)
        if is_drive:
            text = _drive_note(evidence) + '\n\n' + text
    with _gen_lock:
        current = _cached_insight(c, car_id, scope_key)
        if current and (not row or current['updated_at'] != row['updated_at']):
            return _public_insight(current, cached=True)
        saved = _save_insight(c, car_id, scope_key, row,
                              (title, text, sig, model, drive_score, route_source, drive_deductions))
    return _public_insight(saved, cached=False)


def backfill_drive_scores(c, batch=128):
    """Keep local scores available independently of OpenRouter and its quotas."""
    pending = c.execute('''
        SELECT d.id,d.car_id FROM drives d
        LEFT JOIN ai_insights i ON i.car_id=d.car_id AND i.scope_key='drive:'||d.id
        WHERE d.end_date IS NOT NULL AND d.distance >= %s
          AND (i.data_signature IS NULL OR i.data_signature NOT LIKE %s)
        ORDER BY d.end_date DESC, d.id DESC LIMIT %s
    ''', (MIN_DRIVE_SCORE_KM, DRIVE_SCORE_PREFIX + '%', batch)).fetchall()
    for row in pending:
        generate_insight(c, row['car_id'], f"drive:{row['id']}", local_only=True)
    return len(pending)


def record_quota_state(c, quota):
    c.execute('UPDATE ai_quota_state SET state=%s, updated_at=now() WHERE id=1', (Jsonb(quota),))


def scheduler_loop():
    time.sleep(6)
    review_retry_after = {}
    while True:
        try:
            with connect() as c:
                backfill_drive_scores(c)
                try:
                    for res in auto_name_pending(c):
                        if res.get('matched'):
                            print('Auto-named drive:', res['drive_id'], '->', res['custom_name'], flush=True)
                except Exception as error:
                    print('Drive auto-name scheduler err:', type(error).__name__, error, flush=True)
                q = query_quota()
                record_quota_state(c, q)
                if not q.get('quota_exceeded'):
                    cars = c.execute('SELECT id FROM cars ORDER BY id').fetchall()
                    for car in cars:
                        cid = car['id']
                        try:
                            review_todos(c, cid, call_openrouter)
                        except QuotaError as qe:
                            record_quota_state(c, qe.quota)
                            break
                        except Exception as error:
                            print('AI vehicle todo error:', type(error).__name__, flush=True)
                        for scope in SUMMARY_SCOPES:
                            try:
                                generate_insight(c, cid, scope, force=False)
                            except QuotaError as qe:
                                record_quota_state(c, qe.quota)
                                break
                            except Exception as e:
                                print('AI insight schedule err:', scope, e, flush=True)
                        else:
                            # Old trips can be reviewed on demand. Re-scoring the
                            # archive must not spend the entire free model budget.
                            drives = c.execute('''
                                SELECT d.id FROM drives d JOIN ai_insights i
                                ON i.car_id=d.car_id AND i.scope_key='drive:'||d.id
                                WHERE d.car_id=%s AND d.distance>=%s AND i.model=%s
                                  AND d.end_date >= (now() AT TIME ZONE 'UTC') - interval '1 day'
                                  AND i.drive_score IS NOT NULL
                                ORDER BY d.end_date DESC LIMIT 10
                            ''', (cid, MIN_DRIVE_SCORE_KM, LOCAL_SCORE_MODEL)).fetchall()
                            review_retry_after = {key: at for key, at in review_retry_after.items() if at > time.monotonic()}
                            for d in drives:
                                if d['id'] in review_retry_after:
                                    continue
                                try:
                                    generate_insight(c, cid, f"drive:{d['id']}", force=True)
                                except QuotaError as qe:
                                    record_quota_state(c, qe.quota)
                                    break
                                except Exception as e:
                                    review_retry_after[d['id']] = time.monotonic() + 1800
                                    print('AI drive insight err:', d['id'], e, flush=True)
                            charges = c.execute('SELECT id FROM charging_processes WHERE car_id=%s ORDER BY id DESC LIMIT 10', (cid,)).fetchall()
                            for ch in charges:
                                try:
                                    generate_insight(c, cid, f"charge:{ch['id']}", force=False)
                                except QuotaError as qe:
                                    record_quota_state(c, qe.quota)
                                    break
                                except Exception as e:
                                    print('AI charge insight err:', ch['id'], e, flush=True)
        except Exception as e:
            print('AI scheduler error:', type(e).__name__, e, flush=True)
        time.sleep(60)


def encode(v):
    if isinstance(v, datetime):
        return v.replace(tzinfo=timezone.utc).isoformat() if v.tzinfo is None else v.isoformat()
    if isinstance(v, date):
        return v.isoformat()
    if isinstance(v, Decimal):
        return float(v)
    raise TypeError(type(v).__name__)


def chat_reply(c, car_id, text, history):
    prior = next((r['content'] for r in reversed(history) if r['role'] == 'user'), '')
    # The assistant process also writes its cache, so explicitly separate the
    # read-only statistics transaction from chat persistence and model calls.
    with c.transaction():
        c.execute("SET TRANSACTION READ ONLY")
        c.execute("SET LOCAL statement_timeout='15s'")
        answer = journal_insights.history_answer(c, car_id, text, prior)
    if answer:
        answer['source'] = 'local'
        if (answer.pop('advise', False) and journal_insights.free_model(OPEN_ROUTER_MODEL)
                and query_quota().get('available')):
            try:
                note, _ = call_openrouter(
                    '根据给定的行车统计补充一句有依据的中文观察或建议，不超过 80 字。'
                    '不要复述数值、输出数字、链接或标题，不推断未提供的路况、驾驶责任或耗电原因。'
                    '统计不足就回答“证据不足”。',
                    [{'role': 'user', 'content': answer['content']}], max_tokens=180)
                note = ' '.join(note.split())
                if note and len(note) <= 100 and '证据不足' not in note and not re.search(r'\d|https?://', note):
                    answer['content'] += '\n\n**AI 观察** ' + note
                    answer['source'] = 'hybrid'
            except (QuotaError, RuntimeError):
                # A failed optional interpretation never hides an exact result.
                pass
        return answer
    ctx = vehicle_context(c, car_id)
    system = (
        '你是高效精炼的 Tesla Model 3 中文 AI 助手。风格要求：\n'
        '1. 严格基于给定真实数据作答，重要数字加粗，不输出思考过程。'
        '近期行程和充电仅含各 10 条，不能据此推算完整的指定日期历史、做历史排名或推断因果。'
        '证据不足请明确说明，可建议用户按时间和单个指标提问。'
        '2. 按需分段回复：核心结论、重点分析、分级建议，建议条目前带 [优先处理] / [优化建议] / [养护建议] / [参考策略] 之一。\n\n'
        + json.dumps(ctx, default=str, ensure_ascii=False)
    )
    messages = [{'role': m['role'], 'content': m['content']} for m in history] + [{'role': 'user', 'content': text}]
    reply, _ = call_openrouter(system, messages, max_tokens=650)
    return {'content': reply, 'source': 'openrouter', 'refs': []}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        print('AI', self.command, urlsplit(self.path).path, flush=True)

    def send_json(self, data, status=200):
        body = json.dumps(data, default=encode, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        size = int(self.headers.get('Content-Length', '0'))
        if size < 1 or size > 65536:
            return {}
        return json.loads(self.rfile.read(size))

    def do_GET(self):
        url = urlsplit(self.path)
        q = parse_qs(url.query)
        car_id = int(q.get('car', ['1'])[0])
        try:
            with connect() as c:
                if url.path == '/ai/quota':
                    quota = query_quota()
                    record_quota_state(c, quota)
                    return self.send_json({'quota': quota})
                if url.path == '/ai/todos':
                    return self.send_json({'tasks': list_todos(c, car_id), 'paused': query_quota()['quota_exceeded']})
                if url.path == '/ai/overview':
                    return self.send_json({'quota': query_quota(), 'model': OPEN_ROUTER_MODEL,
                                           **overview_insights(c, car_id)})
                if url.path == '/ai/insight':
                    scope = q.get('scope', ['state_summary'])[0]
                    if scope.startswith('drive:'):
                        eligible = c.execute('SELECT 1 FROM drives WHERE id=%s AND car_id=%s AND end_date IS NOT NULL AND distance>=%s',
                                             (int(scope.split(':', 1)[1]), car_id, MIN_DRIVE_SCORE_KM)).fetchone()
                        if not eligible:
                            return self.send_json({'insight': None, 'score_ineligible': True})
                    row = _cached_insight(c, car_id, scope)
                    if row and scope.startswith('drive:') and not (row['data_signature'] or '').startswith(DRIVE_SCORE_PREFIX):
                        row = None
                    if q.get('cached_only') == ['1'] or scope.startswith('report:'):
                        insight = _public_insight(row) if row else None
                        return self.send_json({'insight': insight})
                    if row:
                        return self.send_json({'insight': _public_insight(row), 'quota': query_quota()})
                    try:
                        ins = generate_insight(c, car_id, scope, force=False)
                        return self.send_json({'insight': ins, 'quota': query_quota()})
                    except QuotaError as qe:
                        record_quota_state(c, qe.quota)
                        return self.send_json({'insight': None, 'quota_exceeded': True, 'error': str(qe), 'quota': qe.quota})
                if url.path == '/ai/chat':
                    msgs = c.execute('SELECT id, role, content, created_at, refs, source FROM ai_chat_messages WHERE car_id=%s ORDER BY id DESC LIMIT 40', (car_id,)).fetchall()
                    msgs.reverse()
                    return self.send_json({
                        'messages': [{**m, 'time_bj': bj(m['created_at'])} for m in msgs],
                        'quota': query_quota(),
                        'model': OPEN_ROUTER_MODEL,
                    })
                if url.path == '/automation/list':
                    rules = c.execute(
                        'SELECT * FROM automation_rules WHERE car_id=%s ORDER BY id DESC',
                        (car_id,),
                    ).fetchall()
                    runs = c.execute(
                        '''SELECT ar.*, r.name AS rule_name FROM automation_runs ar
                           LEFT JOIN automation_rules r ON r.id=ar.rule_id
                           WHERE ar.car_id=%s ORDER BY ar.id DESC LIMIT 30''',
                        (car_id,),
                    ).fetchall()
                    places = c.execute(
                        '''SELECT name, round(latitude::numeric,6)::double precision AS lat, round(longitude::numeric,6)::double precision AS lon, radius AS radius_m, 'geofence' AS source
                           FROM geofences WHERE latitude IS NOT NULL AND longitude IS NOT NULL
                           UNION ALL
                           SELECT COALESCE(name, split_part(display_name, ',', 1)) AS name, round(latitude::numeric,6)::double precision AS lat, round(longitude::numeric,6)::double precision AS lon, 250 AS radius_m, 'addresses' AS source
                           FROM (SELECT DISTINCT ON (COALESCE(name, display_name)) name, display_name, latitude, longitude, id FROM addresses WHERE latitude IS NOT NULL AND longitude IS NOT NULL ORDER BY COALESCE(name, display_name), id DESC) a
                           LIMIT 16'''
                    ).fetchall()
                    automation_engine.ensure_automation_schema(c)
                    snap = automation_engine.build_vehicle_snapshot(c, car_id)
                    ntfy = automation_engine.get_ntfy_settings(c, car_id)
                    return self.send_json({'rules': rules, 'runs': runs, 'snapshot': snap, 'known_places': places, 'ntfy': ntfy})
            self.send_json({'error': '未找到接口'}, 404)
        except Exception as e:
            self.send_json({'error': str(e)}, 500)

    def do_POST(self):
        url = urlsplit(self.path)
        try:
            body = self.read_json()
            if url.path == '/ai/dingdong':
                advice, status = dingdong_note(body)
                return self.send_json(advice, status)
            car_id = int(body.get('car') or 1)
            with connect() as c:
                if url.path == '/ai/insight':
                    scope = str(body.get('scope') or 'state_summary')
                    force = bool(body.get('force', True))
                    scopes = SUMMARY_SCOPES if scope == 'all' else [scope]
                    out = {}
                    for sc in scopes:
                        if sc.startswith('report:'):
                            if not _report_lock.acquire(blocking=False):
                                return self.send_json({'error': '正在解读用车报告，请稍后重试'}, 409)
                            try:
                                out[sc] = generate_insight(c, car_id, sc, force=False)
                            finally:
                                _report_lock.release()
                        else:
                            out[sc] = generate_insight(c, car_id, sc, force=force)
                    return self.send_json({'insights': out, 'insight': out.get(scope), 'quota': query_quota()})

                if url.path == '/ai/chat':
                    text = str(body.get('message') or '').strip()
                    if not text:
                        return self.send_json({'error': '请输入问题'}, 400)
                    history = c.execute('SELECT role, content FROM ai_chat_messages WHERE car_id=%s ORDER BY id DESC LIMIT 12', (car_id,)).fetchall()
                    history.reverse()
                    reply = chat_reply(c, car_id, text, history)
                    with c.transaction():
                        c.execute('INSERT INTO ai_chat_messages(car_id, role, content) VALUES(%s, %s, %s)', (car_id, 'user', text))
                        saved = c.execute('''
                            INSERT INTO ai_chat_messages(car_id,role,content,refs,source)
                            VALUES(%s, 'assistant', %s, %s, %s)
                            RETURNING id,role,content,created_at,refs,source
                        ''', (car_id, reply['content'], Jsonb(reply['refs']), reply['source'])).fetchone()
                    return self.send_json({'reply': {**saved, 'time_bj': bj(saved['created_at'])}, 'quota': query_quota()})

                if url.path == '/automation/design':
                    prompt = str(body.get('prompt') or '').strip()
                    if not prompt:
                        return self.send_json({'error': '请输入自动化需求描述'}, 400)
                    snap = automation_engine.build_vehicle_snapshot(c, car_id)
                    car_row = c.execute('SELECT vin FROM cars WHERE id=%s', (car_id,)).fetchone()
                    vin = car_row['vin'] if car_row else 'LRW3E7EU4TC072919'
                    places = c.execute('SELECT name, round(latitude::numeric,6) AS lat, round(longitude::numeric,6) AS lon FROM geofences UNION ALL SELECT name, round(latitude::numeric,6) AS lat, round(longitude::numeric,6) AS lon FROM addresses WHERE name IS NOT NULL LIMIT 16').fetchall()
                    designer = 'local'
                    model_used = '本地规则解析器'
                    draft = None
                    if OPEN_ROUTER_API_KEY and not query_quota().get('quota_exceeded'):
                        try:
                            txt, served = call_openrouter(
                                automation_engine.ai_system_prompt(snap, places),
                                [{'role': 'user', 'content': prompt}],
                                max_tokens=1100,
                            )
                            parsed = automation_engine.extract_json_object(txt)
                            draft = automation_engine.normalize_rule(parsed, vin=vin)
                            designer = 'openrouter'
                            model_used = served
                        except Exception as ex:
                            print('AI automation design fallback:', type(ex).__name__, str(ex)[:120], flush=True)
                    if draft is None:
                        draft = automation_engine.parse_prompt_locally(prompt, snapshot=snap, c=c)
                    for cond in draft.get('conditions', []):
                        if cond.get('type') == 'location_name' and cond.get('lat') is None and cond.get('name'):
                            loc = automation_engine.resolve_location(c, cond['name'], bias_lat=snap.get('latitude'), bias_lon=snap.get('longitude'))
                            cond.update(loc)
                    ev = automation_engine.evaluate_rule(c, draft, car_id, respect_cooldown=False)
                    return self.send_json({'ok': True, 'designer': designer, 'model': model_used, 'prompt': prompt, 'rule': draft, 'evaluation': ev})

                if url.path == '/automation/resolve-place':
                    name = str(body.get('name') or '').strip()
                    if not name:
                        return self.send_json({'error': '请输入地点关键词'}, 400)
                    snap = automation_engine.build_vehicle_snapshot(c, car_id)
                    loc = automation_engine.resolve_location(c, name, bias_lat=snap.get('latitude'), bias_lon=snap.get('longitude'))
                    return self.send_json({'ok': True, 'location': loc})

                if url.path == '/nav/resolve':
                    query_txt = str(body.get('query') or '').strip()
                    if not query_txt:
                        return self.send_json({'error': '请输入具体地点或地址关键词'}, 400)
                    snap = automation_engine.build_vehicle_snapshot(c, car_id)
                    cands = automation_engine.resolve_place_candidates(
                        c, query_txt, bias_lat=snap.get('latitude'), bias_lon=snap.get('longitude'), limit=6
                    )
                    return self.send_json({'ok': True, 'query': query_txt, 'candidates': cands})

                if url.path == '/nav/regeo':
                    lat = body.get('lat'); lon = body.get('lon')
                    if lat is None or lon is None:
                        return self.send_json({'error': '缺少坐标参数'}, 400)
                    place = automation_engine.regeo_place(float(lat), float(lon))
                    return self.send_json({'ok': True, 'place': place})

                if url.path == '/nav/recommend':
                    snap = automation_engine.build_vehicle_snapshot(c, car_id)
                    cur_lat = snap.get('latitude')
                    cur_lon = snap.get('longitude')
                    now_bj = datetime.now(automation_engine.ZONE)
                    wd = now_bj.isoweekday()
                    hr = now_bj.hour
                    rows = c.execute(
                        '''SELECT COALESCE(NULLIF(trim(d.custom_name),''), gb.name, b.name, split_part(b.display_name,',',1)) AS dest_name,
                                  COALESCE(b.display_name, gb.name, '') AS full_address,
                                  round(COALESCE(b.latitude, gb.latitude)::numeric, 6)::double precision AS lat,
                                  round(COALESCE(b.longitude, gb.longitude)::numeric, 6)::double precision AS lon,
                                  count(*) AS trips,
                                  count(*) FILTER (WHERE EXTRACT(ISODOW FROM d.start_date AT TIME ZONE 'Asia/Shanghai') = %s) AS weekday_trips,
                                  count(*) FILTER (WHERE abs(EXTRACT(HOUR FROM d.start_date AT TIME ZONE 'Asia/Shanghai') - %s) <= 2) AS hour_trips,
                                  max(d.end_date) AS last_at,
                                  round(avg(d.distance)::numeric, 1)::double precision AS avg_km
                           FROM drives d
                           LEFT JOIN addresses b ON b.id = d.end_address_id
                           LEFT JOIN geofences gb ON gb.id = d.end_geofence_id
                           WHERE d.car_id = %s AND d.end_date IS NOT NULL
                             AND COALESCE(b.latitude, gb.latitude) IS NOT NULL
                             AND COALESCE(b.longitude, gb.longitude) IS NOT NULL
                             AND COALESCE(NULLIF(trim(d.custom_name),''), gb.name, b.name, b.display_name) IS NOT NULL
                           GROUP BY 1, 2, 3, 4
                           ORDER BY trips DESC, last_at DESC
                           LIMIT 25''',
                        (wd, hr, car_id),
                    ).fetchall()
                    candidates = []
                    for r in rows:
                        dist_m = round(automation_engine.haversine_m(cur_lat, cur_lon, r['lat'], r['lon'])) if (cur_lat is not None and cur_lon is not None) else None
                        if dist_m is not None and dist_m < 220:
                            continue
                        score = int(r['trips']) + int(r['weekday_trips']) * 1.5 + int(r['hour_trips']) * 2.5
                        reasons = [f"近期前往 {r['trips']} 次"]
                        if r['hour_trips']:
                            reasons.append(f"相近时段 {r['hour_trips']} 次")
                        if dist_m is not None:
                            reasons.append(f"距当前 {dist_m/1000:.1f} km" if dist_m >= 1000 else f"距当前 {dist_m} m")
                        candidates.append({
                            'name': r['dest_name'],
                            'address': r['full_address'] or r['dest_name'],
                            'lat': r['lat'],
                            'lon': r['lon'],
                            'trips': int(r['trips']),
                            'distance_m': dist_m,
                            'avg_km': float(r['avg_km'] or 0),
                            'score': score,
                            'reason': ' · '.join(reasons),
                            'source': 'history',
                        })
                    candidates.sort(key=lambda x: x['score'], reverse=True)
                    top = candidates[:6]
                    ai_model = None
                    source_kind = 'history'
                    if top and OPEN_ROUTER_API_KEY and not query_quota().get('quota_exceeded'):
                        try:
                            summary_rows = [
                                {
                                    'idx': i,
                                    'name': it['name'],
                                    'address': it['address'],
                                    'trips': it['trips'],
                                    'distance_m': it['distance_m'],
                                    'stats': it['reason'],
                                }
                                for i, it in enumerate(top)
                            ]
                            sys_p = (
                                "你是车载出行导航推荐助手。根据用户当前时间（北京时间）、车辆当前位置及历史常去目的地统计，"
                                "精选最多5个最可能前往的目的地并给出简短自然的中文推荐理由。只输出JSON："
                                '{"recommendations":[{"idx":0,"name":"显示名称","reason":"15-30字推荐理由"}]}'
                            )
                            user_p = json.dumps({
                                'now_bj': now_bj.strftime('%Y-%m-%d %H:%M 星期%w'),
                                'battery_level': snap.get('battery_level'),
                                'destinations': summary_rows,
                            }, ensure_ascii=False)
                            txt, served = call_openrouter(sys_p, [{'role': 'user', 'content': user_p}], max_tokens=500)
                            parsed = automation_engine.extract_json_object(txt)
                            recs = []
                            for rec in (parsed.get('recommendations') or []):
                                idx = int(rec.get('idx', -1))
                                if 0 <= idx < len(top):
                                    base = dict(top[idx])
                                    if rec.get('name'):
                                        base['name'] = str(rec['name']).strip()[:60]
                                    if rec.get('reason'):
                                        base['reason'] = str(rec['reason']).strip()[:80]
                                    base['source'] = 'ai'
                                    recs.append(base)
                            if recs:
                                top = recs[:5]
                                ai_model = served
                                source_kind = 'ai'
                        except Exception as ex:
                            print('Nav AI recommend fallback:', type(ex).__name__, str(ex)[:120], flush=True)
                    return self.send_json({'ok': True, 'source': source_kind, 'model': ai_model, 'recommendations': top[:5]})

                if url.path == '/automation/dry-run':
                    rule_id = body.get('id')
                    if rule_id:
                        row = c.execute('SELECT * FROM automation_rules WHERE id=%s AND car_id=%s', (int(rule_id), car_id)).fetchone()
                        if not row:
                            return self.send_json({'error': '未找到规则'}, 404)
                        ev = automation_engine.evaluate_rule(c, row, car_id, respect_cooldown=False)
                        c.execute('INSERT INTO automation_runs(rule_id, car_id, trigger_source, matched, ok, detail, actions) VALUES(%s,%s,%s,%s,%s,%s,%s)', (row['id'], car_id, 'dry_run', ev['matched'], True, Jsonb(ev), Jsonb([])))
                    else:
                        car_row = c.execute('SELECT vin FROM cars WHERE id=%s', (car_id,)).fetchone()
                        norm = automation_engine.normalize_rule(body.get('rule') or {}, vin=(car_row['vin'] if car_row else 'LRW3E7EU4TC072919'))
                        ev = automation_engine.evaluate_rule(c, norm, car_id, respect_cooldown=False)
                    return self.send_json({'ok': True, 'evaluation': ev})

                if url.path == '/automation/save':
                    car_row = c.execute('SELECT vin FROM cars WHERE id=%s', (car_id,)).fetchone()
                    norm = automation_engine.normalize_rule(body.get('rule') or {}, vin=(car_row['vin'] if car_row else 'LRW3E7EU4TC072919'))
                    status = str(body.get('status') or 'draft_review')
                    if status not in ('draft_review', 'active', 'paused'):
                        status = 'draft_review'
                    rid = body.get('id')
                    prompt = str(body.get('prompt') or '')[:400]
                    designer = str(body.get('designer') or 'manual')[:40]
                    if rid:
                        row = c.execute(
                            '''UPDATE automation_rules
                               SET name=%s, description=%s, prompt=COALESCE(NULLIF(%s,''), prompt), rule_json=%s,
                                   status=%s, designer=%s, ai_summary=%s, ai_notes=%s,
                                   reviewed_at=CASE WHEN %s='active' THEN COALESCE(reviewed_at, now()) ELSE reviewed_at END,
                                   updated_at=now()
                               WHERE id=%s AND car_id=%s RETURNING *''',
                            (norm['name'], norm['description'], prompt, Jsonb(norm), status, designer, norm['ai_summary'], norm['ai_notes'], status, int(rid), car_id),
                        ).fetchone()
                        if not row:
                            return self.send_json({'error': '未找到规则'}, 404)
                    else:
                        row = c.execute(
                            '''INSERT INTO automation_rules(car_id, name, description, prompt, rule_json, status, designer, ai_summary, ai_notes, reviewed_at)
                               VALUES(%s,%s,%s,%s,%s,%s,%s,%s,%s, CASE WHEN %s='active' THEN now() ELSE NULL END)
                               RETURNING *''',
                            (car_id, norm['name'], norm['description'], prompt, Jsonb(norm), status, designer, norm['ai_summary'], norm['ai_notes'], status),
                        ).fetchone()
                    return self.send_json({'ok': True, 'rule_row': row})

                if url.path == '/automation/status':
                    rid = int(body.get('id') or 0)
                    status = str(body.get('status') or 'paused')
                    if status not in ('draft_review', 'active', 'paused'):
                        return self.send_json({'error': '无效状态'}, 400)
                    row = c.execute(
                        '''UPDATE automation_rules
                           SET status=%s, reviewed_at=CASE WHEN %s='active' THEN now() ELSE reviewed_at END, updated_at=now()
                           WHERE id=%s AND car_id=%s RETURNING *''',
                        (status, status, rid, car_id),
                    ).fetchone()
                    if not row:
                        return self.send_json({'error': '未找到规则'}, 404)
                    return self.send_json({'ok': True, 'rule_row': row})

                if url.path == '/automation/delete':
                    rid = int(body.get('id') or 0)
                    row = c.execute('DELETE FROM automation_rules WHERE id=%s AND car_id=%s RETURNING id', (rid, car_id)).fetchone()
                    if not row:
                        return self.send_json({'error': '未找到规则'}, 404)
                    return self.send_json({'ok': True, 'id': rid})

                if url.path == '/automation/notify-save':
                    automation_engine.ensure_automation_schema(c)
                    saved = automation_engine.save_ntfy_settings(c, car_id, body.get('ntfy_url'), body.get('ntfy_enabled', True))
                    return self.send_json({'ok': True, 'ntfy': saved})

                if url.path == '/automation/notify-test':
                    automation_engine.ensure_automation_schema(c)
                    cfg = automation_engine.get_ntfy_settings(c, car_id)
                    raw_url = body.get('ntfy_url')
                    target_url = raw_url if (raw_url is not None and str(raw_url).strip()) else cfg.get('ntfy_url')
                    norm_url = automation_engine.normalize_ntfy_url(target_url)
                    snap = automation_engine.build_vehicle_snapshot(c, car_id)
                    now_str = datetime.now(automation_engine.ZONE).strftime('%Y-%m-%d %H:%M:%S')
                    msg = (
                        f"这是一条来自 Tesla Journal 的测试通知。\n"
                        f"时间：{now_str}\n"
                        f"车辆状态：{snap.get('online_state', 'unknown')} · 车外 {snap.get('outside_temp', '—')}°C · 电量 {snap.get('battery_level', '—')}%"
                    )
                    ok, code, detail = automation_engine.send_ntfy_notification(
                        norm_url,
                        'Tesla Journal 自动化通知测试',
                        msg,
                        priority='default',
                        tags=['bell', 'red_car'],
                    )
                    return self.send_json(
                        {'ok': ok, 'status': code, 'ntfy_url': norm_url, 'message': '测试通知发送成功' if ok else f'发送失败：{detail}'},
                        200 if ok else 502,
                    )

                if url.path == '/ai/chat/clear':
                    c.execute('DELETE FROM ai_chat_messages WHERE car_id=%s', (car_id,))
                    return self.send_json({'ok': True})

                if url.path in ('/ai/drive-name', '/drive-name'):
                    drive_id = int(body.get('drive_id') or 0)
                    if drive_id <= 0:
                        raise ValueError('无效行程编号')
                    action = str(body.get('action') or 'set')
                    if action == 'auto':
                        res = auto_name_drive(c, car_id, drive_id, force=True)
                        return self.send_json(res)
                    name = str(body.get('name') or '').strip()[:80]
                    if name:
                        row = c.execute(
                            "UPDATE drives SET custom_name=%s, name_source='manual', name_matched_drive_id=NULL, name_updated_at=now() WHERE id=%s AND car_id=%s RETURNING id, custom_name, name_source",
                            (name, drive_id, car_id),
                        ).fetchone()
                        if not row:
                            raise ValueError('未找到该行程')
                        reconciled = reconcile_unmatched(c, car_id)
                        return self.send_json({'ok': True, **row, 'reconciled_count': len(reconciled)})
                    row = c.execute(
                        "UPDATE drives SET custom_name=NULL, name_source='manual_cleared', name_matched_drive_id=NULL, name_updated_at=now() WHERE id=%s AND car_id=%s RETURNING id, custom_name, name_source",
                        (drive_id, car_id),
                    ).fetchone()
                    if not row:
                        raise ValueError('未找到该行程')
                    return self.send_json({'ok': True, **row})

            self.send_json({'error': '未找到接口'}, 404)
        except QuotaError as qe:
            with connect() as c:
                record_quota_state(c, qe.quota)
            self.send_json({'quota_exceeded': True, 'error': str(qe), 'quota': qe.quota}, 429)
        except ValueError as e:
            self.send_json({'error': str(e)}, 400)
        except Exception as e:
            self.send_json({'error': str(e)}, 500)


if __name__ == '__main__':
    with connect() as c:
        ensure_schema(c)
    threading.Thread(target=scheduler_loop, daemon=True).start()
    print(f'AI Assistant listening on :8081 ({OPEN_ROUTER_MODEL})', flush=True)
    ThreadingHTTPServer(('0.0.0.0', 8081), Handler).serve_forever()
