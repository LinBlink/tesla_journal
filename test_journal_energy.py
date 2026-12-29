"""Meter, trip selection and parking regressions. No network, clock or real vehicle."""
from datetime import datetime, timedelta, timezone
from unittest import TestCase

import journal_energy as energy
import journal_routes as routes
from vehicle_todos import parking_change


START = datetime(2026, 12, 1, 16, 0)


def trip(number=1, offset=0, seconds=60, **changes):
    at = START+timedelta(seconds=offset)
    d = dict(id=number, start_date=at, end_date=at+timedelta(seconds=seconds),
             start_km=0, end_km=10, start_rated_range_km=300, end_rated_range_km=290,
             distance=10., duration_min=seconds/60, end_reason='parked', charging=False,
             destination='park', lat1=30., lon1=110., lat2=30.09, lon2=110.)
    return {**d, **changes}


def frame(seconds, amps=None, volts=None, **other):
    return dict(source='fleet_telemetry', date=START+timedelta(seconds=seconds),
                has_current=amps is not None, amps=amps, has_voltage=volts is not None,
                volts=volts, **other)


class ParkingPredictionTests(TestCase):
    def test_projection_excludes_incomplete_short_future_and_invalid_stops(self):
        snapshot = {'date':START, 'rated_battery_range_km': 210}
        def stop(hours,rate,**kw):
            return dict({'hours':hours, 'end':START, 'partial':False,
                         'loss_km':rate*hours,'km_per_hour':rate},**kw)
        stops = [stop(6,1),stop(8,.5),stop(2,100),stop(20,20,partial=True),
                 stop(18,7,end=START+timedelta(seconds=1)),stop(10,20,loss_km=None)]
        self.assertNotIn('rate', energy.parking_projection(stops+[stop(4,.1)],snapshot))
        actual = energy.parking_projection(stops+[stop(10,-1)],snapshot)
        self.assertEqual((actual['count'],actual['hours']), (3,24))
        self.assertEqual((actual['low'],actual['rate'],actual['high']), (.25,.5,.75))
        self.assertIsNone(energy.parking_projection(stops,None))


class PowerTests(TestCase):
    def test_linear_integral_splits_at_zero_not_at_midpoint(self):
        discharge, regen = energy.split_kwh(30., -10., 3600)
        self.assertEqual((discharge,regen),(11.25,1.25))
        self.assertEqual(energy.split_kwh(-10.,30.,3600), (discharge,regen))
        self.assertEqual(energy.split_kwh(0.,-10.,3600),(0.,5.))
        self.assertEqual(energy.split_kwh(2.,8.,3600),(5.,0.))

    def test_charge_convention_and_no_gps_carry_forward(self):
        # 36 kW for 30 s then -36 kW after another 30 s.
        frames = [frame(0,-100,360),frame(5,power=36),frame(30,-100),frame(60,100)]
        out = energy.integrate(trip(),frames,detail=True)
        self.assertEqual(out['samples'],3)
        self.assertEqual(len(out['spans']),2)
        self.assertAlmostEqual(out['discharge_kwh'],.375)
        self.assertAlmostEqual(out['regen_kwh'],.075)
        self.assertAlmostEqual(out['net_kwh'],.3)
        self.assertAlmostEqual(out['regen_pct'],20)
        self.assertAlmostEqual(out['kwh_per_100km'],3.)
        self.assertEqual(out['coverage_pct'],100)

    def test_duplicate_time_is_one_reading(self):
        frames = [frame(0,-10,350),frame(0,-20),frame(30,-20)]
        out = energy.integrate(trip(),frames)
        self.assertEqual(out['samples'],2)
        self.assertAlmostEqual(out['net_kwh'],7/120)
        self.assertEqual(out['coverage_pct'],50)
        self.assertIsNone(out['kwh_per_100km'])

    def test_repeated_position_power_never_fills_gaps(self):
        frames = [frame(0,-100,370),frame(2,power=37),frame(5,power=37),frame(60,100)]
        self.assertIsNone(energy.integrate(trip(),frames)['net_kwh'])
        self.assertIsNone(energy.integrate(trip(),[])['regen_kwh'])

    def test_invalid_voltage_interrupted_or_delayed_never_becomes_zero(self):
        for source in ([frame(0,0,0),frame(15,0)],
                       [frame(0,-20),frame(20,-20),frame(150,volts=375)],
                       [frame(0,-15,380),frame(10,'bad'),frame(20,-18)],
                       [frame(0,-15,380),frame(10,False),frame(20,-18)],
                       [frame(0,-15,380),frame(10,40,allowed=False),frame(20,-18)]):
            self.assertIsNone(energy.integrate(trip(),source)['net_kwh'])

    def test_measured_zero_is_valid(self):
        result = energy.integrate(trip(),[frame(0,0,357),frame(30,0)])
        self.assertEqual(result['net_kwh'],0)
        self.assertEqual(result['regen_kwh'],0)
        self.assertIsNone(result['regen_pct'])

    def test_input_frames_outside_bounds_do_not_expand_duration(self):
        frames = [frame(0,-10,350),frame(10,-10),frame(20,-10),frame(30,-10)]
        out = energy.integrate(trip(offset=10,seconds=10),frames)
        self.assertEqual(out['samples'],2)
        self.assertEqual(out['covered_s'],10)
        self.assertAlmostEqual(out['net_kwh'],3.5/360)

    def test_api_power_without_a_pack_meter(self):
        rows = [dict(date=START+timedelta(seconds=i),power=3.,source='teslamate_import') for i in (0,10,30)]
        out = energy.integrate(trip(),rows)
        self.assertAlmostEqual(out['net_kwh'],3/360)
        self.assertEqual(out['covered_s'],10)

    def test_aggregate_missing_is_not_zero_or_full_coverage(self):
        valid = energy.integrate(trip(),[frame(0,-20,375),frame(30,-20),frame(60,-20)])
        invalid = energy.integrate(trip(charging=True),[frame(0,2,380),frame(20,2)])
        self.assertIsNone(invalid['net_kwh'])
        result = energy.combine([valid,invalid])
        brief_gap = energy.integrate(trip(seconds=2,charging=True),[])
        self.assertGreater(energy.combine([valid,brief_gap])['coverage_pct'],90)
        self.assertIsNone(energy.combine([valid,brief_gap])['kwh_per_100km'])
        self.assertEqual(result['coverage_pct'],50)
        self.assertEqual(result['measured_count'],1)
        self.assertAlmostEqual(result['net_kwh'],.125)
        self.assertIsNone(result['kwh_per_100km'])
        self.assertIsNone(energy.combine([])['net_kwh'])

    def test_aggregate_conserves_signed_energy(self):
        for i in range(-65,65,7):
            for j in range(-55,55,9):
                emitted,received = energy.split_kwh(i,j,30.)
                self.assertAlmostEqual(emitted-received,(i+j)*30/7200)
                self.assertGreaterEqual(min(emitted,received),0.)


class AchievementTests(TestCase):
    def test_combined_is_a_ratio_of_totals(self):
        trips = [trip(distance=4,end_rated_range_km=298),trip(distance=36,end_rated_range_km=260)]
        result = energy.range_totals(trips)
        self.assertEqual(result['average_pct'],145)
        self.assertAlmostEqual(result['combined_pct'],100*40/42)

    def test_range_gains_missing_and_plugged_are_excluded(self):
        for d in (trip(end_date=None),trip(charging=True),trip(end_rated_range_km=312),
                  trip(end_rated_range_km=None),trip(start_rated_range_km=290)):
            self.assertIsNone(energy.achievement(d))
            self.assertFalse(energy.eligible_forecast(d))
        self.assertIsNone(energy.range_totals([])['combined_pct'])

    def test_forecast_requires_prior_data_and_ignores_outliers(self):
        self.assertFalse(energy.eligible_forecast(trip(distance=4.99)))
        self.assertFalse(energy.eligible_forecast(trip(end_reason='observation_gap')))
        self.assertFalse(energy.eligible_forecast(trip(end_rated_range_km=299)))
        self.assertNotIn('estimate_km',energy.scenario('cold',[trip(),trip()],300))
        self.assertNotIn('estimate_km',energy.scenario('cold',[trip()]*3,None))
        self.assertAlmostEqual(energy.scenario('cold',[trip(distance=8)]*3,300)['estimate_km'],240.)

    def test_local_midnight_and_naive_utc_match(self):
        self.assertEqual(energy.day_of(START),'2026-12-02')
        self.assertEqual(energy.day_of(START-timedelta(microseconds=1)),'2026-12-01')
        self.assertEqual(energy.clock_ms(START),energy.clock_ms(START.replace(tzinfo=timezone.utc)))


class ParkingTests(TestCase):
    def setUp(self):
        self.ds = [trip(),trip(2,offset=3*3600+60, start_km=10,start_rated_range_km=287,lat1=30.09)]
        self.charge = dict(id=2, start_date=START+timedelta(hours=1),end_date=START+timedelta(hours=2),
                           start_rated_range_km=289,end_rated_range_km=400,
                           latitude=30.09,longitude=110.,odometer=10,location='test')

    def test_stops_require_a_real_boundary_and_minimum_duration(self):
        self.assertEqual(energy.stationary_windows(self.ds[:1],[],None,None,None),[])
        short = trip(2,offset=1859)
        self.assertEqual(energy.stationary_windows([self.ds[0],short],[],None,None,None),[])
        row, = energy.stationary_windows(self.ds,[],None,None,None)
        self.assertEqual((row['hours'],row['loss_km'],row['km_per_hour']),(3,3,1))
        self.assertEqual(energy.stationary_windows(self.ds,[],None,None,START+timedelta(seconds=60)),[])

    def test_charge_splits_parked_intervals(self):
        self.ds[1]['start_rated_range_km']=398
        rows = energy.stationary_windows(self.ds,[self.charge],None,None,None)
        self.assertEqual([r['loss_km'] for r in rows],[1,2])
        self.assertEqual([r['kind'] for r in rows],['drives','charging'])

    def test_moved_or_unknown_odometers_do_not_count_as_parking(self):
        for change in (dict(start_km=12),dict(start_km=None),dict(lat1=31.),dict(start_rated_range_km=None)):
            ds = [self.ds[0],{**self.ds[1],**change}]
            row, = energy.stationary_windows(ds,[],None,None,None)
            self.assertIsNone(row['loss_km'])
            self.assertIsNotNone(row['reason'])

    def test_range_gain_is_retained(self):
        self.ds[1]['start_rated_range_km']=292
        row, = energy.stationary_windows(self.ds,[],None,None,None)
        self.assertEqual(row['loss_km'],-2)

    def test_unfinished_activity_does_not_leak_into_parking(self):
        self.ds[0]['end_date']=None
        self.assertEqual(energy.stationary_windows(self.ds,[],None,None,None),[])

    def test_parking_reminder_needs_newer_evidence(self):
        now = (START+timedelta(days=3)).replace(tzinfo=timezone.utc)
        def stop(day,high=False):
            left = START+timedelta(days=day)
            return dict(start=left, end=left+timedelta(hours=4), hours=4, partial=False, loss_km=6 if high else 1,
                        km_per_hour=1.5 if high else .25,baseline=.2,unusual=high)
        key='parking_loss'
        old = stop(0,True)
        action,observed,data,_=parking_change([old],{},now)[key]
        self.assertEqual(action,'create')
        previous = {key:{'id':15, 'observed_at':observed,'completed_at':None,'evidence':data}}
        self.assertEqual(parking_change([stop(1),old],previous,now),{})
        self.assertEqual(parking_change([stop(2,True),stop(1),old],previous,now),{})
        self.assertEqual(parking_change([stop(2),stop(1),old],previous,now)[key][0],'complete')

    def test_hvac_sentry_and_subthreshold_moves_do_not_trigger_parking_loss(self):
        key = 'parking_loss'
        now = (START + timedelta(days=10)).replace(tzinfo=timezone.utc)
        def quiet_stop(day, loss=1.5, hvac=False, sentry='off', baseline=.15, unusual=False):
            left = START + timedelta(days=day)
            return dict(start=left, end=left+timedelta(hours=10), hours=10, partial=False,
                        loss_km=loss, km_per_hour=loss/10, baseline=baseline, unusual=unusual,
                        hvac=hvac, sentry=sentry)
        # Even if a row carried unusual=True from legacy data, HVAC/Sentry stops never create todos.
        self.assertEqual(parking_change([quiet_stop(9, loss=6.0, hvac=True, unusual=True)], {}, now), {})
        self.assertEqual(parking_change([quiet_stop(9, loss=8.0, sentry='armed', unusual=True)], {}, now), {})
        self.assertEqual(parking_change([quiet_stop(9, loss=8.0, sentry='mixed', unusual=True)], {}, now), {})

        # Build full parking() dataset across 8 drives: 4 quiet stops, 1 preheat stop (5->6), 1 short move (6->7), 1 genuine drain (7->8).
        drives = []
        signals = []
        positions = []
        for idx in range(8):
            t0 = START + timedelta(days=idx)
            d_end = t0 + timedelta(minutes=20)
            r_end = 350.0 - idx * 10
            odo = 100.0 + idx * 10
            # Gap AFTER drive (idx+1), BEFORE drive (idx+2):
            gap_loss = 1.5
            if idx == 4:
                # Overnight stop 5->6: winter preheating (hvac=True) loses 6 km
                gap_loss = 6.0
                signals.append({'at': d_end + timedelta(hours=8), 'sentry': 'SentryModeStateOff',
                                'hvac': 'HvacPowerStateOn', 'charger': None, 'gear': 'ShiftStateP', 'speed': '0'})
            elif idx == 5:
                # Overnight stop 6->7: sub-kilometre deleted move (0.3 km) with Gear=D inside stop
                gap_loss = 7.0
                positions.extend([
                    {'date': d_end, 'odometer': odo, 'speed': 0.0, 'is_climate_on': False},
                    {'date': d_end + timedelta(hours=3), 'odometer': odo + 0.3, 'speed': 3.0, 'is_climate_on': False},
                ])
                signals.append({'at': d_end + timedelta(hours=3), 'sentry': 'SentryModeStateOff',
                                'hvac': 'HvacPowerStateOff', 'charger': None, 'gear': 'ShiftStateD', 'speed': '1.8'})
            elif idx == 6:
                # Overnight stop 7->8: genuine quiet unexplained drain of 10 km (no HVAC, no Sentry, no move)
                gap_loss = 10.0
            if idx == 0:
                drives.append(dict(id=1, start_date=t0, end_date=d_end, distance=10., duration_min=20,
                                   start_rated_range_km=360.0, end_rated_range_km=r_end,
                                   start_km=90.0, end_km=odo, lat1=30., lon1=110., lat2=30., lon2=110.,
                                   custom_name=None, destination='Dest', next_r=r_end - gap_loss))
            else:
                odo_start = odo - 10 + (0.3 if idx == 6 else 0.0)
                drives.append(dict(id=idx+1, start_date=t0, end_date=d_end, distance=9.7 if idx == 6 else 10., duration_min=20,
                                   start_rated_range_km=drives[-1]['next_r'], end_rated_range_km=r_end,
                                   start_km=odo_start, end_km=odo, lat1=30., lon1=110., lat2=30., lon2=110.,
                                   custom_name=None, destination='Dest', next_r=r_end - gap_loss))

        class FakeRes:
            def __init__(self, rows):
                self._rows = rows
            def __iter__(self):
                return iter(self._rows)
            def fetchall(self):
                return self._rows
            def fetchone(self):
                return self._rows[0] if self._rows else None

        class FakeCur:
            def execute(self, sql, params=None):
                s = ' '.join(sql.split())
                if 'FROM drives WHERE car_id=' in s and 'end_date IS NULL' in s:
                    return FakeRes([])
                if 'FROM positions p LEFT JOIN raw_responses' in s:
                    return FakeRes([])
                if 'SentryMode' in s:
                    return FakeRes(signals)
                if 'FROM states' in s:
                    return FakeRes([])
                if 'SELECT date, odometer, speed, is_climate_on FROM positions' in s:
                    return FakeRes(positions)
                return FakeRes([])

        res = energy.parking(FakeCur(), 1, drives=drives, charges=[])
        by_id = {r['id']: r for r in res['rows']}
        # Stop after drive 5 (hvac=True, 6 km loss) must NOT be unusual
        self.assertTrue(by_id[5]['hvac'])
        self.assertEqual(by_id[5]['loss_km'], 6.0)
        self.assertFalse(by_id[5]['unusual'])
        # Stop after drive 6 (0.3 km sub-threshold move with Gear=D) must be rejected as motion
        self.assertEqual(by_id[6]['reason'], 'motion')
        self.assertIsNone(by_id[6]['loss_km'])
        self.assertFalse(by_id[6].get('unusual'))
        # Genuine unexplained quiet drain (drive 7 -> drive 8, 6 km loss) IS caught as unusual
        self.assertFalse(by_id[7]['hvac'])
        self.assertTrue(by_id[7]['unusual'])
        self.assertEqual(parking_change([by_id[7]], {}, now)[key][0], 'create')


class RepeatedRoutesTests(TestCase):
    def test_sections_split_signed_power_and_require_repeated_evidence(self):
        # 8 km in 8 minutes, crossing zero in section one.
        times = routes.section_times([(i,i*60000) for i in range(9)],8.)
        spans = [[i*30000,(i+1)*30000,i*6-6,i*6] for i in range(16)]
        rates = routes.section_rates(times,spans,8.)
        self.assertEqual(len(rates),8)
        self.assertAlmostEqual(rates[0],0)
        self.assertAlmostEqual(rates[1],20)
        self.assertAlmostEqual(sum(rates)/8,70)
        one = {'section_rates':rates}
        partial = {'section_rates':routes.section_rates(times,spans[1:],8.)}
        sections = routes.historical_sections([one,partial])
        self.assertEqual(sections[0],{'count':1,'rate':None})
        self.assertEqual(sections[1],{'count':2,'rate':20.})
        self.assertEqual(routes.section_times([(0,0),(4,90000)],8.),[])
        self.assertIsNone(routes.section_times([(0,0),(8,480000)],8.)[1])

    def test_reverse_and_different_corridor_not_grouped(self):
        base = [(30+i*.0025,110.) for i in range(33)]
        detour = [(y,110.015 if 5<i<26 else x) for i,(y,x) in enumerate(base)]
        ds = [trip(1,shape=base), trip(2,shape=list(reversed(base))), trip(3,shape=detour),
              trip(4,shape=[(y+.0005,x) for y,x in base]),trip(5,shape=[])]
        self.assertEqual([[d['id'] for d in g] for g in routes.groups(ds)],[[1,4]])

    def test_real_samples_and_linear_slow_interval(self):
        frames = [dict(date=START+timedelta(seconds=i*3),latitude=30.+.0045*i,longitude=110.,
                       speed=10.*(i%2),fresh_speed=True,fresh_gps=True) for i in range(21)]
        shape = routes.trace_features(frames,trip())
        self.assertEqual(len(shape['shape']),33)
        self.assertAlmostEqual(shape['wait_min'],.5)
        for p in frames:
            p['fresh_speed']=False
            p['fresh_gps']=False
        missing = routes.trace_features(frames,trip())
        self.assertIsNone(missing['wait_min'])
        self.assertEqual(missing['shape'],[])
