# Security Specification — The Lost Soles

## Data Invariants
1. **PII & Secret Server Code Isolation**: `users/{userId}` (email, age, serverCode, serverIp, passwordHash) and `pending_users/{pendingId}` (email, age, passwordHash) may only be read by the document owner or authorized Staff (`isAnyAdmin()`). Public visitors may never list or read `users` or `pending_users`.
2. **Self-Assigned Role Prevention**: Public registration writes only to `pending_users` with `status == 'pending'`. Users cannot create or edit `admins`, `admins_by_uid`, or `admin_slots`.
3. **Immutable Audit Trail**: `audit_logs/{logId}` allows `create` only by verified active admins with `actorUid == request.auth.uid` and `createdAt == request.time`. `update` and `delete` are permanently denied.
4. **Role Hierarchy Enforcement**:
   - `Super Admin`: Max 2 slots (`super_admin_1`, `super_admin_2`).
   - `Guild Master Admin Supervisor`: Max 3 slots (`gms_1`, `gms_2`, `gms_3`).
   - `Guild Master Admin`: Cannot delete `news` documents directly (can only update `flaggedForDeletion` fields) and cannot assign roles above/equal to higher ranks.
   - `HR Admin`: Cannot directly set `users/{userId}.status = 'banned'` — must create a `ban_requests` document in `pending` state for `HR Supervisor Admin` or `Super Admin` approval.
   - `Reception Admin`: Restricted to viewing `community_posts`, replying in `support_threads`, commenting as `Admin Team`, and creating `promotion_requests` for themselves.
5. **Recruitment Gate**: `admin_applications` creation requires `server_config/public.recruitmentOpen == true`, `fluentEnglish == true`, `applicantUid == request.auth.uid`, and `status == 'pending'`.
6. **Temporal & Structural Integrity**: All mutations validate exact allowed keys (`hasAll` + `hasOnly` on create, `affectedKeys().hasOnly(...)` on update), strict string `.size()` bounds, regex IDs (`^[a-zA-Z0-9_\-]+$`), and `request.time` server timestamps.

## Dirty Dozen Adversarial Payloads
1. **Unauthenticated PII Read**: Unauthenticated `get`/`list` on `/users` or `/pending_users` -> `PERMISSION_DENIED`.
2. **Self-Approval on Signup**: Creating `/pending_users/x` with `status: 'approved'` -> `PERMISSION_DENIED`.
3. **Shadow Field Injection on Registration**: Creating `/pending_users/x` with extra field `isAdmin: true` -> `PERMISSION_DENIED`.
4. **Oversized ID Poisoning**: Creating `/community_posts/<200-char invalid ID>` -> `PERMISSION_DENIED`.
5. **Privilege Escalation**: Regular user creating `/admins/hacker` or `/admins_by_uid/<uid>` -> `PERMISSION_DENIED`.
6. **Super Admin Slot Overflow**: Creating `/admin_slots/super_admin_3` -> `PERMISSION_DENIED`.
7. **Guild Master Direct News Delete**: `Guild Master Admin` calling `delete` on `/news/{id}` -> `PERMISSION_DENIED`.
8. **HR Admin Direct User Ban**: `HR Admin` updating `/users/{id}.status` to `'banned'` -> `PERMISSION_DENIED`.
9. **Non-English Admin Application**: Creating `/admin_applications/{id}` with `fluentEnglish: false` -> `PERMISSION_DENIED`.
10. **Closed Recruitment Bypass**: Creating `/admin_applications/{id}` when `server_config/public.recruitmentOpen == false` -> `PERMISSION_DENIED`.
11. **Audit Log Tampering**: Updating or deleting `/audit_logs/{id}` even as Super Admin -> `PERMISSION_DENIED`.
12. **Client Timestamp Spoofing**: Creating `/community_posts/{id}` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
