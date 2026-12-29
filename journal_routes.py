"""Compare repeated trips using direction and the observed route, without a map API."""
from bisect import bisect_left
from collections import Counter, defaultdict
from statistics import median

from journal_energy import (CHINA, brief, by_drive, clock_ms, finite, km_between,
                            range_totals, trips, utc)


SECTIONS = 8


def section_times(track, km):
    """Interpolate passage times at equal distances on the GPS trace."""
    if not track or km / SECTIONS < .25 or not .85 * km <= track[-1][0] <= 1.15 * km:
        return []
    bounds = [track[0][1]]
    for i in range(1, SECTIONS):
        target = track[-1][0] * i / SECTIONS
        j = bisect_left(track, (target,))
        d0,t0 = track[j-1]
        d1,t1 = track[j]
        if t1 <= t0 or t1-t0 > 60_000 or (d1-d0)*3600000 / (t1-t0) > 240:
            bounds.append(None)
        else:
            bounds.append(t0+(t1-t0)*(target-d0)/(d1-d0))
    return [*bounds, track[-1][1]]


def section_rates(bounds, spans, km):
    """Split the piecewise-linear signed pack power at each section crossing."""
    result = [None] * SECTIONS
    if len(bounds) != SECTIONS+1 or km <= 0:
        return result
    cursor = 0
    for i,(left,right) in enumerate(zip(bounds,bounds[1:])):
        if left is None or right is None or right-left < 15000:
            continue
        while cursor < len(spans) and spans[cursor][1] <= left:
            cursor += 1
        net = covered = 0.
        for j in range(cursor,len(spans)):
            a,b,p,q = spans[j]
            if a >= right:
                break
            lo,hi = max(left,a),min(right,b)
            if hi <= lo:
                continue
            mean = p + (q-p)*((lo+hi)*.5-a)/(b-a)
            net += mean*(hi-lo)/3600000
            covered += hi-lo
        if covered >= .9*(right-left):
            result[i] = net*100*SECTIONS/km
    return result


def historical_sections(ds):
    output = []
    for i in range(SECTIONS):
        rates = [d['section_rates'][i] for d in ds if d['section_rates'][i] is not None]
        output.append({'count':len(rates),'rate':median(rates) if len(rates) >= 2 else None})
    return output


def trace_features(rows, d):
    distance = waiting = observed = 0.
    last_point = previous_speed = None
    path, timed = [], []
    for p in rows:
        if p['fresh_speed']:
            speed = finite(p['speed'])
            if speed is not None and 0 <= speed <= 300:
                if previous_speed:
                    at, v = previous_speed
                    elapsed = (p['date'] - at).total_seconds()
                    if 0 < elapsed <= 20:
                        observed += elapsed
                        if max(v,speed) < 5:
                            waiting += elapsed
                        elif min(v,speed) < 5:
                            # Model only the sub-5 km/h part of the interval.
                            waiting += elapsed * (5-min(v,speed)) / abs(v-speed)
                previous_speed = p['date'], speed
        if not p['fresh_gps']:
            continue
        point = finite(p['latitude']), finite(p['longitude'])
        if None in point or point == (0.,0.) or abs(point[0])>90 or abs(point[1])>180:
            continue
        if last_point:
            km = km_between(last_point,point)
            if km < .008:
                timed.append((distance,clock_ms(p['date'])))
                continue
            distance += km
        last_point = point
        path.append((distance,point))
        timed.append((distance,clock_ms(p['date'])))
    duration = max((d['end_date']-d['start_date']).total_seconds(),1.)
    shape = []
    if len(path) >= 10 and .65*d['distance'] <= distance <= 1.45*d['distance']:
        # Resample by distance. A wait at the same intersection should not
        # move the other landmarks in the route fingerprint.
        index = 1
        for i in range(33):
            target = distance*i/32
            while index < len(path)-1 and path[index][0] < target:
                index += 1
            left, a = path[index-1]
            right, b = path[index]
            f = (target-left)/(right-left)
            shape.append(tuple(x+(y-x)*f for x,y in zip(a,b)))
    return {'shape':shape,'section_times':section_times(timed,d['distance']) if shape else [],
            'wait_min':waiting/60 if observed/duration >= .5 else None,
            'speed_coverage_pct':min(100,100*observed/duration)}


def match_cost(a, b):
    """Distinct directions, parallel corridors and ring roads remain separate."""
    if not a['shape'] or not b['shape'] or abs(a['distance']/b['distance']-1) > .22:
        return None
    if any(km_between(a['shape'][i], b['shape'][i]) > .5 for i in (0,-1)):
        return None
    along = sorted(km_between(p,q) for p,q in zip(a['shape'], b['shape']))
    tolerance = min(.65, max(.22, .034*b['distance']))
    if along[len(along)//2] > tolerance or along[28] > tolerance*2.2:
        return None
    return sum(along)/len(along)


def groups(items):
    clusters = []
    for d in items:
        if not d['shape']:
            continue
        candidates = [(cost, i) for i,cluster in enumerate(clusters)
                      if (cost:=match_cost(d, cluster[0])) is not None]
        if candidates:
            clusters[min(candidates)[1]].append(d)
        else:
            clusters.append([d])
    return sorted((g for g in clusters if len(g) >= 2),
                  key=lambda g:(len(g),g[-1]['start_date']), reverse=True)


def typical(items):
    def middle(values):
        valid = [n for n in values if n is not None]
        return median(valid) if valid else None
    return {'count':len(items), 'minutes':middle(d['duration_min'] for d in items),
            'distance':middle(d['distance'] for d in items),
            'wait_min':middle(d['wait_min'] for d in items),
            'score':middle(d.get('drive_score') for d in items),
            'rate':range_totals(items)['combined_pct'],
            'power_per_100':middle(d['energy']['kwh_per_100km'] for d in items)}


def route_stats(ds):
    slots = defaultdict(list)
    for d in ds:
        dt = utc(d['start_date']).astimezone(CHINA)
        slots[dt.hour].append(d)
    slots = [{'hour':h, **typical(v)} for h, v in sorted(slots.items())]
    durations = sorted(d['duration_min'] for d in ds if d['duration_min'] is not None)
    names = Counter(d['custom_name'] for d in ds if d['custom_name'])
    last = ds[-1]
    details = []
    for d in reversed(ds):
        details.append({**brief(d,d['energy']), 'score':d.get('drive_score'),
                        'wait_min':d['wait_min'], 'speed_coverage_pct':d['speed_coverage_pct']})
    return {'name':names.most_common(1)[0][0] if names else None,
            'origin':last['origin'],'destination':last['destination'],
            'shape':[[round(n,5) for n in p] for p in last['shape']],
            'sections':historical_sections(ds),
            'rows':details,'history':typical(ds[:-1]), 'typical':typical(ds), 'hours':slots,
            'rank':1+sum(m < last['duration_min'] for m in durations) if last['duration_min'] is not None else None,
            'fastest':durations[0] if durations else None,
            'spread':durations[-1]-durations[0] if durations else None}


def report(c, car, start, end, attach_scores):
    records = trips(c,car,start,end)
    ds = [d for d in records if not d['charging'] and d['end_reason'] != 'observation_gap']
    for i in range(0,len(ds),80):
        batch = ds[i:i+80]
        positions = defaultdict(list)
        for p in c.execute("""
            SELECT p.drive_id,p.date,p.speed,p.latitude,p.longitude,
                   p.source IN ('fleet_api','teslamate_import') OR
                     jsonb_typeof(r.payload->'Location')='object' AS fresh_gps,
                   p.source IN ('fleet_api','teslamate_import') OR
                     jsonb_typeof(r.payload->'VehicleSpeed') IN ('number','string') AS fresh_speed
            FROM positions p LEFT JOIN raw_responses r ON r.id=p.raw_id AND r.car_id=p.car_id
            WHERE p.car_id=%s AND p.drive_id=ANY(%s)
            ORDER BY p.drive_id,p.date,p.id
        """, (car,[d['id'] for d in batch])):
            positions[p['drive_id']].append(p)
        for d in batch:
            d.update(trace_features(positions[d['id']],d))
    repeat = groups(ds)
    matches = [d for group in repeat for d in group]
    attach_scores(c,matches,car)
    powers = by_drive(c,car,matches,detail=True)
    for d in matches:
        d['energy'] = powers[d['id']]
        d['section_rates'] = section_rates(d['section_times'],d['energy'].pop('spans'),d['distance'])
    return {'groups':[route_stats(g) for g in repeat],'matched':len(matches),
            'total':len(records),'usable':sum(bool(d['shape']) for d in ds)}
