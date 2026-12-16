# COMMANDER AI — Security Hardening Report

**Date:** 2026-12-16  
**Target branch:** `security/hardening-2026-12-16`  
**Base:** `main`  
**Status:** First hardening pass in draft PR #8. Not merged.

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

- Earlier CI passed on commit `c75c907` (`npm ci`, TypeScript, lint, Vitest, and Next.js build).
- Additional proxy/CSRF hardening and regression tests were added after that run; their final CI result must be checked against the latest branch head before merge.
- No live production deployment or real-browser login test has been performed in this pass.

## 5. Remaining risks — not yet closed

1. **Database privilege separation:** the application DB role should not be a PostgreSQL superuser. Audit triggers can be bypassed by a superuser.
2. **Audit failure behavior:** ordinary telemetry through `logEvent` still reports and swallows insert failures; sensitive operations now use `logEventStrict` before the side effect and require the append-only DB guard to be active. This is a durable intent record, not an atomic transaction covering the side effect; a full transaction-level audit review remains.
3. **Persistent rate limiting:** login and API limiters are in-memory and reset on process restart; serverless/multi-instance deployments need shared persistent limits.
4. **File-operation races:** reads and writes now use descriptor-based access with `O_NOFOLLOW` for the final path component, and reads enforce size limits against the opened descriptor. A dedicated review of concurrent replacement of ancestor directories is still required.
5. **Branch protection:** `main` currently has no verified branch-protection/ruleset requirement. Configure required CI checks and prohibit direct pushes before production work.
6. **Secret history scan:** searches of the current default-branch source for common GitHub token, AWS key, OpenAI-style key, and private-key-block signatures returned no matches. This is not a full Git-history scan; run a history-wide scanner against every reachable ref and rotate any credential ever committed.
7. **Deployment hardening:** production requires HTTPS, a trusted reverse proxy configuration if used, strong environment secrets, database backups, and an explicit private network boundary.
8. **Independent security review:** no external penetration test has been performed.

## 6. First-run configuration

Generate a setup token locally:

```sh
openssl rand -base64 32
```

Place the generated value in the local `.env` as `COMMANDER_SETUP_TOKEN=...`, restart the app, open `/login`, enter the same token, and create the owner passphrase. Never commit the real `.env` file or send either value to an AI provider.

For production, also set `COMMANDER_SESSION_SECRET` to at least 32 random bytes and keep all provider keys in the deployment secret store.

---

**Conclusion:** This branch closes the confirmed open-authentication exposure and several related privacy/resource-control issues. It is a first security-hardening pass, not a claim that COMMANDER AI is fully secure or ready for public internet exposure.
