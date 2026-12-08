# Security Specification & Payload-First TDD

## 1. Data Invariants
1. Every `/events/{eventId}` document belongs strictly to a single verified organizer (`ownerId == request.auth.uid`, `email_verified == true`, valid token email) and must be created, updated, and deleted atomically alongside `/eventCards/{eventId}`.
2. `/eventCards/{eventId}` never contains `ownerEmail`, `checkInCode`, or attendee PII, cannot be enumerated (`allow list: if false`), and is only readable via direct `get` when `allowSelfCheckIn == true` or by the verified event owner.
3. Every `/events/{eventId}/attendees/{attendeeId}` document contains PII (`name`, `email`, `organization`, `substituteName`, `substituteEmail`) and is **strictly owner-isolated**: only the verified event owner (`isEventOwner(eventId)`) may read, list, create, update, or delete attendee records. Non-owners and unauthenticated users have zero read/write access to attendee PII.
4. Initial creation of `/events/{eventId}`, `/eventCards/{eventId}`, and `/events/{eventId}/attendees/{attendeeId}` must start in canonical initial states (`status == 'active'` for events/cards; `status == 'pending'`, `checkedInMethod == 'none'` for attendees).
5. Substitute integrity: `substituteEmail` cannot be populated when `substituteName` is empty, and undoing a check-in (`present -> pending`) must clear `substituteName` and `substituteEmail`.
6. `/events/{eventId}/selfCheckins/{submissionId}` supports zero-login entrance QR check-ins (`create` only, `update` forbidden) gated strictly by exact validation (`submissionId <= 64`, optional valid email format, `checkedInAt == request.time`), parent event active state (`status == 'active'`, `allowSelfCheckIn == true`), `ownerId` integrity, and an exact match on the parent event's secret `checkInCode` (>= 8 chars, never readable by non-owners). Only the verified event owner can `get`, `list`, or `delete` receipts.
7. Closed events (`status == 'closed'`) are terminal and cannot be modified; attendees and event cards on closed events cannot be created or updated.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Event Creation**: Creating `/events/ev1` with `ownerId: "victim-uid"` while authenticated as `"attacker-uid"`. Must fail (`PERMISSION_DENIED`).
2. **Email Spoofing (Unverified Email)**: Creating `/events/ev1` when `request.auth.token.email_verified == false`. Must fail (`PERMISSION_DENIED`).
3. **Shadow Field Injection on Event**: Creating `/events/ev1` with an extra ghost key `isSuperAdmin: true`. Must fail (`PERMISSION_DENIED`).
4. **Orphaned / Desynchronized Event Card**: Creating, updating, or deleting `/events/ev1` without atomically syncing `/eventCards/ev1` in the same batch (or updating `/eventCards/ev1` out of sync with `/events/ev1`). Must fail (`PERMISSION_DENIED`).
5. **Blanket List Enumeration on EventCards**: Calling `getDocs(collection(db, 'eventCards'))` or reading a paused (`allowSelfCheckIn == false`) card as a non-owner. Must fail (`PERMISSION_DENIED`).
6. **Non-Owner Attendee PII Read/List Scraping**: Any unauthenticated user or non-owner calling `get` or `list` on `/events/ev1/attendees`. Must fail (`PERMISSION_DENIED`).
7. **Orphaned Substitute Email / Incomplete Undo**: Setting `substituteEmail` without `substituteName`, or undoing an attendee from `present` to `pending` while leaving stale `substituteName`/`substituteEmail`. Must fail (`PERMISSION_DENIED`).
8. **Wrong or Short Secret Check-In Code**: Submitting `/events/ev1/selfCheckins/{submissionId}` with a short (`< 8` chars) or wrong `checkInCode` not matching `/events/ev1.checkInCode`, or when `allowSelfCheckIn == false`. Must fail (`PERMISSION_DENIED`).
9. **Immutable SelfCheckin Tampering / Cross-Tenant Owner Spoof**: Updating an existing `/events/ev1/selfCheckins/{submissionId}` document, or creating one with `ownerId != getEvent(ev1).ownerId`. Must fail (`PERMISSION_DENIED`).
10. **Client-Forged Timestamp**: Submitting `createdAt`, `updatedAt`, or `checkedInAt` set to a past date instead of `request.time`. Must fail (`PERMISSION_DENIED`).
11. **Resource Exhaustion / ID Poisoning**: Creating `/events/<200-char-invalid-id!@#>` or `selfCheckins/<>64-char-id>` or injecting malformed email / 50KB strings. Must fail (`PERMISSION_DENIED`).
12. **Terminal State Mutation**: Updating an event, event card, or attendee on an event whose `status == 'closed'`, or creating an event/attendee already marked `closed`/`present`. Must fail (`PERMISSION_DENIED`).
