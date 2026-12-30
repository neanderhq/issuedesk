import { choose } from './testing/choose.mjs';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import EmbeddedPostgres from 'embedded-postgres';
import { chromium, expect } from '@playwright/test';
import { DEMO_EMAIL, DEMO_OWNER_ID, seed } from '../.neander/seed.mjs';
import { startAuthEmulator } from './testing/native-auth.mjs';

const fixedDate = new Date('2026-12-15T12:00:00Z');
const output = '.neander/screenshots';
const fictionalPassword = 'IssueDesk-gallery-only-2026!';

async function unusedPort() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await promisify(listener.close.bind(listener))();
  return port;
}

const databasePort = await unusedPort();
const appPort = await unusedPort();
const origin = `http://127.0.0.1:${appPort}`;
const directory = await mkdtemp(join(tmpdir(), 'issuedesk-gallery-'));
const database = new EmbeddedPostgres({
  databaseDir: join(directory, 'postgres'),
  user: 'gallery',
  password: fictionalPassword,
  port: databasePort,
  persistent: false,
  autoRehydrateSymlinks: true,
  postgresFlags: ['-c', 'listen_addresses=127.0.0.1'],
  onLog: () => {},
});
const databaseUrl = `postgresql://gallery:${encodeURIComponent(fictionalPassword)}@127.0.0.1:${databasePort}/gallery`;
let databaseRunning = false;
let emulator;
let runtime;
let browser;

try {
  await database.initialise();
  await database.start();
  databaseRunning = true;
  await database.createDatabase('gallery');
  emulator = await startAuthEmulator();
  const environment = {
    ...emulator.environment,
    DATABASE_URL: databaseUrl,
    NEANDER_TEMPLATE_TEST_DATABASE_URL: databaseUrl,
    ISSUEDESK_APP_URL: origin,
    ISSUEDESK_TEST_SEED: 'fictional',
  };
  Object.assign(process.env, environment);
  await promisify(execFile)(process.execPath, ['.neander/migrate.mjs']);
  await emulator.auth.createUser({
    uid: DEMO_OWNER_ID, email: DEMO_EMAIL, emailVerified: true, password: fictionalPassword,
  });
  mock.timers.enable({ apis: ['Date'], now: fixedDate });
  try {
    assert.deepEqual(await seed({ databaseUrl }), { created: true });
  } finally {
    mock.timers.reset();
  }

  runtime = spawn(process.execPath, ['.next/standalone/server.js'], {
    env: { ...process.env, NODE_ENV: 'production', HOSTNAME: '127.0.0.1', PORT: String(appPort) },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  let ready = false;
  for (let attempt = 0; attempt < 100 && runtime.exitCode === null; attempt++) {
    ready = await fetch(`${origin}/ready`).then(response => response.ok, () => false);
    if (ready) break;
    await delay(200);
  }
  assert.ok(ready, 'The migrated gallery app did not become ready');

  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 }, locale: 'en-US', timezoneId: 'UTC',
    colorScheme: 'light', reducedMotion: 'reduce', deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.goto(origin);
  await page.getByLabel('Email address', { exact: true }).fill(DEMO_EMAIL);
  await page.getByLabel('Password', { exact: true }).fill(fictionalPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(`${origin}/my-issues`);
  await page.clock.setFixedTime(fixedDate);
  await mkdir(output, { recursive: true });

  async function capture(name) {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(output, `${name}.png`), animations: 'disabled' });
  }

  const boardIssue = page.getByText('Approve launch positioning and messaging', { exact: true });
  await page.goto(`${origin}/board`);
  await expect(boardIssue).toBeVisible();
  await capture('board');

  const projectResponse = await context.request.get(`${origin}/api/projects`);
  assert.ok(projectResponse.ok());
  const { projects } = await projectResponse.json();
  const project = projects.find(item => item.name === 'Product Launch');
  assert.ok(project, 'The fictional Product Launch project is missing');
  await page.goto(`${origin}/projects/${project.id}`);
  await expect(page.getByRole('table', { name: 'Issues in this project', exact: true })).toBeVisible();
  await capture('project');

  await page.goto(`${origin}/settings/templates`);
  await expect(page.getByRole('heading', { name: 'Issue templates', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'New template', exact: true }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Template name', { exact: true }).fill('Launch readiness review');
  await editor.getByLabel('Issue title', { exact: true }).fill('Review launch readiness');
  await editor.getByLabel('Description prompts').fill('Confirm the release owner, test results and rollback plan.');
  await choose(editor, 'Default priority', 'High');
  await expect(editor.getByRole('combobox', { name: 'Default priority', exact: true })).toHaveText('High');
  await capture('issue-templates');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/board`);
  await expect(boardIssue).toBeVisible();
  await capture('board-phone');
} finally {
  try {
    await browser?.close();
    if (runtime && runtime.exitCode === null) {
      const stopped = once(runtime, 'exit');
      runtime.kill('SIGTERM');
      await stopped;
    }
  } finally {
    try {
      await emulator?.close();
    } finally {
      if (databaseRunning) await database.stop();
      await rm(directory, { recursive: true, force: true });
    }
  }
}
