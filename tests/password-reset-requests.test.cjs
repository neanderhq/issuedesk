const assert = require('node:assert/strict');
const { Module } = require('node:module');
const { test } = require('node:test');
require('tsx/cjs');

test('IP admission preserves the password reset email quota', async (t) => {
  const email = 'reset@example.invalid';
  const emailKey = `password-reset-email:${email}`;
  const attempts = new Map([['password-reset-ip:blocked', 3], [emailKey, 2]]);
  const submissions = [];

  function stub(path, exports) {
    const filename = require.resolve(path);
    const module = new Module(filename);
    module.exports = exports;
    module.loaded = true;
    require.cache[filename] = module;
    t.after(() => { delete require.cache[filename]; });
  }

  stub('../server/http.ts', {
    clientIp: (request) => request.headers.get('x-test-client'),
    async consumeRateLimit(key, maximumAttempts) {
      const count = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, count);
      return count <= maximumAttempts;
    },
    jsonError: (error, status) => Response.json({ error }, { status }),
    runRoute: (_label, handler) => handler(),
    validateMutation: async () => null,
  });
  stub('../server/db.ts', {
    getDb: () => ({ insert: () => ({ values: async (value) => submissions.push(value) }) }),
  });

  const { POST } = require('../app/api/password-reset-requests/route.ts');
  const submit = (client) => POST(new Request('http://localhost/api/password-reset-requests', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-client': client },
    body: JSON.stringify({ email }),
  }));

  assert.equal((await submit('blocked')).status, 429);
  assert.equal(attempts.get(emailKey), 2);
  assert.deepEqual(submissions, []);

  assert.equal((await submit('eligible')).status, 200);
  assert.equal(attempts.get(emailKey), 3);
  assert.deepEqual(submissions, [{ email }]);

  assert.equal((await submit('another-eligible')).status, 429);
  assert.deepEqual(submissions, [{ email }]);
});
