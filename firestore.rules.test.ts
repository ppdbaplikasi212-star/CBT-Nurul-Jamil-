/**
 * Phase 0 Security Verification Specification — Dirty Dozen Test Matrix
 * Verifies all 12 adversarial payloads against firestore.rules invariants.
 * Run with Firebase Emulator Suite (`@firebase/rules-unit-testing`) when testing locally.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Unverified Email Spoof as Super Admin',
    collection: 'bank_soal/soal_1',
    operation: 'get',
    auth: { uid: 'spoof1', email: 'ppdbaplikasi212@gmail.com', email_verified: false },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Shadow Field Injection on jawaban_siswa Create',
    collection: 'jawaban_siswa/jdw_1_0091234501',
    operation: 'create',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    payload: { id_ujian: 'jdw_1', nisn: '0091234501', ownerUid: 'student_a', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Self-Grading on jawaban_siswa Create',
    collection: 'jawaban_siswa/jdw_1_0091234501',
    operation: 'create',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    payload: { nilai_akhir: 100, nilai_objektif: 100 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Score Tampering on jawaban_siswa Update',
    collection: 'jawaban_siswa/jdw_1_0091234501',
    operation: 'update',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    payload: { nilai_akhir: 95, skor_uraian: { soal_5: 4 } },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Self-Unlock from terkunci State',
    collection: 'jawaban_siswa/jdw_1_0091234501',
    operation: 'update',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    payload: { status_ujian: 'berlangsung', pelanggaran_tab: 0 },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Post-Submit Modification after selesai',
    collection: 'jawaban_siswa/jdw_1_0091234501',
    operation: 'update',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    payload: { jawaban: { soal_1: 'B' } },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Cross-UID Session Hijack (1 Account = 1 Device)',
    collection: 'jawaban_siswa/jdw_1_0091234501',
    operation: 'update',
    auth: { uid: 'student_b', email: 'b@school.id', email_verified: true },
    payload: { jawaban: { soal_1: 'A' } },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Student Scraping users_siswa Passwords',
    collection: 'users_siswa',
    operation: 'list',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Student Reading Answer Keys in bank_soal',
    collection: 'bank_soal/soal_1',
    operation: 'get',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Enumeration of siswa_auth_lookup Collection',
    collection: 'siswa_auth_lookup',
    operation: 'list',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'ID Poisoning & Oversized Payload Attack',
    collection: 'pengaturan_madrasah/invalid..id',
    operation: 'create',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    payload: { nama_madrasah: 'X'.repeat(500) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Client Timestamp Forgery on jawaban_siswa',
    collection: 'jawaban_siswa/jdw_1_0091234501',
    operation: 'update',
    auth: { uid: 'student_a', email: 'a@school.id', email_verified: true },
    payload: { updatedAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
];
