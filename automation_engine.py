"""Natural-language Tesla automation rule designer, location resolver, and evaluator."""
import json
import math
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from email.header import Header
from zoneinfo import ZoneInfo

from psycopg.types.json import Jsonb
from vehicle_control import build_command_request

ZONE = ZoneInfo('Asia/Shanghai')
EARTH_R = 6371000.0
AMAP_KEY = os.environ.get('AMAP_WEB_SERVICE_KEY', '')
DEFAULT_NTFY_URL = os.environ.get('AUTOMATION_NTFY_URL', 'http://64.204.27.192/locrianfifth').strip()

CONDITION_TYPES = (
    'parked_state',
    'location_name',
    'outside_temp',
    'inside_temp',
    'battery_level',
    'sentry_mode',
    'locked',
    'vehicle_online',
)
NUM_OPS = ('<', '<=', '>', '>=', '==')


def ensure_automation_schema(c):
    """Create automation_rules and automation_runs tables and grant read access."""
    c.execute('''
        CREATE TABLE IF NOT EXISTS automation_rules (
            id BIGSERIAL PRIMARY KEY,
            car_id BIGINT NOT NULL DEFAULT 1,
            name TEXT NOT NULL,
            description TEXT NOT NULL DEFAULT '',
            prompt TEXT NOT NULL DEFAULT '',
            rule_json JSONB NOT NULL,
            status TEXT NOT NULL DEFAULT 'draft_review' CHECK (status IN ('draft_review', 'active', 'paused')),
            designer TEXT NOT NULL DEFAULT 'manual',
            ai_summary TEXT NOT NULL DEFAULT '',
            ai_notes TEXT NOT NULL DEFAULT '',
            reviewed_at TIMESTAMPTZ,
            last_evaluated_at TIMESTAMPTZ,
            last_triggered_at TIMESTAMPTZ,
            trigger_count INTEGER NOT NULL DEFAULT 0,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS automation_rules_car_status ON automation_rules(car_id, status, id DESC);
        CREATE TABLE IF NOT EXISTS automation_runs (
            id BIGSERIAL PRIMARY KEY,
            rule_id BIGINT NOT NULL REFERENCES automation_rules(id) ON DELETE CASCADE,
            car_id BIGINT NOT NULL DEFAULT 1,
            trigger_source TEXT NOT NULL DEFAULT 'scheduler',
            matched BOOLEAN NOT NULL DEFAULT false,
            ok BOOLEAN NOT NULL DEFAULT false,
            detail JSONB NOT NULL DEFAULT '{}',
            actions JSONB NOT NULL DEFAULT '[]',
            created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS automation_runs_rule_time ON automation_runs(rule_id, created_at DESC, id DESC);
CREATE TABLE IF NOT EXISTS automation_settings (
            car_id BIGINT PRIMARY KEY,
            ntfy_enabled BOOLEAN NOT NULL DEFAULT true,
            ntfy_url TEXT NOT NULL DEFAULT 'http://64.204.27.192/locrianfifth',
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        DO $grant$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='journal_reader') THEN
                GRANT SELECT ON automation_rules, automation_runs, automation_settings TO journal_reader;
            END IF;
        END;
        $grant$;
    ''')


def _out_of_china(lat, lon):
    return not (72.004 <= lon <= 137.8347 and 0.8293 <= lat <= 55.8271)


def _transform_lat(x, y):
    r = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * math.sqrt(abs(x))
    r += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
    r += (20.0 * math.sin(y * math.pi) + 40.0 * math.sin(y / 3.0 * math.pi)) * 2.0 / 3.0
    r += (160.0 * math.sin(y / 12.0 * math.pi) + 320 * math.sin(y * math.pi / 30.0)) * 2.0 / 3.0
    return r


def _transform_lon(x, y):
    r = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * math.sqrt(abs(x))
    r += (20.0 * math.sin(6.0 * x * math.pi) + 20.0 * math.sin(2.0 * x * math.pi)) * 2.0 / 3.0
    r += (20.0 * math.sin(x * math.pi) + 40.0 * math.sin(x / 3.0 * math.pi)) * 2.0 / 3.0
    r += (150.0 * math.sin(x / 12.0 * math.pi) + 300.0 * math.sin(x / 30.0 * math.pi)) * 2.0 / 3.0
    return r


def gcj02_to_wgs84(lat, lon):
    """Convert Amap GCJ-02 coordinates into WGS-84 coordinates matching Tesla GPS."""
    if _out_of_china(lat, lon):
        return lat, lon
    a = 6378245.0
    ee = 0.00669342162296594323
    dlat = _transform_lat(lon - 105.0, lat - 35.0)
    dlon = _transform_lon(lon - 105.0, lat - 35.0)
    radlat = lat / 180.0 * math.pi
    magic = 1 - ee * math.sin(radlat) ** 2
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((a * (1 - ee)) / (magic * sqrtmagic) * math.pi)
    dlon = (dlon * 180.0) / (a / sqrtmagic * math.cos(radlat) * math.pi)
    return round(lat - dlat, 6), round(lon - dlon, 6)


def wgs84_to_gcj02(lat, lon):
    """Convert Tesla WGS-84 coordinates into Amap GCJ-02 coordinates."""
    if _out_of_china(lat, lon):
        return lat, lon
    a = 6378245.0
    ee = 0.00669342162296594323
    dlat = _transform_lat(lon - 105.0, lat - 35.0)
    dlon = _transform_lon(lon - 105.0, lat - 35.0)
    radlat = lat / 180.0 * math.pi
    magic = 1 - ee * math.sin(radlat) ** 2
    sqrtmagic = math.sqrt(magic)
    dlat = (dlat * 180.0) / ((a * (1 - ee)) / (magic * sqrtmagic) * math.pi)
    dlon = (dlon * 180.0) / (a / sqrtmagic * math.cos(radlat) * math.pi)
    return round(lat + dlat, 6), round(lon + dlon, 6)


def regeo_place(wgs_lat, wgs_lon):
    """Reverse-geocode a WGS-84 map point via Amap into a readable place name and address."""
    lat, lon = float(wgs_lat), float(wgs_lon)
    glat, glon = wgs84_to_gcj02(lat, lon)
    key = os.environ.get('AMAP_WEB_SERVICE_KEY', '') or AMAP_KEY
    fallback = f'地图选点 ({lat:.5f}, {lon:.5f})'
    if not key:
        return {'name': fallback, 'address': fallback, 'lat': round(lat, 6), 'lon': round(lon, 6), 'source': 'map_pick'}
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        url = 'https://restapi.amap.com/v3/geocode/regeo?' + urllib.parse.urlencode({
            'key': key, 'location': f'{glon:.6f},{glat:.6f}', 'extensions': 'all', 'radius': 300,
        })
        with opener.open(url, timeout=6) as r:
            rj = json.load(r)
        rg = rj.get('regeocode') or {}
        pois = rg.get('pois') or []
        formatted = str(rg.get('formatted_address') or '').strip()
        poi_name = str(pois[0].get('name') or '').strip() if pois else ''
        name = poi_name or (formatted.split('号')[0] + '号' if '号' in formatted else formatted) or fallback
        return {
            'name': name[:60],
            'address': formatted or name or fallback,
            'lat': round(lat, 6),
            'lon': round(lon, 6),
            'source': 'map_pick',
        }
    except Exception:
        return {'name': fallback, 'address': fallback, 'lat': round(lat, 6), 'lon': round(lon, 6), 'source': 'map_pick'}


def haversine_m(lat1, lon1, lat2, lon2):
    """Return distance in meters between two WGS-84 coordinate pairs."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return EARTH_R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _amap_place_candidates(keyword, bias_lat=None, bias_lon=None, extra_cities=None, limit=6):
    key = os.environ.get('AMAP_WEB_SERVICE_KEY', '') or AMAP_KEY
    if not key or not keyword:
        return []
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    city_hints = []
    if bias_lat is not None and bias_lon is not None:
        try:
            regeo_url = 'https://restapi.amap.com/v3/geocode/regeo?' + urllib.parse.urlencode({
                'key': key, 'location': f'{bias_lon:.6f},{bias_lat:.6f}',
            })
            with opener.open(regeo_url, timeout=6) as r:
                rj = json.load(r)
            comp = (rj.get('regeocode') or {}).get('addressComponent') or {}
            for raw_c in (comp.get('city'), comp.get('district'), comp.get('province')):
                cval = raw_c[0] if isinstance(raw_c, list) and raw_c else raw_c
                if isinstance(cval, str) and cval.strip() and cval.strip() not in city_hints:
                    city_hints.append(cval.strip())
        except Exception:
            pass
    for cval in (extra_cities or ()):
        s = str(cval or '').strip()
        if s and s not in city_hints:
            city_hints.append(s)
    city_hints.append(None)

    seen = set()
    candidates = []
    for chint in city_hints:
        try:
            params = {'key': key, 'keywords': keyword, 'offset': 10, 'extensions': 'base'}
            if chint:
                params['city'] = chint
                params['citylimit'] = 'true'
            url = 'https://restapi.amap.com/v3/place/text?' + urllib.parse.urlencode(params)
            with opener.open(url, timeout=8) as r:
                data = json.load(r)
            for p in (data.get('pois') or []):
                loc = str(p.get('location') or '')
                if ',' not in loc:
                    continue
                gx, gy = map(float, loc.split(',', 1))
                wlat, wlon = gcj02_to_wgs84(gy, gx)
                dist = haversine_m(bias_lat, bias_lon, wlat, wlon) if (bias_lat is not None and bias_lon is not None) else 0.0
                pname = str(p.get('name') or keyword)
                k = (pname, round(wlat, 4), round(wlon, 4))
                if k in seen:
                    continue
                seen.add(k)
                exact_rank = 0 if keyword in pname else 1
                addr_str = f"{p.get('cityname', '')}{p.get('adname', '')}{p.get('address', '')}".strip()
                candidates.append((exact_rank, dist, {
                    'name': pname,
                    'lat': wlat,
                    'lon': wlon,
                    'radius_m': 250,
                    'distance_m': round(dist) if (bias_lat is not None and bias_lon is not None) else None,
                    'source': 'amap',
                    'formatted_address': f"{addr_str} ({pname})" if addr_str else pname,
                }))
            if candidates and (candidates[0][0] == 0 or chint is None):
                candidates.sort(key=lambda item: (item[0], item[1]))
                if len(candidates) >= limit or chint is None:
                    break
        except Exception:
            continue
    candidates.sort(key=lambda item: (item[0], item[1]))
    return [item[2] for item in candidates[:limit]]


def _amap_place_lookup(keyword, bias_lat=None, bias_lon=None, extra_cities=None):
    hits = _amap_place_candidates(keyword, bias_lat=bias_lat, bias_lon=bias_lon, extra_cities=extra_cities, limit=5)
    return hits[0] if hits else None


def resolve_place_candidates(c, query, bias_lat=None, bias_lon=None, limit=6):
    """Return multiple local + Amap destination candidates for quick navigation."""
    q = str(query or '').strip()
    if not q:
        return []
    out = []
    seen = set()
    extra_cities = []
    if c is not None:
        for gf in c.execute('SELECT name, latitude, longitude, radius FROM geofences WHERE name ILIKE %s ORDER BY id LIMIT 4', (f'%{q}%',)).fetchall():
            if gf['latitude'] is None or gf['longitude'] is None:
                continue
            lat, lon = round(float(gf['latitude']), 6), round(float(gf['longitude']), 6)
            dist = round(haversine_m(bias_lat, bias_lon, lat, lon)) if (bias_lat is not None and bias_lon is not None) else None
            seen.add((gf['name'], round(lat, 4), round(lon, 4)))
            out.append({'name': gf['name'], 'lat': lat, 'lon': lon, 'distance_m': dist, 'source': 'geofence', 'formatted_address': gf['name']})
        for addr in c.execute("SELECT DISTINCT ON (display_name) display_name, name, latitude, longitude FROM addresses WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND (display_name ILIKE %s OR name ILIKE %s) ORDER BY display_name, id DESC LIMIT 4", (f'%{q}%', f'%{q}%')).fetchall():
            lat, lon = round(float(addr['latitude']), 6), round(float(addr['longitude']), 6)
            pname = addr['name'] or str(addr['display_name']).split(',')[0]
            k = (pname, round(lat, 4), round(lon, 4))
            if k in seen:
                continue
            seen.add(k)
            dist = round(haversine_m(bias_lat, bias_lon, lat, lon)) if (bias_lat is not None and bias_lon is not None) else None
            out.append({'name': pname, 'lat': lat, 'lon': lon, 'distance_m': dist, 'source': 'addresses', 'formatted_address': addr['display_name']})
        city_rows = c.execute("SELECT city FROM addresses WHERE city IS NOT NULL AND trim(city) <> '' GROUP BY city ORDER BY count(*) DESC, max(id) DESC LIMIT 8").fetchall()
        extra_cities = [r['city'] for r in city_rows if r.get('city')]
    for cand in _amap_place_candidates(q, bias_lat=bias_lat, bias_lon=bias_lon, extra_cities=extra_cities, limit=limit):
        k = (cand['name'], round(cand['lat'], 4), round(cand['lon'], 4))
        if k in seen:
            continue
        seen.add(k)
        out.append(cand)
    return out[:limit]


def resolve_location(c, name, bias_lat=None, bias_lon=None):
    """Resolve a Chinese or English place name via geofences, recorded addresses, or Amap."""
    q = str(name or '').strip()
    if not q:
        return None
    extra_cities = []
    if c is not None:
        gf = c.execute(
            'SELECT name, latitude, longitude, radius FROM geofences WHERE name ILIKE %s ORDER BY id LIMIT 1',
            (f'%{q}%',),
        ).fetchone()
        if gf and gf['latitude'] is not None and gf['longitude'] is not None:
            return {
                'name': gf['name'],
                'lat': round(float(gf['latitude']), 6),
                'lon': round(float(gf['longitude']), 6),
                'radius_m': int(gf['radius'] or 200),
                'source': 'geofence',
                'formatted_address': gf['name'],
            }
        addr = c.execute(
            """SELECT display_name, name, latitude, longitude FROM addresses
               WHERE latitude IS NOT NULL AND longitude IS NOT NULL
                 AND (display_name ILIKE %s OR name ILIKE %s)
               ORDER BY id DESC LIMIT 1""",
            (f'%{q}%', f'%{q}%'),
        ).fetchone()
        if addr:
            return {
                'name': q,
                'lat': round(float(addr['latitude']), 6),
                'lon': round(float(addr['longitude']), 6),
                'radius_m': 250,
                'source': 'addresses',
                'formatted_address': addr['display_name'],
            }
        city_rows = c.execute(
            """SELECT city FROM addresses
               WHERE city IS NOT NULL AND trim(city) <> ''
               GROUP BY city ORDER BY count(*) DESC, max(id) DESC LIMIT 8"""
        ).fetchall()
        extra_cities = [r['city'] for r in city_rows if r.get('city')]
    amap_hit = _amap_place_lookup(q, bias_lat=bias_lat, bias_lon=bias_lon, extra_cities=extra_cities)
    if amap_hit:
        return {**amap_hit, 'name': q}
    return {'name': q, 'lat': None, 'lon': None, 'radius_m': 250, 'source': 'unresolved', 'formatted_address': ''}


def _hhmm_ok(val, fallback):
    s = str(val or '').strip()
    if re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d', s):
        return s
    return fallback


def normalize_rule(raw, vin='LRW3E7EU4TC072919'):
    """Validate and normalize an automation rule dictionary into canonical safe shape."""
    if not isinstance(raw, dict):
        raise ValueError('Rule must be an object')
    name = str(raw.get('name') or '自定义自动化规则').strip()[:80]
    description = str(raw.get('description') or '').strip()[:300]
    ai_summary = str(raw.get('ai_summary') or description).strip()[:400]
    ai_notes = str(raw.get('ai_notes') or '').strip()[:500]
    safety = str(raw.get('safety_level') or 'medium').lower()
    if safety not in ('low', 'medium', 'high'):
        safety = 'medium'
    cooldown_min = max(1, min(1440, int(raw.get('cooldown_min') or 60)))
    wake_if_asleep = bool(raw.get('wake_if_asleep', True))

    sched_in = raw.get('schedule') if isinstance(raw.get('schedule'), dict) else {}
    raw_days = sched_in.get('days')
    if not isinstance(raw_days, list) or not raw_days:
        days = [1, 2, 3, 4, 5, 6, 7]
    else:
        days = sorted({int(d) for d in raw_days if isinstance(d, (int, float)) and 1 <= int(d) <= 7}) or [1, 2, 3, 4, 5, 6, 7]
    schedule = {
        'days': days,
        'start_time': _hhmm_ok(sched_in.get('start_time'), '00:00'),
        'end_time': _hhmm_ok(sched_in.get('end_time'), '23:59'),
    }

    conds = []
    for item in (raw.get('conditions') or []):
        if not isinstance(item, dict):
            continue
        ctype = str(item.get('type') or '').strip()
        if ctype == 'parked_state':
            val = str(item.get('value') or 'parked')
            if val in ('parked', 'driving', 'charging', 'unplugged', 'any'):
                conds.append({'type': 'parked_state', 'value': val})
        elif ctype == 'location_name':
            loc_name = str(item.get('name') or '').strip()[:80]
            lat = item.get('lat')
            lon = item.get('lon')
            lat_f = round(float(lat), 6) if lat not in (None, '') else None
            lon_f = round(float(lon), 6) if lon not in (None, '') else None
            rad = max(50, min(5000, int(item.get('radius_m') or 250)))
            if loc_name or (lat_f is not None and lon_f is not None):
                conds.append({
                    'type': 'location_name',
                    'name': loc_name or '指定位置',
                    'lat': lat_f,
                    'lon': lon_f,
                    'radius_m': rad,
                    'formatted_address': str(item.get('formatted_address') or '')[:160],
                    'source': str(item.get('source') or ''),
                })
        elif ctype in ('outside_temp', 'inside_temp', 'battery_level'):
            op = str(item.get('op') or '<=')
            if op not in NUM_OPS:
                op = '<='
            val = float(item.get('value') if item.get('value') is not None else 10)
            if ctype == 'battery_level':
                val = max(0, min(100, round(val, 1)))
            else:
                val = max(-40.0, min(70.0, round(val, 1)))
            conds.append({'type': ctype, 'op': op, 'value': val})
        elif ctype == 'sentry_mode':
            conds.append({'type': 'sentry_mode', 'value': 'on' if str(item.get('value', 'on')) in ('on', 'true', 'True', '1') else 'off'})
        elif ctype == 'locked':
            conds.append({'type': 'locked', 'value': 'locked' if str(item.get('value', 'locked')) in ('locked', 'true', 'True', '1') else 'unlocked'})
        elif ctype == 'vehicle_online':
            val = str(item.get('value') or 'any')
            if val in ('online', 'asleep', 'any'):
                conds.append({'type': 'vehicle_online', 'value': val})

    actions = []
    for act in (raw.get('actions') or []):
        if not isinstance(act, dict):
            continue
        cmd = str(act.get('command') or '').strip()
        params = act.get('params') if isinstance(act.get('params'), dict) else {}
        if not cmd:
            continue
        _, _, cleaned = build_command_request(cmd, params, vin)
        actions.append({'command': cmd, 'params': cleaned})
    if not actions:
        raise ValueError('至少需要配置一个有效的车辆执行动作')

    return {
        'name': name,
        'description': description,
        'ai_summary': ai_summary,
        'ai_notes': ai_notes,
        'safety_level': safety,
        'cooldown_min': cooldown_min,
        'wake_if_asleep': wake_if_asleep,
        'schedule': schedule,
        'conditions': conds,
        'actions': actions,
    }


def _extract_temp_target(text, default=21.0):
    m = re.search(r'(?:加热到|升温到|制冷到|调到|设定到|设到|空调到|温度设为|调至|至|到)\s*(-?\d+(?:\.\d+)?)\s*(?:摄氏度|度|°C|℃|C)?', text, re.I)
    if m:
        return max(15.0, min(28.0, float(m.group(1))))
    return default


def parse_prompt_locally(prompt, snapshot=None, c=None):
    """Deterministic fallback rule designer for natural-language prompts."""
    text = str(prompt or '').strip()
    if not text:
        raise ValueError('请输入自动化提示词')

    days = [1, 2, 3, 4, 5, 6, 7]
    day_label = '每天'
    if re.search(r'工作日|周一到周五|周一至周五|上班日', text):
        days = [1, 2, 3, 4, 5]
        day_label = '工作日'
    elif re.search(r'周末|双休|周六日', text):
        days = [6, 7]
        day_label = '周末'
    else:
        wmap = {'周一': 1, '星期一': 1, '周二': 2, '星期二': 2, '周三': 3, '星期三': 3, '周四': 4, '星期四': 4, '周五': 5, '星期五': 5, '周六': 6, '星期六': 6, '周日': 7, '星期日': 7, '星期天': 7}
        picked = sorted({v for k, v in wmap.items() if k in text})
        if picked:
            days = picked
            day_label = '指定星期'

    start_time, end_time = '00:00', '23:59'
    cooldown_min = 120
    tr = re.search(r'(\d{1,2})[:点时](\d{0,2}).{0,4}(?:到|至|-|~)\s*(\d{1,2})[:点时](\d{0,2})', text)
    if tr:
        h1, m1, h2, m2 = int(tr.group(1)), int(tr.group(2) or 0), int(tr.group(3)), int(tr.group(4) or 0)
        start_time = f'{min(23, h1):02d}:{min(59, m1):02d}'
        end_time = f'{min(23, h2):02d}:{min(59, m2):02d}'
    else:
        tp = re.search(r'(?:(早上|早晨|上午|中午|下午|晚上|夜间|今晚)\s*)?(?:(\d{1,2}):(\d{2})|(\d{1,2})\s*[点时]\s*(?:(半)|(\d{1,2})\s*分?)?)', text)
        if tp:
            period = tp.group(1) or ''
            hh = int(tp.group(2) or tp.group(4))
            mm = int(tp.group(3)) if tp.group(3) is not None else (30 if tp.group(5) else int(tp.group(6) or 0))
            if period in ('下午', '晚上', '夜间', '今晚') and hh < 12:
                hh += 12
            hh = max(0, min(23, hh))
            mm = max(0, min(59, mm))
            start_min = hh * 60 + mm
            end_min = (start_min + 10) % 1440
            start_time = f'{hh:02d}:{mm:02d}'
            end_time = f'{end_min // 60:02d}:{end_min % 60:02d}'
            cooldown_min = 720
        elif re.search(r'晚上|夜间', text):
            start_time, end_time = '22:00', '06:00'
        elif re.search(r'早上|早晨|上午|上班前', text):
            start_time, end_time = '06:30', '10:30'

    conds = []
    if re.search(r'停在|停车|驻车|停放|不在行驶', text):
        conds.append({'type': 'parked_state', 'value': 'parked'})
    elif re.search(r'充电中|正在充电', text):
        conds.append({'type': 'parked_state', 'value': 'charging'})
    elif re.search(r'未插枪|没有充电', text):
        conds.append({'type': 'parked_state', 'value': 'unplugged'})

    loc_match = re.search(r'(?:停在|到达|位于|停于|离开|在)\s*([\u4e00-\u9fffA-Za-z0-9·_-]{2,24}?)(?:时|的时候|附近|并且|而且|且|同时|，|,|$|\s)', text)
    place_name = loc_match.group(1) if loc_match else ''
    if place_name and place_name not in ('工作日', '周末', '家以外', '外面', '车内', '车外', '夜间', '早上', '白天'):
        bias_lat = snapshot.get('latitude') if snapshot else None
        bias_lon = snapshot.get('longitude') if snapshot else None
        loc = resolve_location(c, place_name, bias_lat=bias_lat, bias_lon=bias_lon)
        conds.append({'type': 'location_name', **loc})

    temp_ex = re.search(r'(车外|室外|外面|环境|天气|气温|车内|座舱)(?:温度|气温)?\s*(?:很低|较低|偏低|太冷|寒冷|低于|小于|<|<=)\s*(-?\d+(?:\.\d+)?)?', text)
    if temp_ex:
        is_in = temp_ex.group(1) in ('车内', '座舱')
        val = float(temp_ex.group(2)) if temp_ex.group(2) else (10.0 if not is_in else 12.0)
        if not temp_ex.group(2) and '很低' in text:
            val = 8.0
        conds.append({'type': 'inside_temp' if is_in else 'outside_temp', 'op': '<=', 'value': val})
    elif re.search(r'气温很低|天气很冷|外面很冷|室外很冷', text):
        conds.append({'type': 'outside_temp', 'op': '<=', 'value': 8.0})
    else:
        temp_hi = re.search(r'(车外|室外|外面|车内|座舱)(?:温度|气温)?\s*(?:很高|太热|高于|大于|超过|>|>=)\s*(\d+(?:\.\d+)?)?', text)
        if temp_hi:
            is_in = temp_hi.group(1) in ('车内', '座舱')
            val = float(temp_hi.group(2)) if temp_hi.group(2) else (38.0 if is_in else 32.0)
            conds.append({'type': 'inside_temp' if is_in else 'outside_temp', 'op': '>=', 'value': val})

    bat_lo = re.search(r'电量\s*(?:低于|小于|不足|<|<=)\s*(\d+)\s*%?', text)
    if bat_lo:
        conds.append({'type': 'battery_level', 'op': '<=', 'value': int(bat_lo.group(1))})
    bat_hi = re.search(r'电量\s*(?:高于|大于|超过|>|>=|充到)\s*(\d+)\s*%?', text)
    if bat_hi and not re.search(r'上限|充到\s*\d+', text):
        conds.append({'type': 'battery_level', 'op': '>=', 'value': int(bat_hi.group(1))})

    if re.search(r'未锁|没有锁车|忘记锁', text):
        conds.append({'type': 'locked', 'value': 'unlocked'})

    actions = []
    if re.search(r'关闭空调|关掉空调|关空调', text):
        actions.append({'command': 'auto_conditioning_stop', 'params': {}})
    elif re.search(r'空调|加热|制冷|预热', text):
        actions.append({'command': 'auto_conditioning_start', 'params': {}})
        target_t = _extract_temp_target(text, 21.0)
        actions.append({'command': 'set_temps', 'params': {'driver_temp': target_t, 'passenger_temp': target_t}})
    if re.search(r'座椅加热', text):
        actions.append({'command': 'remote_seat_heater_request', 'params': {'heater': 0, 'level': 3}})
    if re.search(r'方向盘加热', text):
        actions.append({'command': 'remote_steering_wheel_heater_request', 'params': {'on': True}})
    if re.search(r'上锁|锁车', text) and '解锁' not in text:
        actions.append({'command': 'door_lock', 'params': {}})
    if re.search(r'开启哨兵|打开哨兵', text):
        actions.append({'command': 'set_sentry_mode', 'params': {'on': True}})
    elif re.search(r'关闭哨兵|关掉哨兵', text):
        actions.append({'command': 'set_sentry_mode', 'params': {'on': False}})
    if re.search(r'通风', text):
        actions.append({'command': 'window_control', 'params': {'command': 'vent'}})
    elif re.search(r'关窗', text):
        actions.append({'command': 'window_control', 'params': {'command': 'close'}})
    if re.search(r'开始充电|启动充电|充电', text) and '停止充电' not in text and '未插枪' not in text:
        lim = re.search(r'(?:上限|充到)\s*(\d+)\s*%?', text)
        if lim:
            actions.append({'command': 'set_charge_limit', 'params': {'percent': max(50, min(100, int(lim.group(1))))}})
        actions.append({'command': 'charge_start', 'params': {}})
    elif re.search(r'停止充电', text):
        actions.append({'command': 'charge_stop', 'params': {}})
    if re.search(r'闪灯', text):
        actions.append({'command': 'flash_lights', 'params': {}})
    if not actions:
        actions = [{'command': 'auto_conditioning_start', 'params': {}}]

    name_prefix = f'{day_label}' + (f'·{place_name}' if place_name else '')
    summary_parts = [f'{day_label} {start_time}-{end_time}']
    if place_name:
        summary_parts.append(f'位于「{place_name}」')
    ai_notes = '请复核地点坐标、温度阈值与冷却防抖时间；确认无误后点击「复核通过并启用」规则才会生效。'
    if any(cd.get('type') == 'location_name' and cd.get('lat') is None for cd in conds):
        ai_notes = '注意：未能自动匹配该地点经纬度，请点击条件卡片中的「检索地点」或「用当前车位置」补全坐标，否则位置条件无法精确判定。'

    return normalize_rule({
        'name': f'{name_prefix} 自动化'[:40],
        'description': text[:280],
        'ai_summary': '，'.join(summary_parts),
        'ai_notes': ai_notes,
        'safety_level': 'high' if any(a['command'] in ('door_unlock', 'window_control', 'remote_start_drive') for a in actions) else 'medium',
        'cooldown_min': cooldown_min,
        'wake_if_asleep': True,
        'schedule': {'days': days, 'start_time': start_time, 'end_time': end_time},
        'conditions': conds,
        'actions': actions,
    })


def build_vehicle_snapshot(c, car_id):
    """Gather current vehicle state, coordinates, temperatures, and battery from DB."""
    pos = c.execute(
        '''SELECT date, latitude, longitude, battery_level, inside_temp, outside_temp, speed, power
           FROM positions WHERE car_id=%s ORDER BY date DESC, id DESC LIMIT 1''',
        (car_id,),
    ).fetchone() or {}
    st = c.execute('SELECT state, start_date FROM states WHERE car_id=%s ORDER BY start_date DESC LIMIT 1', (car_id,)).fetchone() or {}
    fv_rows = c.execute(
        "SELECT path, value, COALESCE(source_time, received_at) AS ts "
        "FROM field_values "
        "WHERE car_id=%s AND endpoint IN ('vehicle_data', 'vehicle_data_cached', 'fleet_telemetry') "
        "ORDER BY COALESCE(source_time, received_at) ASC",
        (car_id,),
    ).fetchall()
    fv = {}
    fv_ts = {}
    def _as_utc(dt):
        if dt is None:
            return None
        return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)

    for r in fv_rows:
        fv[r['path']] = r['value']
        fv_ts[r['path']] = _as_utc(r['ts'])

    def pick(*keys, default=None, pos_ts=None):
        best_val = None
        best_ts = None
        for k in keys:
            if k in fv and fv[k] is not None:
                ts = fv_ts.get(k)
                if best_val is None or (ts is not None and (best_ts is None or ts >= best_ts)):
                    best_val = fv[k]
                    best_ts = ts
        if default is not None and pos_ts is not None and best_ts is not None and pos_ts > best_ts:
            return default
        return best_val if best_val is not None else default

    pos_ts = _as_utc(pos.get('date'))
    lat = pick('Location.latitude', 'drive_state.latitude', 'location.latitude', default=pos.get('latitude'), pos_ts=pos_ts)
    lon = pick('Location.longitude', 'drive_state.longitude', 'location.longitude', default=pos.get('longitude'), pos_ts=pos_ts)
    outside_temp = pick('OutsideTemp', 'climate_state.outside_temp', 'outside_temp', default=pos.get('outside_temp'), pos_ts=pos_ts)
    inside_temp = pick('InsideTemp', 'climate_state.inside_temp', 'inside_temp', default=pos.get('inside_temp'), pos_ts=pos_ts)
    battery = pick('Soc', 'charge_state.battery_level', 'soc', default=pos.get('battery_level'), pos_ts=pos_ts)
    charging_state = str(pick('DetailedChargeState', 'charge_state.charging_state', 'detailed_charge_state', default='') or '')
    shift_state = str(pick('Gear', 'drive_state.shift_state', 'gear', default='') or '')
    locked = pick('Locked', 'vehicle_state.locked', 'locked')
    sentry = pick('SentryMode', 'vehicle_state.sentry_mode', 'sentry_mode')
    hvac_on = pick('HvacPower', 'climate_state.is_climate_on', 'hvac_power')
    online_state = str(st.get('state') or 'unknown')
    speed = float(pos.get('speed') or 0)
    is_charging = charging_state.lower() in ('charging', 'starting') or online_state == 'charging'
    is_driving = online_state == 'driving' or shift_state in ('D', 'R', 'N') or speed > 2

    return {
        'online_state': online_state,
        'parked_state': 'driving' if is_driving else ('charging' if is_charging else 'parked'),
        'is_charging': is_charging,
        'is_driving': is_driving,
        'latitude': float(lat) if lat is not None else None,
        'longitude': float(lon) if lon is not None else None,
        'outside_temp': float(outside_temp) if outside_temp is not None else None,
        'inside_temp': float(inside_temp) if inside_temp is not None else None,
        'battery_level': float(battery) if battery is not None else None,
        'locked': bool(locked) if locked is not None else None,
        'sentry_mode': bool(sentry) if sentry is not None else None,
        'hvac_on': bool(hvac_on) if hvac_on is not None else None,
        'charging_state': charging_state,
    }


def _cmp(lhs, op, rhs):
    if op == '<':
        return lhs < rhs
    if op == '<=':
        return lhs <= rhs
    if op == '>':
        return lhs > rhs
    if op == '>=':
        return lhs >= rhs
    if op == '==':
        return abs(lhs - rhs) < 1e-6
    return False


def _in_schedule(schedule, local_dt):
    days = schedule.get('days') or [1, 2, 3, 4, 5, 6, 7]
    wd = local_dt.isoweekday()
    if wd not in days:
        return False, f'星期{wd}'
    hhmm = local_dt.strftime('%H:%M')
    st = schedule.get('start_time') or '00:00'
    ed = schedule.get('end_time') or '23:59'
    if st <= ed:
        ok = st <= hhmm <= ed
    else:
        ok = hhmm >= st or hhmm <= ed
    return ok, hhmm


def evaluate_rule(c, rule_row, car_id, now_utc=None, respect_cooldown=True):
    """Evaluate schedule, cooldown, and every condition of a rule against live vehicle state."""
    now_utc = now_utc or datetime.now(timezone.utc)
    local_dt = now_utc.astimezone(ZONE)
    rule = rule_row.get('rule_json') if isinstance(rule_row, dict) and 'rule_json' in rule_row else rule_row
    snap = build_vehicle_snapshot(c, car_id)
    checks = []

    sched = rule.get('schedule') or {}
    sched_ok, actual_time = _in_schedule(sched, local_dt)
    checks.append({
        'type': 'schedule',
        'label': '执行时间窗',
        'passed': sched_ok,
        'actual': f"周{local_dt.isoweekday()} {local_dt.strftime('%H:%M')}",
        'expected': f"周{','.join(map(str, sched.get('days', [])))} {sched.get('start_time', '00:00')}-{sched.get('end_time', '23:59')}",
    })

    for cond in (rule.get('conditions') or []):
        ct = cond.get('type')
        if ct == 'parked_state':
            want = cond.get('value', 'parked')
            if want == 'any':
                passed = True
            elif want == 'unplugged':
                passed = not snap['is_charging'] and snap['charging_state'].lower() in ('', 'disconnected')
            elif want == 'parked':
                passed = not snap['is_driving']
            else:
                passed = snap['parked_state'] == want
            checks.append({'type': ct, 'label': '车辆状态', 'passed': passed, 'actual': snap['parked_state'], 'expected': want})
        elif ct == 'location_name':
            lat, lon = cond.get('lat'), cond.get('lon')
            rad = int(cond.get('radius_m') or 250)
            if lat is not None and lon is not None and snap['latitude'] is not None and snap['longitude'] is not None:
                dist = round(haversine_m(snap['latitude'], snap['longitude'], float(lat), float(lon)))
                passed = dist <= rad
                actual = f'距离目标 {dist} 米'
            else:
                passed = False
                actual = '缺少目标坐标或车辆坐标'
            checks.append({'type': ct, 'label': f"地点：{cond.get('name', '')}", 'passed': passed, 'actual': actual, 'expected': f'半径 <= {rad} 米'})
        elif ct in ('outside_temp', 'inside_temp', 'battery_level'):
            actual_val = snap.get(ct)
            op = cond.get('op', '<=')
            target = float(cond.get('value', 0))
            passed = actual_val is not None and _cmp(float(actual_val), op, target)
            unit = '%' if ct == 'battery_level' else '°C'
            lbl = {'outside_temp': '车外温度', 'inside_temp': '车内温度', 'battery_level': '电池电量'}[ct]
            checks.append({'type': ct, 'label': lbl, 'passed': passed, 'actual': f'{actual_val}{unit}' if actual_val is not None else '未知', 'expected': f'{op} {target}{unit}'})
        elif ct == 'sentry_mode':
            want = cond.get('value') == 'on'
            passed = snap['sentry_mode'] is not None and snap['sentry_mode'] == want
            checks.append({'type': ct, 'label': '哨兵模式', 'passed': passed, 'actual': str(snap['sentry_mode']), 'expected': str(want)})
        elif ct == 'locked':
            want = cond.get('value') == 'locked'
            passed = snap['locked'] is not None and snap['locked'] == want
            checks.append({'type': ct, 'label': '车门锁状态', 'passed': passed, 'actual': str(snap['locked']), 'expected': str(want)})
        elif ct == 'vehicle_online':
            want = cond.get('value', 'any')
            passed = want == 'any' or snap['online_state'] == want
            checks.append({'type': ct, 'label': '在线状态', 'passed': passed, 'actual': snap['online_state'], 'expected': want})

    cooldown_min = int(rule.get('cooldown_min') or 60)
    cooldown_blocked = False
    remaining_min = 0
    last_trig = rule_row.get('last_triggered_at') if isinstance(rule_row, dict) else None
    if respect_cooldown and last_trig is not None:
        if last_trig.tzinfo is None:
            last_trig = last_trig.replace(tzinfo=timezone.utc)
        elapsed = (now_utc - last_trig).total_seconds() / 60.0
        if elapsed < cooldown_min:
            cooldown_blocked = True
            remaining_min = max(1, int(math.ceil(cooldown_min - elapsed)))

    all_passed = all(ch['passed'] for ch in checks) and len(checks) > 0
    return {
        'matched': all_passed and not cooldown_blocked,
        'conditions_passed': all_passed,
        'cooldown_blocked': cooldown_blocked,
        'next_eligible_in_min': remaining_min,
        'checks': checks,
        'snapshot': snap,
    }


def extract_json_object(text):
    """Extract the first JSON object from an LLM reply."""
    s = str(text or '').strip()
    fence = re.search(r'```(?:json)?\s*(\{.*?\})\s*```', s, re.S)
    if fence:
        s = fence.group(1)
    start = s.find('{')
    end = s.rfind('}')
    if start == -1 or end <= start:
        raise ValueError('AI 未返回有效 JSON 结构')
    return json.loads(s[start:end + 1])


def ai_system_prompt(snapshot, known_places):
    """System prompt guiding the LLM to produce structured, human-reviewable Tesla automation JSON."""
    return (
        '你是 Tesla Journal 的自动化规则设计专家。请把用户的自然语言需求转换为严格、安全的 JSON 自动化规则，供车主人工复核。\n'
        '只允许输出一个 JSON 对象，不要附加 markdown 以外的解释文字。\n'
        'JSON 字段结构：\n'
        '{\n'
        '  "name": "简短中文规则名称(<=24字)",\n'
        '  "description": "清晰中文触发条件与动作描述",\n'
        '  "ai_summary": "一句话总结何时触发以及会执行什么动作",\n'
        '  "ai_notes": "给车主复核时的安全提醒或参数说明（如低温阈值默认8°C、是否需要唤醒等）",\n'
        '  "safety_level": "low" | "medium" | "high",\n'
        '  "cooldown_min": 整数(定点时刻如07:45触发建议设720防止当天重复; 持续条件设60~180),\n'
        '  "wake_if_asleep": true | false,\n'
        '  "schedule": {"days": [1..7，1=周一..7=周日], "start_time": "HH:MM", "end_time": "HH:MM（定点如早上7点45则设07:45到07:55窗口）"},\n'
        '  "conditions": [\n'
        '    {"type": "parked_state", "value": "parked" | "driving" | "charging" | "unplugged"},\n'
        '    {"type": "location_name", "name": "地名(如恒大御景居)", "radius_m": 250},\n'
        '    {"type": "outside_temp", "op": "<=" | "<" | ">=" | ">", "value": 数字摄氏度},\n'
        '    {"type": "inside_temp", "op": "<=" | "<" | ">=" | ">", "value": 数字摄氏度},\n'
        '    {"type": "battery_level", "op": "<=" | "<" | ">=" | ">", "value": 百分比0..100},\n'
        '    {"type": "sentry_mode", "value": "on" | "off"},\n'
        '    {"type": "locked", "value": "locked" | "unlocked"}\n'
        '  ],\n'
        '  "actions": [\n'
        '    {"command": "指令名", "params": {参数}}\n'
        '  ]\n'
        '}\n'
        '允许使用的 actions command 及 params：\n'
        '- auto_conditioning_start {}\n'
        '- auto_conditioning_stop {}\n'
        '- set_temps {"driver_temp": 15..28, "passenger_temp": 15..28}\n'
        '- set_preconditioning_max {"on": true/false, "manual_override": true}\n'
        '- set_climate_keeper_mode {"climate_keeper_mode": 0|1|2|3}\n'
        '- set_cabin_overheat_protection {"on": true/false, "fan_only": true/false}\n'
        '- remote_seat_heater_request {"heater": 0|1|2|4|5, "level": 0..3}\n'
        '- remote_steering_wheel_heater_request {"on": true/false}\n'
        '- door_lock {} / door_unlock {}\n'
        '- window_control {"command": "vent" | "close"}\n'
        '- set_sentry_mode {"on": true/false}\n'
        '- charge_start {} / charge_stop {}\n'
        '- set_charge_limit {"percent": 50..100}\n'
        '- set_charging_amps {"charging_amps": 1..48}\n'
        '- flash_lights {} / honk_horn {}\n'
        f'当前车辆快照：{json.dumps(snapshot, ensure_ascii=False)}\n'
        f'数据库已知地点参考：{json.dumps(known_places, ensure_ascii=False)}'
    )


def normalize_ntfy_url(raw):
    """Normalize and validate an ntfy topic URL (defaults scheme to http://)."""
    s = str(raw or '').strip()
    if not s:
        return ''
    if not re.match(r'^https?://', s, re.I):
        s = 'http://' + s.lstrip('/')
    u = urllib.parse.urlsplit(s)
    if u.scheme not in ('http', 'https') or not u.netloc or not u.path.strip('/'):
        raise ValueError('请输入有效的 ntfy 主题地址（例如 http://64.204.27.192/locrianfifth）')
    return urllib.parse.urlunsplit((u.scheme.lower(), u.netloc, '/' + u.path.strip('/'), '', ''))


def get_ntfy_settings(c, car_id=1):
    """Return persisted ntfy notification settings for a vehicle, seeding default if absent."""
    row = c.execute(
        'SELECT ntfy_enabled, ntfy_url, updated_at FROM automation_settings WHERE car_id=%s',
        (car_id,),
    ).fetchone()
    if not row:
        c.execute(
            'INSERT INTO automation_settings(car_id, ntfy_enabled, ntfy_url) VALUES(%s, true, %s) ON CONFLICT (car_id) DO NOTHING',
            (car_id, DEFAULT_NTFY_URL),
        )
        row = c.execute(
            'SELECT ntfy_enabled, ntfy_url, updated_at FROM automation_settings WHERE car_id=%s',
            (car_id,),
        ).fetchone()
    return {
        'ntfy_enabled': bool(row['ntfy_enabled']) if row else True,
        'ntfy_url': (row['ntfy_url'] if row else DEFAULT_NTFY_URL) or DEFAULT_NTFY_URL,
        'updated_at': row['updated_at'] if row else None,
    }


def save_ntfy_settings(c, car_id, ntfy_url, ntfy_enabled=True):
    """Validate and save ntfy subscription URL and enabled toggle."""
    enabled = bool(ntfy_enabled)
    norm = normalize_ntfy_url(ntfy_url)
    if enabled and not norm:
        raise ValueError('启用通知时必须填写 ntfy 主题地址')
    row = c.execute(
        """INSERT INTO automation_settings(car_id, ntfy_enabled, ntfy_url, updated_at)
           VALUES(%s, %s, %s, now())
           ON CONFLICT (car_id) DO UPDATE
           SET ntfy_enabled=excluded.ntfy_enabled, ntfy_url=excluded.ntfy_url, updated_at=now()
           RETURNING ntfy_enabled, ntfy_url, updated_at""",
        (car_id, enabled, norm),
    ).fetchone()
    return {'ntfy_enabled': bool(row['ntfy_enabled']), 'ntfy_url': row['ntfy_url'], 'updated_at': row['updated_at']}


def send_ntfy_notification(url, title, message, priority='default', tags=None, timeout=8):
    """Publish a notification to an ntfy topic URL."""
    try:
        target = normalize_ntfy_url(url)
    except ValueError as e:
        return False, 400, str(e)
    if not target:
        return False, 400, '未配置 ntfy 主题地址'
    headers = {
        'Content-Type': 'text/plain; charset=utf-8',
        'Title': Header(str(title or 'Tesla Journal'), 'utf-8').encode(),
        'Priority': str(priority or 'default'),
        'User-Agent': 'TeslaJournal/2.0',
    }
    if tags:
        headers['Tags'] = ','.join(str(t) for t in tags if t)
    req = urllib.request.Request(target, data=str(message or '').encode('utf-8'), headers=headers, method='POST')
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(req, timeout=timeout) as r:
            return (200 <= r.status < 300), r.status, 'ok'
    except urllib.error.HTTPError as e:
        return False, e.code, f'HTTP {e.code}'
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        return False, 0, str(getattr(e, 'reason', e))[:160]


def notify_automation_event(c, car_id, rule_name, trigger_source, all_ok, actions, snapshot=None):
    """Send ntfy notification when an automation rule triggers (success or failure)."""
    cfg = get_ntfy_settings(c, car_id)
    if not cfg.get('ntfy_enabled') or not cfg.get('ntfy_url'):
        return False, 0, 'ntfy_disabled'
    snap = snapshot or {}
    src_lbl = {'scheduler': '定时调度', 'manual': '手动立即执行'}.get(trigger_source, trigger_source)
    now_str = datetime.now(ZONE).strftime('%Y-%m-%d %H:%M:%S')
    act_lines = []
    for a in (actions or []):
        cmd = a.get('command', '')
        st = '成功' if a.get('ok') else f"失败({a.get('reason') or a.get('status') or 'error'})"
        act_lines.append(f"- {cmd}: {st}")
    snap_bits = []
    if snap.get('outside_temp') is not None:
        snap_bits.append(f"车外 {snap['outside_temp']}°C")
    if snap.get('inside_temp') is not None:
        snap_bits.append(f"车内 {snap['inside_temp']}°C")
    if snap.get('battery_level') is not None:
        snap_bits.append(f"电量 {int(round(float(snap['battery_level'])))}%")
    status_word = '触发并执行成功' if all_ok else '触发但执行失败'
    title = f"Tesla 自动化{status_word}：{rule_name}"
    body = '\n'.join([
        f"规则：{rule_name}",
        f"状态：{status_word}（{src_lbl}）",
        f"时间：{now_str}",
        *(['车辆：' + ' · '.join(snap_bits)] if snap_bits else []),
        '动作明细：',
        *(act_lines or ['- 无动作']),
    ])
    tags = ['white_check_mark', 'red_car'] if all_ok else ['warning', 'red_car']
    prio = 'default' if all_ok else 'high'
    return send_ntfy_notification(cfg['ntfy_url'], title, body, priority=prio, tags=tags)
