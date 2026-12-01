import { sha256, SOURCE_PATH } from './source-patch.mjs';
import { validateApproval } from './apply-gate.mjs';

export const AUTHORIZED_REPOSITORY = 'nHallecn/formforge-ai';

const validBranch = value => typeof value === 'string' && /^(?!\/)(?!.*\.\.)(?!.*\/\/)[a-zA-Z0-9._/-]{1,140}$/.test(value) && !value.endsWith('/');
const safeEncoded = path => path.split('/').map(encodeURIComponent).join('/');

function assertGitHubDelivery({ repository, base, head, manifest, generated, evidence, approved }) {
  if (repository !== AUTHORIZED_REPOSITORY) throw Error('GitHub destination not authorized');
  if (!validBranch(base) || !validBranch(head) || head === base ||
      !head.startsWith('formforge/verified-')) throw Error('Invalid GitHub branch');
  validateApproval(manifest, evidence, approved);
  if (sha256(generated) !== manifest.candidateSha256) throw Error('Generated content has changed');
  if (manifest.target !== SOURCE_PATH) throw Error('Only fixture source may be modified');
}

/** Transport injection permits API protocol tests without network or a token. */
export async function publishVerifiedRepair({
  repository = AUTHORIZED_REPOSITORY, base, head, manifest, generated,
  evidence, approved, token, request = globalThis.fetch,
}) {
  assertGitHubDelivery({ repository, base, head, manifest, generated, evidence, approved });
  if (typeof token !== 'string' || !token.trim()) throw Error('GitHub token required');
  const root = 'https://api.github.com/repos/' + repository;
  async function api(method, path, body) {
    const response = await request(root + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error('GitHub API ' + method + ' failed (HTTP ' + response.status + ')');
    return response.json();
  }

  // Verify base code is the exact audited original BEFORE creating a branch.
  const baseFile = await api('GET', '/contents/' + safeEncoded(SOURCE_PATH) + '?ref=' + encodeURIComponent(base));
  if (baseFile.type !== 'file' || typeof baseFile.sha !== 'string' ||
      baseFile.encoding !== 'base64' || typeof baseFile.content !== 'string') {
    throw Error('Unexpected GitHub base file response');
  }
  const baseSource = Buffer.from(baseFile.content.replace(/\s+/g, ''), 'base64').toString('utf8');
  if (sha256(baseSource) !== manifest.originalSha256) throw Error('GitHub base no longer matches verified source');

  const baseRef = await api('GET', '/git/ref/heads/' + safeEncoded(base));
  const baseCommit = baseRef.object?.sha;
  if (typeof baseCommit !== 'string' || !/^[a-f0-9]{40}$/.test(baseCommit)) throw Error('Invalid base commit');
  // Branch creation fails if name already exists; never reuse or force-update one.
  await api('POST', '/git/refs', { ref: 'refs/heads/' + head, sha: baseCommit });
  await api('PUT', '/contents/' + safeEncoded(SOURCE_PATH), {
    message: 'fix: repair scholarship form with browser-verified source',
    content: Buffer.from(generated, 'utf8').toString('base64'),
    sha: baseFile.sha,
    branch: head,
  });
  // A failed PR creation leaves a reviewable branch. No automatic merge.
  const pr = await api('POST', '/pulls', {
    title: 'fix: verified scholarship form repair',
    base,
    head,
    draft: true,
    body: [
      '## FormForge evidence',
      'This PR changes only `' + SOURCE_PATH + '`.',
      '- Original SHA-256: `' + manifest.originalSha256 + '`',
      '- Generated SHA-256: `' + manifest.candidateSha256 + '`',
      '- Patch SHA-256: `' + manifest.patchSha256 + '`',
      '- Browser checks: all passed immediately before publication',
      '- Explicit user approval: required',
      '',
      'Generated from a strictly validated form specification and a trusted JSX template.',
      'Client-side success does not mean backend persistence. Axe checks are not complete WCAG certification.',
      'This is a draft PR for human code review; FormForge does not merge it.',
    ].join('\n'),
  });
  if (typeof pr.html_url !== 'string' || !pr.html_url.startsWith('https://github.com/' + repository + '/pull/')) {
    throw Error('GitHub returned an unexpected PR URL');
  }
  return { url: pr.html_url, number: pr.number, draft: pr.draft, head, base };
}
