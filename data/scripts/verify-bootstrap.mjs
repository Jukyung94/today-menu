import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const sql = await readFile(new URL('../supabase/bootstrap.sql', import.meta.url), 'utf8');
assert(!/ALTER TYPE IF EXISTS/i.test(sql));
assert(!/^\\/m.test(sql), 'Bootstrap must contain executable SQL, without psql commands');
assert(!/postgres(?:ql)?:\/\//i.test(sql));
assert(!/PASSWORD\s+'[^']+'/i.test(sql));
const db = new PGlite();
try {
  await db.exec(await readFile(new URL('../migrations/20260728000100_initial/migration.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../seeds/development.sql', import.meta.url), 'utf8'));
  await db.exec('BEGIN');
  for (const role of ['today_menu_migrator', 'today_menu_runtime']) {
    await db.query('SELECT set_config($1, $2, true)', ['today_menu.' + role + '_password', 'local-verification-password-only']);
  }
  await db.exec(sql);
  await db.exec('COMMIT');
  const owners = await db.query("SELECT tableowner FROM pg_tables WHERE schemaname='public' AND tablename='foods'");
  assert.equal(owners.rows[0].tableowner, 'today_menu_migrator');
  const privileges = await db.query("SELECT has_table_privilege('today_menu_runtime', 'public.foods', 'SELECT,INSERT,UPDATE,DELETE') AS dml, has_schema_privilege('today_menu_runtime', 'public', 'CREATE') AS ddl");
  assert.equal(privileges.rows[0].dml, true);
  assert.equal(privileges.rows[0].ddl, false);
  const counts = await db.query('SELECT (SELECT count(*)::int FROM foods) AS menus, (SELECT count(*)::int FROM food_attributes) AS attributes');
  assert.deepEqual(counts.rows[0], { menus: 24, attributes: 172 });
  console.log(JSON.stringify({ bootstrapSqlReplay: 'passed', ownership: 'migrator', runtimeDml: true, runtimeDdl: false, menus: 24, attributes: 172 }));
} finally {
  await db.close();
}
