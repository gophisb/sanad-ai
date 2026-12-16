# COMMANDER AI — Production Security Runbook

**Status:** Operational procedure only. These steps have not been executed against a live production host.

## 1. Release gate

Do not expose the application to the public internet until every applicable item is verified:

- [ ] GitHub `main` requires pull requests and successful CI; force-push and branch deletion are blocked.
- [ ] The app listens only on `127.0.0.1` or a private interface behind the trusted proxy.
- [ ] PostgreSQL is not publicly reachable; the app uses the dedicated low-privilege role.
- [ ] HTTPS certificate and renewal are valid.
- [ ] The reverse proxy overwrites all forwarded headers.
- [ ] `COMMANDER_TRUST_PROXY=true` is set only when the above proxy trust condition is true.
- [ ] Strong setup/session secrets are stored in the host's secret manager, not Git.
- [ ] Encrypted backups are stored off-host and a restore drill has succeeded.
- [ ] Browser tests confirm login, logout, cookie flags, CSRF rejection, and session expiry.
- [ ] Rate limiting is enforced at the ingress or by a shared persistent store for multi-instance deployments.

## 2. Network boundary

Recommended topology:

```text
Internet
   |
   | TCP 443 only
   v
Reverse proxy (TLS termination)
   |
   | loopback/private network only
   v
COMMANDER AI (127.0.0.1:3000)
   |
   | private/local PostgreSQL connection
   v
PostgreSQL (not internet-accessible)
```

Do not publish port 3000 or PostgreSQL port 5432 to the internet. For a single-host deployment, bind the Next.js server to loopback:

```sh
npx next start -H 127.0.0.1 -p 3000
```

## 3. Reverse proxy requirements (Nginx example)

Use a valid certificate issued and renewed by your chosen certificate authority. Replace the example hostname and certificate paths. This is a configuration template, not a tested configuration for a particular server.

```nginx
server {
    listen 80;
    server_name commander.example.com;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl;
    http2 on;
    server_name commander.example.com;

    ssl_certificate     /etc/letsencrypt/live/commander.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/commander.example.com/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;

    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;

    client_max_body_size 1m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        # Overwrite, do not append a client-supplied X-Forwarded-For chain.
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

The proxy must be the only route to the app. It must overwrite `X-Forwarded-For`, `X-Forwarded-Host`, and `X-Forwarded-Proto`; never trust these headers from arbitrary clients. Set `COMMANDER_TRUST_PROXY=true` only after confirming this behavior. If the app is directly served over HTTPS without a proxy, leave it false.

Also configure request-rate limits at the proxy for `/api/auth` and other state-changing API routes. The application's current in-memory limiters are not persistent across restarts and are not shared across multiple instances.

## 4. Production environment and database

- Set `COMMANDER_SETUP_TOKEN` to a newly generated random value of at least 32 bytes before first setup.
- Set `COMMANDER_SESSION_SECRET` to a separate random value of at least 32 bytes.
- Store provider API keys and database credentials in the deployment secret manager.
- Never commit `.env`, print secret values in logs, or paste them into chat.
- Run schema migrations with the database owner/migration account; run the app with the dedicated `commander_app` role created by `scripts/db/least-privilege.mjs`.
- Verify the actual runtime role with PostgreSQL catalog queries: it must not be superuser, database owner, table owner, or able to update/delete/truncate `audit_events` or disable its triggers.
- Do not use the sample `postgres:postgres` local-development connection string for production.
- Keep PostgreSQL bound to localhost or a private network and firewall it from public ingress.

## 5. TLS verification

From a separate machine, substitute the real hostname:

```sh
openssl s_client -connect commander.example.com:443 \
  -servername commander.example.com -verify_return_error </dev/null

curl -sS -D - -o /dev/null https://commander.example.com/login
```

Confirm a valid certificate chain, correct hostname, HTTPS-only redirect from port 80, and expected security headers. Confirm port 3000 and PostgreSQL are not reachable externally. Repeat after certificate renewal.

## 6. Encrypted PostgreSQL backups

Use a dedicated backup identity with the minimum required read privileges. Avoid putting a password-bearing database URL directly on the command line. Create a protected PostgreSQL password file (mode `0600`) for the backup identity and set `export PGPASSFILE=/secure/path/commander-backup.pgpass` in the backup job environment; keep this file outside the repository and never print it.

Example using `age` encryption and a recipient public key:

```sh
umask 077
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
pg_dump --format=custom --no-owner --host=127.0.0.1 --username=commander_backup --dbname=commander_ai > "commander-$STAMP.dump"
age --recipient "$AGE_RECIPIENT" --output "commander-$STAMP.dump.age" "commander-$STAMP.dump"
rm -f "commander-$STAMP.dump"
```

- Upload the encrypted artifact to storage separate from the application host and database.
- Define and document retention (for example: 7 daily, 4 weekly, 12 monthly copies) according to the recovery-point objective.
- Restrict backup object access; enable storage versioning/immutability where available.
- Alert on failed or missing backups. A scheduled job without monitored success is not a backup control.

## 7. Restore drill (required)

At least once before public launch, restore an encrypted backup into a disposable isolated PostgreSQL database:

```sh
age --decrypt --identity "$AGE_IDENTITY_FILE" "commander-backup.dump.age" \
  | pg_restore --clean --if-exists --no-owner --host=127.0.0.1 --username=commander_restore --dbname=commander_restore_test
```

Verify the restored schema, owner credential record, policy, tasks, and audit trail. Then run the application's tests against the restored disposable database. Never restore over production during a drill. Record the backup timestamp, restore duration, validation result, and operator. Repeat periodically.

## 8. Post-deployment verification

- Test login and logout in a real browser over HTTPS; confirm the session cookie is `HttpOnly; Secure`.
- Confirm cross-site state-changing requests are rejected.
- Confirm spoofed forwarded headers do not change the client's effective IP/protocol at the app.
- Confirm unauthenticated requests cannot access tasks, policy, memory, downloads, or audit export.
- Confirm health-check behavior is rate-limited at the edge if exposed.
- Verify backup alerting and complete a restore drill.
- Keep a rollback plan and retain the previous known-good release.

**Important:** Passing repository CI does not verify TLS, reverse-proxy configuration, database privileges, firewall rules, backups, restore capability, or production behavior.
