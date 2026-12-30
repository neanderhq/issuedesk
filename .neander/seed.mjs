// Company launches stay empty. Fictional data is an explicit disposable test fixture.
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { seedProductLaunch } from '../server/seed-product-launch.mjs';
export const DEMO_OWNER_ID = 'template-linear-maya';
export const DEMO_EMAIL = 'maya.chen@example.invalid';
export const WORKSPACE_ID = 'a1729431-d3ef-4dc4-9a11-cdbeae856f02';
export async function seed({ databaseUrl }) {
  if (!databaseUrl) throw new Error('DATABASE_URL is required');
  if (process.env.ISSUEDESK_TEST_SEED !== 'fictional') return { created: false };
  if (!process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL || databaseUrl !== process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL || !process.env.FIREBASE_AUTH_EMULATOR_HOST || !process.env.NEANDER_AUTH_PROJECT_ID?.startsWith('demo-issuedesk-')) throw new Error('Fictional seed requires the explicit disposable database and official Auth emulator');
  const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10000, statement_timeout: 30000 }); await client.connect();
  try {
    await client.query('BEGIN'); await client.query("SELECT pg_advisory_xact_lock(hashtext('template-linear-seed-v1'))");
    if ((await client.query('SELECT id FROM "user" WHERE id=$1', [DEMO_OWNER_ID])).rowCount) { await client.query('COMMIT'); return { created: false }; }
    if ((await client.query('SELECT id FROM workspaces LIMIT 1')).rowCount) throw new Error('Fictional seed will not claim an existing company');
    await client.query('INSERT INTO "user" (id,name,email,email_verified) VALUES ($1,$2,$3,true)', [DEMO_OWNER_ID, 'Maya Chen', DEMO_EMAIL]);
    await client.query('INSERT INTO workspaces (id,name,issue_key_prefix) VALUES ($1,$2,$3)', [WORKSPACE_ID, 'Harbor Studio', 'ID']);
    await client.query("INSERT INTO memberships (workspace_id,user_id,role,active) VALUES ($1,$2,'Admin',true)", [WORKSPACE_ID, DEMO_OWNER_ID]);
    await seedProductLaunch(client, WORKSPACE_ID, DEMO_OWNER_ID);
    await client.query('COMMIT'); return { created: true };
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { await client.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await seed({ databaseUrl: process.env.DATABASE_URL });
  console.log(result.created ? 'Fictional Neander Project & Issue Tracking verification workspace initialized.' : 'Company launch seed is empty; existing data preserved.');
}
