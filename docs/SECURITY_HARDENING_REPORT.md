# COMMANDER AI — Security Hardening Report

**Date:** 2026-12-16  
**Original target branch:** `security/hardening-2026-12-16`  
**Base:** `main`  
**Status:** PR #8 (authentication/privacy hardening), PR #9 (static symlink-ancestor rejection), PR #10 (report correction), and PR #11 (task-lock pool isolation) are merged. This is still **not approved for public exposure**; production controls and several code-level risks remain unverified or open.

## 1. Confirmed findings in the inspected main branch

### Critical — owner authentication was disabled
- `src/lib/auth.ts` returned `null` from `requireOwnerApi`, which meant protected API handlers treated every request as authorised.
- `src/lib/auth-page.ts` allowed every page and always reported the visitor as authenticated.
- The existing `session.ts` contained password/session/CSRF primitives, but there was no owner setup/login API or login page in the inspected tree.
- All sensitive API handlers called the no-op guard, so the presence of the separate tool security gate did not protect the application data or policy endpoints.

### High — external model consent persisted across tasks
- The console's cloud-model checkbox remained selected after a task, so later submissions could continue sending task text to the configured provider without a fresh per-task action.
- The default cloud-model policy did not indicate that explicit approval was required.

### Medium — API key in URL
- The Gemini provider appended its API key to the request URL. URLs can be captured in proxy and request logs. The key is now sent in the `x-goog-api-key` header.

### Medium — local mail reader did not enforce the read-size policy
- `mail.read` parsed the selected JSON file without checking its size against `local_read.max_bytes`.

### Moderate — vulnerable development-tool transitive dependency
- `npm audit` reports four moderate entries that collapse to one advisory chain: `drizzle-kit` → `@esbuild-kit/esm-loader` → `@esbuild-kit/core-utils` → `esbuild@0.18.20` (GHSA-67mh-4wv8-2f99).
- The advisory affects esbuild versions through `0.24.2` and is fixed in `0.25.0` or later. Its impact concerns the esbuild development server's permissive CORS behavior; this is a development-tool dependency, not a production route in COMMANDER AI.
- `npm audit fix --force` proposes downgrading `drizzle-kit` to `0.18.1`, a breaking change. No unsafe downgrade or unverified override was applied. This remains an explicit dependency-hygiene item pending a compatible upstream release or a tested lockfile override.

### CI reliability issue
- GitHub Actions repeatedly failed before checkout because the runner could not pull `postgres:16` from Docker Hub (registry authentication error).
- The workflow now uses the public ECR Docker-library mirror and pins its third-party actions to immutable commit SHAs.

## 2. Changes in this hardening branch

- Fail-closed API guard: valid signed owner session required.
- Fail-closed page guard: unauthenticated visitors are redirected to `/login`.
- First-run setup and login/logout API, Arabic login screen, scrypt password hashing, HMAC-signed HttpOnly session cookie, 12-hour expiry, version-based global session invalidation, CSRF checks, bounded auth request body, and failed-login lockout.
- First-run setup requires a high-entropy `COMMANDER_SETUP_TOKEN` (at least 32 bytes) in every environment. The implementation does not trust a spoofable `Host` header to infer loopback.
- Forwarded client IP, protocol, and host headers are trusted only when `COMMANDER_TRUST_PROXY=true`; otherwise requests use the direct request URL and a local rate-limit bucket.
- CSRF validation compares a supplied browser `Origin` against the request origin (or trusted forwarded origin behind an explicitly configured proxy); it no longer derives the expected host from an untrusted `X-Forwarded-Host`.
- Cloud-model consent is one-shot per submitted task; the default policy marks approval as required. The consent UI discloses that the request text, tool catalog, and workspace file names are sent to the selected provider; file contents are not included by the planner.
- Gemini API key moved out of URL and into `x-goog-api-key`.
- Mail JSON size is checked before parsing.
- Added tests for session primitives, CSRF, credential parameter bounds, trusted-proxy behavior, cloud-model approval default, and oversized mail rejection.
- CI workflow permissions narrowed to `contents: read`; actions pinned to commit SHAs.

## 3. Protected routes checked

The inspected API route handlers use `requireOwnerApi`, except:
- `/api/auth`: intentionally public for setup/login/logout; setup is gated by the setup token.
- `/api/health`: intentionally public and returns only database health status.

All inspected private application pages use `requireOwnerPage`. The welcome/landing page remains public.

The service worker caches only the offline shell and icon; it does not cache API responses or navigated authenticated pages.

## 4. Verification

- CI run `49908187602` (run #120) passed on commit `22564f614dd0bf287a0d6ede846e2c086db575af`: `npm ci`, dependency-audit summary, TypeScript, ESLint, Vitest, and Next.js build.
- PR #8 was merged into `main` at merge commit `41b4119bcd7941850df0246c58b252ef799be0ac` on 2026-12-16. Post-merge CI run #124 (`49908604666`) completed successfully.
- PR #9 added rejection of static symlinked ancestor paths and a regression test; its CI run #128 (`49913330533`) passed on commit `60723a44330273ebe1eafc3e9ce70d06f46e2c6d`. PR #9 merged into `main` at `051606c5db004ac6d99b44c0cf9aa1dcf7821ddb`.
- The regression suite includes proxy-header trust and CSRF Origin checks; the prior failing proxy-origin test was corrected and the latest run passed.
- The dependency audit still reports the moderate development-tool chain described above; no high or critical findings were reported.
- PR #10 (documentation correction) merged at `020977d9d3fd7e3f2c10d592019002f9cc7aa499`; its PR and post-merge CI runs #133 (`49913686997`) and #130 (`49913596780`) completed successfully.
- PR #11 isolates long-lived PostgreSQL advisory-lock connections from the application query pool (application pool max 10; lock pool max 5). Both PR CI runs #138 (`49916273469`) and #139 (`49916301303`) passed on head `84718b4c540f35dd1bb9a73b4305257e81cb23d6`; merge commit is `04e47c1947b24473f55711c7d9204a26c909fe0e`. Post-merge CI run #140 (`49916579943`) completed successfully on merge commit `04e47c1947b24473f55711c7d9204a26c909fe0e`.
- Repository metadata reports `main` as unprotected and the repository rulesets endpoint returns an empty list. The active GitHub integration cannot read the branch-protection detail endpoint, so required-check settings cannot be confirmed here.
- The repository contains local/Termux installation instructions, but no production reverse-proxy/TLS configuration or automated database backup/restore workflow was found. No live production deployment, certificate, proxy, backup, restore drill, or real-browser login has been verified.

## 5. Remaining risks — not yet closed

1. **Database privilege separation:** the application DB role must not be a PostgreSQL superuser, database owner, or table owner. The least-privilege setup script exists, but the live runtime role has not been inspected; `.env.example` still shows a `postgres:postgres` local-development URL. Production role enforcement remains unverified.
2. **Audit failure behavior:** ordinary telemetry through `logEvent` still reports and swallows insert failures; sensitive operations now use `logEventStrict` before the side effect and require the append-only DB guard to be active. This is a durable intent record, not an atomic transaction covering the side effect; a full transaction-level audit review remains.
3. **Persistent rate limiting:** login and API limiters are in-memory and reset on process restart; multi-instance/serverless deployments still need shared persistent limits or enforced ingress limits.
4. **File-operation races:** reads use descriptor-based access with `O_NOFOLLOW` for the final path component, and reads enforce size limits against the opened descriptor. PR #9 additionally rejects static symlinks in every existing path component. This does not eliminate a concurrent ancestor-directory replacement race; descriptor-relative `openat2`-style enforcement or equivalent OS isolation is still required for a strong race-free guarantee.
5. **Branch protection:** GitHub branch metadata reports `main` as `protected: false`, and the repository has no rulesets. The active integration lacks permission to read branch-protection details or change repository administration settings. Configure required CI checks, require PRs, block force-push/deletion, and prohibit direct pushes before production work.
6. **Secret history scan:** searches of the current default-branch source for common GitHub token, AWS key, OpenAI-style key, and private-key-block signatures returned no matches. This is not a full Git-history scan; run a history-wide scanner against every reachable ref and rotate any credential ever committed.
7. **Deployment hardening:** HTTPS, certificate validity, reverse-proxy header overwriting, private app/database network boundaries, production secrets, and backup/restore have not been verified against a live host. A deployment runbook has been added at `docs/PRODUCTION_SECURITY_RUNBOOK.md`; following it is an operator task, not proof that the host is configured.
8. **Independent security review:** no external penetration test has been performed.
9. **Development dependency advisory:** four npm audit entries map to the single moderate esbuild advisory in the `drizzle-kit` toolchain. It is not a production server dependency, but remains visible until a tested override or upstream fix is adopted.

## 6. First-run configuration

Generate a setup token locally:

```sh
openssl rand -base64 32
```

Place the generated value in the local `.env` as `COMMANDER_SETUP_TOKEN=...`, restart the app, open `/login`, enter the same token, and create the owner passphrase. Never commit the real `.env` file or send either value to an AI provider.

For production, also set `COMMANDER_SESSION_SECRET` to at least 32 random bytes and keep all provider keys in the deployment secret store.

---

**Conclusion:** PRs #8–#11 are merged, and PR #11's PR CI passed. The project remains **not ready for unrestricted public internet exposure**. In particular, branch protection, production HTTPS/proxy, DB role verification, persistent rate limiting, race-free file access, full-history secret scanning, backup/restore drills, and independent penetration testing remain gates. A public GitHub repository is not the same as a deployed public application, but it does expose the source and all committed workspace fixtures.
