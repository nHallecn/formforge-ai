import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { verifyGeneratedSource, inspectPatch } from './source-browser-verify.mjs';
import { publishVerifiedRepair, AUTHORIZED_REPOSITORY } from './github-delivery.mjs';

const root = resolve(new URL('../', import.meta.url).pathname);
const args = process.argv.slice(2);
if (args.length !== 1 || args[0] !== '--approve') {
  throw Error('Review repair-artifacts/ScholarshipForm.patch, then run npm run source:pr -- --approve');
}
if (process.env.CI === 'true') throw Error('Publishing repairs is prohibited in CI');
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
if (!token) throw Error('GITHUB_TOKEN (or GH_TOKEN) is required for GitHub publication');
const base = process.env.FORMFORGE_BASE_BRANCH || 'main';
// Re-run fresh browser verification; do not trust a saved evidence file.
const evidence = await verifyGeneratedSource({ root });
if (!evidence.passed) throw Error('Browser checks failed; no GitHub branch created');
const { manifest, generated } = await inspectPatch(root);
const head = 'formforge/verified-' + randomUUID().slice(0, 12);
const result = await publishVerifiedRepair({
  repository: AUTHORIZED_REPOSITORY, base, head, manifest, generated,
  evidence, approved: true, token,
});
console.log('Draft PR opened for review: ' + result.url);
