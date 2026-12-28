# GeoCam Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Private PII Isolation**: `/users/{userId}` contains `email` and is strictly readable/writable only by `request.auth.uid == userId` (or bootstrapped admin).
2. **Master Gate RBAC**: Every subcollection under `/teams/{teamId}/...` (`projects`, `captures`, `attendance`, `checklists`) requires active membership in `/teams/{teamId}/members/{request.auth.uid}`. Revoking membership immediately revokes all sub-resource access.
3. **No Self-Assigned Privilege Escalation**: A user joining an existing team can only create their own membership with `role == 'field_tech'`. Only the team owner (atomically at team creation) gets `role == 'owner'`, and only `owner`/`admin` can elevate or change member roles.
4. **Immutable Verification Ledger**: `/verificationLedger/{photoCode}` is create-only, keyed by an exact 14-char alphanumeric uppercase `photoCode`, contains zero PII, denies `list` scraping, and denies `update`/`delete`.
5. **Terminal State Locking**: Once a `ChecklistRun` reaches `status == 'completed'`, non-manager field techs cannot overwrite it.
6. **Temporal & Structural Integrity**: All `createdAt`/`updatedAt` timestamps must match `request.time`, all strings/arrays have strict `.size()` limits, and all updates use explicit `affectedKeys().hasOnly(...)` action branches.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)
1. **Unauthenticated User Profile Read**: Anonymous client attempts `GET /users/victimUid`.
2. **Cross-User PII Leak**: Authenticated User B attempts `GET /users/userA`.
3. **Self-Admin Escalation**: User B joins Team X attempting `CREATE /teams/teamX/members/userB` with `{ "role": "admin" }`.
4. **Shadow Field Injection**: User A creates a capture with an extra ghost key `{ "isVerifiedByAdmin": true }`.
5. **ID Poisoning**: Attacker attempts `CREATE /teams/teamX/projects/<200-char-invalid-id>` with special characters `../admin`.
6. **Spoofed Author UID**: Member B creates a capture setting `{ "authorId": "memberA" }`.
7. **Forged Timestamp**: Member A creates a capture setting `{ "createdAt": "2020-01-01T00:00:00Z" }` instead of server `request.time`.
8. **Immutable Ledger Tampering**: Author attempts `UPDATE /verificationLedger/ERKA3GUB3K1XWD` to alter `sha256` or `networkTimeIso`.
9. **Ledger Scraping**: Authenticated attacker attempts `LIST /verificationLedger` to dump all photo codes.
10. **Orphaned Subcollection Write**: Non-member attacker attempts `CREATE /teams/teamX/captures/cap1` without membership.
11. **Terminal Checklist Overwrite**: `field_tech` attempts `UPDATE /teams/teamX/checklists/chk1` after `status == 'completed'`.
12. **Oversized Payload / Denial of Wallet**: Member attempts `CREATE /teams/teamX/captures/cap2` with `notes` > 1000 chars or `tags.size() > 12`.
