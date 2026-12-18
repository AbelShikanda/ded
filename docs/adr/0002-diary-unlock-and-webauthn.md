# ADR 0002 — Diary unlock: PIN now, WebAuthn later

- **Status:** Accepted
- **Date:** 2026-12-18
- **Owners:** Digital Executive Diary engineering

## Context

The diary can be opened with an account password, a per-device PIN and optional
auto-lock. The product specification also mentions biometric/platform unlock. WebAuthn
could improve convenience, but the current PIN flow is already usable offline and does
not require any new server state.

A PIN is a screen-lock convenience, not at-rest encryption. A local PIN verifier is stored
in IndexedDB so a previously signed-in device can be unlocked without the server. The
diary database and uploads are not encrypted with the PIN.

## Decision

1. **Keep PIN + auto-lock as the supported unlock mechanism for Phase 1.**
   - The server verifies the PIN with Argon2id when online.
   - A per-device PBKDF2 verifier supports offline unlock without storing the PIN in
     plaintext.
   - Manual lock, idle auto-lock and background-time auto-lock remain available.
2. **Treat WebAuthn as a future authentication/unlock factor, not a data-encryption key.**
   A platform authenticator can replace or supplement the PIN gate once registered
   credentials are managed. It must not be described as encrypting diary content unless a
   separate client-side encryption design is implemented.
3. **Do not implement WebAuthn in Phase 1.** The current secure fallback is complete and
   adding credential registration, challenge storage, recovery and device management is a
   separate deliverable.
4. **WebAuthn implementation requirements when scheduled:**
   - Server-generated, single-use, expiring challenges bound to the relying-party origin.
   - Store credential public keys, counters, transports and device labels only — never
     biometric templates.
   - Require an authenticated session and recent password confirmation to register or
     remove a credential.
   - Allow multiple credentials per account, with a user-visible device list and revoke
     action.
   - Require a fallback path (account password or PIN) and a recovery path if all
     authenticators are lost.
   - Keep the PIN/password fallback working offline; platform unlock is not assumed to be
     available on every device.
   - Refuse WebAuthn on insecure origins; verify `clientDataJSON` challenge, origin, type
     and RP ID hash server-side.
5. **Be explicit in UI copy.** The PIN protects the screen. It does not encrypt the local
   database or uploaded files at rest; encryption at rest is tracked separately in
   `docs/security-review.md`.

## Consequences

### Positive

- Offline unlock and recovery remain simple and well tested.
- No new credential lifecycle or recovery burden in Phase 1.
- A future WebAuthn addition has clear security and UX requirements.

### Trade-offs

- Users cannot yet use a fingerprint, face or hardware security key to unlock.
- A local attacker with access to the browser profile can read IndexedDB data unless the
  device/disk is encrypted; PIN is not a confidentiality boundary against that attacker.

## Guardrails

- Never present the PIN as full-database encryption.
- Never store biometric data; WebAuthn uses public-key credentials.
- Never make a registered authenticator the only way to recover an account.
- Any future "unlock with biometrics" claim must state whether it is authentication only
  or whether the data is actually encrypted with a key released by the authenticator.
