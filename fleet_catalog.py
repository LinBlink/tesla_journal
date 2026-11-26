"""Explicit read-only official endpoints; no vehicle-control endpoints are exposed."""
ENDPOINTS = [
 {'name':'vehicles','path':'/api/1/vehicles','scope':'vehicle_device_data','interval':1800,'vehicle':False},
 {'name':'vehicle','path':'/api/1/vehicles/{vin}','scope':'vehicle_device_data','interval':1800},
 {'name':'vehicle_data_cached','path':'/api/1/vehicles/{vin}/vehicle_data_cached','scope':'vehicle_device_data','interval':1800},
 {'name':'vehicle_data','path':'/api/1/vehicles/{vin}/vehicle_data?endpoints=charge_state%3Bclimate_state%3Bdrive_state%3Blocation_data%3Bgui_settings%3Bvehicle_config%3Bvehicle_state','scope':'vehicle_device_data','interval':1800,'live':True},
 {'name':'fleet_status','path':'/api/1/vehicles/fleet_status','scope':'vehicle_device_data','interval':21600,'method':'POST'},
 {'name':'fleet_telemetry_config','path':'/api/1/vehicles/{vin}/fleet_telemetry_config','scope':'vehicle_device_data','interval':21600},
 {'name':'fleet_telemetry_errors','path':'/api/1/vehicles/{vin}/fleet_telemetry_errors','scope':'vehicle_device_data','interval':86400},
 {'name':'mobile_enabled','path':'/api/1/vehicles/{vin}/mobile_enabled','scope':'vehicle_device_data','interval':86400},
 {'name':'recent_alerts','path':'/api/1/vehicles/{vin}/recent_alerts','scope':'vehicle_device_data','interval':21600},
 {'name':'release_notes','path':'/api/1/vehicles/{vin}/release_notes','scope':'vehicle_device_data','interval':86400},
 {'name':'service_data','path':'/api/1/vehicles/{vin}/service_data','scope':'vehicle_device_data','interval':86400},
 {'name':'drivers','path':'/api/1/vehicles/{vin}/drivers','scope':'vehicle_device_data','interval':86400},
 {'name':'invitations','path':'/api/1/vehicles/{vin}/invitations','scope':'vehicle_device_data','interval':86400},
 {'name':'nearby_charging_sites','path':'/api/1/vehicles/{vin}/nearby_charging_sites','scope':'vehicle_device_data','interval':86400,'live':True},
 {'name':'charging_history','path':'/api/1/dx/charging/history','scope':'vehicle_charging_cmds','interval':86400,'vehicle':False},
 {'name':'user_profile','path':'/api/1/users/me','scope':'user_data','interval':86400,'vehicle':False},
 {'name':'user_orders','path':'/api/1/users/orders','scope':'user_data','interval':86400,'vehicle':False},
 {'name':'user_region','path':'/api/1/users/region','scope':'openid','interval':86400,'vehicle':False},
 {'name':'products','path':'/api/1/products','scope':'vehicle_device_data','interval':86400,'vehicle':False},
]
# Invoice PDFs are conditional on an invoice ID in charging history. Business-only
# charging_sessions and partner-only specs need different account scopes.
CONDITIONAL_ENDPOINTS=[
 {'name':'charging_invoice','scope':'vehicle_charging_cmds','reason':'requires_charging_invoice_id'},
 {'name':'charging_sessions','scope':'enterprise_management','reason':'business_fleet_only'},
 {'name':'vehicle_specs','scope':'vehicle_specs','reason':'partner_scope_required'},
 {'name':'energy_sites','scope':'energy_device_data','reason':'energy_product_required'},
]
