import { Hono, type Context } from 'hono';
import type {
  AdminUser,
  AnalisisButirRow,
  BankSoal,
  JadwalUjian,
  JawabanSiswaRecord,
  MonitorRow,
  PengaturanMadrasah,
  RekapNilaiRow,
  StatusJadwal,
  StatusUjian,
  TipeSoal,
  UserSiswa,
} from '../src/types/cbt';
import {
  generateExamToken6,
  generateId,
  generateSessionToken,
  hashPasscode,
  resolveJwtSecret,
  signJwt,
  verifyGoogleIdToken,
  verifyJwt,
  verifyPasscode,
} from './crypto';
import {
  calculateExamScores,
  countAnsweredQuestions,
  evaluateObjectiveRatio,
  kelasMatchesTarget,
  safeJsonParse,
} from './scoring';
import type { WorkerEnv } from './types';

interface StudentJwtClaims {
  role: 'siswa';
  nisn: string;
  id_siswa: string;
  id_ujian: string;
  session_token: string;
}

interface AdminJwtClaims {
  role: 'super_admin' | 'proktor';
  email: string;
  nama: string;
}

type AppVariables = {
  student?: StudentJwtClaims;
  admin?: AdminJwtClaims;
};

type AppContext = Context<{ Bindings: WorkerEnv; Variables: AppVariables }>;

const STUDENT_COOKIE = 'cbt_siswa_session';
const ADMIN_COOKIE = 'cbt_proktor_session';
const VALID_TIPE_SOAL: TipeSoal[] = ['PG', 'PGK', 'BS', 'MENJODOHKAN', 'URAIAN'];
const VALID_STATUS_JADWAL: StatusJadwal[] = ['aktif', 'nonaktif', 'selesai'];

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function buildCookieHeader(name: string, value: string, maxAgeSec: number, isSecure: boolean): string {
  const base = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Max-Age=${maxAgeSec}`;
  if (isSecure) {
    return `${base}; Secure; SameSite=None; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}

function isRequestSecure(c: AppContext): boolean {
  const proto = c.req.header('x-forwarded-proto');
  if (proto) return proto.includes('https');
  try {
    return new URL(c.req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function extractToken(c: AppContext, cookieName: string): { token: string | null; viaCookie: boolean } {
  const auth = c.req.header('authorization');
  if (auth && auth.startsWith('Bearer ')) {
    return { token: auth.slice(7).trim(), viaCookie: false };
  }
  const cookies = parseCookies(c.req.header('cookie'));
  if (cookies[cookieName]) {
    return { token: cookies[cookieName], viaCookie: true };
  }
  return { token: null, viaCookie: false };
}

function verifyCsrfIfCookie(c: AppContext, viaCookie: boolean): boolean {
  const method = c.req.method.toUpperCase();
  if (!viaCookie || method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (c.req.header('x-requested-with') === 'CBT-App') {
    return true;
  }
  const origin = c.req.header('origin');
  const host = c.req.header('x-forwarded-host') || c.req.header('host');
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

function stripHtmlSummary(html: string, maxLen = 110): string {
  const plain = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > maxLen ? `${plain.slice(0, maxLen)}…` : plain;
}

async function readJson<T extends object>(c: AppContext): Promise<Partial<T>> {
  try {
    return (await c.req.json<Partial<T>>()) ?? {};
  } catch {
    return {};
  }
}

async function ensureLocalAuthTable(env: WorkerEnv): Promise<void> {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS proktor_local_auth (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      email TEXT NOT NULL,
      nama TEXT NOT NULL,
      passcode_hash TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    )`
  ).run();
}

const D1_SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users_siswa (
    id TEXT PRIMARY KEY,
    nisn TEXT UNIQUE NOT NULL,
    nama TEXT NOT NULL,
    kelas TEXT NOT NULL,
    password TEXT NOT NULL,
    status_login INTEGER DEFAULT 0,
    session_token TEXT,
    updated_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS jadwal_ujian (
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
  )`,
  `CREATE TABLE IF NOT EXISTS bank_soal (
    id TEXT PRIMARY KEY,
    id_ujian TEXT NOT NULL REFERENCES jadwal_ujian(id) ON DELETE CASCADE,
    nomor INTEGER NOT NULL,
    tipe_soal TEXT NOT NULL CHECK(tipe_soal IN ('PG','PGK','BS','MENJODOHKAN','URAIAN')),
    konten_html TEXT NOT NULL,
    gambar_url TEXT,
    opsi_json TEXT,
    kunci_json TEXT,
    bobot REAL DEFAULT 1.0
  )`,
  `CREATE TABLE IF NOT EXISTS jawaban_siswa (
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
  )`,
  `CREATE TABLE IF NOT EXISTS admins (
    email TEXT PRIMARY KEY,
    nama TEXT,
    role TEXT DEFAULT 'proktor' CHECK(role IN ('super_admin','proktor')),
    created_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS pengaturan_madrasah (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    nama_madrasah TEXT DEFAULT 'MTsN 3 Bombana',
    tahun_ajaran TEXT DEFAULT '2026/2027',
    logo_base64 TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS idx_users_siswa_nisn ON users_siswa(nisn)`,
  `CREATE INDEX IF NOT EXISTS idx_users_siswa_kelas ON users_siswa(kelas, nama)`,
  `CREATE INDEX IF NOT EXISTS idx_users_siswa_session ON users_siswa(nisn, status_login)`,
  `CREATE INDEX IF NOT EXISTS idx_jadwal_ujian_token_status ON jadwal_ujian(token, status)`,
  `CREATE INDEX IF NOT EXISTS idx_jadwal_ujian_status ON jadwal_ujian(status, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_bank_soal_ujian_nomor ON bank_soal(id_ujian, nomor)`,
  `CREATE INDEX IF NOT EXISTS idx_bank_soal_ujian_tipe ON bank_soal(id_ujian, tipe_soal)`,
  `CREATE INDEX IF NOT EXISTS idx_jawaban_ujian_status ON jawaban_siswa(id_ujian, status_ujian)`,
  `CREATE INDEX IF NOT EXISTS idx_jawaban_ujian_nisn ON jawaban_siswa(id_ujian, nisn)`,
  `CREATE INDEX IF NOT EXISTS idx_jawaban_nisn ON jawaban_siswa(nisn)`,
  `INSERT OR IGNORE INTO pengaturan_madrasah (id, nama_madrasah, tahun_ajaran, logo_base64) VALUES (1, 'MTsN 3 Bombana', '2026/2027', '')`,
];

let schemaInitDone = false;

async function ensureD1SchemaOnce(env: WorkerEnv): Promise<void> {
  if (schemaInitDone) return;
  await env.DB.batch(D1_SCHEMA_STATEMENTS.map((sql) => env.DB.prepare(sql)));
  schemaInitDone = true;
}

export function createCbtApp() {
  const app = new Hono<{ Bindings: WorkerEnv; Variables: AppVariables }>();

  // Verify D1 DB binding & auto-initialize schema once per Worker cold start
  app.use('/api/*', async (c, next) => {
    if (!c.env?.DB) {
      return c.json(
        {
          error:
            'Binding Cloudflare D1 "DB" belum terhubung. Pastikan [[d1_databases]] dengan binding = "DB" dan database_id yang benar sudah diatur di wrangler.toml atau Settings -> Bindings pada Cloudflare Dashboard.',
          code: 'D1_BINDING_MISSING',
        },
        503
      );
    }
    await ensureD1SchemaOnce(c.env);
    await next();
  });

  // Global error handler
  app.onError((err, c) => {
    console.error('CBT API Error:', err);
    return c.json({ error: 'Terjadi kesalahan pada server.' }, 500);
  });

  // Health & D1 connection diagnostic endpoint
  app.get('/api/health', async (c) => {
    const tables = await c.env.DB.prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('users_siswa','jadwal_ujian','bank_soal','jawaban_siswa','admins','pengaturan_madrasah') ORDER BY name ASC`
    ).all<{ name: string }>();
    const list = (tables.results || []).map((r) => r.name);
    return c.json({
      ok: list.length === 6,
      database_connected: true,
      tables_ready: list.length,
      tables: list,
    });
  });

  // ==========================================================================
  // 1. PUBLIC CONFIG & MADRASAH IDENTITY
  // ==========================================================================
  app.get('/api/config/public', async (c) => {
    const pengaturan = await c.env.DB.prepare(
      'SELECT id, nama_madrasah, tahun_ajaran, logo_base64 FROM pengaturan_madrasah WHERE id = 1'
    ).first<PengaturanMadrasah>();

    const googleClientId = (c.env.GOOGLE_CLIENT_ID || '').trim();
    const hasEnvPasscode = Boolean((c.env.PROKTOR_LOCAL_PASSCODE || '').trim());

    let localClaimed = hasEnvPasscode;
    if (!localClaimed) {
      try {
        await ensureLocalAuthTable(c.env);
        const row = await c.env.DB.prepare('SELECT id FROM proktor_local_auth WHERE id = 1').first();
        localClaimed = Boolean(row);
      } catch {
        localClaimed = false;
      }
    }

    return c.json({
      pengaturan: pengaturan || {
        id: 1,
        nama_madrasah: 'MTsN 3 Bombana',
        tahun_ajaran: '2026/2027',
        logo_base64: '',
      },
      google_client_id: googleClientId,
      local_auth_enabled: !googleClientId || hasEnvPasscode || localClaimed,
      local_proktor_claimed: localClaimed,
    });
  });

  // ==========================================================================
  // 2. AUTH SISWA (NISN + PASSWORD + TOKEN UJIAN + 1 AKUN = 1 PERANGKAT)
  // ==========================================================================
  app.post('/api/auth/siswa/login', async (c) => {
    const body = await readJson<{ nisn?: string; password?: string; token?: string }>(c);
    const nisn = String(body.nisn || '').trim();
    const password = String(body.password || '').trim();
    const examToken = String(body.token || '').trim().toUpperCase();

    if (!nisn || !password || !examToken) {
      return c.json({ error: 'NISN, Password, dan Token Ujian wajib diisi.' }, 400);
    }

    // 1. Verify student credentials
    const siswa = await c.env.DB.prepare(
      'SELECT id, nisn, nama, kelas, password, status_login, session_token FROM users_siswa WHERE nisn = ?'
    )
      .bind(nisn)
      .first<UserSiswa>();

    if (!siswa) {
      return c.json({ error: 'NISN tidak ditemukan dalam daftar peserta ujian.' }, 401);
    }

    const passwordMatches = siswa.password?.startsWith('pbkdf2$')
      ? await verifyPasscode(password, siswa.password)
      : siswa.password === password;

    if (!passwordMatches) {
      return c.json({ error: 'Password peserta tidak sesuai.' }, 401);
    }

    // 2. Verify active exam schedule & token
    const jadwal = await c.env.DB.prepare(
      `SELECT id, nama_ujian, mapel, kelas_target, token, durasi_menit, acak_soal, acak_opsi, status, created_at
       FROM jadwal_ujian WHERE UPPER(token) = ? AND status = 'aktif'`
    )
      .bind(examToken)
      .first<JadwalUjian>();

    if (!jadwal) {
      return c.json({ error: 'Token ujian tidak valid atau jadwal ujian sedang nonaktif.' }, 404);
    }

    // 3. Verify target class compatibility
    if (!kelasMatchesTarget(siswa.kelas, jadwal.kelas_target)) {
      return c.json(
        {
          error: `Kelas Anda (${siswa.kelas}) tidak termasuk dalam target jadwal ini (${jadwal.kelas_target}).`,
        },
        403
      );
    }

    // 4. Check existing exam attempt
    const jawabanId = `${jadwal.id}_${siswa.nisn}`;
    const existingAttempt = await c.env.DB.prepare(
      `SELECT id, jawaban_json, ragu_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_objektif, nilai_akhir
       FROM jawaban_siswa WHERE id = ?`
    )
      .bind(jawabanId)
      .first<JawabanSiswaRecord>();

    if (existingAttempt?.status_ujian === 'selesai') {
      return c.json({ error: 'Anda sudah menyelesaikan ujian ini dan tidak dapat masuk kembali.' }, 403);
    }

    // 5. Enforce 1-account = 1-device session lock
    const { token: existingJwt } = extractToken(c, STUDENT_COOKIE);
    const jwtSecret = resolveJwtSecret(c.env.JWT_SECRET);
    let existingSessionToken: string | null = null;
    if (existingJwt) {
      const decoded = await verifyJwt<StudentJwtClaims>(existingJwt, jwtSecret);
      if (decoded && decoded.role === 'siswa' && decoded.nisn === siswa.nisn) {
        existingSessionToken = decoded.session_token;
      }
    }

    if (
      siswa.status_login === 1 &&
      siswa.session_token &&
      siswa.session_token !== existingSessionToken
    ) {
      return c.json(
        {
          error:
            'Akun sedang aktif di perangkat lain (kunci 1 akun = 1 perangkat). Silakan hubungi Proktor untuk mereset sesi login Anda.',
          code: 'SESSION_LOCKED',
        },
        409
      );
    }

    const sessionToken = existingSessionToken || generateSessionToken();
    const now = Date.now();

    // Update student login lock
    await c.env.DB.prepare(
      'UPDATE users_siswa SET status_login = 1, session_token = ?, updated_at = ? WHERE id = ?'
    )
      .bind(sessionToken, now, siswa.id)
      .run();

    // Initialize jawaban_siswa row if first time entering this exam
    let progressRecord = existingAttempt;
    if (!progressRecord) {
      const initialSeconds = Math.max(60, jadwal.durasi_menit * 60);
      await c.env.DB.prepare(
        `INSERT INTO jawaban_siswa
         (id, id_ujian, nisn, jawaban_json, ragu_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_objektif, skor_uraian_json, nilai_akhir, last_sync)
         VALUES (?, ?, ?, '{}', '{}', ?, 0, 'berlangsung', 0, '{}', 0, ?)`
      )
        .bind(jawabanId, jadwal.id, siswa.nisn, initialSeconds, now)
        .run();

      progressRecord = {
        id: jawabanId,
        id_ujian: jadwal.id,
        nisn: siswa.nisn,
        jawaban_json: '{}',
        ragu_json: '{}',
        sisa_waktu_detik: initialSeconds,
        pelanggaran_tab: 0,
        status_ujian: 'berlangsung',
        nilai_objektif: 0,
        skor_uraian_json: '{}',
        nilai_akhir: 0,
        last_sync: now,
      };
    }

    // Fetch questions WITHOUT kunci_json so answer keys never reach the student browser
    const soalResult = await c.env.DB.prepare(
      `SELECT id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, bobot
       FROM bank_soal WHERE id_ujian = ? ORDER BY nomor ASC`
    )
      .bind(jadwal.id)
      .all<BankSoal>();

    const jwt = await signJwt(
      {
        role: 'siswa',
        nisn: siswa.nisn,
        id_siswa: siswa.id,
        id_ujian: jadwal.id,
        session_token: sessionToken,
      },
      jwtSecret,
      Math.max(3600 * 6, jadwal.durasi_menit * 60 + 3600)
    );

    c.header('Set-Cookie', buildCookieHeader(STUDENT_COOKIE, jwt, 3600 * 8, isRequestSecure(c)));

    return c.json({
      token: jwt,
      siswa: {
        id: siswa.id,
        nisn: siswa.nisn,
        nama: siswa.nama,
        kelas: siswa.kelas,
      },
      jadwal,
      soal: soalResult.results || [],
      progress: {
        jawaban: safeJsonParse<Record<string, unknown>>(progressRecord.jawaban_json, {}),
        ragu: safeJsonParse<Record<string, boolean>>(progressRecord.ragu_json, {}),
        sisa_waktu_detik: progressRecord.sisa_waktu_detik,
        pelanggaran_tab: progressRecord.pelanggaran_tab,
        status_ujian: progressRecord.status_ujian,
        nilai_objektif: progressRecord.nilai_objektif,
        nilai_akhir: progressRecord.nilai_akhir,
      },
    });
  });

  // Middleware: Require authenticated student
  async function requireStudent(c: AppContext, next: () => Promise<void>) {
    const { token, viaCookie } = extractToken(c, STUDENT_COOKIE);
    if (!token || !verifyCsrfIfCookie(c, viaCookie)) {
      return c.json({ error: 'Sesi peserta tidak valid. Silakan login kembali.' }, 401);
    }
    const claims = await verifyJwt<StudentJwtClaims>(token, resolveJwtSecret(c.env.JWT_SECRET));
    if (!claims || claims.role !== 'siswa') {
      return c.json({ error: 'Token sesi peserta kedaluwarsa atau tidak sah.' }, 401);
    }

    // Verify active session matches DB (detects proktor reset/kicked session)
    const userRow = await c.env.DB.prepare(
      'SELECT status_login, session_token FROM users_siswa WHERE nisn = ?'
    )
      .bind(claims.nisn)
      .first<{ status_login: number; session_token: string | null }>();

    if (!userRow || userRow.status_login !== 1 || userRow.session_token !== claims.session_token) {
      return c.json(
        {
          error: 'Sesi login Anda telah direset oleh Proktor. Silakan login kembali dengan token ujian.',
          code: 'SESSION_RESET',
        },
        401
      );
    }

    c.set('student', claims);
    await next();
  }

  app.get('/api/auth/siswa/session', requireStudent, async (c) => {
    const st = c.get('student')!;
    const siswa = await c.env.DB.prepare('SELECT id, nisn, nama, kelas FROM users_siswa WHERE nisn = ?')
      .bind(st.nisn)
      .first<UserSiswa>();
    const jadwal = await c.env.DB.prepare(
      'SELECT id, nama_ujian, mapel, kelas_target, token, durasi_menit, acak_soal, acak_opsi, status, created_at FROM jadwal_ujian WHERE id = ?'
    )
      .bind(st.id_ujian)
      .first<JadwalUjian>();
    if (!siswa || !jadwal) {
      return c.json({ error: 'Data sesi ujian tidak ditemukan.' }, 404);
    }

    const jawabanId = `${st.id_ujian}_${st.nisn}`;
    const progressRecord = await c.env.DB.prepare(
      `SELECT jawaban_json, ragu_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_objektif, nilai_akhir
       FROM jawaban_siswa WHERE id = ?`
    )
      .bind(jawabanId)
      .first<JawabanSiswaRecord>();

    const soalResult = await c.env.DB.prepare(
      `SELECT id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, bobot
       FROM bank_soal WHERE id_ujian = ? ORDER BY nomor ASC`
    )
      .bind(st.id_ujian)
      .all<BankSoal>();

    const { token } = extractToken(c, STUDENT_COOKIE);

    return c.json({
      token: token || '',
      siswa,
      jadwal,
      soal: soalResult.results || [],
      progress: progressRecord
        ? {
            jawaban: safeJsonParse<Record<string, unknown>>(progressRecord.jawaban_json, {}),
            ragu: safeJsonParse<Record<string, boolean>>(progressRecord.ragu_json, {}),
            sisa_waktu_detik: progressRecord.sisa_waktu_detik,
            pelanggaran_tab: progressRecord.pelanggaran_tab,
            status_ujian: progressRecord.status_ujian,
            nilai_objektif: progressRecord.nilai_objektif,
            nilai_akhir: progressRecord.nilai_akhir,
          }
        : null,
    });
  });

  app.post('/api/auth/siswa/logout', async (c) => {
    const { token } = extractToken(c, STUDENT_COOKIE);
    if (token) {
      const claims = await verifyJwt<StudentJwtClaims>(token, resolveJwtSecret(c.env.JWT_SECRET));
      if (claims?.role === 'siswa') {
        await c.env.DB.prepare(
          'UPDATE users_siswa SET status_login = 0, session_token = NULL, updated_at = ? WHERE nisn = ?'
        )
          .bind(Date.now(), claims.nisn)
          .run();
      }
    }
    c.header('Set-Cookie', buildCookieHeader(STUDENT_COOKIE, '', 0, isRequestSecure(c)));
    return c.json({ ok: true });
  });

  // ==========================================================================
  // 3. UJIAN SYNC & SUBMIT (Hemat D1 Row Writes: 1 baris UPDATE per batch)
  // ==========================================================================
  app.post('/api/ujian/sync', requireStudent, async (c) => {
    const st = c.get('student')!;
    const body = await readJson<{
      jawaban?: Record<string, unknown>;
      ragu?: Record<string, boolean>;
      sisa_waktu_detik?: number;
      pelanggaran_tab?: number;
      status_ujian?: StatusUjian;
    }>(c);

    const jawabanId = `${st.id_ujian}_${st.nisn}`;
    const current = await c.env.DB.prepare(
      'SELECT status_ujian, pelanggaran_tab, sisa_waktu_detik FROM jawaban_siswa WHERE id = ?'
    )
      .bind(jawabanId)
      .first<{ status_ujian: StatusUjian; pelanggaran_tab: number; sisa_waktu_detik: number }>();

    if (!current) {
      return c.json({ error: 'Lembar jawaban tidak ditemukan.' }, 404);
    }

    if (current.status_ujian === 'selesai') {
      return c.json({ status_ujian: 'selesai', message: 'Ujian sudah diselesaikan.' });
    }

    // Never allow client to self-unlock a locked exam
    let nextStatus: StatusUjian = current.status_ujian;
    const nextPelanggaran = Math.max(
      current.pelanggaran_tab,
      Math.min(10, Number(body.pelanggaran_tab ?? current.pelanggaran_tab))
    );
    if (nextPelanggaran >= 3 || body.status_ujian === 'terkunci') {
      nextStatus = 'terkunci';
    }

    const nextSisa = Math.max(
      0,
      Math.min(current.sisa_waktu_detik + 15, Number(body.sisa_waktu_detik ?? current.sisa_waktu_detik))
    );
    const now = Date.now();

    if (current.status_ujian === 'terkunci') {
      return c.json({ status_ujian: 'terkunci', pelanggaran_tab: current.pelanggaran_tab, last_sync: now });
    }

    await c.env.DB.prepare(
      `UPDATE jawaban_siswa
       SET jawaban_json = ?, ragu_json = ?, sisa_waktu_detik = ?, pelanggaran_tab = ?, status_ujian = ?, last_sync = ?
       WHERE id = ?`
    )
      .bind(
        JSON.stringify(body.jawaban ?? {}),
        JSON.stringify(body.ragu ?? {}),
        Math.floor(nextSisa),
        nextPelanggaran,
        nextStatus,
        now,
        jawabanId
      )
      .run();

    return c.json({
      ok: true,
      status_ujian: nextStatus,
      pelanggaran_tab: nextPelanggaran,
      sisa_waktu_detik: Math.floor(nextSisa),
      last_sync: now,
    });
  });

  app.get('/api/ujian/status', requireStudent, async (c) => {
    const st = c.get('student')!;
    const jawabanId = `${st.id_ujian}_${st.nisn}`;
    const row = await c.env.DB.prepare(
      'SELECT status_ujian, pelanggaran_tab, sisa_waktu_detik, nilai_objektif, nilai_akhir FROM jawaban_siswa WHERE id = ?'
    )
      .bind(jawabanId)
      .first();
    if (!row) return c.json({ error: 'Data tidak ditemukan.' }, 404);
    return c.json(row);
  });

  app.post('/api/ujian/submit', requireStudent, async (c) => {
    const st = c.get('student')!;
    const body = await readJson<{
      jawaban?: Record<string, unknown>;
      ragu?: Record<string, boolean>;
      sisa_waktu_detik?: number;
      pelanggaran_tab?: number;
    }>(c);

    const jawabanId = `${st.id_ujian}_${st.nisn}`;
    const current = await c.env.DB.prepare(
      'SELECT jawaban_json, ragu_json, skor_uraian_json, status_ujian, pelanggaran_tab FROM jawaban_siswa WHERE id = ?'
    )
      .bind(jawabanId)
      .first<JawabanSiswaRecord>();

    if (!current) {
      return c.json({ error: 'Lembar jawaban tidak ditemukan.' }, 404);
    }

    const finalJawaban = body.jawaban ?? safeJsonParse<Record<string, unknown>>(current.jawaban_json, {});
    const finalRagu = body.ragu ?? safeJsonParse<Record<string, boolean>>(current.ragu_json, {});
    const skorUraian = safeJsonParse<Record<string, number>>(current.skor_uraian_json, {});

    const soalRes = await c.env.DB.prepare(
      'SELECT id, tipe_soal, kunci_json, bobot FROM bank_soal WHERE id_ujian = ?'
    )
      .bind(st.id_ujian)
      .all<BankSoal>();
    const soalList = soalRes.results || [];

    const scores = calculateExamScores(soalList, finalJawaban, skorUraian);
    const hasEssay = soalList.some((s) => s.tipe_soal === 'URAIAN');
    const now = Date.now();

    await c.env.DB.prepare(
      `UPDATE jawaban_siswa
       SET jawaban_json = ?, ragu_json = ?, sisa_waktu_detik = ?, pelanggaran_tab = ?,
           status_ujian = 'selesai', nilai_objektif = ?, nilai_akhir = ?, last_sync = ?
       WHERE id = ?`
    )
      .bind(
        JSON.stringify(finalJawaban),
        JSON.stringify(finalRagu),
        Math.max(0, Math.floor(Number(body.sisa_waktu_detik ?? 0))),
        Math.max(current.pelanggaran_tab, Number(body.pelanggaran_tab ?? 0)),
        scores.nilai_objektif,
        scores.nilai_akhir,
        now,
        jawabanId
      )
      .run();

    // Release login lock after finishing exam cleanly
    await c.env.DB.prepare(
      'UPDATE users_siswa SET status_login = 0, session_token = NULL, updated_at = ? WHERE nisn = ?'
    )
      .bind(now, st.nisn)
      .run();

    c.header('Set-Cookie', buildCookieHeader(STUDENT_COOKIE, '', 0, isRequestSecure(c)));

    return c.json({
      ok: true,
      status_ujian: 'selesai',
      nilai_objektif: scores.nilai_objektif,
      nilai_akhir: scores.nilai_akhir,
      has_uraian: hasEssay,
      terjawab: countAnsweredQuestions(finalJawaban, new Set(soalList.map((s) => s.id))),
      total_soal: soalList.length,
    });
  });

  // ==========================================================================
  // 4. AUTH PROKTOR / ADMIN (Google Identity Services + First-Run Local Claim)
  // ==========================================================================
  async function issueAdminSession(c: AppContext, admin: AdminUser) {
    const jwtSecret = resolveJwtSecret(c.env.JWT_SECRET);
    const jwt = await signJwt(
      {
        role: admin.role,
        email: admin.email,
        nama: admin.nama,
      },
      jwtSecret,
      3600 * 12
    );
    c.header('Set-Cookie', buildCookieHeader(ADMIN_COOKIE, jwt, 3600 * 12, isRequestSecure(c)));
    return c.json({ token: jwt, admin });
  }

  app.post('/api/auth/proktor/google', async (c) => {
    const clientId = (c.env.GOOGLE_CLIENT_ID || '').trim();
    if (!clientId) {
      return c.json(
        { error: 'GOOGLE_CLIENT_ID belum dikonfigurasi pada Cloudflare Worker / server.' },
        400
      );
    }

    const body = await readJson<{ credential?: string }>(c);
    if (!body.credential) {
      return c.json({ error: 'Token kredensial Google tidak disertakan.' }, 400);
    }

    const verified = await verifyGoogleIdToken(body.credential, clientId);
    if (!verified) {
      return c.json({ error: 'Verifikasi token Google gagal atau sudah kedaluwarsa.' }, 401);
    }

    const superEmail = (c.env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
    const existingAdmin = await c.env.DB.prepare(
      'SELECT email, nama, role, created_at FROM admins WHERE LOWER(email) = ?'
    )
      .bind(verified.email)
      .first<AdminUser>();

    if (existingAdmin) {
      return issueAdminSession(c, existingAdmin);
    }

    // Auto-register as super_admin if email matches SUPER_ADMIN_EMAIL OR admins table is empty
    const adminCount = await c.env.DB.prepare('SELECT COUNT(*) as total FROM admins').first<{
      total: number;
    }>();

    if (verified.email === superEmail || !adminCount || Number(adminCount.total) === 0) {
      const now = Date.now();
      const newAdmin: AdminUser = {
        email: verified.email,
        nama: verified.name,
        role: 'super_admin',
        created_at: now,
      };
      await c.env.DB.prepare(
        'INSERT INTO admins (email, nama, role, created_at) VALUES (?, ?, ?, ?)'
      )
        .bind(newAdmin.email, newAdmin.nama, newAdmin.role, newAdmin.created_at)
        .run();
      return issueAdminSession(c, newAdmin);
    }

    return c.json(
      {
        error: `Email ${verified.email} belum terdaftar sebagai Proktor. Minta Super Admin menambahkan email Anda di menu Kelola Wewenang Proktor.`,
      },
      403
    );
  });

  // First-run local bootstrap claim (only active if PROKTOR_LOCAL_PASSCODE env is unset and not yet claimed)
  app.post('/api/auth/proktor/claim', async (c) => {
    const envPasscode = (c.env.PROKTOR_LOCAL_PASSCODE || '').trim();
    if (envPasscode) {
      return c.json({ error: 'Passcode Proktor sudah dikonfigurasi melalui environment server.' }, 409);
    }

    await ensureLocalAuthTable(c.env);
    const existing = await c.env.DB.prepare('SELECT id FROM proktor_local_auth WHERE id = 1').first();
    if (existing) {
      return c.json({ error: 'Akun Proktor utama sudah diklaim sebelumnya. Silakan login.' }, 409);
    }

    const body = await readJson<{ email?: string; nama?: string; passcode?: string }>(c);
    const email = String(body.email || '').trim().toLowerCase();
    const nama = String(body.nama || '').trim();
    const passcode = String(body.passcode || '').trim();

    if (!email || !email.includes('@') || !nama || passcode.length < 6) {
      return c.json(
        { error: 'Isi email valid, nama lengkap, dan kata sandi Proktor minimal 6 karakter.' },
        400
      );
    }

    const hash = await hashPasscode(passcode);
    const now = Date.now();

    await c.env.DB.prepare(
      'INSERT INTO proktor_local_auth (id, email, nama, passcode_hash, updated_at) VALUES (1, ?, ?, ?, ?)'
    )
      .bind(email, nama, hash, now)
      .run();

    await c.env.DB.prepare(
      `INSERT OR REPLACE INTO admins (email, nama, role, created_at) VALUES (?, ?, 'super_admin', ?)`
    )
      .bind(email, nama, now)
      .run();

    return issueAdminSession(c, { email, nama, role: 'super_admin', created_at: now });
  });

  app.post('/api/auth/proktor/local-login', async (c) => {
    const body = await readJson<{ email?: string; passcode?: string }>(c);
    const emailInput = String(body.email || '').trim().toLowerCase();
    const passcode = String(body.passcode || '').trim();

    if (!passcode) {
      return c.json({ error: 'Kata sandi Proktor wajib diisi.' }, 400);
    }

    const envPasscode = (c.env.PROKTOR_LOCAL_PASSCODE || '').trim();
    if (envPasscode) {
      if (passcode !== envPasscode) {
        return c.json({ error: 'Kata sandi Proktor tidak valid.' }, 401);
      }
      const targetEmail = emailInput || (c.env.SUPER_ADMIN_EMAIL || 'admin@mtsn3bombana.sch.id').toLowerCase();
      let admin = await c.env.DB.prepare('SELECT email, nama, role, created_at FROM admins WHERE LOWER(email) = ?')
        .bind(targetEmail)
        .first<AdminUser>();
      if (!admin) {
        const now = Date.now();
        admin = { email: targetEmail, nama: 'Super Admin MTsN 3 Bombana', role: 'super_admin', created_at: now };
        await c.env.DB.prepare('INSERT OR IGNORE INTO admins (email, nama, role, created_at) VALUES (?, ?, ?, ?)')
          .bind(admin.email, admin.nama, admin.role, admin.created_at)
          .run();
      }
      return issueAdminSession(c, admin);
    }

    await ensureLocalAuthTable(c.env);
    const claimed = await c.env.DB.prepare(
      'SELECT email, nama, passcode_hash FROM proktor_local_auth WHERE id = 1'
    ).first<{ email: string; nama: string; passcode_hash: string }>();

    if (!claimed) {
      return c.json({ error: 'Akses Proktor belum diklaim. Silakan lakukan aktivasi pertama kali.' }, 400);
    }

    const valid = await verifyPasscode(passcode, claimed.passcode_hash);
    if (!valid) {
      return c.json({ error: 'Kata sandi Proktor salah.' }, 401);
    }

    const lookupEmail = emailInput || claimed.email;
    const admin = await c.env.DB.prepare('SELECT email, nama, role, created_at FROM admins WHERE LOWER(email) = ?')
      .bind(lookupEmail)
      .first<AdminUser>();

    if (!admin) {
      return c.json({ error: 'Email tersebut tidak terdaftar pada daftar Admin/Proktor.' }, 403);
    }

    return issueAdminSession(c, admin);
  });

  app.post('/api/auth/proktor/logout', async (c) => {
    c.header('Set-Cookie', buildCookieHeader(ADMIN_COOKIE, '', 0, isRequestSecure(c)));
    return c.json({ ok: true });
  });

  // Middleware: Require authenticated Admin/Proktor
  async function requireAdmin(c: AppContext, next: () => Promise<void>) {
    const { token, viaCookie } = extractToken(c, ADMIN_COOKIE);
    if (!token || !verifyCsrfIfCookie(c, viaCookie)) {
      return c.json({ error: 'Otentikasi Proktor diperlukan.' }, 401);
    }
    const claims = await verifyJwt<AdminJwtClaims>(token, resolveJwtSecret(c.env.JWT_SECRET));
    if (!claims || (claims.role !== 'super_admin' && claims.role !== 'proktor')) {
      return c.json({ error: 'Sesi Proktor tidak valid atau kedaluwarsa.' }, 401);
    }
    // Re-verify role in DB so revoked proktors lose access immediately
    const row = await c.env.DB.prepare('SELECT email, nama, role FROM admins WHERE LOWER(email) = ?')
      .bind(claims.email.toLowerCase())
      .first<{ email: string; nama: string; role: 'super_admin' | 'proktor' }>();

    if (!row) {
      return c.json({ error: 'Akses Proktor Anda telah dicabut.' }, 403);
    }
    c.set('admin', { email: row.email, nama: row.nama, role: row.role });
    await next();
  }

  async function requireSuperAdmin(c: AppContext, next: () => Promise<void>) {
    const admin = c.get('admin');
    if (!admin || admin.role !== 'super_admin') {
      return c.json({ error: 'Hanya Super Admin yang dapat mengelola wewenang Proktor.' }, 403);
    }
    await next();
  }

  app.get('/api/proktor/me', requireAdmin, async (c) => {
    return c.json({ admin: c.get('admin') });
  });

  // ==========================================================================
  // 5. MANAJEMEN JADWAL & TOKEN
  // ==========================================================================
  app.get('/api/proktor/jadwal', requireAdmin, async (c) => {
    const res = await c.env.DB.prepare(
      `SELECT j.id, j.nama_ujian, j.mapel, j.kelas_target, j.token, j.durasi_menit,
              j.acak_soal, j.acak_opsi, j.status, j.created_at,
              (SELECT COUNT(*) FROM bank_soal b WHERE b.id_ujian = j.id) as jumlah_soal
       FROM jadwal_ujian j
       ORDER BY j.created_at DESC`
    ).all<JadwalUjian>();
    return c.json({ data: res.results || [] });
  });

  app.post('/api/proktor/jadwal', requireAdmin, async (c) => {
    const body = await readJson<JadwalUjian>(c);
    const nama_ujian = String(body.nama_ujian || '').trim();
    const mapel = String(body.mapel || '').trim();
    const kelas_target = String(body.kelas_target || 'SEMUA').trim();
    const durasi_menit = Math.max(5, Math.min(360, Number(body.durasi_menit || 60)));
    const token = String(body.token || generateExamToken6()).trim().toUpperCase().slice(0, 6);
    const acak_soal = body.acak_soal ? 1 : 0;
    const acak_opsi = body.acak_opsi ? 1 : 0;
    const status: StatusJadwal = VALID_STATUS_JADWAL.includes(body.status as StatusJadwal)
      ? (body.status as StatusJadwal)
      : 'nonaktif';

    if (!nama_ujian || !mapel) {
      return c.json({ error: 'Nama ujian dan mata pelajaran wajib diisi.' }, 400);
    }

    const id = generateId('jdw');
    const now = Date.now();

    await c.env.DB.prepare(
      `INSERT INTO jadwal_ujian (id, nama_ujian, mapel, kelas_target, token, durasi_menit, acak_soal, acak_opsi, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, nama_ujian, mapel, kelas_target, token, durasi_menit, acak_soal, acak_opsi, status, now)
      .run();

    return c.json(
      {
        data: {
          id,
          nama_ujian,
          mapel,
          kelas_target,
          token,
          durasi_menit,
          acak_soal,
          acak_opsi,
          status,
          created_at: now,
          jumlah_soal: 0,
        },
      },
      201
    );
  });

  app.put('/api/proktor/jadwal/:id', requireAdmin, async (c) => {
    const id = c.req.param('id');
    const body = await readJson<JadwalUjian>(c);
    const existing = await c.env.DB.prepare('SELECT * FROM jadwal_ujian WHERE id = ?')
      .bind(id)
      .first<JadwalUjian>();
    if (!existing) return c.json({ error: 'Jadwal tidak ditemukan.' }, 404);

    const nama_ujian = String(body.nama_ujian ?? existing.nama_ujian).trim();
    const mapel = String(body.mapel ?? existing.mapel).trim();
    const kelas_target = String(body.kelas_target ?? existing.kelas_target).trim();
    const token = String(body.token ?? existing.token).trim().toUpperCase().slice(0, 6);
    const durasi_menit = Math.max(5, Math.min(360, Number(body.durasi_menit ?? existing.durasi_menit)));
    const acak_soal = body.acak_soal !== undefined ? (body.acak_soal ? 1 : 0) : existing.acak_soal;
    const acak_opsi = body.acak_opsi !== undefined ? (body.acak_opsi ? 1 : 0) : existing.acak_opsi;
    const status: StatusJadwal = VALID_STATUS_JADWAL.includes(body.status as StatusJadwal)
      ? (body.status as StatusJadwal)
      : existing.status;

    await c.env.DB.prepare(
      `UPDATE jadwal_ujian
       SET nama_ujian = ?, mapel = ?, kelas_target = ?, token = ?, durasi_menit = ?,
           acak_soal = ?, acak_opsi = ?, status = ?
       WHERE id = ?`
    )
      .bind(nama_ujian, mapel, kelas_target, token, durasi_menit, acak_soal, acak_opsi, status, id)
      .run();

    return c.json({
      data: {
        ...existing,
        nama_ujian,
        mapel,
        kelas_target,
        token,
        durasi_menit,
        acak_soal,
        acak_opsi,
        status,
      },
    });
  });

  app.post('/api/proktor/jadwal/:id/token', requireAdmin, async (c) => {
    const id = c.req.param('id');
    const token = generateExamToken6();
    await c.env.DB.prepare('UPDATE jadwal_ujian SET token = ? WHERE id = ?').bind(token, id).run();
    return c.json({ token });
  });

  app.delete('/api/proktor/jadwal/:id', requireAdmin, async (c) => {
    const id = c.req.param('id');
    await c.env.DB.prepare('DELETE FROM jawaban_siswa WHERE id_ujian = ?').bind(id).run();
    await c.env.DB.prepare('DELETE FROM bank_soal WHERE id_ujian = ?').bind(id).run();
    await c.env.DB.prepare('DELETE FROM jadwal_ujian WHERE id = ?').bind(id).run();
    return c.json({ ok: true });
  });

  // ==========================================================================
  // 6. MANAJEMEN BANK SOAL (CRUD, Bulk Import, Duplicate, Reorder)
  // ==========================================================================
  app.get('/api/proktor/soal/:id_ujian', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const res = await c.env.DB.prepare(
      `SELECT id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot
       FROM bank_soal WHERE id_ujian = ? ORDER BY nomor ASC`
    )
      .bind(idUjian)
      .all<BankSoal>();
    return c.json({ data: res.results || [] });
  });

  app.post('/api/proktor/soal', requireAdmin, async (c) => {
    const body = await readJson<BankSoal>(c);
    const id_ujian = String(body.id_ujian || '').trim();
    const tipe_soal = body.tipe_soal as TipeSoal;
    const konten_html = String(body.konten_html || '').trim();

    if (!id_ujian || !VALID_TIPE_SOAL.includes(tipe_soal) || !konten_html) {
      return c.json({ error: 'ID ujian, tipe soal valid, dan isi pertanyaan wajib diisi.' }, 400);
    }

    let nomor = Number(body.nomor || 0);
    if (nomor <= 0) {
      const maxRow = await c.env.DB.prepare(
        'SELECT COALESCE(MAX(nomor), 0) as max_no FROM bank_soal WHERE id_ujian = ?'
      )
        .bind(id_ujian)
        .first<{ max_no: number }>();
      nomor = Number(maxRow?.max_no || 0) + 1;
    }

    const id = generateId('soal');
    const gambar_url = body.gambar_url ? String(body.gambar_url) : null;
    const opsi_json = typeof body.opsi_json === 'string' ? body.opsi_json : JSON.stringify(body.opsi_json ?? []);
    const kunci_json = typeof body.kunci_json === 'string' ? body.kunci_json : JSON.stringify(body.kunci_json ?? '');
    const bobot = Math.max(0.5, Number(body.bobot || 1));

    await c.env.DB.prepare(
      `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
      .run();

    return c.json(
      { data: { id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot } },
      201
    );
  });

  app.post('/api/proktor/soal/bulk', requireAdmin, async (c) => {
    const body = await readJson<{ id_ujian?: string; items?: Partial<BankSoal>[] }>(c);
    const id_ujian = String(body.id_ujian || '').trim();
    const items = Array.isArray(body.items) ? body.items : [];

    if (!id_ujian || items.length === 0) {
      return c.json({ error: 'ID ujian dan daftar soal tidak boleh kosong.' }, 400);
    }

    const maxRow = await c.env.DB.prepare(
      'SELECT COALESCE(MAX(nomor), 0) as max_no FROM bank_soal WHERE id_ujian = ?'
    )
      .bind(id_ujian)
      .first<{ max_no: number }>();
    let nextNomor = Number(maxRow?.max_no || 0) + 1;

    const stmts = [];
    let inserted = 0;

    for (const item of items) {
      const tipe = (item.tipe_soal || 'PG') as TipeSoal;
      const konten = String(item.konten_html || '').trim();
      if (!VALID_TIPE_SOAL.includes(tipe) || !konten) continue;

      const nomor = Number(item.nomor) > 0 ? Number(item.nomor) : nextNomor++;
      if (nomor >= nextNomor) nextNomor = nomor + 1;

      const id = generateId('soal');
      const opsi_json =
        typeof item.opsi_json === 'string' ? item.opsi_json : JSON.stringify(item.opsi_json ?? []);
      const kunci_json =
        typeof item.kunci_json === 'string' ? item.kunci_json : JSON.stringify(item.kunci_json ?? '');
      const bobot = Math.max(0.5, Number(item.bobot || 1));

      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(id, id_ujian, nomor, tipe, konten, item.gambar_url || null, opsi_json, kunci_json, bobot)
      );
      inserted++;
    }

    if (stmts.length > 0) {
      await c.env.DB.batch(stmts);
    }

    return c.json({ ok: true, inserted });
  });

  app.put('/api/proktor/soal/:id', requireAdmin, async (c) => {
    const id = c.req.param('id');
    const body = await readJson<BankSoal>(c);
    const existing = await c.env.DB.prepare('SELECT * FROM bank_soal WHERE id = ?')
      .bind(id)
      .first<BankSoal>();
    if (!existing) return c.json({ error: 'Soal tidak ditemukan.' }, 404);

    const nomor = Number(body.nomor ?? existing.nomor);
    const tipe_soal = VALID_TIPE_SOAL.includes(body.tipe_soal as TipeSoal)
      ? (body.tipe_soal as TipeSoal)
      : existing.tipe_soal;
    const konten_html = String(body.konten_html ?? existing.konten_html).trim();
    const gambar_url = body.gambar_url !== undefined ? body.gambar_url : existing.gambar_url;
    const opsi_json =
      body.opsi_json !== undefined
        ? typeof body.opsi_json === 'string'
          ? body.opsi_json
          : JSON.stringify(body.opsi_json)
        : existing.opsi_json;
    const kunci_json =
      body.kunci_json !== undefined
        ? typeof body.kunci_json === 'string'
          ? body.kunci_json
          : JSON.stringify(body.kunci_json)
        : existing.kunci_json;
    const bobot = Math.max(0.5, Number(body.bobot ?? existing.bobot));

    await c.env.DB.prepare(
      `UPDATE bank_soal
       SET nomor = ?, tipe_soal = ?, konten_html = ?, gambar_url = ?, opsi_json = ?, kunci_json = ?, bobot = ?
       WHERE id = ?`
    )
      .bind(nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot, id)
      .run();

    return c.json({
      data: { ...existing, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot },
    });
  });

  app.post('/api/proktor/soal/:id/duplicate', requireAdmin, async (c) => {
    const id = c.req.param('id');
    const existing = await c.env.DB.prepare('SELECT * FROM bank_soal WHERE id = ?')
      .bind(id)
      .first<BankSoal>();
    if (!existing) return c.json({ error: 'Soal tidak ditemukan.' }, 404);

    const maxRow = await c.env.DB.prepare(
      'SELECT COALESCE(MAX(nomor), 0) as max_no FROM bank_soal WHERE id_ujian = ?'
    )
      .bind(existing.id_ujian)
      .first<{ max_no: number }>();

    const newId = generateId('soal');
    const newNomor = Number(maxRow?.max_no || 0) + 1;

    await c.env.DB.prepare(
      `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        newId,
        existing.id_ujian,
        newNomor,
        existing.tipe_soal,
        existing.konten_html,
        existing.gambar_url || null,
        existing.opsi_json,
        existing.kunci_json || '',
        existing.bobot
      )
      .run();

    return c.json({ data: { ...existing, id: newId, nomor: newNomor } }, 201);
  });

  app.post('/api/proktor/soal/:id_ujian/reorder', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const rows = await c.env.DB.prepare(
      'SELECT id FROM bank_soal WHERE id_ujian = ? ORDER BY nomor ASC, id ASC'
    )
      .bind(idUjian)
      .all<{ id: string }>();

    const list = rows.results || [];
    const stmts = list.map((row, idx) =>
      c.env.DB.prepare('UPDATE bank_soal SET nomor = ? WHERE id = ?').bind(idx + 1, row.id)
    );
    if (stmts.length > 0) {
      await c.env.DB.batch(stmts);
    }
    return c.json({ ok: true, count: list.length });
  });

  app.delete('/api/proktor/soal/:id', requireAdmin, async (c) => {
    const id = c.req.param('id');
    await c.env.DB.prepare('DELETE FROM bank_soal WHERE id = ?').bind(id).run();
    return c.json({ ok: true });
  });

  // ==========================================================================
  // 7. MANAJEMEN PESERTA & RESET LOGIN
  // ==========================================================================
  app.get('/api/proktor/peserta', requireAdmin, async (c) => {
    const kelas = c.req.query('kelas');
    const query = kelas
      ? c.env.DB.prepare(
          'SELECT id, nisn, nama, kelas, password, status_login, updated_at FROM users_siswa WHERE kelas = ? ORDER BY kelas ASC, nama ASC'
        ).bind(kelas)
      : c.env.DB.prepare(
          'SELECT id, nisn, nama, kelas, password, status_login, updated_at FROM users_siswa ORDER BY kelas ASC, nama ASC'
        );

    const res = await query.all<UserSiswa>();
    return c.json({ data: res.results || [] });
  });

  app.post('/api/proktor/peserta', requireAdmin, async (c) => {
    const body = await readJson<UserSiswa>(c);
    const nisn = String(body.nisn || '').trim();
    const nama = String(body.nama || '').trim();
    const kelas = String(body.kelas || '').trim();
    const password = String(body.password || '').trim();

    if (!nisn || !nama || !kelas || !password) {
      return c.json({ error: 'NISN, Nama, Kelas, dan Password wajib diisi.' }, 400);
    }

    const dup = await c.env.DB.prepare('SELECT id FROM users_siswa WHERE nisn = ?').bind(nisn).first();
    if (dup) {
      return c.json({ error: `NISN ${nisn} sudah terdaftar.` }, 409);
    }

    const id = generateId('sis');
    const now = Date.now();
    await c.env.DB.prepare(
      `INSERT INTO users_siswa (id, nisn, nama, kelas, password, status_login, session_token, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, NULL, ?)`
    )
      .bind(id, nisn, nama, kelas, password, now)
      .run();

    return c.json({ data: { id, nisn, nama, kelas, password, status_login: 0, updated_at: now } }, 201);
  });

  app.post('/api/proktor/peserta/bulk', requireAdmin, async (c) => {
    const body = await readJson<{ items?: Partial<UserSiswa>[] }>(c);
    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0) {
      return c.json({ error: 'Daftar peserta tidak boleh kosong.' }, 400);
    }

    const now = Date.now();
    const stmts = [];
    let count = 0;

    for (const item of items) {
      const nisn = String(item.nisn || '').trim();
      const nama = String(item.nama || '').trim();
      const kelas = String(item.kelas || '').trim();
      const password = String(item.password || '').trim() || `m3b${nisn.slice(-4)}`;
      if (!nisn || !nama || !kelas) continue;

      const id = generateId('sis');
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO users_siswa (id, nisn, nama, kelas, password, status_login, session_token, updated_at)
           VALUES (?, ?, ?, ?, ?, 0, NULL, ?)
           ON CONFLICT(nisn) DO UPDATE SET nama = excluded.nama, kelas = excluded.kelas, password = excluded.password, updated_at = excluded.updated_at`
        ).bind(id, nisn, nama, kelas, password, now)
      );
      count++;
    }

    if (stmts.length > 0) {
      await c.env.DB.batch(stmts);
    }

    return c.json({ ok: true, imported: count });
  });

  app.put('/api/proktor/peserta/:id', requireAdmin, async (c) => {
    const id = c.req.param('id');
    const body = await readJson<UserSiswa>(c);
    const existing = await c.env.DB.prepare('SELECT * FROM users_siswa WHERE id = ?')
      .bind(id)
      .first<UserSiswa>();
    if (!existing) return c.json({ error: 'Peserta tidak ditemukan.' }, 404);

    const nisn = String(body.nisn ?? existing.nisn).trim();
    const nama = String(body.nama ?? existing.nama).trim();
    const kelas = String(body.kelas ?? existing.kelas).trim();
    const password = String(body.password ?? existing.password ?? '').trim();

    await c.env.DB.prepare(
      'UPDATE users_siswa SET nisn = ?, nama = ?, kelas = ?, password = ?, updated_at = ? WHERE id = ?'
    )
      .bind(nisn, nama, kelas, password, Date.now(), id)
      .run();

    return c.json({ data: { ...existing, nisn, nama, kelas, password } });
  });

  app.post('/api/proktor/peserta/:id/reset-login', requireAdmin, async (c) => {
    const id = c.req.param('id');
    await c.env.DB.prepare(
      'UPDATE users_siswa SET status_login = 0, session_token = NULL, updated_at = ? WHERE id = ?'
    )
      .bind(Date.now(), id)
      .run();
    return c.json({ ok: true });
  });

  app.delete('/api/proktor/peserta/:id', requireAdmin, async (c) => {
    const id = c.req.param('id');
    await c.env.DB.prepare('DELETE FROM users_siswa WHERE id = ?').bind(id).run();
    return c.json({ ok: true });
  });

  // ==========================================================================
  // 8. RUANG PROKTOR LIVE (Smart Polling Teroptimasi Hemat D1 Row Reads)
  // ==========================================================================
  app.get('/api/proktor/monitor/:id_ujian', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const jadwal = await c.env.DB.prepare(
      'SELECT id, nama_ujian, mapel, kelas_target, token, durasi_menit, status FROM jadwal_ujian WHERE id = ?'
    )
      .bind(idUjian)
      .first<JadwalUjian>();
    if (!jadwal) return c.json({ error: 'Jadwal tidak ditemukan.' }, 404);

    const soalCountRow = await c.env.DB.prepare(
      'SELECT COUNT(*) as total FROM bank_soal WHERE id_ujian = ?'
    )
      .bind(idUjian)
      .first<{ total: number }>();
    const totalSoal = Number(soalCountRow?.total || 0);

    // Lightweight projection query: avoids fetching heavy HTML or unnecessary columns
    const siswaRows = await c.env.DB.prepare(
      'SELECT nisn, nama, kelas, status_login FROM users_siswa ORDER BY kelas ASC, nama ASC'
    ).all<{ nisn: string; nama: string; kelas: string; status_login: number }>();

    const jawabanRows = await c.env.DB.prepare(
      `SELECT nisn, jawaban_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_akhir, last_sync
       FROM jawaban_siswa WHERE id_ujian = ?`
    )
      .bind(idUjian)
      .all<JawabanSiswaRecord>();

    const jawabanByNisn = new Map<string, JawabanSiswaRecord>();
    for (const row of jawabanRows.results || []) {
      jawabanByNisn.set(row.nisn, row);
    }

    const rows: MonitorRow[] = [];
    for (const s of siswaRows.results || []) {
      if (!kelasMatchesTarget(s.kelas, jadwal.kelas_target) && !jawabanByNisn.has(s.nisn)) {
        continue;
      }
      const j = jawabanByNisn.get(s.nisn);
      const ansMap = j ? safeJsonParse<Record<string, unknown>>(j.jawaban_json, {}) : {};
      rows.push({
        nisn: s.nisn,
        nama: s.nama,
        kelas: s.kelas,
        status_login: s.status_login,
        status_ujian: j ? j.status_ujian : 'belum_mulai',
        terjawab: countAnsweredQuestions(ansMap),
        total_soal: totalSoal,
        sisa_waktu_detik: j ? j.sisa_waktu_detik : jadwal.durasi_menit * 60,
        pelanggaran_tab: j ? j.pelanggaran_tab : 0,
        nilai_akhir: j ? j.nilai_akhir : 0,
        last_sync: j ? j.last_sync : null,
      });
    }

    const summary = {
      total_peserta: rows.length,
      berlangsung: rows.filter((r) => r.status_ujian === 'berlangsung').length,
      terkunci: rows.filter((r) => r.status_ujian === 'terkunci').length,
      selesai: rows.filter((r) => r.status_ujian === 'selesai').length,
      belum_mulai: rows.filter((r) => r.status_ujian === 'belum_mulai').length,
    };

    return c.json({ jadwal, total_soal: totalSoal, summary, rows, server_time: Date.now() });
  });

  app.post('/api/proktor/monitor/:id_ujian/unlock', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const body = await readJson<{ nisn?: string }>(c);
    const nisn = String(body.nisn || '').trim();
    if (!nisn) return c.json({ error: 'NISN wajib disertakan.' }, 400);

    const jawabanId = `${idUjian}_${nisn}`;
    const now = Date.now();

    // Unlock without deleting any student answers + clear login session so student can re-enter cleanly
    await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE jawaban_siswa
         SET status_ujian = CASE WHEN status_ujian = 'terkunci' THEN 'berlangsung' ELSE status_ujian END,
             pelanggaran_tab = 0,
             last_sync = ?
         WHERE id = ?`
      ).bind(now, jawabanId),
      c.env.DB.prepare(
        'UPDATE users_siswa SET status_login = 0, session_token = NULL, updated_at = ? WHERE nisn = ?'
      ).bind(now, nisn),
    ]);

    return c.json({ ok: true });
  });

  app.post('/api/proktor/monitor/:id_ujian/force-finish', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const body = await readJson<{ nisn?: string }>(c);
    const nisn = String(body.nisn || '').trim();
    if (!nisn) return c.json({ error: 'NISN wajib disertakan.' }, 400);

    const jawabanId = `${idUjian}_${nisn}`;
    const row = await c.env.DB.prepare(
      'SELECT jawaban_json, skor_uraian_json FROM jawaban_siswa WHERE id = ?'
    )
      .bind(jawabanId)
      .first<JawabanSiswaRecord>();

    const soalRes = await c.env.DB.prepare(
      'SELECT id, tipe_soal, kunci_json, bobot FROM bank_soal WHERE id_ujian = ?'
    )
      .bind(idUjian)
      .all<BankSoal>();

    const jawabanMap = row ? safeJsonParse<Record<string, unknown>>(row.jawaban_json, {}) : {};
    const skorUraian = row ? safeJsonParse<Record<string, number>>(row.skor_uraian_json, {}) : {};
    const scores = calculateExamScores(soalRes.results || [], jawabanMap, skorUraian);
    const now = Date.now();

    if (row) {
      await c.env.DB.prepare(
        `UPDATE jawaban_siswa
         SET status_ujian = 'selesai', nilai_objektif = ?, nilai_akhir = ?, last_sync = ?
         WHERE id = ?`
      )
        .bind(scores.nilai_objektif, scores.nilai_akhir, now, jawabanId)
        .run();
    } else {
      await c.env.DB.prepare(
        `INSERT INTO jawaban_siswa
         (id, id_ujian, nisn, jawaban_json, ragu_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_objektif, skor_uraian_json, nilai_akhir, last_sync)
         VALUES (?, ?, ?, '{}', '{}', 0, 0, 'selesai', 0, '{}', 0, ?)`
      )
        .bind(jawabanId, idUjian, nisn, now)
        .run();
    }

    await c.env.DB.prepare(
      'UPDATE users_siswa SET status_login = 0, session_token = NULL, updated_at = ? WHERE nisn = ?'
    )
      .bind(now, nisn)
      .run();

    return c.json({ ok: true, scores });
  });

  // ==========================================================================
  // 9. KOREKSI URAIAN, ANALISIS BUTIR & REKAP NILAI
  // ==========================================================================
  app.get('/api/proktor/koreksi/:id_ujian', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const soalRes = await c.env.DB.prepare(
      `SELECT id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, kunci_json, bobot
       FROM bank_soal WHERE id_ujian = ? AND tipe_soal = 'URAIAN' ORDER BY nomor ASC`
    )
      .bind(idUjian)
      .all<BankSoal>();

    const subRes = await c.env.DB.prepare(
      `SELECT j.id, j.nisn, u.nama, u.kelas, j.jawaban_json, j.skor_uraian_json,
              j.nilai_objektif, j.nilai_akhir, j.status_ujian, j.last_sync
       FROM jawaban_siswa j
       JOIN users_siswa u ON u.nisn = j.nisn
       WHERE j.id_ujian = ?
       ORDER BY u.kelas ASC, u.nama ASC`
    )
      .bind(idUjian)
      .all<JawabanSiswaRecord & { nama: string; kelas: string }>();

    const submissions = (subRes.results || []).map((r) => ({
      nisn: r.nisn,
      nama: r.nama,
      kelas: r.kelas,
      status_ujian: r.status_ujian,
      nilai_objektif: r.nilai_objektif,
      nilai_akhir: r.nilai_akhir,
      jawaban: safeJsonParse<Record<string, unknown>>(r.jawaban_json, {}),
      skor_uraian: safeJsonParse<Record<string, number>>(r.skor_uraian_json, {}),
      last_sync: r.last_sync,
    }));

    return c.json({
      uraian_soal: soalRes.results || [],
      submissions,
    });
  });

  app.post('/api/proktor/koreksi/:id_ujian/nilai', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const body = await readJson<{ nisn?: string; id_soal?: string; skor?: number }>(c);

    const nisn = String(body.nisn || '').trim();
    const idSoal = String(body.id_soal || '').trim();
    const skor = Number(body.skor);

    if (!nisn || !idSoal || isNaN(skor) || skor < 0) {
      return c.json({ error: 'Parameter penilaian uraian tidak valid.' }, 400);
    }

    const jawabanId = `${idUjian}_${nisn}`;
    const current = await c.env.DB.prepare(
      'SELECT jawaban_json, skor_uraian_json FROM jawaban_siswa WHERE id = ?'
    )
      .bind(jawabanId)
      .first<JawabanSiswaRecord>();

    if (!current) {
      return c.json({ error: 'Data lembar jawaban siswa tidak ditemukan.' }, 404);
    }

    const soalRes = await c.env.DB.prepare(
      'SELECT id, tipe_soal, kunci_json, bobot FROM bank_soal WHERE id_ujian = ?'
    )
      .bind(idUjian)
      .all<BankSoal>();
    const soalList = soalRes.results || [];
    const targetSoal = soalList.find((s) => s.id === idSoal);
    if (!targetSoal) return c.json({ error: 'Soal uraian tidak ditemukan.' }, 404);

    const skorMap = safeJsonParse<Record<string, number>>(current.skor_uraian_json, {});
    skorMap[idSoal] = Math.max(0, Math.min(Number(targetSoal.bobot || 1), skor));

    const jawabanMap = safeJsonParse<Record<string, unknown>>(current.jawaban_json, {});
    const scores = calculateExamScores(soalList, jawabanMap, skorMap);

    await c.env.DB.prepare(
      `UPDATE jawaban_siswa
       SET skor_uraian_json = ?, nilai_objektif = ?, nilai_akhir = ?, last_sync = ?
       WHERE id = ?`
    )
      .bind(JSON.stringify(skorMap), scores.nilai_objektif, scores.nilai_akhir, Date.now(), jawabanId)
      .run();

    return c.json({ ok: true, skor_uraian: skorMap, scores });
  });

  app.get('/api/proktor/analisis/:id_ujian', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const soalRes = await c.env.DB.prepare(
      'SELECT id, nomor, tipe_soal, konten_html, kunci_json, bobot FROM bank_soal WHERE id_ujian = ? ORDER BY nomor ASC'
    )
      .bind(idUjian)
      .all<BankSoal>();

    const subRes = await c.env.DB.prepare(
      'SELECT jawaban_json, skor_uraian_json FROM jawaban_siswa WHERE id_ujian = ?'
    )
      .bind(idUjian)
      .all<JawabanSiswaRecord>();

    const submissions = (subRes.results || []).map((r) => ({
      jawaban: safeJsonParse<Record<string, unknown>>(r.jawaban_json, {}),
      skorUraian: safeJsonParse<Record<string, number>>(r.skor_uraian_json, {}),
    }));

    const totalPeserta = submissions.length;
    const rows: AnalisisButirRow[] = (soalRes.results || []).map((soal) => {
      let jumlahMenjawab = 0;
      let totalRatio = 0;
      let jumlahBenarPenuh = 0;

      for (const sub of submissions) {
        const ans = sub.jawaban[soal.id];
        const answered =
          ans !== undefined &&
          ans !== null &&
          ans !== '' &&
          (!Array.isArray(ans) || ans.length > 0) &&
          (typeof ans !== 'object' || Object.keys(ans as Record<string, unknown>).length > 0);
        if (answered) jumlahMenjawab++;

        if (soal.tipe_soal === 'URAIAN') {
          const maxB = Number(soal.bobot || 1);
          const sc = Number(sub.skorUraian[soal.id] ?? 0);
          const ratio = maxB > 0 ? Math.min(1, sc / maxB) : 0;
          totalRatio += ratio;
          if (ratio >= 0.75) jumlahBenarPenuh++;
        } else {
          const ratio = evaluateObjectiveRatio(soal, ans);
          totalRatio += ratio;
          if (ratio >= 0.99) jumlahBenarPenuh++;
        }
      }

      const persenBenar =
        totalPeserta > 0 ? Math.round((totalRatio / totalPeserta) * 1000) / 10 : 0;

      let tingkat: AnalisisButirRow['tingkat_kesukaran'] = 'Sedang';
      if (totalPeserta === 0) {
        tingkat = soal.tipe_soal === 'URAIAN' ? 'Manual' : 'Sedang';
      } else if (persenBenar > 70) {
        tingkat = 'Mudah';
      } else if (persenBenar < 30) {
        tingkat = 'Sukar';
      }

      return {
        id_soal: soal.id,
        nomor: soal.nomor,
        tipe_soal: soal.tipe_soal,
        bobot: soal.bobot,
        total_peserta: totalPeserta,
        jumlah_menjawab: jumlahMenjawab,
        jumlah_benar: jumlahBenarPenuh,
        persen_benar: persenBenar,
        tingkat_kesukaran: tingkat,
        ringkasan_soal: stripHtmlSummary(soal.konten_html),
      };
    });

    return c.json({ total_peserta: totalPeserta, rows });
  });

  app.get('/api/proktor/rekap/:id_ujian', requireAdmin, async (c) => {
    const idUjian = c.req.param('id_ujian');
    const jadwal = await c.env.DB.prepare('SELECT * FROM jadwal_ujian WHERE id = ?')
      .bind(idUjian)
      .first<JadwalUjian>();
    if (!jadwal) return c.json({ error: 'Jadwal tidak ditemukan.' }, 404);

    const soalRes = await c.env.DB.prepare(
      'SELECT id, tipe_soal, kunci_json, bobot FROM bank_soal WHERE id_ujian = ?'
    )
      .bind(idUjian)
      .all<BankSoal>();
    const soalList = soalRes.results || [];

    const siswaRows = await c.env.DB.prepare(
      'SELECT nisn, nama, kelas FROM users_siswa ORDER BY kelas ASC, nama ASC'
    ).all<{ nisn: string; nama: string; kelas: string }>();

    const subRows = await c.env.DB.prepare(
      `SELECT nisn, jawaban_json, skor_uraian_json, pelanggaran_tab, status_ujian, nilai_objektif, nilai_akhir, last_sync
       FROM jawaban_siswa WHERE id_ujian = ?`
    )
      .bind(idUjian)
      .all<JawabanSiswaRecord>();

    const subMap = new Map<string, JawabanSiswaRecord>();
    for (const r of subRows.results || []) subMap.set(r.nisn, r);

    const rows: RekapNilaiRow[] = [];
    for (const s of siswaRows.results || []) {
      const sub = subMap.get(s.nisn);
      if (!kelasMatchesTarget(s.kelas, jadwal.kelas_target) && !sub) continue;

      const jawaban = sub ? safeJsonParse<Record<string, unknown>>(sub.jawaban_json, {}) : {};
      const skorUraian = sub ? safeJsonParse<Record<string, number>>(sub.skor_uraian_json, {}) : {};
      const scores = sub
        ? calculateExamScores(soalList, jawaban, skorUraian)
        : { nilai_objektif: 0, nilai_uraian: 0, nilai_akhir: 0 };

      rows.push({
        nisn: s.nisn,
        nama: s.nama,
        kelas: s.kelas,
        status_ujian: sub ? sub.status_ujian : 'belum_mulai',
        pelanggaran_tab: sub ? sub.pelanggaran_tab : 0,
        nilai_objektif: scores.nilai_objektif,
        nilai_uraian: scores.nilai_uraian,
        nilai_akhir: scores.nilai_akhir,
        skor_uraian: skorUraian,
        jawaban,
        last_sync: sub ? sub.last_sync : null,
      });
    }

    return c.json({ jadwal, rows });
  });

  // ==========================================================================
  // 10. KELOLA WEWENANG PROKTOR (SUPER ADMIN) & PENGATURAN MADRASAH
  // ==========================================================================
  app.get('/api/proktor/admins', requireAdmin, async (c) => {
    const res = await c.env.DB.prepare(
      'SELECT email, nama, role, created_at FROM admins ORDER BY role DESC, created_at ASC'
    ).all<AdminUser>();
    return c.json({ data: res.results || [] });
  });

  app.post('/api/proktor/admins', requireAdmin, requireSuperAdmin, async (c) => {
    const body = await readJson<{ email?: string; nama?: string; role?: 'super_admin' | 'proktor' }>(c);
    const email = String(body.email || '').trim().toLowerCase();
    const nama = String(body.nama || '').trim();
    const role = body.role === 'super_admin' ? 'super_admin' : 'proktor';

    if (!email || !email.includes('@') || !nama) {
      return c.json({ error: 'Email Google dan nama Proktor wajib diisi.' }, 400);
    }

    const now = Date.now();
    await c.env.DB.prepare(
      `INSERT INTO admins (email, nama, role, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET nama = excluded.nama, role = excluded.role`
    )
      .bind(email, nama, role, now)
      .run();

    return c.json({ data: { email, nama, role, created_at: now } }, 201);
  });

  app.delete('/api/proktor/admins/:email', requireAdmin, requireSuperAdmin, async (c) => {
    const email = decodeURIComponent(c.req.param('email') || '').toLowerCase();
    const currentAdmin = c.get('admin')!;
    if (email === currentAdmin.email.toLowerCase()) {
      return c.json({ error: 'Anda tidak dapat menghapus akun Super Admin Anda sendiri.' }, 400);
    }
    await c.env.DB.prepare('DELETE FROM admins WHERE LOWER(email) = ?').bind(email).run();
    return c.json({ ok: true });
  });

  app.get('/api/proktor/pengaturan', requireAdmin, async (c) => {
    const row = await c.env.DB.prepare(
      'SELECT id, nama_madrasah, tahun_ajaran, logo_base64 FROM pengaturan_madrasah WHERE id = 1'
    ).first<PengaturanMadrasah>();
    return c.json({
      data: row || { id: 1, nama_madrasah: 'MTsN 3 Bombana', tahun_ajaran: '2026/2027', logo_base64: '' },
    });
  });

  app.put('/api/proktor/pengaturan', requireAdmin, async (c) => {
    const body = await readJson<PengaturanMadrasah>(c);
    const nama_madrasah = String(body.nama_madrasah || 'MTsN 3 Bombana').trim();
    const tahun_ajaran = String(body.tahun_ajaran || '2026/2027').trim();
    const logo_base64 = String(body.logo_base64 || '');

    if (logo_base64 && !logo_base64.startsWith('data:image/')) {
      return c.json({ error: 'Format logo tidak valid. Unggah gambar PNG, JPG, atau WebP.' }, 400);
    }
    if (logo_base64.length > 350_000) {
      return c.json({ error: 'Ukuran logo terlalu besar setelah kompresi (maks 250KB).' }, 400);
    }

    await c.env.DB.prepare(
      `INSERT INTO pengaturan_madrasah (id, nama_madrasah, tahun_ajaran, logo_base64)
       VALUES (1, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         nama_madrasah = excluded.nama_madrasah,
         tahun_ajaran = excluded.tahun_ajaran,
         logo_base64 = excluded.logo_base64`
    )
      .bind(nama_madrasah, tahun_ajaran, logo_base64)
      .run();

    return c.json({ data: { id: 1, nama_madrasah, tahun_ajaran, logo_base64 } });
  });

  // Media upload: stores in Cloudflare R2 if bound, otherwise returns validated lightweight Base64 data URL for D1
  app.post('/api/proktor/media', requireAdmin, async (c) => {
    const body = await readJson<{ dataUrl?: string }>(c);
    const dataUrl = String(body.dataUrl || '');
    const match = /^data:(image\/(?:webp|jpeg|png|svg\+xml));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!match) {
      return c.json({ error: 'Format gambar tidak didukung (gunakan WebP, JPEG, atau PNG).' }, 400);
    }

    const mime = match[1];
    const b64 = match[2];
    if (b64.length > 700_000) {
      return c.json({ error: 'Ukuran gambar melebihi batas 500KB.' }, 400);
    }

    if (c.env.MEDIA_BUCKET) {
      const binStr = atob(b64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      const ext = mime.split('/')[1].replace('+xml', '');
      const key = `soal/${generateId('img')}.${ext}`;
      await c.env.MEDIA_BUCKET.put(key, bytes, { httpMetadata: { contentType: mime } });
      return c.json({ url: `/media/${key}`, storage: 'r2' });
    }

    return c.json({ url: dataUrl, storage: 'd1_base64' });
  });

  return app;
}
