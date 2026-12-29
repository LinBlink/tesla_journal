"""Deterministic origin-destination naming engine for completed drives (zero AI)."""
import math
import re

PAIR_RADIUS_M = 400.0
PLACE_RADIUS_M = 400.0
AMBIGUITY_MARGIN_M = 60.0
SAME_SPOT_M = 120.0
ROUND_TRIP_ENDPOINT_M = 800.0
MAX_ROUND_TRIP_KM = 4.0

_FROM_TO_PATTERNS = (
    (re.compile(r'^从(.+?)回(.+)$'), lambda m: (m.group(1), m.group(2))),
    (re.compile(r'^吃完(.+?)回(.+)$'), lambda m: ('吃' + m.group(1), m.group(2))),
    (re.compile(r'^(.+?)后回(.+)$'), lambda m: (m.group(1), m.group(2))),
    (re.compile(r'^(.+?)\s*(?:→|->|到|至)\s*(.+)$'), lambda m: (m.group(1), m.group(2))),
    (re.compile(r'^(?:back\s+home|home)\s+from\s+(.+)$', re.I), lambda m: (m.group(1), 'Home')),
    (re.compile(r'^from\s+(.+?)\s+to\s+(.+)$', re.I), lambda m: (m.group(1), m.group(2))),
    (re.compile(r'^(.+?)\s+to\s+(.+)$', re.I), lambda m: (m.group(1), m.group(2))),
)
_TO_PATTERNS = (
    re.compile(r'^去(.+)$'),
    re.compile(r'^(?:go\s+)?to\s+(.+)$', re.I),
)


def _finite_coord(lat, lon):
    if lat is None or lon is None:
        return None
    try:
        la, lo = float(lat), float(lon)
    except (TypeError, ValueError):
        return None
    if not (math.isfinite(la) and math.isfinite(lo)):
        return None
    if abs(la) > 90 or abs(lo) > 180 or (la == 0.0 and lo == 0.0):
        return None
    return la, lo


def geo_dist_m(lat1, lon1, lat2, lon2):
    """Return great-circle distance in meters, or None if coordinates are missing."""
    a = _finite_coord(lat1, lon1)
    b = _finite_coord(lat2, lon2)
    if not a or not b:
        return None
    r = math.pi / 180.0
    la1, lo1 = a[0] * r, a[1] * r
    la2, lo2 = b[0] * r, b[1] * r
    dla = la2 - la1
    dlo = lo2 - lo1
    h = math.sin(dla * 0.5) ** 2 + math.cos(la1) * math.cos(la2) * math.sin(dlo * 0.5) ** 2
    return 6371000.0 * 2.0 * math.atan2(math.sqrt(h), math.sqrt(max(0.0, 1.0 - h)))


def _normalize_place(label):
    text = (label or '').strip()
    if text in ('家', '家里'):
        return '家'
    if text.lower() == 'home':
        return 'Home'
    return text


def extract_place_pair(custom_name):
    """Extract (origin_label, dest_label, kind) from directional trip names."""
    name = (custom_name or '').strip()
    if not name:
        return None, None, None
    for pattern, builder in _FROM_TO_PATTERNS:
        m = pattern.match(name)
        if m:
            origin, dest = builder(m)
            o_norm, d_norm = _normalize_place(origin), _normalize_place(dest)
            if o_norm and d_norm:
                return o_norm, d_norm, 'from_to'
    for pattern in _TO_PATTERNS:
        m = pattern.match(name)
        if m:
            d_norm = _normalize_place(m.group(1))
            if d_norm:
                return None, d_norm, 'to'
    return None, None, None


def _round_trip_compatible(target_km, ref_km):
    if target_km is None or ref_km is None:
        return target_km is None or target_km <= MAX_ROUND_TRIP_KM
    return 0.3 * ref_km <= target_km <= max(MAX_ROUND_TRIP_KM, 2.0 * ref_km)


def _match_place(lat, lon, place_anchors, radius_m=PLACE_RADIUS_M):
    candidates = []
    for place, anchors in place_anchors.items():
        best_dist = None
        best_anchor = None
        for a_lat, a_lon, ref_id in anchors:
            dist = geo_dist_m(lat, lon, a_lat, a_lon)
            if dist is None or dist > radius_m:
                continue
            if best_dist is None or dist < best_dist:
                best_dist = dist
                best_anchor = (a_lat, a_lon, ref_id)
        if best_anchor is not None:
            candidates.append((best_dist, -(best_anchor[2] or 0), place, best_anchor))
    if not candidates:
        return None, None
    candidates.sort()
    best_dist, _, best_place, best_anchor = candidates[0]
    for other_dist, _, other_place, other_anchor in candidates[1:]:
        if other_place == best_place:
            continue
        if other_dist - best_dist < AMBIGUITY_MARGIN_M:
            sep = geo_dist_m(best_anchor[0], best_anchor[1], other_anchor[0], other_anchor[1])
            if sep is None or sep > SAME_SPOT_M:
                return None, f'{best_place} / {other_place}'
    return {
        'place': best_place,
        'dist_m': round(best_dist),
        'ref_id': best_anchor[2],
    }, None


def build_place_index(manual_drives, geofences=None):
    """Build multi-anchor place clusters and canonical route names from manual trips."""
    ordered = sorted(manual_drives, key=lambda d: d['id'], reverse=True)
    place_anchors = {}

    def add_anchor(place, lat, lon, ref_id):
        if not place or _finite_coord(lat, lon) is None:
            return
        place_anchors.setdefault(place, []).append((float(lat), float(lon), ref_id))

    for gf in (geofences or ()):
        name = _normalize_place(gf.get('name'))
        if name:
            add_anchor(name, gf.get('latitude'), gf.get('longitude'), None)

    parsed = []
    for d in ordered:
        origin_lbl, dest_lbl, kind = extract_place_pair(d.get('custom_name'))
        parsed.append((d, origin_lbl, dest_lbl, kind))
        if kind == 'from_to':
            add_anchor(origin_lbl, d['start_lat'], d['start_lon'], d['id'])
            add_anchor(dest_lbl, d['end_lat'], d['end_lon'], d['id'])
        elif kind == 'to':
            add_anchor(dest_lbl, d['end_lat'], d['end_lon'], d['id'])

    # Bind origins of `去X` trips to existing hub anchors (e.g. `家`), or infer a
    # shared hub when multiple `去X` trips depart from the same location.
    to_starts = []
    for d, origin_lbl, dest_lbl, kind in parsed:
        if kind != 'to':
            continue
        matched, _ = _match_place(d['start_lat'], d['start_lon'], place_anchors)
        if matched:
            add_anchor(matched['place'], d['start_lat'], d['start_lon'], d['id'])
        else:
            to_starts.append(d)
    if '家' not in place_anchors and len(to_starts) >= 2:
        anchor = to_starts[0]
        if all((geo_dist_m(anchor['start_lat'], anchor['start_lon'], x['start_lat'], x['start_lon']) or 1e9) <= PLACE_RADIUS_M for x in to_starts[1:]):
            for x in to_starts:
                add_anchor('家', x['start_lat'], x['start_lon'], x['id'])

    route_names = {}
    for d, _, _, _ in parsed:
        sp, s_amb = _match_place(d['start_lat'], d['start_lon'], place_anchors)
        ep, e_amb = _match_place(d['end_lat'], d['end_lon'], place_anchors)
        if sp and ep and not s_amb and not e_amb:
            key = (sp['place'], ep['place'])
            if key not in route_names:
                route_names[key] = (d['custom_name'].strip(), d['id'], _to_float(d.get('distance')))
    return place_anchors, route_names


def _to_float(value):
    if value is None:
        return None
    try:
        v = float(value)
        return v if math.isfinite(v) else None
    except (TypeError, ValueError):
        return None


def choose_drive_name(target, ref_drives, geofences=None, lang='zh'):
    """Pure deterministic origin-destination matcher for one drive."""
    t_start = _finite_coord(target.get('start_lat'), target.get('start_lon'))
    t_end = _finite_coord(target.get('end_lat'), target.get('end_lon'))
    if not t_start or not t_end:
        return {'matched': False, 'drive_id': target.get('id'), 'reason': '缺少有效的起点或终点坐标'}

    target_km = _to_float(target.get('distance'))
    manual_refs = []
    for r in ref_drives:
        if r.get('id') == target.get('id'):
            continue
        if r.get('name_source') != 'manual':
            continue
        name = (r.get('custom_name') or '').strip()
        if not name:
            continue
        if _finite_coord(r.get('start_lat'), r.get('start_lon')) and _finite_coord(r.get('end_lat'), r.get('end_lon')):
            manual_refs.append({**r, 'custom_name': name})

    if not manual_refs and not geofences:
        return {'matched': False, 'drive_id': target.get('id'), 'reason': '暂无手动命名的参考行程，请先手动命名至少一条同类行程'}

    # Tier 1: Direct origin + destination pair match against manual drives.
    direct = []
    for m in manual_refs:
        sd = geo_dist_m(t_start[0], t_start[1], m['start_lat'], m['start_lon'])
        ed = geo_dist_m(t_end[0], t_end[1], m['end_lat'], m['end_lon'])
        if sd is None or ed is None or sd > PAIR_RADIUS_M or ed > PAIR_RADIUS_M:
            continue
        span_m = geo_dist_m(m['start_lat'], m['start_lon'], m['end_lat'], m['end_lon'])
        if span_m is not None and span_m <= ROUND_TRIP_ENDPOINT_M:
            if not _round_trip_compatible(target_km, _to_float(m.get('distance'))):
                continue
        direct.append((int((sd + ed) // 50), -m['id'], sd + ed, sd, ed, m))

    if direct:
        direct.sort(key=lambda item: (item[0], item[1]))
        _, _, best_total, best_sd, best_ed, best_m = direct[0]
        ambiguous = False
        for _, _, total, _, _, other_m in direct[1:]:
            if other_m['custom_name'] == best_m['custom_name']:
                continue
            if abs(total - best_total) < AMBIGUITY_MARGIN_M:
                sep_s = geo_dist_m(best_m['start_lat'], best_m['start_lon'], other_m['start_lat'], other_m['start_lon']) or 0.0
                sep_e = geo_dist_m(best_m['end_lat'], best_m['end_lon'], other_m['end_lat'], other_m['end_lon']) or 0.0
                if max(sep_s, sep_e) > SAME_SPOT_M:
                    ambiguous = True
                    break
        if not ambiguous:
            return {
                'matched': True,
                'drive_id': target.get('id'),
                'custom_name': best_m['custom_name'],
                'name_source': 'auto',
                'matched_drive_id': best_m['id'],
                'reason': f"起止点直匹（起点偏差 {round(best_sd)}m · 终点偏差 {round(best_ed)}m · 参考 #{best_m['id']}）",
            }

    # Tier 2: Learned multi-anchor Place-Graph matching (handles multi-gate Home & asymmetric routes).
    place_anchors, route_names = build_place_index(manual_refs, geofences=geofences)
    sp, s_amb = _match_place(t_start[0], t_start[1], place_anchors)
    ep, e_amb = _match_place(t_end[0], t_end[1], place_anchors)
    if s_amb or e_amb:
        return {'matched': False, 'drive_id': target.get('id'), 'reason': f"起止地点边界相近（{s_amb or e_amb}），暂不自动写入"}
    if not sp or not ep:
        return {'matched': False, 'drive_id': target.get('id'), 'reason': '未找到起止地点相似的已命名行程'}

    key = (sp['place'], ep['place'])
    if key in route_names:
        cname, ref_id, ref_km = route_names[key]
        if sp['place'] == ep['place'] and not _round_trip_compatible(target_km, ref_km):
            return {'matched': False, 'drive_id': target.get('id'), 'reason': '起止地点相同但行程里程差异较大，暂不自动命名'}
        return {
            'matched': True,
            'drive_id': target.get('id'),
            'custom_name': cname,
            'name_source': 'auto',
            'matched_drive_id': ref_id,
            'reason': f"起止地点匹配：{sp['place']} ({sp['dist_m']}m) → {ep['place']} ({ep['dist_m']}m) · 参考 #{ref_id}",
        }

    if sp['place'] != ep['place']:
        if ep['place'] == '家':
            cname = f"从{sp['place']}回家"
        elif ep['place'] == 'Home':
            cname = f"Home from {sp['place']}" if lang == 'en' else f"从{sp['place']}回家"
        elif sp['place'] in ('家', 'Home'):
            cname = f"To {ep['place']}" if (lang == 'en' and sp['place'] == 'Home') else f"去{ep['place']}"
        else:
            cname = f"{sp['place']} → {ep['place']}"
        ref_id = ep['ref_id'] or sp['ref_id']
        return {
            'matched': True,
            'drive_id': target.get('id'),
            'custom_name': cname,
            'name_source': 'auto',
            'matched_drive_id': ref_id,
            'reason': f"起止地点组合：{sp['place']} ({sp['dist_m']}m) → {ep['place']} ({ep['dist_m']}m)",
        }

    return {'matched': False, 'drive_id': target.get('id'), 'reason': '未找到起止地点相似的已命名行程'}


_DRIVE_SELECT_SQL = '''
    SELECT d.id, d.car_id, d.custom_name, d.name_source, d.end_date, d.distance,
           COALESCE(
               NULLIF(p1.latitude, 0),
               (SELECT ps.latitude FROM positions ps WHERE ps.drive_id=d.id AND ps.latitude IS NOT NULL AND ps.longitude IS NOT NULL ORDER BY ps.date ASC, ps.id ASC LIMIT 1)
           ) AS start_lat,
           COALESCE(
               NULLIF(p1.longitude, 0),
               (SELECT ps.longitude FROM positions ps WHERE ps.drive_id=d.id AND ps.latitude IS NOT NULL AND ps.longitude IS NOT NULL ORDER BY ps.date ASC, ps.id ASC LIMIT 1)
           ) AS start_lon,
           COALESCE(
               NULLIF(p2.latitude, 0),
               (SELECT pe.latitude FROM positions pe WHERE pe.drive_id=d.id AND pe.latitude IS NOT NULL AND pe.longitude IS NOT NULL ORDER BY pe.date DESC, pe.id DESC LIMIT 1)
           ) AS end_lat,
           COALESCE(
               NULLIF(p2.longitude, 0),
               (SELECT pe.longitude FROM positions pe WHERE pe.drive_id=d.id AND pe.latitude IS NOT NULL AND pe.longitude IS NOT NULL ORDER BY pe.date DESC, pe.id DESC LIMIT 1)
           ) AS end_lon
    FROM drives d
    LEFT JOIN positions p1 ON p1.id = d.start_position_id
    LEFT JOIN positions p2 ON p2.id = d.end_position_id
'''


def _fetch_geofences(c):
    return c.execute('SELECT id, name, latitude, longitude, radius FROM geofences ORDER BY id').fetchall()


def _fetch_manual_refs(c, car_id):
    return c.execute(
        _DRIVE_SELECT_SQL + " WHERE d.car_id=%s AND d.end_date IS NOT NULL AND d.name_source='manual' AND d.custom_name IS NOT NULL AND btrim(d.custom_name)<>'' ORDER BY d.id DESC",
        (car_id,),
    ).fetchall()


def auto_name_drive(c, car_id, drive_id, force=False):
    """Run deterministic origin-destination naming for one finished drive."""
    drive = c.execute(_DRIVE_SELECT_SQL + ' WHERE d.id=%s AND d.car_id=%s', (drive_id, car_id)).fetchone()
    if not drive:
        raise ValueError('未找到该行程')
    if drive.get('end_date') is None:
        return {'matched': False, 'drive_id': drive_id, 'reason': '行程尚未结束，待到达终点后再匹配'} if force else None
    if not force and ((drive.get('custom_name') or '').strip() or drive.get('name_source') in ('auto_no_match', 'ai_no_match', 'manual_cleared')):
        return None

    refs = _fetch_manual_refs(c, car_id)
    geofences = _fetch_geofences(c)
    res = choose_drive_name(drive, refs, geofences=geofences)
    if res['matched']:
        c.execute(
            '''UPDATE drives
               SET custom_name=%s, name_source='auto', name_matched_drive_id=%s, name_updated_at=now()
               WHERE id=%s AND car_id=%s AND (%s OR custom_name IS NULL OR name_source IS DISTINCT FROM 'manual')''',
            (res['custom_name'], res.get('matched_drive_id'), drive_id, car_id, force),
        )
        return res

    if not (drive.get('custom_name') or '').strip():
        c.execute(
            '''UPDATE drives
               SET name_source='auto_no_match', name_matched_drive_id=NULL, name_updated_at=now()
               WHERE id=%s AND car_id=%s AND (custom_name IS NULL OR btrim(custom_name)='')
                 AND name_source IS DISTINCT FROM 'manual_cleared' ''',
            (drive_id, car_id),
        )
    return res


def auto_name_pending(c, car_id=None, limit=25):
    """Name newly finished unnamed drives using origin-destination matching."""
    cars = [{'id': car_id}] if car_id is not None else c.execute('SELECT id FROM cars ORDER BY id').fetchall()
    geofences = _fetch_geofences(c)
    named = []
    for car in cars:
        cid = car['id']
        refs = _fetch_manual_refs(c, cid)
        if not refs and not geofences:
            continue
        pending = c.execute(
            _DRIVE_SELECT_SQL
            + " WHERE d.car_id=%s AND d.end_date IS NOT NULL AND (d.custom_name IS NULL OR btrim(d.custom_name)='') AND (d.name_source IS NULL OR d.name_source='') ORDER BY d.id DESC LIMIT %s",
            (cid, limit),
        ).fetchall()
        for d in pending:
            res = choose_drive_name(d, refs, geofences=geofences)
            if res['matched']:
                c.execute(
                    '''UPDATE drives
                       SET custom_name=%s, name_source='auto', name_matched_drive_id=%s, name_updated_at=now()
                       WHERE id=%s AND car_id=%s AND (custom_name IS NULL OR btrim(custom_name)='')''',
                    (res['custom_name'], res.get('matched_drive_id'), d['id'], cid),
                )
                named.append(res)
            else:
                c.execute(
                    '''UPDATE drives
                       SET name_source='auto_no_match', name_matched_drive_id=NULL, name_updated_at=now()
                       WHERE id=%s AND car_id=%s AND (custom_name IS NULL OR btrim(custom_name)='')''',
                    (d['id'], cid),
                )
    return named


def reconcile_unmatched(c, car_id):
    """Re-check previously unmatched drives after a user saves a manual trip name."""
    refs = _fetch_manual_refs(c, car_id)
    geofences = _fetch_geofences(c)
    if not refs and not geofences:
        return []
    rows = c.execute(
        _DRIVE_SELECT_SQL
        + " WHERE d.car_id=%s AND d.end_date IS NOT NULL AND (d.custom_name IS NULL OR btrim(d.custom_name)='') AND (d.name_source IS NULL OR d.name_source IN ('', 'auto_no_match', 'ai_no_match')) ORDER BY d.id DESC",
        (car_id,),
    ).fetchall()
    updated = []
    for d in rows:
        res = choose_drive_name(d, refs, geofences=geofences)
        if res['matched']:
            c.execute(
                '''UPDATE drives
                   SET custom_name=%s, name_source='auto', name_matched_drive_id=%s, name_updated_at=now()
                   WHERE id=%s AND car_id=%s AND (custom_name IS NULL OR btrim(custom_name)='')''',
                (res['custom_name'], res.get('matched_drive_id'), d['id'], car_id),
            )
            updated.append(res)
    return updated


def rebuild_auto_names(c, car_id=None):
    """Re-evaluate all non-manual finished drives (e.g. replacing legacy ai_auto rows)."""
    cars = [{'id': car_id}] if car_id is not None else c.execute('SELECT id FROM cars ORDER BY id').fetchall()
    geofences = _fetch_geofences(c)
    changes = []
    for car in cars:
        cid = car['id']
        refs = _fetch_manual_refs(c, cid)
        rows = c.execute(
            _DRIVE_SELECT_SQL
            + " WHERE d.car_id=%s AND d.end_date IS NOT NULL AND COALESCE(d.name_source, '') NOT IN ('manual', 'manual_cleared') ORDER BY d.id",
            (cid,),
        ).fetchall()
        for d in rows:
            res = choose_drive_name(d, refs, geofences=geofences)
            old_name = (d.get('custom_name') or '').strip() or None
            old_src = d.get('name_source')
            if res['matched']:
                new_name, new_src, new_ref = res['custom_name'], 'auto', res.get('matched_drive_id')
            else:
                new_name, new_src, new_ref = None, 'auto_no_match', None
            if old_name != new_name or old_src != new_src:
                c.execute(
                    '''UPDATE drives
                       SET custom_name=%s, name_source=%s, name_matched_drive_id=%s, name_updated_at=now()
                       WHERE id=%s AND car_id=%s AND COALESCE(name_source, '') NOT IN ('manual', 'manual_cleared')''',
                    (new_name, new_src, new_ref, d['id'], cid),
                )
                changes.append({
                    'drive_id': d['id'],
                    'old_name': old_name,
                    'old_source': old_src,
                    'new_name': new_name,
                    'new_source': new_src,
                    'reason': res.get('reason'),
                })
    return changes
