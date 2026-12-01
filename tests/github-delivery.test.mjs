import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compileRepair, sha256, SOURCE_PATH } from '../scripts/source-patch.mjs';
import { publishVerifiedRepair, AUTHORIZED_REPOSITORY } from '../scripts/github-delivery.mjs';

const root = resolve(new URL('../', import.meta.url).pathname);
const known = JSON.parse(await readFile(resolve(root, 'tests/fixtures/known-repair.json'), 'utf8'));
const original = await readFile(resolve(root, SOURCE_PATH), 'utf8');
const generated = compileRepair(known);
const manifest = {
  version: 1, mode: 'review_only', target: SOURCE_PATH, approved: false,
  originalSha256: sha256(original), candidateSha256: sha256(generated), patchSha256: 'a'.repeat(64),
};
const checkKeys = ['render', 'labels', 'axe', 'requiredFields', 'invalidEmail', 'keyboardSubmit', 'noRuntimeErrors'];
const evidence = { version: 1, fixtureOnly: true, passed: true,
  originalSha256: manifest.originalSha256, candidateSha256: manifest.candidateSha256,
  patchSha256: manifest.patchSha256,
  checks: Object.fromEntries(checkKeys.map(k => [k, true])),
  issues: [], violations: [], runtimeErrors: [],
};
const settings = { repository: AUTHORIZED_REPOSITORY, base: 'main', head: 'formforge/verified-test-1',
  generated, manifest, evidence, approved: true, token: 'test-token' };
let calls;
function mockTransport({ source = original } = {}) {
  calls = [];
  return async (url, options) => {
    calls.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : null });
    const path = new URL(url).pathname;
    let body;
    if (options.method === 'GET' && path.endsWith('/contents/' + SOURCE_PATH)) {
      body = { type: 'file', sha: 'file-blob-sha', encoding: 'base64', content: Buffer.from(source).toString('base64') };
    } else if (options.method === 'GET' && path.includes('/git/ref/heads/')) {
      body = { object: { sha: 'a'.repeat(40) } };
    } else if (options.method === 'POST' && path.endsWith('/git/refs')) {
      body = { ref: 'refs/heads/formforge/verified-test-1' };
    } else if (options.method === 'PUT' && path.endsWith('/contents/' + SOURCE_PATH)) {
      body = { commit: { sha: 'b'.repeat(40) } };
    } else if (options.method === 'POST' && path.endsWith('/pulls')) {
      body = { html_url: 'https://github.com/nHallecn/formforge-ai/pull/42', number: 42, draft: true };
    } else { return { ok: false, status: 404 }; }
    return { ok: true, status: 200, json: async () => body };
  };
}

test('publishes only one reviewed change on a fresh branch as a draft PR', async () => {
  const result = await publishVerifiedRepair({ ...settings, request: mockTransport() });
  assert.equal(result.number, 42);
  assert.deepEqual(calls.map(c => c.method), ['GET', 'GET', 'POST', 'PUT', 'POST']);
  const write = calls.find(c => c.method === 'PUT');
  assert.equal(write.body.sha, 'file-blob-sha');
  assert.equal(Buffer.from(write.body.content, 'base64').toString('utf8'), generated);
  const pr = calls.at(-1);
  assert.equal(pr.body.draft, true);
  assert.equal(pr.body.base, 'main');
});

test('missing approval cannot call GitHub API', async () => {
  const request = mockTransport();
  await assert.rejects(publishVerifiedRepair({ ...settings, approved: false, request }), /approval required/);
  assert.equal(calls.length, 0);
});
test('missing browser check cannot call GitHub API', async () => {
  const request = mockTransport();
  await assert.rejects(publishVerifiedRepair({ ...settings,
    evidence: { ...evidence, checks: { ...evidence.checks, axe: false } }, request }), /matching browser evidence/);
  assert.equal(calls.length, 0);
});
test('wrong repository is never contacted', async () => {
  const request = mockTransport();
  await assert.rejects(publishVerifiedRepair({ ...settings, repository: 'another-owner/another-repo', request }), /not authorized/);
  assert.equal(calls.length, 0);
});
test('stale GitHub base stops before branch creation', async () => {
  const request = mockTransport({ source: original + '\n// concurrent edit' });
  await assert.rejects(publishVerifiedRepair({ ...settings, request }), /no longer matches/);
  assert.deepEqual(calls.map(c => c.method), ['GET']);
});
test('changed generated candidate is rejected without API traffic', async () => {
  const request = mockTransport();
  await assert.rejects(publishVerifiedRepair({ ...settings, generated: generated + '\n//tampered', request }), /has changed/);
  assert.equal(calls.length, 0);
});
