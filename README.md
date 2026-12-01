# FormForge AI

FormForge repairs web forms and independently tests whether the repaired workflow works.

## Current scope

- **Broken baseline:** a React scholarship application with unnamed fields and a nonworking submit button.
- **Reference repair:** manually written working form, used as a control.
- **Model candidate:** an OpenAI API model reads the broken JSX and generates a **strictly validated JSON form-repair artifact**, not executable JavaScript.
- **Safe renderer:** approved field identifiers and values are rendered into working React controls, including labels, native validation, and submission confirmation.
- **Verification:** unit tests reject malformed or unauthorized artifacts; Playwright + axe-core test the generated form in a browser.

The model chooses form semantics and labels; the renderer supplies predefined functional behavior. This is a limited single-fixture repair proof of concept, **not a general-purpose source-code patcher**, GitHub PR agent, backend submission integration, or full WCAG certification. Successful local client-side submission does not persist an application on a server.

## Start

```bash
npm install
npx playwright install chromium
npm run dev
```

Open `/?variant=broken`, `/?variant=repaired`, and `/?variant=candidate`.

## Generate a real AI candidate

```bash
export OPENAI_API_KEY=... # local environment only; never commit secrets
npm run repair
npm run build
npm run test:contract
npm test
```

The generator reads only the known broken component from `src/main.jsx`, sends that excerpt to the API, validates an allowlisted schema, and writes `public/repair-candidate.json`. The JSON is ignored by git. The model's output cannot add fields, callbacks, scripts, arbitrary URLs, or new code through this interface. The candidate page uses fixed React behavior.

In CI, `CI=true npm run repair -- --mock=known` uses a **handwritten test fixture**, never an AI response. This proves the pipeline and browser oracle, not model success. Real model runs require an API key and independent, documented execution.

## Security boundary

Do not ingest arbitrary external repositories, execute untrusted code, or commit model output without isolated workers and human review. For this milestone, the model receives an explicitly limited source excerpt and produces data, not executable code. The OpenAI API receives the excerpt, so use only authorized nonsecret code.

## Next milestone

Benchmark several independently constructed broken forms; record genuine model run outcomes versus deterministic controls. Only after this gate should we build isolated repository editing and approved GitHub pull requests.

## Benchmark v1: independent semantic-label grading

`benchmarks/cases.json` defines five varied broken React forms and a separate set of acceptable semantic labels. `scripts/benchmark.mjs` calls the **real** model once per case (no mock mode), grades contract validity and expected label meaning, counts failures in the denominator, and records per-case evidence in `benchmark-results/latest.json`. These results are local and gitignored.

```bash
npm run test:benchmark        # deterministic evaluator tests, no model call
OPENAI_API_KEY=... npm run benchmark  # five real model calls, with billing
```

See [benchmark limitations](benchmarks/README.md). CI only exercises the handwritten fixture and evaluator, **never claims a live model score**. The benchmark does not prove arbitrary React form source editing, full accessibility, or backend submission.

## Browser verification per live model candidate

The live benchmark now loads **each** generated candidate in a fresh Chromium page using the fixed local React renderer. It records the outcomes of six independent checks: rendering, associated labels, axe accessibility scan, required validation, invalid-email rejection and keyboard-triggered confirmation. It blocks requests to external origins during testing. A candidate passes only when **both** semantic grading and the browser checks pass.

`npm run test:browser` runs the verification oracle with a *handwritten fixture*, including a deliberately defective candidate. CI does not call the model. `npm run benchmark` runs real model calls, requires the API key and installed Chromium, and writes local evidence to the gitignored results directory.

This is still **not** a source-code patcher; generated JSON configures trusted React code. The success message is client-side only and does not prove server persistence. Automated axe checks are not complete accessibility certification.

## Review-only JSX source repair (next vertical slice)

`src/fixtures/ScholarshipForm.jsx` is a deliberately broken standalone React component. `npm run source:patch` sends that authorized fixture to the configured AI model and validates the returned declarative repair. A deterministic React JSX code generator then creates **real source code**, a unified diff, and a hash-bound manifest under the gitignored `repair-artifacts/` directory.

```bash
OPENAI_API_KEY=... npm run source:patch
npm run test:source
```

No generated patch is automatically applied or committed. The original source file is left intact. The script only supports the named fixture and refuses unexpected source preconditions, fields or model-supplied JavaScript. It checks JSX syntax using Vite's esbuild transformation. **Syntax validation is not browser verification:** the manifest deliberately marks `checks.browser=false` and `approved=false`. A separate browser-runner for this exact generated JSX and authorized apply/PR workflow are still outstanding. CI generates the patch with a handwritten fixture; it does not demonstrate live AI success.

## Actual generated JSX browser verification

After `npm run source:patch`, run `npm run source:verify`. This checks SHA-256 integrity against the original fixture and the generated source, diff, HTML preview and React entry point **before** browser execution. It then serves a local preview, imports the generated JSX module, runs axe checks against WCAG 2/2.1 A/AA tags, verifies label associations, blocks required-field and invalid-email submission, and confirms keyboard-driven client-side success.

On completion, the untracked `repair-artifacts/browser-evidence.json` includes case-level checks, failure messages, and the generated source hash. **No original code is modified and no patch is auto-applied.** The original manifest stays `approved:false` and `checks.browser:false`; the separate evidence report holds the browser result.

```bash
CI=true npm run source:patch -- --fixture=known  # handwritten reference for tests
npm run source:verify
npm run test:integrity
```

CI exercises this with a handwritten known-good candidate, not a genuine AI response. Live AI model scoring, validation against unfamiliar source files and strong process/container isolation remain future work. Never use this local Vite browser runner to execute third-party repository scripts or arbitrary LLM-authored JavaScript.

## Review, verify, then explicitly apply (fixture only)

Once a source patch has been generated, inspect `repair-artifacts/ScholarshipForm.patch`. The application command **always re-runs the actual generated JSX through Chromium** and checks the integrity of the original, generated file, preview and patch before overwriting the one authorized fixture.

```bash
OPENAI_API_KEY=... npm run source:patch
npm run source:verify
# Inspect repair-artifacts/ScholarshipForm.patch
npm run source:apply -- --approve
```

No approval flag means no write. Failed browser tests, stale source hashes, changed artifacts, or a missing check block application. An untracked `repair-artifacts/apply-receipt.json` records the before/after hashes and evidence linkage. **This does not create a GitHub PR, does not modify arbitrary repositories and does not prove successful AI repair without a real model run.** CI checks the apply gate against a temporary fixture with synthetic evidence but explicitly prohibits invoking the real approval CLI.

Security boundary: this is designed only for the named, user-controlled source fixture. Do not run it on untrusted repositories. Browser checks are automated and do not certify full accessibility.

## GitHub delivery: draft PR only, after fresh verification and approval

`npm run source:pr -- --approve` **always re-runs Chromium verification** before making a GitHub API call. It then checks that the selected base branch in the authorized repository `nHallecn/formforge-ai` contains the exact source file whose hash was tested, creates a fresh `formforge/verified-*` branch, commits one approved fixture replacement and creates a **draft** pull request. There is no automatic merge.

```bash
# Generate a patch with a real model (billed API call):
OPENAI_API_KEY=... npm run source:patch
# Review repair-artifacts/ScholarshipForm.patch, then supply a scoped token:
GITHUB_TOKEN=... FORMFORGE_BASE_BRANCH=main npm run source:pr -- --approve
```

For now this is **only** the named scholarship fixture in the named repository. It cannot publish patches to any other file or repository. The chosen base must contain the original fixture verbatim; until the stacked implementation PRs are merged into `main`, publishing against `main` will correctly fail. For temporary testing on a feature branch, set `FORMFORGE_BASE_BRANCH` to a known branch containing the fixture.

Use a short-lived GitHub token with repository contents and pull-request permissions, preferably restricted to this repository. Never commit or share tokens. The unit tests use mocked HTTP transport and do not publish branches or use credentials. The requested review is still mandatory. GitHub delivery of a form **does not** constitute a genuine model-success benchmark.

The pull request is a draft for human review. If the PR API request fails after branch creation, the branch may remain for manual inspection; the system never force-updates or merges it.

## Run a genuine model benchmark from GitHub Actions

Once this integration reaches `main`, open **Actions → Live AI repair benchmark (manual) → Run workflow**. First add a repository **Actions secret** named `OPENAI_API_KEY` in GitHub Settings → Secrets and variables → Actions. Do **not** put the key into this repository, workflow inputs, pull request comments, or a chat message.

The manually triggered workflow calls the actual OpenAI API for five fixture cases, runs each candidate in Chromium, scores the semantic labels and browser behavior, and uploads `formforge-live-model-benchmark` with the complete per-case JSON evidence for 14 days. Failures count toward the overall result and are preserved as evidence; it never substitutes handwritten fixtures for live model output.

**Benchmark not run / secret not configured is not a passing result.** No model accuracy claim is justified until you review the uploaded real-run report. The benchmark still uses a fixed three-field schema and a trusted React renderer; it does not measure general repository patching or production accessibility certification.
