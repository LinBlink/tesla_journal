"""One-time, transactional import of historical records. Credentials arrive on stdin."""
import json,sys
from pathlib import Path
import psycopg
from psycopg import sql
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

TABLES=['cars','addresses','geofences','drives','positions','charging_processes','charges','states','updates']
def main():
 cfg=json.load(sys.stdin)
 with psycopg.connect(**cfg['source'],row_factory=dict_row) as source,psycopg.connect(**cfg['target'],row_factory=dict_row) as dest:
  source.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY')
  if '--sync-final' in sys.argv:
   counts={}
   for table in TABLES:
    keys=[r['column_name'] for r in source.execute('SELECT column_name FROM information_schema.columns WHERE table_schema=\'public\' AND table_name=%s ORDER BY ordinal_position',(table,)).fetchall()]
    query=sql.SQL('INSERT INTO {} ({}) VALUES ({}) ON CONFLICT(id) DO UPDATE SET {}').format(sql.Identifier(table),sql.SQL(',').join(map(sql.Identifier,keys)),sql.SQL(',').join(sql.Placeholder() for _ in keys),sql.SQL(',').join(sql.SQL('{}=excluded.{}').format(sql.Identifier(k),sql.Identifier(k)) for k in keys if k!='id'))
    with source.cursor(name='sync_'+table) as cur:
     cur.execute(sql.SQL('SELECT * FROM {} ORDER BY id').format(sql.Identifier(table)))
     while batch:=cur.fetchmany(1000):
      for row in batch:dest.execute(query,[Jsonb(row[k]) if isinstance(row[k],(dict,list)) else row[k] for k in keys])
    dest.execute('SELECT setval(pg_get_serial_sequence(%s,\'id\'),GREATEST(1,(SELECT COALESCE(max(id),0) FROM '+table+')),EXISTS(SELECT 1 FROM '+table+'))',(table,))
    before=source.execute(sql.SQL('SELECT count(*) AS n FROM {}').format(sql.Identifier(table))).fetchone()['n']
    after=dest.execute(sql.SQL('SELECT count(*) AS n FROM {}').format(sql.Identifier(table))).fetchone()['n']
    assert before==after,(table,before,after);counts[table]=after
   dest.execute("INSERT INTO migration_log(name,counts) VALUES('teslamate_final_cutover',%s) ON CONFLICT(name) DO UPDATE SET completed_at=now(),counts=excluded.counts",(Jsonb(counts),))
   dest.commit();print('Final historical synchronization verified:',json.dumps(counts));return
  dest.execute(Path('/app/independent.sql').read_text())
  if dest.execute("SELECT 1 FROM migration_log WHERE name='teslamate_history_v1'").fetchone():raise SystemExit('History was already imported; refusing to overwrite')
  counts={}
  for table in TABLES:
   columns=source.execute('''SELECT a.attname AS name,format_type(a.atttypid,a.atttypmod) AS type,t.typtype FROM pg_attribute a JOIN pg_type t ON a.atttypid=t.oid WHERE a.attrelid=%s::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum''',(table,)).fetchall()
   defs=[]
   for col in columns:
    kind='BIGSERIAL PRIMARY KEY' if col['name']=='id' else 'TEXT' if col['typtype']=='e' else col['type']
    defs.append(sql.SQL('{} {}').format(sql.Identifier(col['name']),sql.SQL(kind)))
   dest.execute(sql.SQL('CREATE TABLE {} ({})').format(sql.Identifier(table),sql.SQL(',').join(defs)))
   keys=[col['name'] for col in columns]
   query=sql.SQL('INSERT INTO {} ({}) VALUES ({})').format(sql.Identifier(table),sql.SQL(',').join(map(sql.Identifier,keys)),sql.SQL(',').join(sql.Placeholder() for _ in keys))
   count=0
   with source.cursor(name='copy_'+table) as cur:
    cur.execute(sql.SQL('SELECT * FROM {} ORDER BY id').format(sql.Identifier(table)))
    while batch:=cur.fetchmany(1000):
     for row in batch:dest.execute(query,[Jsonb(row[k]) if isinstance(row[k],(dict,list)) else row[k] for k in keys])
     count+=len(batch)
   dest.execute('SELECT setval(pg_get_serial_sequence(%s,\'id\'),GREATEST(1,(SELECT COALESCE(max(id),0) FROM '+table+')),EXISTS(SELECT 1 FROM '+table+'))',(table,))
   actual=dest.execute(sql.SQL('SELECT count(*) AS n FROM {}').format(sql.Identifier(table))).fetchone()['n']
   assert actual==count;counts[table]=count
  for table in ('positions','drives','charging_processes','charges'):
   dest.execute(sql.SQL("ALTER TABLE {} ADD COLUMN raw_id BIGINT, ADD COLUMN source TEXT DEFAULT 'teslamate_import'").format(sql.Identifier(table)))
  for table in ('drives','charging_processes'):dest.execute(sql.SQL('ALTER TABLE {} ADD COLUMN end_reason TEXT').format(sql.Identifier(table)))
  for table,fields in {'positions':['speed','power','elevation','tpms_pressure_fl','tpms_pressure_fr','tpms_pressure_rl','tpms_pressure_rr'],'drives':['duration_min','speed_max','power_max','power_min'],'charging_processes':['duration_min'],'charges':['charger_power','charger_actual_current','charger_voltage']}.items():
   for field in fields:dest.execute(sql.SQL('ALTER TABLE {} ALTER COLUMN {} TYPE double precision').format(sql.Identifier(table),sql.Identifier(field)))
  for table,field in [('positions','date'),('drives','start_date'),('charging_processes','start_date'),('states','start_date'),('updates','start_date')]:
   dest.execute(sql.SQL('CREATE INDEX {} ON {} (car_id,{} DESC,id DESC)').format(sql.Identifier(table+'_car_date'),sql.Identifier(table),sql.Identifier(field)))
  dest.execute('CREATE INDEX charge_session_date ON charges(charging_process_id,date DESC)')
  dest.execute('CREATE INDEX journal_drive_samples ON positions(car_id,drive_id,date,id) WHERE drive_id IS NOT NULL')
  dest.execute('ALTER TABLE cars ADD COLUMN IF NOT EXISTS journal_badge varchar(24)')
  dest.execute("INSERT INTO migration_log(name,counts) VALUES('teslamate_history_v1',%s)",(Jsonb(counts),))
  # This login can only read business data; tokens live in a separate encrypted volume.
  dest.execute(sql.SQL('CREATE ROLE journal_reader LOGIN PASSWORD {}').format(sql.Literal(cfg['reader_password'])))
  dest.execute('GRANT CONNECT ON DATABASE journal TO journal_reader; GRANT USAGE ON SCHEMA public TO journal_reader; GRANT SELECT ON ALL TABLES IN SCHEMA public TO journal_reader; ALTER ROLE journal_reader SET default_transaction_read_only=on')
  dest.commit();print('Historical migration verified:',json.dumps(counts))
if __name__=='__main__':main()
