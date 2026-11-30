import { readFile, writeFile, rename, lstat } from 'node:fs/promises';
import { dirname, resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { inspectPatch } from './source-browser-verify.mjs';
import { sha256, SOURCE_PATH } from './source-patch.mjs';

const checks = ['render', 'labels', 'axe', 'requiredFields', 'invalidEmail', 'keyboardSubmit', 'noRuntimeErrors'];

// Evidence is not a signature. Callers MUST obtain it from a fresh browser run.
// This function only checks consistency and cannot authenticate an arbitrary JSON file.
export function validateApproval(manifest, evidence, approval) {
  if (approval !== true) throw Error('Explicit approval required');
  if (!manifest || manifest.target !== SOURCE_PATH || manifest.mode !== 'review_only' || manifest.approved !== false) {
    throw Error('Unexpected patch target or approval state');
  }
  if (!evidence || evidence.fixtureOnly !== true || evidence.passed !== true ||
      evidence.version !== 1 || evidence.originalSha256 !== manifest.originalSha256 ||
      evidence.candidateSha256 !== manifest.candidateSha256 ||
      evidence.patchSha256 !== manifest.patchSha256 ||
      !evidence.checks || checks.some(name => evidence.checks[name] !== true) ||
      !Array.isArray(evidence.issues) || evidence.issues.length !== 0 ||
      !Array.isArray(evidence.violations) || evidence.violations.length !== 0 ||
      !Array.isArray(evidence.runtimeErrors) || evidence.runtimeErrors.length !== 0) {
    throw Error('Fresh, complete and matching browser evidence required');
  }
  return true;
}

/**
 * Fixture-only apply. No arbitrary paths, no repo cloning and no PR creation.
 * The caller obtains approval after reviewing the diff. The original code is
 * re-read immediately before writing to fail closed on stale source.
 */
export async function applyVerifiedFixture({ root, evidence, approved }) {
  if (approved !== true) throw Error('Explicit approval required');
  const { manifest, generated, output } = await inspectPatch(root);
  validateApproval(manifest, evidence, approved);
  const target = resolve(root, SOURCE_PATH);
  // This function should only run on a caller-controlled checkout, not a
  // third-party repository. Reject symlink targets and nonregular files.
  const info = await lstat(target);
  if (!info.isFile() || info.isSymbolicLink()) throw Error('Target is not a regular file');
  const prior = await readFile(target, 'utf8');
  if (sha256(prior) !== manifest.originalSha256) throw Error('Source has changed since verification');
  const tmp = join(dirname(target), '.formforge-' + randomUUID() + '.tmp');
  try {
    await writeFile(tmp, generated, { flag: 'wx', mode: info.mode & 0o777 });
    // Recheck immediately before replace; external concurrent writes still
    // require a higher-level exclusive checkout lock in future milestones.
    if (sha256(await readFile(target, 'utf8')) !== manifest.originalSha256) {
      throw Error('Source changed before applying');
    }
    await rename(tmp, target);
  } catch (error) {
    const { rm } = await import('node:fs/promises');
    await rm(tmp, { force: true });
    throw error;
  }
  const receipt = {
    version: 1, target: SOURCE_PATH, applied: true, approval: 'explicit_cli_flag',
    originalSha256: manifest.originalSha256,
    appliedSha256: sha256(await readFile(target, 'utf8')),
    evidenceCandidateSha256: evidence.candidateSha256,
    evidencePatchSha256: evidence.patchSha256,
  };
  if (receipt.appliedSha256 !== manifest.candidateSha256) throw Error('Applied file verification failed');
  await writeFile(resolve(output, 'apply-receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { mode: 0o600 });
  return receipt;
}
