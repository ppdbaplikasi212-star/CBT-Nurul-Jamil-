-- ============================================================================
-- Skema Database Cloudflare D1 (SQLite)
-- Sistem CBT Asesmen Madrasah — MTsN 3 Bombana
-- Dioptimalkan untuk 150-250 siswa serentak x 50 soal pada Cloudflare Free Tier
-- ============================================================================

-- Cloudflare D1 mengaktifkan foreign key secara bawaan (tidak memerlukan PRAGMA).

-- 1. Tabel Peserta Ujian (Siswa)
CREATE TABLE IF NOT EXISTS users_siswa (
  id TEXT PRIMARY KEY,
  nisn TEXT UNIQUE NOT NULL,
  nama TEXT NOT NULL,
  kelas TEXT NOT NULL,
  password TEXT NOT NULL,
  status_login INTEGER DEFAULT 0,
  session_token TEXT,
  updated_at INTEGER
);

-- 2. Tabel Jadwal Ujian & Token
CREATE TABLE IF NOT EXISTS jadwal_ujian (
  id TEXT PRIMARY KEY,
  nama_ujian TEXT NOT NULL,
  mapel TEXT NOT NULL,
  kelas_target TEXT NOT NULL,
  token TEXT NOT NULL,
  durasi_menit INTEGER NOT NULL,
  acak_soal INTEGER DEFAULT 1,
  acak_opsi INTEGER DEFAULT 1,
  status TEXT DEFAULT 'nonaktif' CHECK(status IN ('aktif','nonaktif','selesai')),
  created_at INTEGER
);

-- 3. Tabel Bank Soal (5 Tipe AKMI: PG, PGK, BS, MENJODOHKAN, URAIAN)
CREATE TABLE IF NOT EXISTS bank_soal (
  id TEXT PRIMARY KEY,
  id_ujian TEXT NOT NULL REFERENCES jadwal_ujian(id) ON DELETE CASCADE,
  nomor INTEGER NOT NULL,
  tipe_soal TEXT NOT NULL CHECK(tipe_soal IN ('PG','PGK','BS','MENJODOHKAN','URAIAN')),
  konten_html TEXT NOT NULL,
  gambar_url TEXT,
  opsi_json TEXT,
  kunci_json TEXT,
  bobot REAL DEFAULT 1.0
);

-- 4. Tabel Lembar Jawaban & Progres Siswa (1 baris per siswa per ujian)
-- Format id: id_ujian || '_' || nisn -> O(1) primary key lookup & minimal row writes
CREATE TABLE IF NOT EXISTS jawaban_siswa (
  id TEXT PRIMARY KEY,
  id_ujian TEXT NOT NULL,
  nisn TEXT NOT NULL,
  jawaban_json TEXT DEFAULT '{}',
  ragu_json TEXT DEFAULT '{}',
  sisa_waktu_detik INTEGER NOT NULL,
  pelanggaran_tab INTEGER DEFAULT 0,
  status_ujian TEXT DEFAULT 'berlangsung' CHECK(status_ujian IN ('berlangsung','terkunci','selesai')),
  nilai_objektif REAL DEFAULT 0,
  skor_uraian_json TEXT DEFAULT '{}',
  nilai_akhir REAL DEFAULT 0,
  last_sync INTEGER
);

-- 5. Tabel Admin & Proktor (Otentikasi Google OAuth 2.0)
CREATE TABLE IF NOT EXISTS admins (
  email TEXT PRIMARY KEY,
  nama TEXT,
  role TEXT DEFAULT 'proktor' CHECK(role IN ('super_admin','proktor')),
  created_at INTEGER
);

-- 6. Tabel Pengaturan Identitas Madrasah (Singleton Row id = 1)
CREATE TABLE IF NOT EXISTS pengaturan_madrasah (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  nama_madrasah TEXT DEFAULT 'MTsN 3 Bombana',
  tahun_ajaran TEXT DEFAULT '2026/2027',
  logo_base64 TEXT
);

-- ============================================================================
-- Indeks Optimasi Query Ujian Serentak (Hemat D1 Row Reads)
-- ============================================================================

-- Login siswa berdasarkan NISN & filter daftar peserta per kelas
CREATE INDEX IF NOT EXISTS idx_users_siswa_nisn ON users_siswa(nisn);
CREATE INDEX IF NOT EXISTS idx_users_siswa_kelas ON users_siswa(kelas, nama);
CREATE INDEX IF NOT EXISTS idx_users_siswa_session ON users_siswa(nisn, status_login);

-- Validasi token ujian aktif
CREATE INDEX IF NOT EXISTS idx_jadwal_ujian_token_status ON jadwal_ujian(token, status);
CREATE INDEX IF NOT EXISTS idx_jadwal_ujian_status ON jadwal_ujian(status, created_at DESC);

-- Pengambilan paket soal terurut per ujian (1 query per siswa di awal ujian)
CREATE INDEX IF NOT EXISTS idx_bank_soal_ujian_nomor ON bank_soal(id_ujian, nomor);
CREATE INDEX IF NOT EXISTS idx_bank_soal_ujian_tipe ON bank_soal(id_ujian, tipe_soal);

-- Monitoring proktor real-time & rekap nilai per jadwal ujian
CREATE INDEX IF NOT EXISTS idx_jawaban_ujian_status ON jawaban_siswa(id_ujian, status_ujian);
CREATE INDEX IF NOT EXISTS idx_jawaban_ujian_nisn ON jawaban_siswa(id_ujian, nisn);
CREATE INDEX IF NOT EXISTS idx_jawaban_nisn ON jawaban_siswa(nisn);

-- Inisialisasi pengaturan default madrasah
INSERT OR IGNORE INTO pengaturan_madrasah (id, nama_madrasah, tahun_ajaran, logo_base64)
VALUES (1, 'MTsN 3 Bombana', '2026/2027', '');
