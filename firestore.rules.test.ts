// Phase 0 Security Rules Verification Specification
// Verifies the 12 adversarial "Dirty Dozen" payloads against the Eight Pillars in firestore.rules.
// Intended for execution with @firebase/rules-unit-testing against the Firebase Emulator Suite.

export interface DirtyDozenScenario {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  description: string;
}

export const DIRTY_DOZEN_SCENARIOS: DirtyDozenScenario[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Event Creation',
    collectionPath: '/events/evt_001',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Attacker sets ownerId to another user UID.',
  },
  {
    id: 2,
    name: 'Unverified Email Write Attempt',
    collectionPath: '/events/evt_001',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Authenticated user with email_verified=false attempts write.',
  },
  {
    id: 3,
    name: 'Shadow Field Injection',
    collectionPath: '/events/evt_001',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Payload includes undeclared ghost field isAdmin=true.',
  },
  {
    id: 4,
    name: 'Non-Atomic Event / Card Desync',
    collectionPath: '/events/evt_001',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Mutating /events/evt_001 or /eventCards/evt_001 without atomic batch synchronization.',
  },
  {
    id: 5,
    name: 'EventCards Enumeration & Paused Card Read',
    collectionPath: '/eventCards',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    description: 'Attempting to list all eventCards across tenants or get a paused card as non-owner.',
  },
  {
    id: 6,
    name: 'Non-Owner Attendee PII Scraping',
    collectionPath: '/events/evt_001/attendees',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    description: 'Unauthenticated or non-owner user attempting to read or list attendee PII.',
  },
  {
    id: 7,
    name: 'Orphaned Substitute Email / Stale Undo',
    collectionPath: '/events/evt_001/attendees/att_001',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Setting substituteEmail without substituteName or undoing check-in without clearing substitute fields.',
  },
  {
    id: 8,
    name: 'Invalid or Short Entrance QR Check-In Code',
    collectionPath: '/events/evt_001/selfCheckins/chk_002',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Submitting wrong or <8-char checkInCode, or submitting when allowSelfCheckIn is false.',
  },
  {
    id: 9,
    name: 'SelfCheckin Tampering & OwnerId Spoofing',
    collectionPath: '/events/evt_001/selfCheckins/chk_001',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Attempting to update an immutable selfCheckin receipt or spoof ownerId on create.',
  },
  {
    id: 10,
    name: 'Forged Client Timestamp',
    collectionPath: '/events/evt_001/attendees/att_001',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Payload supplies custom Date instead of request.time.',
  },
  {
    id: 11,
    name: 'ID Poisoning & Oversized Payload',
    collectionPath: '/events/bad$id!!',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Invalid path characters, >64-char submissionId, malformed email, or oversized string.',
  },
  {
    id: 12,
    name: 'Closed Event & Initial Status Bypass',
    collectionPath: '/events/evt_001',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Mutating a closed event/card/attendee or creating an event/attendee bypassing initial status.',
  },
];
