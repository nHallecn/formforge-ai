import { resolve } from 'node:path';
import { verifyGeneratedSource } from './source-browser-verify.mjs';
import { applyVerifiedFixture } from './apply-gate.mjs';

const root = resolve(new URL('../', import.meta.url).pathname);
if (process.argv.length !== 3 || process.argv[2] !== '--approve') {
  throw Error('Review repair-artifacts/ScholarshipForm.patch first, then run npm run source:apply -- --approve');
}
if (process.env.CI === 'true') throw Error('Production apply is prohibited in CI');
// Always re-execute the exact generated JSX before applying; never trust a
// previously saved or user-supplied evidence JSON file.
const evidence = await verifyGeneratedSource({ root });
if (!evidence.passed) throw Error('Browser verification failed; source was not modified');
const result = await applyVerifiedFixture({ root, evidence, approved: true });
console.log(JSON.stringify(result, null, 2));
