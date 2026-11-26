"""Chinese reverse-geocoding helper for drives and charging sessions."""
import json
import time
import urllib.error
import urllib.request
from psycopg.types.json import Jsonb

NOMINATIM = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat={lat}&lon={lon}&accept-language=zh-CN'


def format_zh_address(payload):
    """Build a concise Chinese address string from Nominatim reverse payload."""
    addr = payload.get('address') if isinstance(payload, dict) else {}
    if not isinstance(addr, dict):
        return payload.get('display_name') if isinstance(payload, dict) else None
    parts = []
    for key in ('state', 'city', 'county', 'district', 'town', 'suburb', 'neighbourhood', 'road', 'house_number'):
        val = addr.get(key)
        if val and val not in parts:
            parts.append(val)
    poi = payload.get('name')
    if poi and poi not in parts:
        parts.append(poi)
    if parts:
        return ''.join(parts) if any('\u4e00' <= ch <= '\u9fff' for ch in ''.join(parts)) else ', '.join(parts)
    return payload.get('display_name')


def reverse_zh(lat, lon):
    url = NOMINATIM.format(lat=lat, lon=lon)
    req = urllib.request.Request(url, headers={'User-Agent': 'TeslaJournal/2.0'})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(req, timeout=12) as r:
        data = json.load(r)
    display = format_zh_address(data)
    return display, data


def find_or_create_address(c, lat, lon):
    if lat is None or lon is None:
        return None
    lat_f = float(lat)
    lon_f = float(lon)
    nearby = c.execute(
        '''SELECT id FROM addresses
           WHERE abs(latitude::double precision - %s) < 0.0004
             AND abs(longitude::double precision - %s) < 0.0004
           ORDER BY id LIMIT 1''',
        (lat_f, lon_f),
    ).fetchone()
    if nearby:
        return nearby['id']
    display, raw = reverse_zh(lat_f, lon_f)
    if not display:
        return None
    addr = raw.get('address') or {}
    row = c.execute(
        '''INSERT INTO addresses(display_name, latitude, longitude, name, house_number, road, neighbourhood, city, county, postcode, state, state_district, country, raw, osm_id, osm_type, inserted_at, updated_at)
           VALUES(%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, now(), now())
           RETURNING id''',
        (
            display,
            lat_f,
            lon_f,
            raw.get('name') or None,
            addr.get('house_number'),
            addr.get('road'),
            addr.get('suburb') or addr.get('neighbourhood'),
            addr.get('city') or addr.get('town'),
            addr.get('county') or addr.get('district'),
            addr.get('postcode'),
            addr.get('state'),
            addr.get('state_district'),
            addr.get('country'),
            Jsonb(raw),
            raw.get('osm_id'),
            raw.get('osm_type'),
        ),
    ).fetchone()
    return row['id']


def resolve_pending_addresses(c):
    """Fill missing Chinese addresses on new drives and charging sessions."""
    drives = c.execute(
        '''SELECT d.id, d.start_address_id, d.end_address_id, d.start_position_id, d.end_position_id,
                  sp.latitude AS slat, sp.longitude AS slon, ep.latitude AS elat, ep.longitude AS elon
           FROM drives d
           LEFT JOIN positions sp ON sp.id = d.start_position_id
           LEFT JOIN positions ep ON ep.id = d.end_position_id
           WHERE (d.start_address_id IS NULL AND sp.latitude IS NOT NULL)
              OR (d.end_address_id IS NULL AND d.end_date IS NOT NULL AND ep.latitude IS NOT NULL)
           ORDER BY d.id DESC LIMIT 5'''
    ).fetchall()
    for d in drives:
        if d['start_address_id'] is None and d['slat'] is not None:
            try:
                aid = find_or_create_address(c, d['slat'], d['slon'])
                if aid:
                    c.execute('UPDATE drives SET start_address_id=%s WHERE id=%s', (aid, d['id']))
                time.sleep(1.1)
            except (urllib.error.URLError, TimeoutError, ValueError):
                pass
        if d['end_address_id'] is None and d['elat'] is not None:
            try:
                aid = find_or_create_address(c, d['elat'], d['elon'])
                if aid:
                    c.execute('UPDATE drives SET end_address_id=%s WHERE id=%s', (aid, d['id']))
                time.sleep(1.1)
            except (urllib.error.URLError, TimeoutError, ValueError):
                pass

    charges = c.execute(
        '''SELECT q.id, q.position_id, p.latitude, p.longitude
           FROM charging_processes q
           JOIN positions p ON p.id = q.position_id
           WHERE q.address_id IS NULL AND p.latitude IS NOT NULL
           ORDER BY q.id DESC LIMIT 5'''
    ).fetchall()
    for ch in charges:
        try:
            aid = find_or_create_address(c, ch['latitude'], ch['longitude'])
            if aid:
                c.execute('UPDATE charging_processes SET address_id=%s WHERE id=%s', (aid, ch['id']))
            time.sleep(1.1)
        except (urllib.error.URLError, TimeoutError, ValueError):
            pass


def backfill_zh(c):
    """Re-geocode existing addresses into Chinese display names."""
    rows = c.execute('SELECT id, latitude, longitude, display_name FROM addresses ORDER BY id').fetchall()
    updated = []
    for r in rows:
        display, raw = reverse_zh(r['latitude'], r['longitude'])
        if not display:
            continue
        addr = raw.get('address') or {}
        c.execute(
            '''UPDATE addresses
               SET display_name=%s, name=%s, house_number=%s, road=%s, neighbourhood=%s,
                   city=%s, county=%s, postcode=%s, state=%s, state_district=%s, country=%s,
                   raw=%s, updated_at=now()
               WHERE id=%s''',
            (
                display,
                raw.get('name') or None,
                addr.get('house_number'),
                addr.get('road'),
                addr.get('suburb') or addr.get('neighbourhood'),
                addr.get('city') or addr.get('town'),
                addr.get('county') or addr.get('district'),
                addr.get('postcode'),
                addr.get('state'),
                addr.get('state_district'),
                addr.get('country'),
                Jsonb(raw),
                r['id'],
            ),
        )
        updated.append({'id': r['id'], 'display_name': display})
        time.sleep(1.1)
    return updated
