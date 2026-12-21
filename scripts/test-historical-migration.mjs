// An owned ephemeral PostgreSQL verifies old populated DDL -> current DDL.
// It does not replace the caller's runtime database or inject credentials into Neander.
import assert from 'node:assert/strict';
import EmbeddedPostgres from 'embedded-postgres';
import {createServer} from 'node:net';import {once} from 'node:events';
import {cp,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
import {drizzle} from 'drizzle-orm/node-postgres';import {migrate} from 'drizzle-orm/node-postgres/migrator';
import {Client} from 'pg';
import {prepareHistoricalSchema,LEGACY_ID,LEGACY_WORKSPACE} from './testing/legacy-fixture.mjs';
export async function testHistoricalMigration(){
 const socket=createServer();socket.listen(0,'127.0.0.1');await once(socket,'listening');const port=socket.address().port;await new Promise(r=>socket.close(r));
 const directory=await mkdtemp(join(tmpdir(),'issuedesk-upgrade-'));const postgres=new EmbeddedPostgres({databaseDir:join(directory,'postgres'),user:'issuedesk_upgrade',password:'fictional_upgrade_only',port,persistent:false,autoRehydrateSymlinks:true,postgresFlags:['-c','listen_addresses=127.0.0.1','-c','unix_socket_directories=']});
 const previous={DATABASE_URL:process.env.DATABASE_URL,NEANDER_TEMPLATE_TEST_DATABASE_URL:process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL};let started=false,db;
 try{
  await postgres.initialise();await postgres.start();started=true;await postgres.createDatabase('issuedesk_upgrade');const url=`postgresql://issuedesk_upgrade:fictional_upgrade_only@127.0.0.1:${port}/issuedesk_upgrade`;process.env.DATABASE_URL=url;process.env.NEANDER_TEMPLATE_TEST_DATABASE_URL=url;
  await prepareHistoricalSchema();db=new Client({connectionString:url});await db.connect();
  const before=(await db.query('SELECT id,title,creator_id,project_id,cycle_id FROM issues WHERE workspace_id=$1 ORDER BY id',[LEGACY_WORKSPACE])).rows;assert.equal(before.length,20);const profile=(await db.query('SELECT id,name,email FROM "user" WHERE id=$1',[LEGACY_ID])).rows[0];const role=(await db.query('SELECT id,role,active FROM memberships WHERE user_id=$1',[LEGACY_ID])).rows[0];
  const priorProjects = (await db.query('SELECT id,name FROM projects WHERE workspace_id=$1 ORDER BY id', [LEGACY_WORKSPACE])).rows;
  assert.ok(priorProjects.length > 0);
  const migrations = join(directory, 'migrations');
  await cp('drizzle', migrations, { recursive: true });
  const journalPath = join(migrations, 'meta/_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8'));
  journal.entries = journal.entries.filter(entry => entry.idx <= 14);
  await writeFile(journalPath, JSON.stringify(journal));
  await migrate(drizzle(db), { migrationsFolder: migrations });
  const [placed] = before.filter(issue => issue.project_id);
  const boardVersion = (await db.query(`UPDATE projects SET board_statuses =
    '["Backlog", "dUPlicate", "Todo", "In Progress", "Canceled", "In Review", "Done", "Duplicate (project)"]'::jsonb
    WHERE id = $1 RETURNING version`, [placed.project_id])).rows[0].version;
  await db.query('INSERT INTO project_issue_statuses (project_id, issue_id, status, position) VALUES ($1, $2, $3, 317)', [placed.project_id, placed.id, 'dUPlicate']);
  await migrate(drizzle(db),{migrationsFolder:'drizzle'});
  const upgradedBoard = (await db.query('SELECT board_statuses, version FROM projects WHERE id = $1', [placed.project_id])).rows[0];
  assert.deepEqual(upgradedBoard, {
    board_statuses: ['Backlog', 'dUPlicate (project 2)', 'Todo', 'In Progress', 'Canceled (project)', 'In Review', 'Done', 'Duplicate (project)'],
    version: boardVersion + 1,
  });
  assert.deepEqual((await db.query('SELECT status, position FROM project_issue_statuses WHERE issue_id = $1', [placed.id])).rows, [{ status: 'dUPlicate (project 2)', position: 317 }]);
  assert.deepEqual((await db.query("SELECT enum_range(NULL::issue_status)::text AS statuses")).rows, [
    { statuses: '{Backlog,Todo,"In Progress","In Review",Done,Duplicate,Canceled}' },
  ]);
  assert.equal((await db.query("SELECT to_regclass('public.managed_identities') AS name")).rows[0].name,'managed_identities');assert.deepEqual((await db.query('SELECT id,title,creator_id,project_id,cycle_id FROM issues WHERE workspace_id=$1 ORDER BY id',[LEGACY_WORKSPACE])).rows,before);assert.deepEqual((await db.query('SELECT id,name,email FROM "user" WHERE id=$1',[LEGACY_ID])).rows[0],profile);assert.deepEqual((await db.query('SELECT id,role,active FROM memberships WHERE user_id=$1',[LEGACY_ID])).rows[0],role);
  assert.equal((await db.query("SELECT to_regclass('public.account_mail_attempts') AS name")).rows[0].name,'account_mail_attempts');assert.equal((await db.query('SELECT count(*)::int n FROM account_mail_attempts')).rows[0].n,0,'Upgrade does not invent historical sent mail');
  const upgradedProjects = (await db.query('SELECT id,name,folder_id FROM projects WHERE workspace_id=$1 ORDER BY id', [LEGACY_WORKSPACE])).rows;
  assert.deepEqual(upgradedProjects, priorProjects.map((project) => ({ ...project, folder_id: null })));
  const [{ id: foreignWorkspace }] = (await db.query("INSERT INTO workspaces (name) VALUES ('Fictional other workspace') RETURNING id")).rows;
  const [{ id: foreignFolder }] = (await db.query("INSERT INTO project_folders (workspace_id,name) VALUES ($1,'Fictional other folder') RETURNING id", [foreignWorkspace])).rows;
  await assert.rejects(
    db.query('UPDATE projects SET folder_id=$1 WHERE id=$2', [foreignFolder, priorProjects[0].id]),
    { code: '23503', constraint: 'projects_workspace_folder_fk' },
  );
  assert.equal((await db.query('SELECT count(*)::int n FROM issue_intake_settings WHERE workspace_id=$1',[LEGACY_WORKSPACE])).rows[0].n,0,'Existing companies start with no intake destination');
  await migrate(drizzle(db),{migrationsFolder:'drizzle'});assert.equal((await db.query('SELECT count(*)::int n FROM issues WHERE workspace_id=$1',[LEGACY_WORKSPACE])).rows[0].n,20);
  console.log('Historical populated migration passed: actual schema0007 to current, unchanged profile/role/authorship/project/cycle links, 20 issues and idempotent migration retry.');
 }finally{if(db)await db.end();for(const [key,value] of Object.entries(previous)){if(value===undefined)delete process.env[key];else process.env[key]=value;}if(started)await postgres.stop();await rm(directory,{recursive:true,force:true});}
}
