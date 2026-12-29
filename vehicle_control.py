"""Official Tesla Fleet API vehicle-control catalog and strict payload validation."""
import math
import time

COMMANDS = {
    'wake_up': {
        'group': 'security',
        'scope': 'vehicle_device_data',
        'method': 'POST',
        'path': '/api/1/vehicles/{vin}/wake_up',
        'signed': False,
        'confirm': False,
        'params': {},
    },
    'door_lock': {'group': 'security', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'door_unlock': {'group': 'security', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': True, 'params': {}},
    'actuate_trunk': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': True,
        'params': {'which_trunk': ('enum', ('front', 'rear'))},
    },
    'window_control': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {
            'command': ('enum', ('vent', 'close')),
            'lat': ('float', -90.0, 90.0, 0.0),
            'lon': ('float', -180.0, 180.0, 0.0),
        },
    },
    'set_sentry_mode': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'on': ('bool',)},
    },
    'flash_lights': {'group': 'security', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'honk_horn': {'group': 'security', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'remote_boombox': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'sound': ('int', 0, 10000, 0)},
    },
    'remote_start_drive': {'group': 'security', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': True, 'params': {}},
    'set_valet_mode': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': True,
        'params': {'on': ('bool',), 'password': ('pin4_opt',)},
    },
    'reset_valet_pin': {'group': 'security', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': True, 'params': {}},
    'speed_limit_set_limit': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'limit_mph': ('int', 50, 120)},
    },
    'speed_limit_activate': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': True,
        'params': {'pin': ('pin4',)},
    },
    'speed_limit_deactivate': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'pin': ('pin4',)},
    },
    'speed_limit_clear_pin': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': True,
        'params': {'pin': ('pin4',)},
    },
    'set_pin_to_drive': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': True,
        'params': {'on': ('bool',), 'password': ('pin4',)},
    },
    'reset_pin_to_drive_pin': {'group': 'security', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': True, 'params': {}},
    'guest_mode': {
        'group': 'security',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': True,
        'params': {'enable': ('bool',)},
    },
    'auto_conditioning_start': {'group': 'climate', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'auto_conditioning_stop': {'group': 'climate', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'set_temps': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'driver_temp': ('float', 15.0, 28.0), 'passenger_temp': ('float', 15.0, 28.0)},
    },
    'set_climate_keeper_mode': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'climate_keeper_mode': ('int', 0, 3)},
    },
    'set_preconditioning_max': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'on': ('bool',), 'manual_override': ('bool', True)},
    },
    'set_cabin_overheat_protection': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'on': ('bool',), 'fan_only': ('bool', False)},
    },
    'set_cop_temp': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'cop_temp': ('int', 0, 2)},
    },
    'remote_seat_heater_request': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'heater': ('enum', (0, 1, 2, 4, 5)), 'level': ('int', 0, 3)},
    },
    'remote_seat_cooler_request': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'seat_position': ('enum', (1, 2)), 'seat_cooler_level': ('int', 0, 3)},
    },
    'remote_auto_seat_climate_request': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'auto_seat_position': ('enum', (1, 2)), 'auto_climate_on': ('bool',)},
    },
    'remote_steering_wheel_heater_request': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'on': ('bool',)},
    },
    'remote_steering_wheel_heat_level_request': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'level': ('enum', (0, 1, 3))},
    },
    'set_bioweapon_mode': {
        'group': 'climate',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'on': ('bool',), 'manual_override': ('bool', True)},
    },
    'charge_start': {'group': 'charging', 'scope': 'vehicle_charging_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'charge_stop': {'group': 'charging', 'scope': 'vehicle_charging_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'charge_port_door_open': {'group': 'charging', 'scope': 'vehicle_charging_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'charge_port_door_close': {'group': 'charging', 'scope': 'vehicle_charging_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'set_charge_limit': {
        'group': 'charging',
        'scope': 'vehicle_charging_cmds',
        'signed': True,
        'confirm': False,
        'params': {'percent': ('int', 50, 100)},
    },
    'set_charging_amps': {
        'group': 'charging',
        'scope': 'vehicle_charging_cmds',
        'signed': True,
        'confirm': False,
        'params': {'charging_amps': ('int', 1, 48)},
    },
    'charge_standard': {'group': 'charging', 'scope': 'vehicle_charging_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'charge_max_range': {'group': 'charging', 'scope': 'vehicle_charging_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'set_scheduled_charging': {
        'group': 'charging',
        'scope': 'vehicle_charging_cmds',
        'signed': True,
        'confirm': False,
        'params': {'enable': ('bool',), 'time': ('int', 0, 1439, 0)},
    },
    'set_scheduled_departure': {
        'group': 'charging',
        'scope': 'vehicle_charging_cmds',
        'signed': True,
        'confirm': False,
        'params': {
            'enable': ('bool',),
            'departure_time': ('int', 0, 1439, 480),
            'preconditioning_enabled': ('bool', True),
            'preconditioning_weekdays_only': ('bool', False),
            'off_peak_charging_enabled': ('bool', False),
            'off_peak_charging_weekdays_only': ('bool', False),
            'off_peak_hours_end_time': ('int', 0, 1439, 360),
        },
    },
    'media_toggle_playback': {'group': 'vehicle', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'media_next_track': {'group': 'vehicle', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'media_prev_track': {'group': 'vehicle', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'media_volume_up': {'group': 'vehicle', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'media_volume_down': {'group': 'vehicle', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'navigation_gps_request': {
        'group': 'vehicle',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {
            'lat': ('float', -90.0, 90.0),
            'lon': ('float', -180.0, 180.0),
            'order': ('int', 1, 10, 1),
        },
    },
    'share': {
        'group': 'vehicle',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': False,
        'params': {'address': ('str', 1, 200)},
    },
    'schedule_software_update': {
        'group': 'vehicle',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': True,
        'params': {'offset_sec': ('int', 0, 86400, 120)},
    },
    'cancel_software_update': {'group': 'vehicle', 'scope': 'vehicle_cmds', 'signed': True, 'confirm': False, 'params': {}},
    'set_vehicle_name': {
        'group': 'vehicle',
        'scope': 'vehicle_cmds',
        'signed': True,
        'confirm': True,
        'params': {'vehicle_name': ('str', 1, 40)},
    },
}


def _coerce_field(name, spec, raw):
    """Validate and coerce one control command parameter according to its spec."""
    kind = spec[0]
    if kind == 'bool':
        if raw is None and len(spec) > 1:
            return bool(spec[1])
        if not isinstance(raw, bool):
            raise ValueError(f'Parameter {name} must be boolean')
        return raw
    if kind == 'int':
        lo, hi = spec[1], spec[2]
        if raw is None and len(spec) > 3:
            return int(spec[3])
        if isinstance(raw, bool) or not isinstance(raw, (int, float)):
            raise ValueError(f'Parameter {name} must be an integer')
        val = int(round(raw))
        if val < lo or val > hi:
            raise ValueError(f'Parameter {name} out of range [{lo}, {hi}]')
        return val
    if kind == 'float':
        lo, hi = spec[1], spec[2]
        if raw is None and len(spec) > 3:
            return float(spec[3])
        if isinstance(raw, bool) or not isinstance(raw, (int, float)):
            raise ValueError(f'Parameter {name} must be numeric')
        val = float(raw)
        if not math.isfinite(val) or val < lo or val > hi:
            raise ValueError(f'Parameter {name} out of range [{lo}, {hi}]')
        return round(val, 6)
    if kind == 'enum':
        allowed = spec[1]
        if isinstance(allowed[0], int) and not isinstance(raw, bool) and isinstance(raw, (int, float)):
            raw = int(raw)
        if raw not in allowed:
            raise ValueError(f'Parameter {name} must be one of {allowed}')
        return raw
    if kind == 'pin4':
        s = str(raw or '').strip()
        if len(s) != 4 or not s.isdigit():
            raise ValueError(f'Parameter {name} must be a 4-digit PIN')
        return s
    if kind == 'pin4_opt':
        if raw is None or str(raw).strip() == '':
            return None
        s = str(raw).strip()
        if len(s) != 4 or not s.isdigit():
            raise ValueError(f'Parameter {name} must be a 4-digit PIN')
        return s
    if kind == 'str':
        lo, hi = spec[1], spec[2]
        s = str(raw or '').strip()
        if len(s) < lo or len(s) > hi:
            raise ValueError(f'Parameter {name} length must be {lo}..{hi}')
        return s
    raise ValueError(f'Unsupported parameter kind {kind}')


def build_command_request(command, raw_params, vin):
    """Return (spec, api_path, payload_dict) for a validated Tesla control command."""
    if command not in COMMANDS:
        raise ValueError('Unsupported vehicle command')
    if not vin:
        raise ValueError('Vehicle VIN missing')
    spec = COMMANDS[command]
    raw_params = raw_params if isinstance(raw_params, dict) else {}
    cleaned = {}
    for key, field_spec in spec['params'].items():
        val = _coerce_field(key, field_spec, raw_params.get(key))
        if val is not None:
            cleaned[key] = val

    if command == 'share':
        payload = {
            'type': 'share_ext_content_raw',
            'value': {'android.intent.extra.TEXT': cleaned['address']},
            'locale': 'zh-CN',
            'timestamp_ms': int(time.time() * 1000),
        }
    else:
        payload = cleaned

    path = spec.get('path', '/api/1/vehicles/{vin}/command/' + command).format(vin=vin)
    return spec, path, payload
