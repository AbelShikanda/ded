# Security review — Phase 1

Date: 2026-12-18
Scope: API, PWA, authentication, sync, sharing, files, AI credentials, deployment
configuration and account lifecycle for Digital Executive Diary 1.0.0 + Phase 1 changes.

## Assets and trust boundaries

- Personal diary records, diary pages, tasks, goals, commitments, knowledge documents,
  reports and attachments.
- Account credentials (passwords, PIN verifiers), sessions and MFA secrets/recovery codes.
- AI provider API keys and user preferences.
- Server-side SQLite database and upload directory.
- Browser-side IndexedDB, localStorage session snapshot and service-worker caches.

Trust boundaries: browser ↔ API (cookie session + CSRF/origin checks), API ↔ SQLite/files,
API ↔ configured AI providers/email providers, web container ↔ API container, and
browser ↔ local device storage.

## Controls verified in this review

### Authentication and sessions

- Passwords and PINs are hashed with Argon2id on the server; PIN and password comparison
  use constant-time-style byte comparison helpers where applicable.
- Session cookies are `httpOnly`, `SameSite=Lax`, `Secure` in production; only a SHA-256
  hash of the session token is stored server-side.
- Session expiry, per-device listing, single-device revocation, logout-all and
  password-change revocation of other sessions are covered by API tests.
- TOTP MFA, hashed recovery codes, single-use recovery-code consumption and MFA login
  challenges are covered by API tests.
- Email verification and password reset tokens are stored hashed, expire, and are consumed
  once. Password reset revokes active sessions.
- Mutating cookie-authenticated requests require `x-requested-with: ded-web` and an
  allowed `Origin`; CORS is restricted to configured web origins.
- Rate limits protect registration, login, MFA, password reset, PIN and other sensitive
  endpoints. Login failures and security-sensitive account events are audited.

### Authorization and privacy

- Every personal record is owned by `user_id`; sync, files, sharing and AI context queries
  are scoped to the authenticated user or an explicit active share.
- Knowledge/document search, file download and sharing re-check ownership/grant state
  server-side.
- AI provider keys and MFA secrets use AES-256-GCM with a key derived from `APP_SECRET`.
- Organization membership is an additive tenancy seam and never grants access to another
  member's personal diary records (ADR 0001).
- Account export omits password hashes and session tokens; account deletion requires the
  account password, removes upload files, clears the session cookie and cascades owned
  rows through SQLite foreign keys.

### HTTP and browser hardening

- API responses set `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Permissions-Policy` restrictions,
  `Cross-Origin-Resource-Policy: same-origin`, and no-store caching for API responses
  unless a route explicitly sets a private cache policy (file downloads).
- nginx sets equivalent headers plus `Content-Security-Policy` (`default-src 'self'`,
  script self only, inline styles allowed for React style attributes, no objects/frames,
  self-only connections/forms/base), `Cross-Origin-Opener-Policy: same-origin`,
  `server_tokens off`, and long-lived cache policy for hashed assets.
- Caddy terminates TLS and adds HSTS when the optional HTTPS profile is used.
- The service worker uses network-only for `/api` and never caches API responses.
- Upload size limits and safe generated storage keys prevent path traversal in file
  storage; user-supplied filenames are reduced to a basename for display.

### PWA and local mode

- Offline unlock uses a PBKDF2 verifier stored in IndexedDB; the PIN is not stored in
  plaintext.
- The cached server session snapshot contains profile/preferences and user identity only,
  no password, session token or API key. It is cleared on 401/sign-out.
- Local-mode users are explicitly shown that data stays in the browser and that no server
  features are active.

## Residual risks and accepted limitations

1. **Database and uploads are plaintext at rest.** Host disk encryption, restricted file
   permissions and encrypted backups are the current mitigation. See the plan below.
2. **Browser IndexedDB is not encrypted at rest.** PIN lock is a screen-lock gate. Local
   data protection relies on OS/device encryption and browser profile access controls.
3. **`APP_SECRET` compromise exposes encrypted secrets.** Rotate `APP_SECRET` and rotate
   provider keys/MFA enrollment if it is exposed; there is no automatic re-encryption
   migration yet.
4. **In-memory rate-limit counters are per API process.** Multi-instance deployments need
   a shared store (for example Redis) for consistent limits.
5. **`trustProxy` is enabled for reverse-proxy deployments.** Do not expose the API
   container directly to the public internet; terminate TLS at Caddy/nginx or another
   trusted proxy.
6. **Backups are plaintext SQLite copies.** Encrypt backup storage and protect access to
   the backup directory.
7. **No WebAuthn/biometric unlock yet.** PIN/password fallback is complete; decision and
   requirements are in ADR 0002.
8. **Push notifications are not implemented.** Browser notifications fire while the app is
   open; no third-party push service receives diary content.

## At-rest encryption plan (not yet implemented)

The goal is to protect diary content, uploads and backups if a disk, backup copy or storage
volume is read by an unauthorized party, without breaking offline-first operation or
recovery.

### Phase A — Baseline and key separation

- Require full-disk encryption on hosts and encrypted storage for backups; document it as
  a deployment requirement.
- Keep `APP_SECRET` separate from the database and upload volume; support a key file or
  secret-manager injection.
- Add an explicit inventory of every encrypted field (currently AI provider keys and MFA
  secrets) and every plaintext field that contains user content.
- Add backup encryption at rest (for example `age` or AES-256-GCM with a backup key) and
  a documented restore path.

### Phase B — Server-side application-layer encryption

- Encrypt high-value text columns (entry title/body/blocks, diary pages, knowledge text,
  report content, comments) with AES-256-GCM using per-record random nonces and
  authenticated associated data binding `user_id`, table and record id.
- Encrypt uploaded file bytes at rest with a per-file key; store only ciphertext in
  `UPLOAD_DIR`. Keep MIME/size metadata separate.
- Store encryption key identifiers alongside ciphertext; support a keyring with an active
  key and retired keys for rotation.
- Preserve server-side search by maintaining an encrypted-at-rest index or accepting a
  rebuildable local/client index; do not silently fall back to plaintext search columns.
- Provide a migration command that encrypts existing rows/files in place, verifies counts
  and checksums, and can be rolled back only from a pre-migration backup.

### Phase C — Key management and rotation

- Move the master key to a KMS/secret manager in production when available; derive
  per-purpose subkeys with HKDF from `APP_SECRET` or the managed secret.
- Add key-version metadata and a rotation job that re-encrypts affected rows/files.
- Audit key access and rotation events without logging key material.
- Define recovery procedure for lost keys: unrecoverable ciphertext must be acceptable and
  documented; account export remains available while the account is accessible.

### Phase D — Optional client-side protection

- Evaluate client-side encryption for the most sensitive diary fields only if product
  requirements justify the loss of server-side search/AI features.
- If adopted, derive keys from a user-held secret (password-derived key or authenticator
  PRF), clearly separate authentication unlock from data decryption, and document
  recovery trade-offs.
- Do not claim client-side encryption until the implementation and threat model are
  tested end-to-end.

## Verification gates

- API tests: `apps/api/tests/auth.test.ts`, `account.test.ts`, `privacy.test.ts`,
  `sharing.test.ts`, `sync.test.ts`, `organizations.test.ts`.
- Web/API unit tests, typecheck, lint, production build and Playwright E2E (including
  axe WCAG checks, PWA offline/installability and backup restore).
- Deployment headers should be re-checked with `curl -I` against the nginx/Caddy endpoint
  before production rollout.
