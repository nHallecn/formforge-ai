import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { prepareSourcePatch, SOURCE_PATH, sha256 } from '../scripts/source-patch.mjs';
import { applyVerifiedFixture, validateApproval } from '../scripts/apply-gate.mjs';

const repo = resolve(new URL('../', import.meta.url).pathname);
const candidate = JSON.parse(await readFile(resolve(repo, 'tests/fixtures/known-repair.json'), 'utf8'));
const original = await readFile(resolve(repo, SOURCE_PATH), 'utf8');

const fields = ['render', 'labels', 'axe', 'requiredFields', 'invalidEmail', 'keyboardSubmit', 'noRuntimeErrors'];
async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'formforge-apply-'));
  await mkdir(resolve(root, 'src/fixtures'), { recursive: true });
  await writeFile(resolve(root, SOURCE_PATH), original);
  const manifest = await prepareSourcePatch(candidate, { root });
  const evidence = {
    version: 1, fixtureOnly: true, passed: true,
    originalSha256: manifest.originalSha256, candidateSha256: manifest.candidateSha256,
    patchSha256: manifest.patchSha256, checks: Object.fromEntries(fields.map(k => [k, true])),
    issues: [], violations: [], runtimeErrors: [],
  };
  return { root, manifest, evidence };
}

test('approval and full evidence are required', async () => {
  const { manifest, evidence } = await setup();
  assert.throws(() => validateApproval(manifest, evidence, false), /approval required/);
  assert.throws(() => validateApproval(manifest, { ...evidence, passed: false }, true), /matching browser evidence/);
  assert.throws(() => validateApproval(manifest, { ...evidence, checks: { ...evidence.checks, axe: false } }, true), /matching browser evidence/);
  assert.throws(() => validateApproval(manifest, { ...evidence, issues: ['fail'] }, true), /matching browser evidence/);
  assert.throws(() => validateApproval(manifest, { ...evidence, candidateSha256: 'tampered' }, true), /matching browser evidence/);
});

test('no approval leaves the original file untouched', async () => {
  const { root, evidence } = await setup();
  await assert.rejects(() => applyVerifiedFixture({ root, evidence, approved: false }), /approval required/);
  assert.equal(await readFile(resolve(root, SOURCE_PATH), 'utf8'), original);
});

test('a stale original is rejected even with otherwise valid evidence', async () => {
  const { root, evidence } = await setup();
  await writeFile(resolve(root, SOURCE_PATH), original + '\n// changed');
  await assert.rejects(() => applyVerifiedFixture({ root, evidence, approved: true }), /integrity|changed/);
});

test('reviewed fixture change applies and creates a matching receipt', async () => {
  // This test uses a synthetic evidence record to test the gate logic.
  // It does NOT establish a passing browser run. The CLI runs the real browser.
  const { root, manifest, evidence } = await setup();
  const receipt = await applyVerifiedFixture({ root, evidence, approved: true });
  const after = await readFile(resolve(root, SOURCE_PATH), 'utf8');
  assert.notEqual(after, original);
  assert.equal(sha256(after), manifest.candidateSha256);
  assert.equal(receipt.applied, true);
  assert.equal(receipt.appliedSha256, manifest.candidateSha256);
  assert.deepEqual(JSON.parse(await readFile(resolve(root, 'repair-artifacts/apply-receipt.json'), 'utf8')), receipt);
});
