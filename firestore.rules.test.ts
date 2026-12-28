/**
 * GeoCam Firestore Rules — Phase 0 "Dirty Dozen" Security Test Spec
 * Verifies all 12 adversarial payloads against the Eight Pillars in firestore.rules.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: {uid: string; email: string; email_verified: boolean} | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unauthenticated User Profile Read',
    operation: 'get',
    path: '/users/victim_uid',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-User PII Leak',
    operation: 'get',
    path: '/users/user_a',
    auth: {uid: 'user_b', email: 'b@example.com', email_verified: true},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Self-Admin Escalation on Team Join',
    operation: 'create',
    path: '/teams/team_x/members/user_b',
    auth: {uid: 'user_b', email: 'b@example.com', email_verified: true},
    payload: {uid: 'user_b', teamId: 'team_x', displayName: 'B', role: 'admin'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow Field Injection on FieldCapture',
    operation: 'create',
    path: '/teams/team_x/captures/cap_1',
    auth: {uid: 'user_a', email: 'a@example.com', email_verified: true},
    payload: {id: 'cap_1', isVerifiedByAdmin: true},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'ID Poisoning with Special Characters',
    operation: 'create',
    path: '/teams/team_x/projects/..%2Fadmin_hack',
    auth: {uid: 'user_a', email: 'a@example.com', email_verified: true},
    payload: {id: '../admin_hack'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Spoofed Author UID',
    operation: 'create',
    path: '/teams/team_x/captures/cap_2',
    auth: {uid: 'user_b', email: 'b@example.com', email_verified: true},
    payload: {id: 'cap_2', authorId: 'user_a'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Forged Client Timestamp',
    operation: 'create',
    path: '/teams/team_x/captures/cap_3',
    auth: {uid: 'user_a', email: 'a@example.com', email_verified: true},
    payload: {id: 'cap_3', createdAt: '2020-01-01T00:00:00Z'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Immutable Verification Ledger Tampering',
    operation: 'update',
    path: '/verificationLedger/ERKA3GUB3K1XWD',
    auth: {uid: 'user_a', email: 'a@example.com', email_verified: true},
    payload: {sha256: '0000'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Verification Ledger Blanket List Scraping',
    operation: 'list',
    path: '/verificationLedger',
    auth: {uid: 'user_a', email: 'a@example.com', email_verified: true},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Orphaned Subcollection Write by Non-Member',
    operation: 'create',
    path: '/teams/team_x/captures/cap_4',
    auth: {uid: 'outsider', email: 'out@example.com', email_verified: true},
    payload: {id: 'cap_4', teamId: 'team_x', authorId: 'outsider'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Terminal Checklist Overwrite by Field Tech',
    operation: 'update',
    path: '/teams/team_x/checklists/chk_done',
    auth: {uid: 'tech_1', email: 'tech@example.com', email_verified: true},
    payload: {status: 'in_progress'},
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Email Unverified Admin Spoof',
    operation: 'get',
    path: '/users/victim_uid',
    auth: {uid: 'spoof', email: 'faver1393@gmail.com', email_verified: false},
    expected: 'PERMISSION_DENIED',
  },
];
