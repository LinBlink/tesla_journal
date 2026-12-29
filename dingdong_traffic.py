"""Fetch and match road traffic without blocking vehicle updates."""
import json
import math
import threading
import time
import urllib.parse
import urllib.request
from collections import deque

from fleet_store import numeric
from handheld_api import AMAP_KEY, gcj_point


ROAD_TTL = 120
SEARCH_RADIUS = 1000
REFRESH_DISTANCE = 550
RETRY_GAP = 30


def offset(origin, point):
    return ((point[0] - origin[0]) * 111320 * math.cos(math.radians(origin[1])),
            (point[1] - origin[1]) * 110540)


def distance(a, b):
    return math.hypot(*offset(a, b))


def angle_gap(a, b):
    return abs((a - b + 180) % 360 - 180)


def usable(reading, now, age):
    return reading['value'] is not None and 0 <= now - (reading['at'] or 0) <= age


def parse_roads(data):
    traffic = data.get('trafficinfo')
    if not isinstance(traffic, dict) or not isinstance(traffic.get('roads'), list):
        return []
    roads = []
    for item in traffic['roads']:
        if not isinstance(item, dict):
            continue
        shape, name = item.get('polyline'), item.get('name')
        status = str(item.get('status'))
        if not isinstance(name, str) or not name.strip() or not isinstance(shape, str):
            continue
        try:
            points = tuple(tuple(map(float, pair.split(','))) for pair in shape.split(';'))
        except ValueError:
            continue
        if len(points) < 2 or any(len(point) != 2 or not (abs(point[0]) <= 180 and abs(point[1]) <= 90)
                                  for point in points):
            continue
        direction = numeric(item.get('angle'))
        roads.append({
            'name': ' '.join(name.split())[:32],
            'status': {'1': 'clear', '2': 'slow', '3': 'jam'}.get(status),
            'heading': (direction + 90) % 360 if direction is not None and 0 <= direction <= 360 else None,
            'average': numeric(item.get('speed')), 'points': points,
        })
    return roads


def road_match(point, heading, roads):
    candidates = []
    for road in roads:
        road_heading = road['heading']
        if road_heading is None or angle_gap(heading, road_heading) > 55:
            continue
        best = None
        line = [offset(point, vertex) for vertex in road['points']]
        for (x, y), (x2, y2) in zip(line, line[1:]):
            dx, dy = x2 - x, y2 - y
            length_sq = dx * dx + dy * dy
            if length_sq < 1:
                continue
            tangent = math.degrees(math.atan2(dx, dy)) % 180
            alignment = min(angle_gap(heading, tangent), angle_gap(heading, tangent + 180))
            if alignment > 38:
                continue
            ratio = -(x * dx + y * dy) / length_sq
            t = max(0, min(1, ratio))
            gap = math.hypot(x + t * dx, y + t * dy)
            if gap <= 38:
                score = gap + alignment * .18 + (5 if ratio < 0 or ratio > 1 else 0)
                best = score if best is None else min(best, score)
        if best is not None:
            candidates.append((best, road))
    candidates.sort(key=lambda candidate: candidate[0])
    if not candidates:
        return None
    score, road = candidates[0]
    if any(other_score - score < 8 and (other['name'], other['status']) != (road['name'], road['status'])
           for other_score, other in candidates[1:]) or not road['status']:
        return None
    return {key: road[key] for key in ('name', 'status', 'average')}


def fetch_roads(center):
    query = urllib.parse.urlencode({
        'key': AMAP_KEY, 'location': '%.6f,%.6f' % center, 'radius': SEARCH_RADIUS,
        'level': 5, 'extensions': 'all', 'output': 'JSON',
    })
    url = 'https://restapi.amap.com/v3/traffic/status/circle?' + query
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with opener.open(url, timeout=5) as response:
        data = json.loads(response.read(1024 * 1024))
    if not isinstance(data, dict) or str(data.get('status')) != '1':
        raise ValueError('Amap traffic unavailable')
    return parse_roads(data)


class Traffic:
    """One shared cache for the vehicle selected by the handheld API."""

    def __init__(self):
        self.lock = threading.Lock()
        self.cached = None
        self.last_request = -RETRY_GAP
        self.pending = False
        self.failed = False
        self.track = deque(maxlen=24)

    def headed(self, point, at, reading, now):
        with self.lock:
            if not self.track or at > self.track[-1][0]:
                self.track.append((at, point))
            previous = [(old_at, old) for old_at, old in self.track if 2 <= at - old_at <= 18]
        measured = reading['value']
        valid_heading = measured is not None and 0 <= measured <= 360
        if valid_heading and usable(reading, now, 6):
            return measured
        for _, old in reversed(previous):
            dx, dy = offset(old, point)
            if math.hypot(dx, dy) >= 24:
                return math.degrees(math.atan2(dx, dy)) % 360
        return measured if valid_heading and usable(reading, now, 20) else None

    def refresh(self, center):
        try:
            roads = fetch_roads(center)
        except (OSError, ValueError, TypeError, AttributeError):
            with self.lock:
                self.failed = True
                self.pending = False
        else:
            with self.lock:
                self.cached = (center, time.monotonic(), roads)
                self.failed = False
                self.pending = False

    def current(self, live):
        if not AMAP_KEY:
            return {'state': 'unavailable'}
        now = live['server_time']
        if live['gear'] != 'D' or not 0 <= now - (live['telemetry_at'] or 0) <= 15:
            with self.lock:
                self.track.clear()
            return {'state': 'idle'}
        location = live['location']
        lon, lat = location['lon'], location['lat']
        if not all(usable(reading, now, 8) for reading in (lon, lat)) or abs(lon['at'] - lat['at']) > 2:
            return {'state': 'position'}
        longitude, latitude = lon['value'], lat['value']
        if not (72.004 <= longitude <= 137.8347 and .8293 <= latitude <= 55.8271):
            return {'state': 'position'}
        point = gcj_point(longitude, latitude)
        heading = self.headed(point, min(lon['at'], lat['at']), location['heading'], now)
        if heading is None:
            return {'state': 'position'}
        clock = time.monotonic()
        with self.lock:
            cached = self.cached
            age = clock - cached[1] if cached else float('inf')
            gap = distance(point, cached[0]) if cached else float('inf')
            if ((age >= ROAD_TTL or gap > REFRESH_DISTANCE) and not self.pending
                    and clock - self.last_request >= RETRY_GAP):
                self.pending = True
                self.last_request = clock
                threading.Thread(target=self.refresh, args=(point,), daemon=True).start()
            pending, failed = self.pending, self.failed
        if cached and age < ROAD_TTL and gap <= SEARCH_RADIUS * .85:
            match = road_match(point, heading, cached[2])
            if match:
                return {'state': 'matched', 'age': round(age), **match}
            return {'state': 'matching' if not pending else 'loading'}
        return {'state': 'loading' if pending else 'unavailable' if failed else 'matching'}


traffic = Traffic()


def parked(live):
    now = live['server_time']
    speed = live['speed']
    return (live['gear'] == 'P' and 0 <= now - (live['telemetry_at'] or 0) <= 18
            and 0 <= now - (live['gear_at'] or 0) <= 1800
            and not (usable(speed, now, 8) and speed['value'] > 3))


def parked_context(live):
    now = live['server_time']
    battery = live['battery']
    tires = {}
    for key, reading in live['pressures'].items():
        if reading['value'] is not None and 0 <= now - (reading['at'] or 0) <= 120:
            tires[key] = {'bar': reading['value'], 'target_bar': reading['target']}
    return {'battery_percent': battery['value'] if 0 <= now - (battery['at'] or 0) <= 600 else None,
            'tires': tires,
            'charge_state': live['charge'] if 0 <= now - (live['charge_at'] or 0) <= 600 else None}
