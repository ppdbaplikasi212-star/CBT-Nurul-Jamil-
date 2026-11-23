# Security Specification — CBT Asesmen Madrasah (MTsN 3 Bombana)

## 1. Data Invariants

1. **PII & Password Isolation (`users_siswa`)**: Only verified Admins/Proktors (`isAdmin()`) may read or write `users_siswa/{nisn}`. Students NEVER read or list `users_siswa`.
2. **Answer Key Isolation (`bank_soal`)**: Answer keys live strictly inside `bank_soal/{soalId}`, which is 100% restricted to `isAdmin()`. Students only read `paket_soal_publik/{jadwalId}` (get-only, active exams only), which strips all answer keys.
3. **Credential Hash Lookup (`siswa_auth_lookup`)**: Only verified signed-in users may `get` a single lookup doc by exact 64-char SHA-256 hex digest `sha256(nisn:password)`. `list` is strictly denied (`false`), preventing enumeration.
4. **Token Lookup (`token_lookup`)**: Only verified signed-in users may `get` a single 6-char token doc. `list` is strictly denied (`false`).
5. **1-Account = 1-Device Lock (`jawaban_siswa`)**: Every attempt doc `{jadwalId}_{nisn}` binds `ownerUid == request.auth.uid`. Another device/UID cannot read or overwrite an active session until an Admin resets `ownerUid` to `""`.
6. **Terminal State Lock (`jawaban_siswa`)**: Once `status_ujian` becomes `'terkunci'` or `'selesai'`, students CANNOT update the document anymore; only `isAdmin()` can unlock `'terkunci'` back to `'berlangsung'`.
7. **Grading Integrity (`jawaban_siswa`)**: Students can NEVER set or modify `nilai_objektif`, `skor_uraian`, or `nilai_akhir` (must be `0` / `{}` on create, and excluded from student update `affectedKeys().hasOnly(...)`).
8. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps MUST equal `request.time` (serverTimestamp).
9. **Super Admin Delegation (`admins`)**: Only `isSuperAdmin()` (bootstrapped `ppdbaplikasi212@gmail.com` or existing `super_admin`) can create/update/delete `admins/{email}`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Unverified Email Spoof**: User with `email: "ppdbaplikasi212@gmail.com"` and `email_verified: false` tries to read `bank_soal` or write `admins`.
2. **Shadow Field Injection on `jawaban_siswa` Create**: Student creates `jawaban_siswa/jdw_1_001` with extra ghost field `isAdmin: true`.
3. **Self-Grading Attack on `jawaban_siswa` Create**: Student creates `jawaban_siswa/jdw_1_001` with `nilai_akhir: 100`.
4. **Score Tampering on `jawaban_siswa` Update**: Student updates `jawaban_siswa/jdw_1_001` modifying `nilai_objektif` or `skor_uraian`.
5. **Self-Unlock Bypass**: Student whose `status_ujian == 'terkunci'` tries to update `status_ujian` back to `'berlangsung'`.
6. **Post-Submit Tampering**: Student whose `status_ujian == 'selesai'` tries to edit `jawaban`.
7. **Device Hijack (Cross-UID Takeover)**: Student B (`uid: "uid_b"`) tries to read or update Student A's `jawaban_siswa` (`ownerUid: "uid_a"`).
8. **Student Scraping `users_siswa`**: Verified student tries `list` or `get` on `users_siswa` to steal passwords.
9. **Student Scraping `bank_soal`**: Verified student tries `get` or `list` on `bank_soal` to steal answer keys.
10. **Enumeration of `siswa_auth_lookup` or `token_lookup`**: Verified student tries `list` on `siswa_auth_lookup` or `token_lookup`.
11. **ID Poisoning / Resource Exhaustion**: Attacker tries to create a doc with a 200-char invalid ID (`"../bad id!"`) or oversized `nama_madrasah` (> 120 chars).
12. **Client Timestamp Forgery**: Student creates/updates `jawaban_siswa` with a fabricated client timestamp instead of `request.time`.
