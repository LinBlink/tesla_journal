CREATE TABLE IF NOT EXISTS raw_responses (
 id BIGSERIAL PRIMARY KEY, car_id BIGINT, endpoint TEXT NOT NULL,
 received_at TIMESTAMPTZ NOT NULL DEFAULT now(), source_time TIMESTAMPTZ,
 status INTEGER NOT NULL, payload JSONB NOT NULL, headers JSONB NOT NULL DEFAULT '{}',
 source TEXT NOT NULL DEFAULT 'fleet_api', dedupe_key TEXT UNIQUE
);
CREATE INDEX IF NOT EXISTS raw_car_time ON raw_responses(car_id,received_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS raw_endpoint_time ON raw_responses(endpoint,received_at DESC);
CREATE TABLE IF NOT EXISTS field_values (
 car_id BIGINT NOT NULL, endpoint TEXT NOT NULL, path TEXT NOT NULL,
 value JSONB, valid BOOLEAN NOT NULL DEFAULT true, source_time TIMESTAMPTZ,
 received_at TIMESTAMPTZ NOT NULL, raw_id BIGINT NOT NULL REFERENCES raw_responses(id),
 PRIMARY KEY(car_id,endpoint,path)
);
CREATE TABLE IF NOT EXISTS endpoint_status (
 car_id BIGINT NOT NULL DEFAULT 0, endpoint TEXT NOT NULL, state TEXT NOT NULL,
 last_attempt TIMESTAMPTZ, last_success TIMESTAMPTZ, next_attempt TIMESTAMPTZ,
 http_status INTEGER, message TEXT, failures INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(car_id,endpoint)
);
CREATE TABLE IF NOT EXISTS api_usage (
 id BIGSERIAL PRIMARY KEY, requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 endpoint TEXT NOT NULL, car_id BIGINT NOT NULL DEFAULT 0, status INTEGER,
 category TEXT NOT NULL DEFAULT 'request'
);
CREATE INDEX IF NOT EXISTS api_usage_time ON api_usage(requested_at);
CREATE TABLE IF NOT EXISTS collector_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), settings JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO collector_settings VALUES(1,'{"enabled":false,"budget_verified":false,"daily_request_limit":160,"mode":"paused_budget","telemetry_enabled":false,"telemetry_daily_signal_limit":0,"paid_limit_cny":0}',now()) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS collector_health (
 component TEXT PRIMARY KEY, heartbeat TIMESTAMPTZ NOT NULL, state TEXT NOT NULL, detail JSONB NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS collector_vehicle (
 car_id BIGINT PRIMARY KEY, last_source_time TIMESTAMPTZ, last_position_id BIGINT,
 current_drive BIGINT, current_charge BIGINT, charge_counter DOUBLE PRECISION,
 drive_last_time TIMESTAMPTZ, charge_last_time TIMESTAMPTZ, last_version TEXT
);
CREATE TABLE IF NOT EXISTS migration_log (
 name TEXT PRIMARY KEY, completed_at TIMESTAMPTZ NOT NULL DEFAULT now(), counts JSONB NOT NULL
);
