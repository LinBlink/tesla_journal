"""Internal OpenRouter AI assistant service for vehicle summaries, trip/charge advice, and chat."""
import json
import math
import os
import re
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
from zoneinfo import ZoneInfo

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

ZONE = ZoneInfo('Asia/Shanghai')
OPEN_ROUTER_API_KEY = os.environ.get('OPEN_ROUTER_API_KEY', '')
OPEN_ROUTER_BASE = os.environ.get('OPEN_ROUTER_BASE_URL_OPENAI', 'https://openrouter.ai/api/v1').rstrip('/')
OPEN_ROUTER_MODEL = os.environ.get('OPEN_ROUTER_MODEL', 'openrouter/free')

STATE_INTERVAL = int(os.environ.get('AI_STATE_INTERVAL_SEC', '1800'))
HISTORY_INTERVAL = int(os.environ.get('AI_HISTORY_INTERVAL_SEC', '14400'))

_quota_lock = threading.Lock()
_quota_backoff = None
_gen_lock = threading.Lock()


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
        CREATE TABLE IF NOT EXISTS ai_chat_messages (
            id BIGSERIAL PRIMARY KEY,
            car_id BIGINT NOT NULL DEFAULT 1,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS ai_quota_state (
            id INTEGER PRIMARY KEY CHECK(id=1),
            state JSONB NOT NULL DEFAULT '{}',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        INSERT INTO ai_quota_state(id, state) VALUES(1, '{}') ON CONFLICT DO NOTHING;
        ALTER TABLE drives ADD COLUMN IF NOT EXISTS custom_name TEXT;
        ALTER TABLE drives ADD COLUMN IF NOT EXISTS name_source TEXT;
        ALTER TABLE drives ADD COLUMN IF NOT EXISTS name_matched_drive_id BIGINT;
        ALTER TABLE drives ADD COLUMN IF NOT EXISTS name_updated_at TIMESTAMPTZ;
    ''')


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


def strip_thinking(text):
    if not text:
        return ''
    text = re.sub(r'<think>.*?</think>\s*', '', text, flags=re.S)
    text = re.sub(r'^<think>.*$', '', text, flags=re.S)
    return text.strip()


def check_openrouter_error(status, error, headers):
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


def call_openrouter(system_prompt, messages, max_tokens=900):
    quota = query_quota()
    if quota.get('quota_exceeded'):
        raise QuotaError(quota['reason'], quota)

    payload = {
        'model': OPEN_ROUTER_MODEL,
        'max_tokens': max(max_tokens, 768),
        'messages': [{'role': 'system', 'content': system_prompt}, *messages],
    }
    request = urllib.request.Request(
        f'{OPEN_ROUTER_BASE}/chat/completions',
        data=json.dumps(payload).encode('utf-8'),
        headers={'Authorization': f'Bearer {OPEN_ROUTER_API_KEY}', 'Content-Type': 'application/json'},
        method='POST',
    )
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(request, timeout=45) as response:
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
        raise RuntimeError('OpenRouter 连接失败，请稍后重试') from error
    except ValueError as error:
        raise RuntimeError('OpenRouter 返回了无效的响应') from error

    choice = (data.get('choices') or [{}])[0]
    error = data.get('error') or choice.get('error')
    if isinstance(error, dict):
        check_openrouter_error(error.get('code', 502), error, headers)
    message = choice.get('message') or {}
    text = strip_thinking(message.get('content') or '')
    if not text:
        raise RuntimeError('OpenRouter 未返回有效内容，请重试')
    return text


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

    if scope_key.startswith('drive:'):
        did = int(scope_key.split(':', 1)[1])
        drive = c.execute(
            '''SELECT d.*, COALESCE(ga.name, a.display_name) AS start_location, COALESCE(gb.name, b.display_name) AS end_location
               FROM drives d
               LEFT JOIN addresses a ON a.id=d.start_address_id LEFT JOIN addresses b ON b.id=d.end_address_id
               LEFT JOIN geofences ga ON ga.id=d.start_geofence_id LEFT JOIN geofences gb ON gb.id=d.end_geofence_id
               WHERE d.id=%s AND d.car_id=%s''',
            (did, car_id),
        ).fetchone()
        if not drive:
            raise ValueError('未找到该行程')
        pts = c.execute(
            '''SELECT date, speed, power, battery_level, rated_battery_range_km, outside_temp, inside_temp
               FROM positions WHERE drive_id=%s ORDER BY date''',
            (did,),
        ).fetchall()
        sampled = pts[::max(1, len(pts) // 25)] if pts else []
        drive_alerts = [
            a for a in ctx['recent_alerts']
            if a['time'] and drive['start_date'] and a['time'].replace(tzinfo=None) >= drive['start_date']
            and (not drive['end_date'] or a['time'].replace(tzinfo=None) <= drive['end_date'])
        ]
        sig = f"v4|{drive['end_date']}|{drive['distance']}|{len(pts)}"
        prompt = (
            f'针对行程 #{did} 输出规范复盘（总字数 ≤ 170 字，禁止逐条罗列采样，重点分析起终点、能耗、动能回收与途中告警）。{fmt_rule}\n\n'
            + json.dumps({
                'drive': {**drive, 'start_bj': bj(drive['start_date']), 'end_bj': bj(drive['end_date'])},
                'sample_count': len(pts),
                'sampled_points': [{**p, 'time_bj': bj(p['date'])} for p in sampled],
                'alerts_during_drive': [{**a, 'time_bj': bj(a['time'])} for a in drive_alerts],
            }, default=str, ensure_ascii=False)
        )
        return f'行程 #{did} AI 总结与建议', prompt, sig, 86400 * 30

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


def generate_insight(c, car_id, scope_key, force=False):
    title, prompt, sig, max_age = scope_spec(c, car_id, scope_key)
    row = c.execute('SELECT * FROM ai_insights WHERE scope_key=%s', (scope_key,)).fetchone()
    if not force and row:
        age = (datetime.now(timezone.utc) - row['updated_at']).total_seconds()
        if row['data_signature'] == sig and age < max_age:
            return {**row, 'updated_bj': bj(row['updated_at']), 'cached': True}

    system = (
        '你是高效精炼的 Tesla Model 3 中文 AI 车务顾问。风格要求：\n'
        '1. 极度简洁、抓住重点，直给结论与可执行建议，严禁铺垫寒暄、严禁空话套话。\n'
        '2. 严格基于真实数据，不编造未记录指标，重要数值加粗。\n'
        '3. 严格按模板分段输出：`> **核心结论**：...`、`### 关键数据与发现`、`### 分级建议`，建议条目前必须使用 `[优先处理]`、`[优化建议]`、`[养护建议]`、`[参考策略]` 之一标记，不输出思考过程。'
    )
    max_tok = 380 if scope_key in ('state_summary', 'history_summary', 'charging_summary', 'weekly_digest') else 320
    with _gen_lock:
        text = call_openrouter(system, [{'role': 'user', 'content': prompt}], max_tokens=max_tok)
        saved = c.execute(
            '''INSERT INTO ai_insights(scope_key, car_id, title, content, data_signature, model, updated_at)
               VALUES(%s, %s, %s, %s, %s, %s, now())
               ON CONFLICT(scope_key) DO UPDATE SET title=excluded.title, content=excluded.content,
               data_signature=excluded.data_signature, model=excluded.model, updated_at=now()
               RETURNING *''',
            (scope_key, car_id, title, text, sig, OPEN_ROUTER_MODEL),
        ).fetchone()
    return {**saved, 'updated_bj': bj(saved['updated_at']), 'cached': False}


def record_quota_state(c, quota):
    c.execute('UPDATE ai_quota_state SET state=%s, updated_at=now() WHERE id=1', (Jsonb(quota),))


def _geo_dist_m(lat1, lon1, lat2, lon2):
    if None in (lat1, lon1, lat2, lon2):
        return None
    r = math.pi / 180.0
    la1, lo1, la2, lo2 = float(lat1) * r, float(lon1) * r, float(lat2) * r, float(lon2) * r
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return round(12742000.0 * math.asin(math.sqrt(min(1.0, h))))


def _drive_profile(c, d):
    s_pos = c.execute('SELECT latitude, longitude FROM positions WHERE id=%s', (d['start_position_id'],)).fetchone() if d.get('start_position_id') else None
    e_pos = c.execute('SELECT latitude, longitude FROM positions WHERE id=%s', (d['end_position_id'],)).fetchone() if d.get('end_position_id') else None
    if not s_pos:
        s_pos = c.execute('SELECT latitude, longitude FROM positions WHERE drive_id=%s AND latitude IS NOT NULL ORDER BY date ASC, id ASC LIMIT 1', (d['id'],)).fetchone()
    if not e_pos:
        e_pos = c.execute('SELECT latitude, longitude FROM positions WHERE drive_id=%s AND latitude IS NOT NULL ORDER BY date DESC, id DESC LIMIT 1', (d['id'],)).fetchone()
    st_bj = bj(d.get('start_date'))
    wd = None
    if d.get('start_date'):
        dt = d['start_date'].replace(tzinfo=timezone.utc) if d['start_date'].tzinfo is None else d['start_date']
        wd = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'][dt.astimezone(ZONE).weekday()]
    return {
        'id': d['id'],
        'custom_name': d.get('custom_name'),
        'start_bj': st_bj,
        'end_bj': bj(d.get('end_date')),
        'weekday': wd,
        'start_location': d.get('start_location'),
        'end_location': d.get('end_location'),
        'distance_km': round(float(d['distance']), 2) if d.get('distance') is not None else None,
        'duration_min': round(float(d['duration_min']), 1) if d.get('duration_min') is not None else None,
        'speed_max': round(float(d['speed_max']), 1) if d.get('speed_max') is not None else None,
        'start_lat': float(s_pos['latitude']) if s_pos and s_pos.get('latitude') is not None else None,
        'start_lon': float(s_pos['longitude']) if s_pos and s_pos.get('longitude') is not None else None,
        'end_lat': float(e_pos['latitude']) if e_pos and e_pos.get('latitude') is not None else None,
        'end_lon': float(e_pos['longitude']) if e_pos and e_pos.get('longitude') is not None else None,
    }


def auto_name_drive(c, car_id, drive_id, force=False):
    drive = c.execute(
        '''SELECT d.*, COALESCE(ga.name,a.display_name) AS start_location, COALESCE(gb.name,b.display_name) AS end_location
           FROM drives d LEFT JOIN addresses a ON a.id=d.start_address_id LEFT JOIN addresses b ON b.id=d.end_address_id
           LEFT JOIN geofences ga ON ga.id=d.start_geofence_id LEFT JOIN geofences gb ON gb.id=d.end_geofence_id
           WHERE d.id=%s AND d.car_id=%s''',
        (drive_id, car_id),
    ).fetchone()
    if not drive:
        raise ValueError('未找到该行程')
    if not force and (drive.get('end_date') is None or (drive.get('custom_name') or '').strip() or drive.get('name_source') == 'ai_no_match'):
        return None
    ref_rows = c.execute(
        '''SELECT d.*, COALESCE(ga.name,a.display_name) AS start_location, COALESCE(gb.name,b.display_name) AS end_location
           FROM drives d LEFT JOIN addresses a ON a.id=d.start_address_id LEFT JOIN addresses b ON b.id=d.end_address_id
           LEFT JOIN geofences ga ON ga.id=d.start_geofence_id LEFT JOIN geofences gb ON gb.id=d.end_geofence_id
           WHERE d.car_id=%s AND d.id<>%s AND d.custom_name IS NOT NULL AND btrim(d.custom_name)<>''
           ORDER BY (d.name_source='manual') DESC, d.id DESC LIMIT 40''',
        (car_id, drive_id),
    ).fetchall()
    if not ref_rows:
        return {'matched': False, 'drive_id': drive_id, 'reason': '暂无已命名的历史行程可供对比，请先手动命名至少一条参考行程。'}
    target = _drive_profile(c, drive)
    candidates = []
    seen_names = set()
    for r in ref_rows:
        prof = _drive_profile(c, r)
        sd = _geo_dist_m(target['start_lat'], target['start_lon'], prof['start_lat'], prof['start_lon'])
        ed = _geo_dist_m(target['end_lat'], target['end_lon'], prof['end_lat'], prof['end_lon'])
        prof['start_dist_m'] = sd
        prof['end_dist_m'] = ed
        # Keep closest/most recent exemplars (up to 2 per name, max 20 total)
        key = prof['custom_name'].strip()
        if sum(1 for x in candidates if x['custom_name'] == key) < 2:
            candidates.append(prof)
            seen_names.add(key)
        if len(candidates) >= 20:
            break
    system_prompt = (
        '你是 Tesla 行程路线识别助手。判断新行程是否与历史上已命名的参考行程属于同一类/同一路线（例如相同起终点、相同通勤/往返地点、相近距离）。\n'
        '规则：\n'
        '1. 只能从 candidates 中已有的 custom_name 选择，严禁自创名称。\n'
        '2. 重点参考 start_dist_m / end_dist_m（起终点坐标距离，单位米）、start_location / end_location、distance_km 和时段。\n'
        '3. 如果起终点明显不同或无把握，请返回 matched=false。\n'
        '4. 仅输出 JSON 对象：{"matched": true/false, "name": "精确匹配的custom_name或null", "matched_drive_id": 整数或null, "reason": "简短中文理由"}'
    )
    user_prompt = json.dumps({'target': target, 'candidates': candidates}, ensure_ascii=False)
    raw = call_openrouter(system_prompt, [{'role': 'user', 'content': user_prompt}], max_tokens=220)
    m = re.search(r'\{[\s\S]*\}', raw)
    if not m:
        raise ValueError('AI 返回格式无效')
    parsed = json.loads(m.group(0))
    matched = bool(parsed.get('matched'))
    chosen = str(parsed.get('name') or '').strip()
    reason = str(parsed.get('reason') or '').strip()[:160]
    if matched and chosen in seen_names:
        matched_id = parsed.get('matched_drive_id')
        try:
            matched_id = int(matched_id) if matched_id is not None else None
        except (TypeError, ValueError):
            matched_id = None
        if not matched_id or not any(x['id'] == matched_id for x in candidates):
            matched_id = next((x['id'] for x in candidates if x['custom_name'] == chosen), None)
        c.execute(
            '''UPDATE drives SET custom_name=%s, name_source='ai_auto', name_matched_drive_id=%s, name_updated_at=now()
               WHERE id=%s AND car_id=%s AND (%s OR custom_name IS NULL OR name_source IS DISTINCT FROM 'manual')''',
            (chosen, matched_id, drive_id, car_id, force),
        )
        return {'matched': True, 'drive_id': drive_id, 'custom_name': chosen, 'name_source': 'ai_auto', 'matched_drive_id': matched_id, 'reason': reason}
    if not drive.get('custom_name'):
        c.execute(
            "UPDATE drives SET name_source='ai_no_match', name_updated_at=now() WHERE id=%s AND car_id=%s AND custom_name IS NULL",
            (drive_id, car_id),
        )
    return {'matched': False, 'drive_id': drive_id, 'reason': reason or '未找到起终点与路线明显相似的已命名行程'}


def scheduler_loop():
    time.sleep(6)
    while True:
        try:
            with connect() as c:
                ensure_schema(c)
                q = query_quota()
                record_quota_state(c, q)
                if not q.get('quota_exceeded'):
                    cars = c.execute('SELECT id FROM cars ORDER BY id').fetchall()
                    for car in cars:
                        cid = car['id']
                        for scope in ('state_summary', 'history_summary', 'charging_summary', 'weekly_digest'):
                            try:
                                generate_insight(c, cid, scope, force=False)
                            except QuotaError as qe:
                                record_quota_state(c, qe.quota)
                                break
                            except Exception as e:
                                print('AI insight schedule err:', scope, e, flush=True)
                        else:
                            drives = c.execute('SELECT id FROM drives WHERE car_id=%s ORDER BY id DESC LIMIT 10', (cid,)).fetchall()
                            for d in drives:
                                try:
                                    generate_insight(c, cid, f"drive:{d['id']}", force=False)
                                except QuotaError as qe:
                                    record_quota_state(c, qe.quota)
                                    break
                                except Exception as e:
                                    print('AI drive insight err:', d['id'], e, flush=True)
                            has_named = c.execute("SELECT 1 FROM drives WHERE car_id=%s AND custom_name IS NOT NULL AND btrim(custom_name)<>'' LIMIT 1", (cid,)).fetchone()
                            if has_named:
                                unnamed = c.execute(
                                    "SELECT id FROM drives WHERE car_id=%s AND end_date IS NOT NULL AND (custom_name IS NULL OR btrim(custom_name)='') AND (name_source IS NULL OR name_source='') ORDER BY id DESC LIMIT 5",
                                    (cid,),
                                ).fetchall()
                                for ud in unnamed:
                                    try:
                                        res = auto_name_drive(c, cid, ud['id'], force=False)
                                        if res and res.get('matched'):
                                            print('AI auto-named drive:', ud['id'], '->', res['custom_name'], flush=True)
                                    except QuotaError as qe:
                                        record_quota_state(c, qe.quota)
                                        break
                                    except Exception as e:
                                        print('AI drive auto-name err:', ud['id'], e, flush=True)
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
    raise TypeError(type(v).__name__)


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
                ensure_schema(c)
                if url.path == '/ai/quota':
                    quota = query_quota()
                    record_quota_state(c, quota)
                    return self.send_json({'quota': quota})
                if url.path == '/ai/overview':
                    quota = query_quota()
                    rows = c.execute('SELECT * FROM ai_insights WHERE car_id=%s ORDER BY updated_at DESC', (car_id,)).fetchall()
                    by_key = {r['scope_key']: {**r, 'updated_bj': bj(r['updated_at'])} for r in rows}
                    drives = [v for k, v in by_key.items() if k.startswith('drive:')]
                    charges = [v for k, v in by_key.items() if k.startswith('charge:')]
                    return self.send_json({
                        'quota': quota,
                        'model': OPEN_ROUTER_MODEL,
                        'state_summary': by_key.get('state_summary'),
                        'history_summary': by_key.get('history_summary'),
                        'charging_summary': by_key.get('charging_summary'),
                        'weekly_digest': by_key.get('weekly_digest'),
                        'drive_insights': drives[:5],
                        'charge_insights': charges[:5],
                    })
                if url.path == '/ai/insight':
                    scope = q.get('scope', ['state_summary'])[0]
                    row = c.execute('SELECT * FROM ai_insights WHERE scope_key=%s AND car_id=%s', (scope, car_id)).fetchone()
                    if q.get('cached_only') == ['1']:
                        insight = {**row, 'updated_bj': bj(row['updated_at'])} if row else None
                        return self.send_json({'insight': insight})
                    if row:
                        return self.send_json({'insight': {**row, 'updated_bj': bj(row['updated_at'])}, 'quota': query_quota()})
                    try:
                        ins = generate_insight(c, car_id, scope, force=False)
                        return self.send_json({'insight': ins, 'quota': query_quota()})
                    except QuotaError as qe:
                        record_quota_state(c, qe.quota)
                        return self.send_json({'insight': None, 'quota_exceeded': True, 'error': str(qe), 'quota': qe.quota})
                if url.path == '/ai/chat':
                    msgs = c.execute('SELECT id, role, content, created_at FROM ai_chat_messages WHERE car_id=%s ORDER BY id DESC LIMIT 40', (car_id,)).fetchall()
                    msgs.reverse()
                    return self.send_json({
                        'messages': [{**m, 'time_bj': bj(m['created_at'])} for m in msgs],
                        'quota': query_quota(),
                        'model': OPEN_ROUTER_MODEL,
                    })
            self.send_json({'error': '未找到接口'}, 404)
        except Exception as e:
            self.send_json({'error': str(e)}, 500)

    def do_POST(self):
        url = urlsplit(self.path)
        try:
            body = self.read_json()
            car_id = int(body.get('car') or 1)
            with connect() as c:
                ensure_schema(c)
                if url.path == '/ai/insight':
                    scope = str(body.get('scope') or 'state_summary')
                    force = bool(body.get('force', True))
                    scopes = ['state_summary', 'history_summary', 'charging_summary', 'weekly_digest'] if scope == 'all' else [scope]
                    out = {}
                    for sc in scopes:
                        out[sc] = generate_insight(c, car_id, sc, force=force)
                    return self.send_json({'insights': out, 'insight': out.get(scope), 'quota': query_quota()})

                if url.path == '/ai/chat':
                    text = str(body.get('message') or '').strip()
                    if not text:
                        return self.send_json({'error': '请输入问题'}, 400)
                    history = c.execute('SELECT role, content FROM ai_chat_messages WHERE car_id=%s ORDER BY id DESC LIMIT 12', (car_id,)).fetchall()
                    history.reverse()
                    ctx = vehicle_context(c, car_id)
                    system = (
                        '你是高效精炼的 Tesla Model 3 中文 AI 助手。风格要求：\n'
                        '1. 严禁长篇套话，严格基于真实数据作答，重要数字加粗，不输出思考过程。\n'
                        '2. 按规范模板分段回复：`> **核心结论**：1 句话直给结论`、`### 重点分析`（1-3 条）、`### 分级建议`（建议条目前带 `[优先处理]` / `[优化建议]` / `[养护建议]` / `[参考策略]` 之一）。\n\n'
                        + json.dumps(ctx, default=str, ensure_ascii=False)
                    )
                    messages = [{'role': m['role'], 'content': m['content']} for m in history] + [{'role': 'user', 'content': text}]
                    reply = call_openrouter(system, messages, max_tokens=650)
                    c.execute('INSERT INTO ai_chat_messages(car_id, role, content) VALUES(%s, %s, %s)', (car_id, 'user', text))
                    saved = c.execute('INSERT INTO ai_chat_messages(car_id, role, content) VALUES(%s, %s, %s) RETURNING id, role, content, created_at', (car_id, 'assistant', reply)).fetchone()
                    return self.send_json({'reply': {**saved, 'time_bj': bj(saved['created_at'])}, 'quota': query_quota()})

                if url.path == '/ai/chat/clear':
                    c.execute('DELETE FROM ai_chat_messages WHERE car_id=%s', (car_id,))
                    return self.send_json({'ok': True})

                if url.path == '/ai/drive-name':
                    drive_id = int(body.get('drive_id') or 0)
                    if drive_id <= 0:
                        raise ValueError('无效行程编号')
                    action = str(body.get('action') or 'set')
                    if action == 'auto':
                        res = auto_name_drive(c, car_id, drive_id, force=True)
                        return self.send_json({**res, 'quota': query_quota()})
                    name = str(body.get('name') or '').strip()[:80]
                    if name:
                        row = c.execute(
                            "UPDATE drives SET custom_name=%s, name_source='manual', name_matched_drive_id=NULL, name_updated_at=now() WHERE id=%s AND car_id=%s RETURNING id, custom_name, name_source",
                            (name, drive_id, car_id),
                        ).fetchone()
                    else:
                        row = c.execute(
                            'UPDATE drives SET custom_name=NULL, name_source=NULL, name_matched_drive_id=NULL, name_updated_at=now() WHERE id=%s AND car_id=%s RETURNING id, custom_name, name_source',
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
