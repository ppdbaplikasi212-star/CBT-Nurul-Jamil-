import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  AdminRole,
  AdminUser,
  AnalisisButirRow,
  BankSoal,
  JadwalUjian,
  MonitorRow,
  PengaturanMadrasah,
  RekapNilaiRow,
  StatusJadwal,
  StatusUjian,
  StudentSessionPayload,
  TipeSoal,
  UserSiswa,
} from '../types/cbt';
import {
  calculateExamScores,
  countAnsweredQuestions,
  evaluateObjectiveRatio,
  kelasMatchesTarget,
  safeJsonParse,
} from '../utils/scoring';

export const SUPER_ADMIN_EMAIL = 'ppdbaplikasi212@gmail.com';

export const DEFAULT_PENGATURAN: PengaturanMadrasah = {
  id: 1,
  nama_madrasah: 'MTs Nurul Jamil Bombana',
  tahun_ajaran: '2026/2027',
  logo_base64: '',
};

// ============================================================================
// Pure Helpers (SHA-256, IDs, Firestore Native Map Conversions)
// ============================================================================
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computeCredHash(nisn: string, password: string): Promise<string> {
  return sha256Hex(`${nisn.trim()}:${password.trim()}`);
}

export function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function generateExamToken6(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(6);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => chars[b % chars.length]).join('');
}

function tsToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'number') return val;
  if (val && typeof val === 'object' && 'seconds' in val) {
    return Number((val as { seconds: number }).seconds) * 1000;
  }
  return Date.now();
}

function stripUndefined<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj;
  if (Array.isArray(obj)) {
    return obj.map((v) => stripUndefined(v)).filter((v) => v !== undefined) as unknown as T;
  }
  if (typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return obj;
}

function wrapOpsiMap(opsiJson: string | undefined): Record<string, unknown> {
  const parsed = safeJsonParse<unknown>(opsiJson, []);
  if (Array.isArray(parsed)) {
    return { items: stripUndefined(parsed) };
  }
  if (parsed && typeof parsed === 'object') {
    return stripUndefined(parsed as Record<string, unknown>);
  }
  return { items: [] };
}

function unwrapOpsiJson(opsiMap: unknown): string {
  if (!opsiMap || typeof opsiMap !== 'object') return '[]';
  const rec = opsiMap as Record<string, unknown>;
  if (Array.isArray(rec.items)) {
    return JSON.stringify(rec.items);
  }
  return JSON.stringify(rec);
}

function wrapKunciMap(tipe: TipeSoal, kunciJson: string | undefined): Record<string, unknown> {
  const parsed = safeJsonParse<unknown>(kunciJson, null);
  switch (tipe) {
    case 'PG':
      return { value: String(parsed ?? 'A').trim().toUpperCase() };
    case 'PGK':
      return {
        values: Array.isArray(parsed)
          ? parsed.map((x) => String(x).trim().toUpperCase()).filter(Boolean)
          : [],
      };
    case 'BS':
    case 'MENJODOHKAN':
      return {
        map:
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? stripUndefined(parsed as Record<string, string>)
            : {},
      };
    case 'URAIAN':
    default:
      return { text: String(parsed ?? '') };
  }
}

function unwrapKunciJson(tipe: TipeSoal, kunciMap: unknown): string {
  const rec = (kunciMap && typeof kunciMap === 'object' ? kunciMap : {}) as Record<string, unknown>;
  switch (tipe) {
    case 'PG':
      return JSON.stringify(String(rec.value ?? 'A'));
    case 'PGK':
      return JSON.stringify(Array.isArray(rec.values) ? rec.values : []);
    case 'BS':
    case 'MENJODOHKAN':
      return JSON.stringify(rec.map && typeof rec.map === 'object' ? rec.map : {});
    case 'URAIAN':
    default:
      return JSON.stringify(String(rec.text ?? ''));
  }
}

function mapDocToJadwal(id: string, data: Record<string, unknown>): JadwalUjian {
  return {
    id,
    nama_ujian: String(data.nama_ujian || ''),
    mapel: String(data.mapel || ''),
    kelas_target: String(data.kelas_target || 'SEMUA'),
    token: String(data.token || ''),
    durasi_menit: Number(data.durasi_menit || 90),
    acak_soal: Number(data.acak_soal || 0),
    acak_opsi: Number(data.acak_opsi || 0),
    status: (data.status as StatusJadwal) || 'nonaktif',
    created_at: tsToMs(data.createdAt),
    jumlah_soal: Number(data.jumlah_soal || 0),
  };
}

function mapDocToBankSoal(id: string, data: Record<string, unknown>): BankSoal {
  const tipe = (data.tipe_soal as TipeSoal) || 'PG';
  return {
    id,
    id_ujian: String(data.id_ujian || ''),
    nomor: Number(data.nomor || 1),
    tipe_soal: tipe,
    konten_html: String(data.konten_html || ''),
    gambar_url: data.gambar_url ? String(data.gambar_url) : null,
    opsi_json: unwrapOpsiJson(data.opsi),
    kunci_json: unwrapKunciJson(tipe, data.kunci),
    bobot: Number(data.bobot || 1),
  };
}

function mapPublicItemToBankSoal(item: Record<string, unknown>): BankSoal {
  return {
    id: String(item.id || ''),
    id_ujian: String(item.id_ujian || ''),
    nomor: Number(item.nomor || 1),
    tipe_soal: (item.tipe_soal as TipeSoal) || 'PG',
    konten_html: String(item.konten_html || ''),
    gambar_url: item.gambar_url ? String(item.gambar_url) : null,
    opsi_json: unwrapOpsiJson(item.opsi),
    bobot: Number(item.bobot || 1),
  };
}

function mapDocToUserSiswa(id: string, data: Record<string, unknown>): UserSiswa {
  return {
    id,
    nisn: String(data.nisn || id),
    nama: String(data.nama || ''),
    kelas: String(data.kelas || ''),
    password: String(data.password || ''),
    status_login: Number(data.status_login || 0),
    updated_at: tsToMs(data.updatedAt),
  };
}

// ============================================================================
// 1. Public Branding Config
// ============================================================================
const PENGATURAN_CACHE_KEY = 'cbt_pengaturan_cache_v1';
const PENGATURAN_CACHE_TTL_MS = 30 * 60 * 1000; // 30 menit single-read cache

export async function getPublicPengaturan(forceRefresh = false): Promise<PengaturanMadrasah> {
  if (!forceRefresh) {
    try {
      const raw = sessionStorage.getItem(PENGATURAN_CACHE_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as { ts: number; data: PengaturanMadrasah };
        if (cached?.data && Date.now() - cached.ts < PENGATURAN_CACHE_TTL_MS) {
          return cached.data;
        }
      }
    } catch {
      // ignore storage read error
    }
  }

  try {
    const snap = await getDoc(doc(db, 'pengaturan_madrasah', 'config'));
    const result: PengaturanMadrasah = !snap.exists()
      ? DEFAULT_PENGATURAN
      : {
          id: 1,
          nama_madrasah: String(snap.data().nama_madrasah || DEFAULT_PENGATURAN.nama_madrasah),
          tahun_ajaran: String(snap.data().tahun_ajaran || DEFAULT_PENGATURAN.tahun_ajaran),
          logo_base64: String(snap.data().logo_base64 || ''),
        };
    try {
      sessionStorage.setItem(
        PENGATURAN_CACHE_KEY,
        JSON.stringify({ ts: Date.now(), data: result })
      );
    } catch {
      // ignore storage quota error
    }
    return result;
  } catch {
    return DEFAULT_PENGATURAN;
  }
}

export async function updatePengaturanMadrasah(input: {
  nama_madrasah: string;
  tahun_ajaran: string;
  logo_base64: string;
}): Promise<PengaturanMadrasah> {
  const path = 'pengaturan_madrasah/config';
  try {
    const payload = {
      nama_madrasah: input.nama_madrasah.trim().slice(0, 120),
      tahun_ajaran: input.tahun_ajaran.trim().slice(0, 32),
      logo_base64: (input.logo_base64 || '').slice(0, 350000),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'pengaturan_madrasah', 'config'), payload);
    const updated: PengaturanMadrasah = {
      id: 1,
      nama_madrasah: payload.nama_madrasah,
      tahun_ajaran: payload.tahun_ajaran,
      logo_base64: payload.logo_base64,
    };
    try {
      sessionStorage.setItem(
        PENGATURAN_CACHE_KEY,
        JSON.stringify({ ts: Date.now(), data: updated })
      );
    } catch {
      // ignore
    }
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ============================================================================
// 2. Proktor / Admin Verification & First-Time MTsN 3 Bombana Seeding
// ============================================================================
export async function verifyAndBootstrapAdmin(user: User): Promise<AdminUser | null> {
  const email = (user.email || '').trim().toLowerCase();
  if (!email || !user.emailVerified) return null;

  const isBootstrappedSuper = email === SUPER_ADMIN_EMAIL;
  const adminRef = doc(db, 'admins', email);

  try {
    const snap = await getDoc(adminRef);
    let adminUser: AdminUser | null = null;

    if (snap.exists()) {
      const d = snap.data();
      adminUser = {
        email: String(d.email || email),
        nama: String(d.nama || user.displayName || 'Proktor Madrasah'),
        role: (d.role as AdminRole) || 'proktor',
        created_at: tsToMs(d.createdAt),
      };
    } else if (isBootstrappedSuper) {
      const nama = (user.displayName || 'Super Admin MTs Nurul Jamil Bombana').trim().slice(0, 120);
      await setDoc(adminRef, {
        email,
        nama: nama.length >= 2 ? nama : 'Super Admin',
        role: 'super_admin',
        createdAt: serverTimestamp(),
      });
      adminUser = {
        email,
        nama: nama.length >= 2 ? nama : 'Super Admin',
        role: 'super_admin',
        created_at: Date.now(),
      };
    }

    if (adminUser) {
      await ensureInitialSeedData();
    }
    return adminUser;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `admins/${email}`);
  }
}

async function ensureInitialSeedData(): Promise<void> {
  // 1. Ensure pengaturan_madrasah/config exists
  const cfgRef = doc(db, 'pengaturan_madrasah', 'config');
  const cfgSnap = await getDoc(cfgRef);
  if (!cfgSnap.exists()) {
    await setDoc(cfgRef, {
      nama_madrasah: 'MTs Nurul Jamil Bombana',
      tahun_ajaran: '2026/2027',
      logo_base64: '',
      updatedAt: serverTimestamp(),
    });
  }

  // 2. Check if jadwal_ujian is already populated
  const existingJadwal = await getDocs(query(collection(db, 'jadwal_ujian'), limit(1)));
  if (!existingJadwal.empty) return;

  // Step A: Create schedules & token lookups first (so bank_soal exists() check succeeds)
  const batchA = writeBatch(db);
  batchA.set(doc(db, 'jadwal_ujian', 'jadwal_mtk_9'), {
    nama_ujian: 'Asesmen Madrasah — Matematika',
    mapel: 'Matematika',
    kelas_target: 'IX',
    token: 'M3B926',
    durasi_menit: 90,
    acak_soal: 1,
    acak_opsi: 1,
    status: 'aktif',
    jumlah_soal: 5,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batchA.set(doc(db, 'token_lookup', 'M3B926'), {
    jadwalId: 'jadwal_mtk_9',
    status: 'aktif',
    updatedAt: serverTimestamp(),
  });

  batchA.set(doc(db, 'jadwal_ujian', 'jadwal_pai_9'), {
    nama_ujian: 'Asesmen Madrasah — Bahasa Arab & Fikih',
    mapel: 'Bahasa Arab & Fikih',
    kelas_target: 'IX',
    token: 'ARB309',
    durasi_menit: 60,
    acak_soal: 0,
    acak_opsi: 1,
    status: 'aktif',
    jumlah_soal: 2,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batchA.set(doc(db, 'token_lookup', 'ARB309'), {
    jadwalId: 'jadwal_pai_9',
    status: 'aktif',
    updatedAt: serverTimestamp(),
  });
  await batchA.commit();

  // Step B: Seed 5 AKMI Math questions + 2 Arabic/Fikih questions + public packets
  const mtkQuestions: Array<{
    id: string;
    nomor: number;
    tipe_soal: TipeSoal;
    konten_html: string;
    opsi: Record<string, unknown>;
    kunci: Record<string, unknown>;
    bobot: number;
  }> = [
    {
      id: 'soal_mtk_1',
      nomor: 1,
      tipe_soal: 'PG',
      konten_html:
        '<p>Sebuah taman berbentuk segitiga siku-siku memiliki panjang sisi tegak $a = 6\\text{ m}$ dan $b = 8\\text{ m}$. Panjang sisi miring $c = \\sqrt{a^2 + b^2}$ taman tersebut adalah…</p>',
      opsi: {
        items: [
          { kode: 'A', teks: '$9\\text{ meter}$' },
          { kode: 'B', teks: '$10\\text{ meter}$' },
          { kode: 'C', teks: '$12\\text{ meter}$' },
          { kode: 'D', teks: '$14\\text{ meter}$' },
        ],
      },
      kunci: { value: 'B' },
      bobot: 2,
    },
    {
      id: 'soal_mtk_2',
      nomor: 2,
      tipe_soal: 'PGK',
      konten_html:
        '<p>Diberikan fungsi kuadrat $f(x) = x^2 - 5x + 6$. Pilihlah <strong>semua</strong> pernyataan yang bernilai benar mengenai grafik fungsi tersebut!</p>',
      opsi: {
        items: [
          { kode: 'A', teks: 'Memotong sumbu-$x$ di titik $(2, 0)$ dan $(3, 0)$' },
          { kode: 'B', teks: 'Grafik parabola terbuka ke bawah' },
          { kode: 'C', teks: 'Memotong sumbu-$y$ di titik $(0, 6)$' },
          { kode: 'D', teks: 'Sumbu simetri berada pada $x = -2.5$' },
        ],
      },
      kunci: { values: ['A', 'C'] },
      bobot: 3,
    },
    {
      id: 'soal_mtk_3',
      nomor: 3,
      tipe_soal: 'BS',
      konten_html:
        '<p>Tentukan apakah setiap pernyataan terkait bilangan berpangkat dan bentuk akar berikut <strong>Benar</strong> atau <strong>Salah</strong>!</p>',
      opsi: {
        items: [
          { id: 'p1', pernyataan: 'Nilai dari $2^3 \\times 2^4$ sama dengan $2^7 = 128$.' },
          { id: 'p2', pernyataan: 'Nilai dari $\\sqrt{16 + 9}$ sama dengan $\\sqrt{16} + \\sqrt{9} = 7$.' },
          { id: 'p3', pernyataan: 'Untuk setiap $a \\neq 0$, berlaku $a^0 = 1$.' },
        ],
      },
      kunci: { map: { p1: 'B', p2: 'S', p3: 'B' } },
      bobot: 3,
    },
    {
      id: 'soal_mtk_4',
      nomor: 4,
      tipe_soal: 'MENJODOHKAN',
      konten_html:
        '<p>Pasangkan bangun ruang sisi lengkung di kolom kiri dengan rumus volumenya yang tepat di kolom kanan!</p>',
      opsi: {
        premis: [
          { id: 'm1', teks: 'Tabung berjari-jari $r$ dan tinggi $t$' },
          { id: 'm2', teks: 'Kerucut berjari-jari $r$ dan tinggi $t$' },
          { id: 'm3', teks: 'Bola berjari-jari $r$' },
        ],
        respon: [
          { id: 'r1', teks: '$V = \\frac{1}{3}\\pi r^2 t$' },
          { id: 'r2', teks: '$V = \\pi r^2 t$' },
          { id: 'r3', teks: '$V = \\frac{4}{3}\\pi r^3$' },
        ],
      },
      kunci: { map: { m1: 'r2', m2: 'r1', m3: 'r3' } },
      bobot: 4,
    },
    {
      id: 'soal_mtk_5',
      nomor: 5,
      tipe_soal: 'URAIAN',
      konten_html:
        '<p>Sebuah tangki air berbentuk tabung memiliki diameter $140\\text{ cm}$ dan tinggi $100\\text{ cm}$. Hitunglah volume maksimum air (dalam liter) yang dapat ditampung tangki tersebut! Gunakan $\\pi = \\frac{22}{7}$ dan tuliskan langkah perhitungannya.</p>',
      opsi: { placeholder: 'Tuliskan langkah perhitungan lengkap beserta satuan liter...' },
      kunci: {
        text: 'r = 70 cm = 7 dm, t = 100 cm = 10 dm. V = (22/7) * 7 * 7 * 10 = 1.540 dm^3 = 1.540 liter.',
      },
      bobot: 5,
    },
  ];

  const paiQuestions: Array<{
    id: string;
    nomor: number;
    tipe_soal: TipeSoal;
    konten_html: string;
    opsi: Record<string, unknown>;
    kunci: Record<string, unknown>;
    bobot: number;
  }> = [
    {
      id: 'soal_pai_1',
      nomor: 1,
      tipe_soal: 'PG',
      konten_html:
        '<p>Perhatikan potongan ayat Al-Qur’an berikut:</p><p dir="rtl" class="arabic-text">إِنَّ مَعَ الْعُسْرِ يُسْرًا</p><p>Makna yang tepat dari ayat di atas adalah…</p>',
      opsi: {
        items: [
          { kode: 'A', teks: 'Sesungguhnya bersama kesulitan ada kemudahan' },
          { kode: 'B', teks: 'Sesungguhnya shalat mencegah perbuatan keji' },
          { kode: 'C', teks: 'Sesungguhnya Allah menyukai orang-orang yang sabar' },
          { kode: 'D', teks: 'Sesungguhnya amal itu tergantung pada niatnya' },
        ],
      },
      kunci: { value: 'A' },
      bobot: 5,
    },
    {
      id: 'soal_pai_2',
      nomor: 2,
      tipe_soal: 'URAIAN',
      konten_html:
        '<p>Terjemahkan kalimat bahasa Arab berikut ke dalam bahasa Indonesia yang baik dan benar:</p><p dir="rtl" class="arabic-text">طَلَبُ الْعِلْمِ فَرِيضَةٌ عَلَى كُلِّ مُسْلِمٍ</p>',
      opsi: { placeholder: 'Tuliskan terjemahan kalimat di atas...' },
      kunci: { text: 'Menuntut ilmu itu wajib atas setiap muslim.' },
      bobot: 5,
    },
  ];

  const batchB = writeBatch(db);
  for (const q of mtkQuestions) {
    batchB.set(doc(db, 'bank_soal', q.id), {
      id_ujian: 'jadwal_mtk_9',
      nomor: q.nomor,
      tipe_soal: q.tipe_soal,
      konten_html: q.konten_html,
      gambar_url: '',
      opsi: q.opsi,
      kunci: q.kunci,
      bobot: q.bobot,
      updatedAt: serverTimestamp(),
    });
  }
  for (const q of paiQuestions) {
    batchB.set(doc(db, 'bank_soal', q.id), {
      id_ujian: 'jadwal_pai_9',
      nomor: q.nomor,
      tipe_soal: q.tipe_soal,
      konten_html: q.konten_html,
      gambar_url: '',
      opsi: q.opsi,
      kunci: q.kunci,
      bobot: q.bobot,
      updatedAt: serverTimestamp(),
    });
  }

  batchB.set(doc(db, 'paket_soal_publik', 'jadwal_mtk_9'), {
    id_ujian: 'jadwal_mtk_9',
    status: 'aktif',
    items: mtkQuestions.map((q) => ({
      id: q.id,
      id_ujian: 'jadwal_mtk_9',
      nomor: q.nomor,
      tipe_soal: q.tipe_soal,
      konten_html: q.konten_html,
      gambar_url: '',
      opsi: q.opsi,
      bobot: q.bobot,
    })),
    updatedAt: serverTimestamp(),
  });

  batchB.set(doc(db, 'paket_soal_publik', 'jadwal_pai_9'), {
    id_ujian: 'jadwal_pai_9',
    status: 'aktif',
    items: paiQuestions.map((q) => ({
      id: q.id,
      id_ujian: 'jadwal_pai_9',
      nomor: q.nomor,
      tipe_soal: q.tipe_soal,
      konten_html: q.konten_html,
      gambar_url: '',
      opsi: q.opsi,
      bobot: q.bobot,
    })),
    updatedAt: serverTimestamp(),
  });
  await batchB.commit();

  // Step C: Seed 8 MTsN 3 Bombana sample students + auth lookups + 2 sample attempts
  const seedStudents = [
    { nisn: '0091234501', nama: 'Ahmad Fauzan Pratama', kelas: 'IX-A', password: 'mtsn01' },
    { nisn: '0091234502', nama: 'Siti Nurhaliza Rahma', kelas: 'IX-A', password: 'mtsn02' },
    { nisn: '0091234503', nama: 'Muhammad Rifqi Hidayat', kelas: 'IX-A', password: 'mtsn03' },
    { nisn: '0091234504', nama: 'Aisyah Azzahra Putri', kelas: 'IX-A', password: 'mtsn04' },
    { nisn: '0091234505', nama: 'Fadli Ramadhan', kelas: 'IX-B', password: 'mtsn05' },
    { nisn: '0091234506', nama: 'Nurul Hikmah Syarif', kelas: 'IX-B', password: 'mtsn06' },
    { nisn: '0091234507', nama: 'Zulkifli Mahendra', kelas: 'IX-B', password: 'mtsn07' },
    { nisn: '0091234508', nama: 'Salma Khairunnisa', kelas: 'IX-B', password: 'mtsn08' },
  ];

  const batchC = writeBatch(db);
  for (const s of seedStudents) {
    const credHash = await computeCredHash(s.nisn, s.password);
    batchC.set(doc(db, 'users_siswa', s.nisn), {
      nisn: s.nisn,
      nama: s.nama,
      kelas: s.kelas,
      password: s.password,
      credHash,
      status_login: s.nisn === '0091234502' ? 1 : 0,
      updatedAt: serverTimestamp(),
    });
    batchC.set(doc(db, 'siswa_auth_lookup', credHash), {
      nisn: s.nisn,
      nama: s.nama,
      kelas: s.kelas,
      updatedAt: serverTimestamp(),
    });
  }

  // Sample completed attempt (0091234503) for Koreksi Uraian, Analisis Butir, Rekap Nilai
  batchC.set(doc(db, 'jawaban_siswa', 'jadwal_mtk_9_0091234503'), {
    id_ujian: 'jadwal_mtk_9',
    nisn: '0091234503',
    nama: 'Muhammad Rifqi Hidayat',
    kelas: 'IX-A',
    ownerUid: 'seed_sample_uid_1',
    jawaban: {
      soal_mtk_1: 'B',
      soal_mtk_2: ['A', 'C'],
      soal_mtk_3: { p1: 'B', p2: 'S', p3: 'B' },
      soal_mtk_4: { m1: 'r2', m2: 'r1', m3: 'r3' },
      soal_mtk_5: 'r = 70 cm = 7 dm, t = 10 dm. V = 22/7 x 7 x 7 x 10 = 1.540 liter.',
    },
    ragu: {},
    sisa_waktu_detik: 2140,
    pelanggaran_tab: 0,
    status_ujian: 'selesai',
    nilai_objektif: 70.59,
    skor_uraian: { soal_mtk_5: 5 },
    nilai_akhir: 100,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Sample locked attempt (0091234502) so Proktor can test "Buka Kunci & Reset" immediately
  batchC.set(doc(db, 'jawaban_siswa', 'jadwal_mtk_9_0091234502'), {
    id_ujian: 'jadwal_mtk_9',
    nisn: '0091234502',
    nama: 'Siti Nurhaliza Rahma',
    kelas: 'IX-A',
    ownerUid: 'seed_sample_uid_2',
    jawaban: {
      soal_mtk_1: 'B',
      soal_mtk_2: ['A'],
    },
    ragu: { soal_mtk_2: true },
    sisa_waktu_detik: 3820,
    pelanggaran_tab: 3,
    status_ujian: 'terkunci',
    nilai_objektif: 0,
    skor_uraian: {},
    nilai_akhir: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await batchC.commit();
}

// ============================================================================
// 3. Student Login, Exam Sync, Submit & Unlock Check
// ============================================================================
export async function loginStudentWithFirestore(
  user: User,
  rawNisn: string,
  rawPassword: string,
  rawToken: string
): Promise<StudentSessionPayload> {
  if (!user.emailVerified) {
    throw new Error('Akun Google belum terverifikasi. Gunakan akun Google yang valid.');
  }

  const nisn = rawNisn.trim();
  const password = rawPassword.trim();
  const token = rawToken.trim().toUpperCase();

  if (!/^[a-zA-Z0-9_-]{4,32}$/.test(nisn)) {
    throw new Error('Format NISN tidak valid (4–32 karakter huruf/angka).');
  }
  if (password.length < 3) {
    throw new Error('Password kartu ujian minimal 3 karakter.');
  }
  if (!/^[A-Z0-9]{6}$/.test(token)) {
    throw new Error('Token ujian harus terdiri dari tepat 6 huruf/angka.');
  }

  // 1. Verify student credentials via split collection (get-only, zero list)
  const credHash = await computeCredHash(nisn, password);
  const authSnap = await getDoc(doc(db, 'siswa_auth_lookup', credHash));
  if (!authSnap.exists()) {
    throw new Error('NISN atau Password kartu ujian tidak sesuai.');
  }
  const authData = authSnap.data();
  const siswa = {
    id: String(authData.nisn),
    nisn: String(authData.nisn),
    nama: String(authData.nama),
    kelas: String(authData.kelas),
  };

  // 2. Verify exam token via split collection (get-only)
  const tokenSnap = await getDoc(doc(db, 'token_lookup', token));
  if (!tokenSnap.exists()) {
    throw new Error('Token ujian tidak ditemukan. Periksa kembali token 6 karakter dari Proktor.');
  }
  const tokenData = tokenSnap.data();
  if (tokenData.status !== 'aktif') {
    throw new Error('Jadwal ujian untuk token ini belum diaktifkan atau sudah selesai.');
  }
  const jadwalId = String(tokenData.jadwalId);

  // 3. Load schedule & verify class target
  const jadwalSnap = await getDoc(doc(db, 'jadwal_ujian', jadwalId));
  if (!jadwalSnap.exists()) {
    throw new Error('Data jadwal ujian tidak ditemukan.');
  }
  const jadwal = mapDocToJadwal(jadwalSnap.id, jadwalSnap.data());
  if (jadwal.status !== 'aktif') {
    throw new Error('Ujian saat ini tidak berstatus aktif.');
  }
  if (!kelasMatchesTarget(siswa.kelas, jadwal.kelas_target)) {
    throw new Error(
      `Kelas Anda (${siswa.kelas}) tidak termasuk target ujian ini (Target: ${jadwal.kelas_target}).`
    );
  }

  // 4. Load public exam questions packet (1 Firestore read, zero answer keys)
  const paketSnap = await getDoc(doc(db, 'paket_soal_publik', jadwalId));
  const rawItems = paketSnap.exists() ? (paketSnap.data().items as Record<string, unknown>[]) || [] : [];
  const soal = rawItems.map(mapPublicItemToBankSoal).sort((a, b) => a.nomor - b.nomor);
  if (soal.length === 0) {
    throw new Error('Paket soal untuk jadwal ujian ini masih kosong. Hubungi Proktor.');
  }

  // 5. Enforce 1-Account = 1-Device Lock on jawaban_siswa/{jadwalId_nisn}
  const attemptId = `${jadwalId}_${siswa.nisn}`;
  const attemptRef = doc(db, 'jawaban_siswa', attemptId);

  let attemptSnap;
  try {
    attemptSnap = await getDoc(attemptRef);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('insufficient')) {
      throw new Error(
        'Akun NISN ini sedang aktif di perangkat atau akun Google lain. Hubungi Proktor ruangan untuk melakukan Buka Kunci & Reset Login.'
      );
    }
    handleFirestoreError(err, OperationType.GET, `jawaban_siswa/${attemptId}`);
  }

  if (!attemptSnap.exists()) {
    try {
      await setDoc(attemptRef, {
        id_ujian: jadwalId,
        nisn: siswa.nisn,
        nama: siswa.nama,
        kelas: siswa.kelas,
        ownerUid: user.uid,
        jawaban: {},
        ragu: {},
        sisa_waktu_detik: jadwal.durasi_menit * 60,
        pelanggaran_tab: 0,
        status_ujian: 'berlangsung',
        nilai_objektif: 0,
        skor_uraian: {},
        nilai_akhir: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `jawaban_siswa/${attemptId}`);
    }

    return {
      token: user.uid,
      siswa,
      jadwal,
      soal,
      progress: {
        jawaban: {},
        ragu: {},
        sisa_waktu_detik: jadwal.durasi_menit * 60,
        pelanggaran_tab: 0,
        status_ujian: 'berlangsung',
      },
    };
  }

  const attempt = attemptSnap.data();
  const statusUjian = (attempt.status_ujian as StatusUjian) || 'berlangsung';
  if (statusUjian === 'selesai') {
    throw new Error('Anda sudah mengumpulkan ujian ini dan tidak dapat masuk kembali.');
  }

  const existingOwner = String(attempt.ownerUid || '');
  if (existingOwner && existingOwner !== user.uid) {
    throw new Error(
      'Akun NISN ini sedang aktif di perangkat atau akun Google lain. Hubungi Proktor ruangan untuk Reset Login.'
    );
  }

  // If Proktor reset device lock (ownerUid == ''), claim session on this device
  if (!existingOwner && statusUjian === 'berlangsung') {
    try {
      await updateDoc(attemptRef, {
        ownerUid: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `jawaban_siswa/${attemptId}`);
    }
  }

  return {
    token: user.uid,
    siswa,
    jadwal,
    soal,
    progress: {
      jawaban: (attempt.jawaban as Record<string, unknown>) || {},
      ragu: (attempt.ragu as Record<string, boolean>) || {},
      sisa_waktu_detik: Number(attempt.sisa_waktu_detik ?? jadwal.durasi_menit * 60),
      pelanggaran_tab: Number(attempt.pelanggaran_tab ?? 0),
      status_ujian: statusUjian,
      nilai_objektif: Number(attempt.nilai_objektif ?? 0),
      nilai_akhir: Number(attempt.nilai_akhir ?? 0),
    },
  };
}

export async function syncStudentExam(params: {
  jadwalId: string;
  nisn: string;
  jawaban: Record<string, unknown>;
  ragu: Record<string, boolean>;
  sisa_waktu_detik: number;
  pelanggaran_tab: number;
  status_ujian: StatusUjian;
}): Promise<{ status_ujian: StatusUjian; pelanggaran_tab: number }> {
  const attemptId = `${params.jadwalId}_${params.nisn}`;
  const attemptRef = doc(db, 'jawaban_siswa', attemptId);
  const clampedTime = Math.max(0, Math.min(86400, Math.floor(params.sisa_waktu_detik)));
  const clampedViolations = Math.max(0, Math.min(20, Math.floor(params.pelanggaran_tab)));

  try {
    await updateDoc(attemptRef, {
      jawaban: stripUndefined(params.jawaban),
      ragu: stripUndefined(params.ragu),
      sisa_waktu_detik: clampedTime,
      pelanggaran_tab: clampedViolations,
      status_ujian: params.status_ujian,
      updatedAt: serverTimestamp(),
    });
    return {
      status_ujian: params.status_ujian,
      pelanggaran_tab: clampedViolations,
    };
  } catch (err) {
    // Re-read status in case Proktor force-finished or locked the student
    try {
      const snap = await getDoc(attemptRef);
      if (snap.exists()) {
        const d = snap.data();
        return {
          status_ujian: (d.status_ujian as StatusUjian) || params.status_ujian,
          pelanggaran_tab: Number(d.pelanggaran_tab ?? clampedViolations),
        };
      }
    } catch {
      // ignore fallback error
    }
    throw err;
  }
}

export async function submitStudentExam(params: {
  jadwalId: string;
  nisn: string;
  jawaban: Record<string, unknown>;
  ragu: Record<string, boolean>;
  sisa_waktu_detik: number;
  pelanggaran_tab: number;
  soalList: BankSoal[];
}): Promise<{
  terjawab: number;
  total_soal: number;
  has_uraian: boolean;
}> {
  const attemptId = `${params.jadwalId}_${params.nisn}`;
  const attemptRef = doc(db, 'jawaban_siswa', attemptId);
  const clampedTime = Math.max(0, Math.min(86400, Math.floor(params.sisa_waktu_detik)));
  const clampedViolations = Math.max(0, Math.min(20, Math.floor(params.pelanggaran_tab)));

  try {
    await updateDoc(attemptRef, {
      jawaban: stripUndefined(params.jawaban),
      ragu: stripUndefined(params.ragu),
      sisa_waktu_detik: clampedTime,
      pelanggaran_tab: clampedViolations,
      status_ujian: 'selesai',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `jawaban_siswa/${attemptId}`);
  }

  const validIds = new Set(params.soalList.map((s) => s.id));
  return {
    terjawab: countAnsweredQuestions(params.jawaban, validIds),
    total_soal: params.soalList.length,
    has_uraian: params.soalList.some((s) => s.tipe_soal === 'URAIAN'),
  };
}

export async function getStudentAttemptStatus(
  jadwalId: string,
  nisn: string,
  uid: string
): Promise<{ status_ujian: StatusUjian; pelanggaran_tab: number; sisa_waktu_detik: number }> {
  const attemptId = `${jadwalId}_${nisn}`;
  const attemptRef = doc(db, 'jawaban_siswa', attemptId);
  const snap = await getDoc(attemptRef);
  if (!snap.exists()) {
    throw new Error('Sesi ujian tidak ditemukan.');
  }
  const d = snap.data();
  const status = (d.status_ujian as StatusUjian) || 'berlangsung';
  const ownerUid = String(d.ownerUid || '');

  // If Proktor unlocked and reset device lock, re-claim cleanly on this device
  if (status === 'berlangsung' && ownerUid === '') {
    await updateDoc(attemptRef, {
      ownerUid: uid,
      updatedAt: serverTimestamp(),
    });
  }
  return {
    status_ujian: status,
    pelanggaran_tab: Number(d.pelanggaran_tab ?? 0),
    sisa_waktu_detik: Number(d.sisa_waktu_detik ?? 0),
  };
}

// ============================================================================
// 4. Proktor: Jadwal Ujian & Token CRUD
// ============================================================================
export async function listJadwalUjian(): Promise<JadwalUjian[]> {
  try {
    const snap = await getDocs(collection(db, 'jadwal_ujian'));
    return snap.docs
      .map((d) => mapDocToJadwal(d.id, d.data()))
      .sort((a, b) => b.created_at - a.created_at);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'jadwal_ujian');
  }
}

export async function createJadwalUjian(input: {
  nama_ujian: string;
  mapel: string;
  kelas_target: string;
  token?: string;
  durasi_menit: number;
  acak_soal: number;
  acak_opsi: number;
  status: StatusJadwal;
}): Promise<JadwalUjian> {
  const id = generateDocId('jadwal');
  const rawToken = (input.token || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const token = rawToken.length === 6 ? rawToken : generateExamToken6();

  try {
    // Ensure token isn't colliding with another schedule
    const tokSnap = await getDoc(doc(db, 'token_lookup', token));
    if (tokSnap.exists()) {
      throw new Error(`Token ${token} sudah digunakan oleh jadwal lain. Kosongkan untuk acak otomatis.`);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'jadwal_ujian', id), {
      nama_ujian: input.nama_ujian.trim().slice(0, 160),
      mapel: input.mapel.trim().slice(0, 120),
      kelas_target: input.kelas_target.trim().slice(0, 64),
      token,
      durasi_menit: Math.max(5, Math.min(360, Math.floor(Number(input.durasi_menit) || 90))),
      acak_soal: input.acak_soal ? 1 : 0,
      acak_opsi: input.acak_opsi ? 1 : 0,
      status: input.status,
      jumlah_soal: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'token_lookup', token), {
      jadwalId: id,
      status: input.status,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'paket_soal_publik', id), {
      id_ujian: id,
      status: input.status,
      items: [],
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return {
      id,
      nama_ujian: input.nama_ujian.trim(),
      mapel: input.mapel.trim(),
      kelas_target: input.kelas_target.trim(),
      token,
      durasi_menit: Number(input.durasi_menit) || 90,
      acak_soal: input.acak_soal ? 1 : 0,
      acak_opsi: input.acak_opsi ? 1 : 0,
      status: input.status,
      created_at: Date.now(),
      jumlah_soal: 0,
    };
  } catch (err) {
    if (err instanceof Error && err.message.includes('Token ')) throw err;
    handleFirestoreError(err, OperationType.CREATE, `jadwal_ujian/${id}`);
  }
}

export async function updateJadwalUjian(
  id: string,
  patch: Partial<{
    nama_ujian: string;
    mapel: string;
    kelas_target: string;
    token: string;
    durasi_menit: number;
    acak_soal: number;
    acak_opsi: number;
    status: StatusJadwal;
  }>
): Promise<void> {
  const ref = doc(db, 'jadwal_ujian', id);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Jadwal ujian tidak ditemukan.');
    const cur = snap.data();

    const oldToken = String(cur.token || '');
    const rawNew = patch.token !== undefined ? patch.token.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') : oldToken;
    const nextToken = rawNew.length === 6 ? rawNew : oldToken || generateExamToken6();
    const nextStatus = patch.status ?? (cur.status as StatusJadwal);

    if (nextToken !== oldToken) {
      const collision = await getDoc(doc(db, 'token_lookup', nextToken));
      if (collision.exists() && collision.data().jadwalId !== id) {
        throw new Error(`Token ${nextToken} sudah digunakan jadwal lain.`);
      }
    }

    const batch = writeBatch(db);
    batch.update(ref, {
      nama_ujian: (patch.nama_ujian ?? String(cur.nama_ujian)).trim().slice(0, 160),
      mapel: (patch.mapel ?? String(cur.mapel)).trim().slice(0, 120),
      kelas_target: (patch.kelas_target ?? String(cur.kelas_target)).trim().slice(0, 64),
      token: nextToken,
      durasi_menit: Math.max(
        5,
        Math.min(360, Math.floor(Number(patch.durasi_menit ?? cur.durasi_menit) || 90))
      ),
      acak_soal: (patch.acak_soal ?? cur.acak_soal) ? 1 : 0,
      acak_opsi: (patch.acak_opsi ?? cur.acak_opsi) ? 1 : 0,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    if (oldToken && oldToken !== nextToken) {
      batch.delete(doc(db, 'token_lookup', oldToken));
    }
    batch.set(doc(db, 'token_lookup', nextToken), {
      jadwalId: id,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });

    const paketRef = doc(db, 'paket_soal_publik', id);
    const paketSnap = await getDoc(paketRef);
    if (paketSnap.exists()) {
      batch.update(paketRef, {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(paketRef, {
        id_ujian: id,
        status: nextStatus,
        items: [],
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (err) {
    if (err instanceof Error && err.message.includes('Token ')) throw err;
    handleFirestoreError(err, OperationType.UPDATE, `jadwal_ujian/${id}`);
  }
}

export async function regenerateJadwalToken(id: string): Promise<string> {
  const newToken = generateExamToken6();
  await updateJadwalUjian(id, { token: newToken });
  return newToken;
}

export async function deleteJadwalUjian(id: string): Promise<void> {
  try {
    const jadwalSnap = await getDoc(doc(db, 'jadwal_ujian', id));
    const oldToken = jadwalSnap.exists() ? String(jadwalSnap.data().token || '') : '';

    // Delete associated bank_soal and jawaban_siswa
    const [soalSnap, jawSnap] = await Promise.all([
      getDocs(query(collection(db, 'bank_soal'), where('id_ujian', '==', id))),
      getDocs(query(collection(db, 'jawaban_siswa'), where('id_ujian', '==', id))),
    ]);

    const batch = writeBatch(db);
    soalSnap.docs.forEach((d) => batch.delete(d.ref));
    jawSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, 'paket_soal_publik', id));
    if (oldToken) batch.delete(doc(db, 'token_lookup', oldToken));
    batch.delete(doc(db, 'jadwal_ujian', id));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `jadwal_ujian/${id}`);
  }
}

// ============================================================================
// 5. Proktor: Bank Soal CRUD & Public Packet Sync
// ============================================================================
export async function listBankSoal(jadwalId: string): Promise<BankSoal[]> {
  try {
    const snap = await getDocs(
      query(collection(db, 'bank_soal'), where('id_ujian', '==', jadwalId))
    );
    return snap.docs
      .map((d) => mapDocToBankSoal(d.id, d.data()))
      .sort((a, b) => a.nomor - b.nomor);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bank_soal');
  }
}

async function syncPaketSoalPublik(jadwalId: string): Promise<void> {
  const [jadwalSnap, soalSnap] = await Promise.all([
    getDoc(doc(db, 'jadwal_ujian', jadwalId)),
    getDocs(query(collection(db, 'bank_soal'), where('id_ujian', '==', jadwalId))),
  ]);
  if (!jadwalSnap.exists()) return;

  const status = (jadwalSnap.data().status as StatusJadwal) || 'nonaktif';
  const sortedDocs = [...soalSnap.docs].sort(
    (a, b) => Number(a.data().nomor || 0) - Number(b.data().nomor || 0)
  );

  // Strip answer keys (`kunci`) completely when publishing to paket_soal_publik
  const publicItems = sortedDocs.slice(0, 100).map((d) => {
    const data = d.data();
    return {
      id: d.id,
      id_ujian: jadwalId,
      nomor: Number(data.nomor || 1),
      tipe_soal: String(data.tipe_soal || 'PG'),
      konten_html: String(data.konten_html || ''),
      gambar_url: String(data.gambar_url || ''),
      opsi: (data.opsi as Record<string, unknown>) || { items: [] },
      bobot: Number(data.bobot || 1),
    };
  });

  const batch = writeBatch(db);
  batch.set(doc(db, 'paket_soal_publik', jadwalId), {
    id_ujian: jadwalId,
    status,
    items: publicItems,
    updatedAt: serverTimestamp(),
  });
  batch.update(doc(db, 'jadwal_ujian', jadwalId), {
    jumlah_soal: sortedDocs.length,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function createBankSoal(input: {
  id_ujian: string;
  nomor: number;
  tipe_soal: TipeSoal;
  konten_html: string;
  gambar_url?: string | null;
  opsi_json: string;
  kunci_json: string;
  bobot: number;
}): Promise<string> {
  const id = generateDocId('soal');
  try {
    await setDoc(doc(db, 'bank_soal', id), {
      id_ujian: input.id_ujian,
      nomor: Math.max(1, Math.min(500, Math.floor(Number(input.nomor) || 1))),
      tipe_soal: input.tipe_soal,
      konten_html: input.konten_html.trim().slice(0, 50000),
      gambar_url: (input.gambar_url || '').slice(0, 450000),
      opsi: wrapOpsiMap(input.opsi_json),
      kunci: wrapKunciMap(input.tipe_soal, input.kunci_json),
      bobot: Math.max(0.5, Math.min(100, Number(input.bobot) || 1)),
      updatedAt: serverTimestamp(),
    });
    await syncPaketSoalPublik(input.id_ujian);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `bank_soal/${id}`);
  }
}

export async function updateBankSoal(
  id: string,
  input: {
    id_ujian: string;
    nomor: number;
    tipe_soal: TipeSoal;
    konten_html: string;
    gambar_url?: string | null;
    opsi_json: string;
    kunci_json: string;
    bobot: number;
  }
): Promise<void> {
  try {
    await updateDoc(doc(db, 'bank_soal', id), {
      nomor: Math.max(1, Math.min(500, Math.floor(Number(input.nomor) || 1))),
      tipe_soal: input.tipe_soal,
      konten_html: input.konten_html.trim().slice(0, 50000),
      gambar_url: (input.gambar_url || '').slice(0, 450000),
      opsi: wrapOpsiMap(input.opsi_json),
      kunci: wrapKunciMap(input.tipe_soal, input.kunci_json),
      bobot: Math.max(0.5, Math.min(100, Number(input.bobot) || 1)),
      updatedAt: serverTimestamp(),
    });
    await syncPaketSoalPublik(input.id_ujian);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bank_soal/${id}`);
  }
}

export async function bulkImportBankSoal(
  jadwalId: string,
  items: Partial<BankSoal>[]
): Promise<number> {
  try {
    const existing = await listBankSoal(jadwalId);
    let nextNo = (existing[existing.length - 1]?.nomor || 0) + 1;

    const batch = writeBatch(db);
    let inserted = 0;

    for (const item of items) {
      const konten = String(item.konten_html || '').trim();
      if (!konten) continue;
      const tipe = (item.tipe_soal as TipeSoal) || 'PG';
      const id = generateDocId('soal');
      batch.set(doc(db, 'bank_soal', id), {
        id_ujian: jadwalId,
        nomor: Math.max(1, Math.min(500, Number(item.nomor) || nextNo)),
        tipe_soal: tipe,
        konten_html: konten.slice(0, 50000),
        gambar_url: String(item.gambar_url || '').slice(0, 450000),
        opsi: wrapOpsiMap(item.opsi_json),
        kunci: wrapKunciMap(tipe, item.kunci_json),
        bobot: Math.max(0.5, Math.min(100, Number(item.bobot) || 2)),
        updatedAt: serverTimestamp(),
      });
      nextNo++;
      inserted++;
    }

    if (inserted > 0) {
      await batch.commit();
      await syncPaketSoalPublik(jadwalId);
    }
    return inserted;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bank_soal');
  }
}

export async function duplicateBankSoal(soal: BankSoal): Promise<void> {
  const existing = await listBankSoal(soal.id_ujian);
  const nextNo = (existing[existing.length - 1]?.nomor || 0) + 1;
  await createBankSoal({
    id_ujian: soal.id_ujian,
    nomor: nextNo,
    tipe_soal: soal.tipe_soal,
    konten_html: soal.konten_html,
    gambar_url: soal.gambar_url,
    opsi_json: soal.opsi_json,
    kunci_json: soal.kunci_json || '""',
    bobot: soal.bobot,
  });
}

export async function deleteBankSoal(soalId: string, jadwalId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'bank_soal', soalId));
    await syncPaketSoalPublik(jadwalId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `bank_soal/${soalId}`);
  }
}

export async function reorderBankSoal(jadwalId: string): Promise<void> {
  try {
    const list = await listBankSoal(jadwalId);
    const batch = writeBatch(db);
    list.forEach((s, idx) => {
      batch.update(doc(db, 'bank_soal', s.id), {
        nomor: idx + 1,
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    await syncPaketSoalPublik(jadwalId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'bank_soal');
  }
}

// ============================================================================
// 6. Proktor: Peserta CRUD & Reset Login (With 10-Min Memory Cache)
// ============================================================================
const PESERTA_CACHE_TTL_MS = 10 * 60 * 1000;
let cachedPesertaList: { data: UserSiswa[]; cachedAt: number } | null = null;

export function invalidatePesertaCache(): void {
  cachedPesertaList = null;
}

export async function listPeserta(forceRefresh = false): Promise<UserSiswa[]> {
  if (
    !forceRefresh &&
    cachedPesertaList &&
    Date.now() - cachedPesertaList.cachedAt < PESERTA_CACHE_TTL_MS
  ) {
    return cachedPesertaList.data;
  }
  try {
    const snap = await getDocs(collection(db, 'users_siswa'));
    const sorted = snap.docs
      .map((d) => mapDocToUserSiswa(d.id, d.data()))
      .sort((a, b) => a.kelas.localeCompare(b.kelas) || a.nama.localeCompare(b.nama));
    cachedPesertaList = { data: sorted, cachedAt: Date.now() };
    return sorted;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users_siswa');
  }
}

export async function savePeserta(input: {
  id?: string;
  nisn: string;
  nama: string;
  kelas: string;
  password: string;
}): Promise<void> {
  const nisn = input.nisn.trim();
  const nama = input.nama.trim().slice(0, 120);
  const kelas = input.kelas.trim().slice(0, 32);
  const password = input.password.trim().slice(0, 64);

  if (!/^[a-zA-Z0-9_-]{4,32}$/.test(nisn)) {
    throw new Error('NISN harus 4–32 karakter (huruf, angka, _ atau -).');
  }
  if (nama.length < 2) throw new Error('Nama peserta minimal 2 karakter.');
  if (password.length < 3) throw new Error('Password minimal 3 karakter.');

  const newCredHash = await computeCredHash(nisn, password);
  const batch = writeBatch(db);

  try {
    // Check if editing existing student (and possibly changed password or NISN)
    const oldId = input.id?.trim();
    let existingStatusLogin = 0;
    if (oldId) {
      const oldSnap = await getDoc(doc(db, 'users_siswa', oldId));
      if (oldSnap.exists()) {
        const oldData = oldSnap.data();
        existingStatusLogin = Number(oldData.status_login || 0);
        const oldHash = String(oldData.credHash || '');
        if (oldHash && oldHash !== newCredHash) {
          batch.delete(doc(db, 'siswa_auth_lookup', oldHash));
        }
        if (oldId !== nisn) {
          batch.delete(doc(db, 'users_siswa', oldId));
        }
      }
    } else {
      const dupSnap = await getDoc(doc(db, 'users_siswa', nisn));
      if (dupSnap.exists()) {
        const oldHash = String(dupSnap.data().credHash || '');
        if (oldHash && oldHash !== newCredHash) {
          batch.delete(doc(db, 'siswa_auth_lookup', oldHash));
        }
      }
    }

    batch.set(doc(db, 'users_siswa', nisn), {
      nisn,
      nama,
      kelas,
      password,
      credHash: newCredHash,
      status_login: existingStatusLogin,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'siswa_auth_lookup', newCredHash), {
      nisn,
      nama,
      kelas,
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    invalidatePesertaCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users_siswa/${nisn}`);
  }
}

export async function bulkImportPeserta(
  items: Partial<UserSiswa>[]
): Promise<number> {
  let count = 0;
  // Process in chunks of 100 (200 writes per batch, safely under Firestore 500-op batch limit)
  for (let i = 0; i < items.length; i += 100) {
    const chunk = items.slice(i, i + 100);
    const batch = writeBatch(db);
    for (const item of chunk) {
      const nisn = String(item.nisn || '').trim();
      const nama = String(item.nama || '').trim().slice(0, 120);
      const kelas = String(item.kelas || '').trim().slice(0, 32);
      const password = String(item.password || '').trim().slice(0, 64);
      if (!/^[a-zA-Z0-9_-]{4,32}$/.test(nisn) || nama.length < 2 || password.length < 3) {
        continue;
      }
      const credHash = await computeCredHash(nisn, password);
      batch.set(doc(db, 'users_siswa', nisn), {
        nisn,
        nama,
        kelas: kelas || 'IX-A',
        password,
        credHash,
        status_login: 0,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'siswa_auth_lookup', credHash), {
        nisn,
        nama,
        kelas: kelas || 'IX-A',
        updatedAt: serverTimestamp(),
      });
      count++;
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'users_siswa');
    }
  }
  invalidatePesertaCache();
  return count;
}

export async function resetPesertaLogin(nisn: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    const userRef = doc(db, 'users_siswa', nisn);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, {
        status_login: 0,
        updatedAt: serverTimestamp(),
      });
    }
    // Also clear ownerUid on any non-finished exam attempts for this student
    const attemptsSnap = await getDocs(
      query(collection(db, 'jawaban_siswa'), where('nisn', '==', nisn))
    );
    attemptsSnap.docs.forEach((d) => {
      if (d.data().status_ujian !== 'selesai') {
        batch.update(d.ref, {
          ownerUid: '',
          status_ujian: 'berlangsung',
          pelanggaran_tab: 0,
          updatedAt: serverTimestamp(),
        });
      }
    });
    await batch.commit();
    invalidatePesertaCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users_siswa/${nisn}`);
  }
}

export async function bulkResetPesertaLogin(nisnList: string[]): Promise<number> {
  if (nisnList.length === 0) return 0;
  const targetSet = new Set(nisnList);
  try {
    // Load all active attempts once (single list query) to minimize reads
    const attemptsSnap = await getDocs(collection(db, 'jawaban_siswa'));
    const ops: Array<() => { ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

    for (const nisn of nisnList) {
      ops.push(() => ({
        ref: doc(db, 'users_siswa', nisn),
        data: { status_login: 0, updatedAt: serverTimestamp() },
      }));
    }

    attemptsSnap.docs.forEach((d) => {
      const data = d.data();
      if (targetSet.has(String(data.nisn)) && data.status_ujian !== 'selesai') {
        ops.push(() => ({
          ref: d.ref,
          data: {
            ownerUid: '',
            status_ujian: 'berlangsung',
            pelanggaran_tab: 0,
            updatedAt: serverTimestamp(),
          },
        }));
      }
    });

    // Execute in chunks of 400 operations (Firestore batch limit = 500)
    for (let i = 0; i < ops.length; i += 400) {
      const batch = writeBatch(db);
      for (const fn of ops.slice(i, i + 400)) {
        const item = fn();
        batch.update(item.ref, item.data);
      }
      await batch.commit();
    }

    invalidatePesertaCache();
    return nisnList.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'users_siswa');
  }
}

export async function deletePeserta(nisn: string): Promise<void> {
  try {
    const userRef = doc(db, 'users_siswa', nisn);
    const userSnap = await getDoc(userRef);
    const batch = writeBatch(db);
    if (userSnap.exists()) {
      const credHash = String(userSnap.data().credHash || '');
      if (credHash) batch.delete(doc(db, 'siswa_auth_lookup', credHash));
    }
    batch.delete(userRef);
    await batch.commit();
    invalidatePesertaCache();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users_siswa/${nisn}`);
  }
}

// ============================================================================
// 7. Proktor: Real-Time Ruang Proktor Live (onSnapshot) + Unlock & Force Finish
// ============================================================================
export interface LiveMonitorSnapshot {
  jadwal: JadwalUjian;
  total_soal: number;
  summary: {
    total_peserta: number;
    berlangsung: number;
    terkunci: number;
    selesai: number;
    belum_mulai: number;
  };
  rows: MonitorRow[];
  server_time: number;
}

function buildLiveMonitorSnapshot(
  jadwal: JadwalUjian,
  eligibleStudents: UserSiswa[],
  attemptDocs: Array<Record<string, unknown>>
): LiveMonitorSnapshot {
  const totalSoal = Math.max(0, Number(jadwal.jumlah_soal ?? 0));
  const attemptByNisn = new Map<string, Record<string, unknown>>();
  attemptDocs.forEach((data) => {
    attemptByNisn.set(String(data.nisn), data);
  });

  const summary = {
    total_peserta: eligibleStudents.length,
    berlangsung: 0,
    terkunci: 0,
    selesai: 0,
    belum_mulai: 0,
  };

  const rows: MonitorRow[] = eligibleStudents.map((s) => {
    const att = attemptByNisn.get(s.nisn);
    if (!att) {
      summary.belum_mulai++;
      return {
        nisn: s.nisn,
        nama: s.nama,
        kelas: s.kelas,
        status_login: s.status_login,
        status_ujian: 'belum_mulai',
        terjawab: 0,
        total_soal: totalSoal,
        sisa_waktu_detik: jadwal.durasi_menit * 60,
        pelanggaran_tab: 0,
        nilai_akhir: 0,
        last_sync: null,
      };
    }

    const status = (att.status_ujian as StatusUjian) || 'berlangsung';
    if (status === 'berlangsung') summary.berlangsung++;
    else if (status === 'terkunci') summary.terkunci++;
    else if (status === 'selesai') summary.selesai++;

    const jawMap = (att.jawaban as Record<string, unknown>) || {};
    const rawAnswered = countAnsweredQuestions(jawMap);
    const terjawab = totalSoal > 0 ? Math.min(totalSoal, rawAnswered) : rawAnswered;
    const hasActiveDeviceLock = Boolean(att.ownerUid) && status !== 'selesai';

    return {
      nisn: s.nisn,
      nama: s.nama,
      kelas: s.kelas,
      status_login: hasActiveDeviceLock ? 1 : 0,
      status_ujian: status,
      terjawab,
      total_soal: totalSoal,
      sisa_waktu_detik: Number(att.sisa_waktu_detik ?? 0),
      pelanggaran_tab: Number(att.pelanggaran_tab ?? 0),
      nilai_akhir: Number(att.nilai_akhir ?? 0),
      last_sync: tsToMs(att.updatedAt),
    };
  });

  const rank: Record<MonitorRow['status_ujian'], number> = {
    terkunci: 0,
    berlangsung: 1,
    selesai: 2,
    belum_mulai: 3,
  };
  rows.sort(
    (a, b) =>
      rank[a.status_ujian] - rank[b.status_ujian] ||
      a.kelas.localeCompare(b.kelas) ||
      a.nama.localeCompare(b.nama)
  );

  return {
    jadwal,
    total_soal: totalSoal,
    summary,
    rows,
    server_time: Date.now(),
  };
}

/**
 * Ultra-hemat on-demand snapshot for Ruang Proktor Live.
 * Zero bank_soal reads (avoids reading heavy base64 images) & reuses 10-min cached users_siswa.
 */
export async function fetchLiveMonitorOnce(
  jadwalId: string,
  cachedJadwal?: JadwalUjian | null,
  forceRefreshPeserta = false
): Promise<LiveMonitorSnapshot | null> {
  try {
    const [jadwal, allStudents, attemptsSnap] = await Promise.all([
      cachedJadwal && cachedJadwal.id === jadwalId
        ? Promise.resolve(cachedJadwal)
        : getDoc(doc(db, 'jadwal_ujian', jadwalId)).then((s) =>
            s.exists() ? mapDocToJadwal(s.id, s.data()) : null
          ),
      listPeserta(forceRefreshPeserta),
      getDocs(query(collection(db, 'jawaban_siswa'), where('id_ujian', '==', jadwalId))),
    ]);

    if (!jadwal) return null;

    const eligibleStudents = allStudents.filter((s) =>
      kelasMatchesTarget(s.kelas, jadwal.kelas_target)
    );

    return buildLiveMonitorSnapshot(
      jadwal,
      eligibleStudents,
      attemptsSnap.docs.map((d) => d.data())
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'jawaban_siswa');
  }
}

export function subscribeLiveMonitor(
  jadwalId: string,
  onData: (snapshot: LiveMonitorSnapshot) => void,
  onError?: (err: Error) => void,
  cachedJadwal?: JadwalUjian | null
): Unsubscribe {
  let cancelled = false;
  let unsubscribeAttempts: Unsubscribe | null = null;

  (async () => {
    try {
      const [jadwal, allStudents] = await Promise.all([
        cachedJadwal && cachedJadwal.id === jadwalId
          ? Promise.resolve(cachedJadwal)
          : getDoc(doc(db, 'jadwal_ujian', jadwalId)).then((s) =>
              s.exists() ? mapDocToJadwal(s.id, s.data()) : null
            ),
        listPeserta(false),
      ]);
      if (cancelled || !jadwal) return;

      const eligibleStudents = allStudents.filter((s) =>
        kelasMatchesTarget(s.kelas, jadwal.kelas_target)
      );

      const q = query(collection(db, 'jawaban_siswa'), where('id_ujian', '==', jadwalId));
      unsubscribeAttempts = onSnapshot(
        q,
        (attemptsSnap) => {
          if (cancelled) return;
          onData(
            buildLiveMonitorSnapshot(
              jadwal,
              eligibleStudents,
              attemptsSnap.docs.map((d) => d.data())
            )
          );
        },
        (err) => {
          if (onError) onError(err);
          else handleFirestoreError(err, OperationType.LIST, 'jawaban_siswa');
        }
      );
    } catch (err) {
      if (onError && err instanceof Error) onError(err);
    }
  })();

  return () => {
    cancelled = true;
    if (unsubscribeAttempts) unsubscribeAttempts();
  };
}

export async function unlockAndResetStudentAttempt(
  jadwalId: string,
  nisn: string
): Promise<{ addedExtraMinutes: number }> {
  const attemptId = `${jadwalId}_${nisn}`;
  let addedExtraMinutes = 0;
  try {
    const batch = writeBatch(db);
    const attRef = doc(db, 'jawaban_siswa', attemptId);
    const attSnap = await getDoc(attRef);
    if (attSnap.exists()) {
      const currentSisa = Number(attSnap.data().sisa_waktu_detik ?? 0);
      // Automatically add extra time (+15 minutes) if remaining time ran out or is under 5 minutes
      const nextSisa = currentSisa < 300 ? Math.max(currentSisa, 900) : currentSisa;
      if (nextSisa > currentSisa) {
        addedExtraMinutes = Math.round((nextSisa - currentSisa) / 60);
      }
      batch.update(attRef, {
        ownerUid: '',
        status_ujian: 'berlangsung',
        pelanggaran_tab: 0,
        sisa_waktu_detik: nextSisa,
        updatedAt: serverTimestamp(),
      });
    }
    const userRef = doc(db, 'users_siswa', nisn);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, {
        status_login: 0,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return { addedExtraMinutes };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `jawaban_siswa/${attemptId}`);
  }
}

export async function allowRetakeStudentAttempt(jadwalId: string, nisn: string): Promise<void> {
  const attemptId = `${jadwalId}_${nisn}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'jawaban_siswa', attemptId));
    const userRef = doc(db, 'users_siswa', nisn);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, {
        status_login: 0,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `jawaban_siswa/${attemptId}`);
  }
}

export async function forceFinishStudentAttempt(jadwalId: string, nisn: string): Promise<void> {
  const attemptId = `${jadwalId}_${nisn}`;
  try {
    const [attSnap, soalList] = await Promise.all([
      getDoc(doc(db, 'jawaban_siswa', attemptId)),
      listBankSoal(jadwalId),
    ]);
    if (!attSnap.exists()) throw new Error('Data pengerjaan siswa tidak ditemukan.');
    const data = attSnap.data();
    const jawMap = (data.jawaban as Record<string, unknown>) || {};
    const skorUraian = (data.skor_uraian as Record<string, number>) || {};
    const scores = calculateExamScores(soalList, jawMap, skorUraian);

    const batch = writeBatch(db);
    batch.update(doc(db, 'jawaban_siswa', attemptId), {
      status_ujian: 'selesai',
      nilai_objektif: scores.nilai_objektif,
      nilai_akhir: scores.nilai_akhir,
      updatedAt: serverTimestamp(),
    });
    const userRef = doc(db, 'users_siswa', nisn);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      batch.update(userRef, {
        status_login: 0,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `jawaban_siswa/${attemptId}`);
  }
}

// ============================================================================
// 8. Proktor: Koreksi Uraian, Analisis Butir & Rekap Nilai
// ============================================================================
export interface KoreksiSubmission {
  nisn: string;
  nama: string;
  kelas: string;
  status_ujian: string;
  nilai_objektif: number;
  nilai_akhir: number;
  jawaban: Record<string, unknown>;
  skor_uraian: Record<string, number>;
}

export async function getKoreksiUraianData(jadwalId: string): Promise<{
  uraian_soal: BankSoal[];
  submissions: KoreksiSubmission[];
}> {
  try {
    const [soalList, attemptsSnap] = await Promise.all([
      listBankSoal(jadwalId),
      getDocs(query(collection(db, 'jawaban_siswa'), where('id_ujian', '==', jadwalId))),
    ]);

    const uraianSoal = soalList.filter((s) => s.tipe_soal === 'URAIAN');
    const submissions: KoreksiSubmission[] = attemptsSnap.docs
      .map((d) => {
        const data = d.data();
        const jawMap = (data.jawaban as Record<string, unknown>) || {};
        const skorUraian = (data.skor_uraian as Record<string, number>) || {};
        const scores = calculateExamScores(soalList, jawMap, skorUraian);
        return {
          nisn: String(data.nisn || ''),
          nama: String(data.nama || ''),
          kelas: String(data.kelas || ''),
          status_ujian: String(data.status_ujian || 'berlangsung'),
          nilai_objektif: scores.nilai_objektif,
          nilai_akhir: scores.nilai_akhir,
          jawaban: jawMap,
          skor_uraian: skorUraian,
        };
      })
      .sort((a, b) => a.kelas.localeCompare(b.kelas) || a.nama.localeCompare(b.nama));

    return { uraian_soal: uraianSoal, submissions };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'jawaban_siswa');
  }
}

export async function saveEssayScore(
  jadwalId: string,
  nisn: string,
  idSoal: string,
  skor: number
): Promise<{ nilai_objektif: number; nilai_akhir: number }> {
  const attemptId = `${jadwalId}_${nisn}`;
  try {
    const [attSnap, soalList] = await Promise.all([
      getDoc(doc(db, 'jawaban_siswa', attemptId)),
      listBankSoal(jadwalId),
    ]);
    if (!attSnap.exists()) throw new Error('Lembar jawaban peserta tidak ditemukan.');
    const data = attSnap.data();
    const jawMap = (data.jawaban as Record<string, unknown>) || {};
    const prevSkor = (data.skor_uraian as Record<string, number>) || {};
    const nextSkor = { ...prevSkor, [idSoal]: skor };
    const scores = calculateExamScores(soalList, jawMap, nextSkor);

    await updateDoc(doc(db, 'jawaban_siswa', attemptId), {
      skor_uraian: nextSkor,
      nilai_objektif: scores.nilai_objektif,
      nilai_akhir: scores.nilai_akhir,
      updatedAt: serverTimestamp(),
    });

    return {
      nilai_objektif: scores.nilai_objektif,
      nilai_akhir: scores.nilai_akhir,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `jawaban_siswa/${attemptId}`);
  }
}

export async function getAnalisisButirData(jadwalId: string): Promise<{
  total_peserta: number;
  rows: AnalisisButirRow[];
}> {
  try {
    const [soalList, attemptsSnap] = await Promise.all([
      listBankSoal(jadwalId),
      getDocs(query(collection(db, 'jawaban_siswa'), where('id_ujian', '==', jadwalId))),
    ]);

    const attempts = attemptsSnap.docs.map((d) => d.data());
    const totalPeserta = attempts.length;

    const rows: AnalisisButirRow[] = soalList.map((soal) => {
      let jumlahMenjawab = 0;
      let totalRatio = 0;
      let jumlahBenarPenuh = 0;

      for (const att of attempts) {
        const jawMap = (att.jawaban as Record<string, unknown>) || {};
        const ans = jawMap[soal.id];
        const answered = countAnsweredQuestions({ [soal.id]: ans }) > 0;
        if (answered) jumlahMenjawab++;

        if (soal.tipe_soal === 'URAIAN') {
          const skorUraian = (att.skor_uraian as Record<string, number>) || {};
          const earned = Number(skorUraian[soal.id] ?? 0);
          const ratio = soal.bobot > 0 ? Math.max(0, Math.min(1, earned / soal.bobot)) : 0;
          totalRatio += ratio;
          if (ratio >= 0.75) jumlahBenarPenuh++;
        } else {
          const ratio = evaluateObjectiveRatio(soal, ans);
          totalRatio += ratio;
          if (ratio >= 0.99) jumlahBenarPenuh++;
        }
      }

      const persenBenar = totalPeserta > 0 ? Math.round((totalRatio / totalPeserta) * 1000) / 10 : 0;
      let tingkat: AnalisisButirRow['tingkat_kesukaran'] = 'Sedang';
      if (soal.tipe_soal === 'URAIAN' && totalRatio === 0) {
        tingkat = 'Manual';
      } else if (persenBenar > 70) {
        tingkat = 'Mudah';
      } else if (persenBenar < 30) {
        tingkat = 'Sukar';
      }

      const plainText = soal.konten_html
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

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
        ringkasan_soal: plainText.slice(0, 120),
      };
    });

    return { total_peserta: totalPeserta, rows };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'jawaban_siswa');
  }
}

export async function getRekapNilaiData(jadwalId: string): Promise<RekapNilaiRow[]> {
  try {
    const [jadwalSnap, allStudents, soalList, attemptsSnap] = await Promise.all([
      getDoc(doc(db, 'jadwal_ujian', jadwalId)),
      listPeserta(),
      listBankSoal(jadwalId),
      getDocs(query(collection(db, 'jawaban_siswa'), where('id_ujian', '==', jadwalId))),
    ]);
    if (!jadwalSnap.exists()) return [];

    const jadwal = mapDocToJadwal(jadwalSnap.id, jadwalSnap.data());
    const eligibleStudents = allStudents.filter((s) =>
      kelasMatchesTarget(s.kelas, jadwal.kelas_target)
    );
    const attemptByNisn = new Map<string, Record<string, unknown>>();
    attemptsSnap.docs.forEach((d) => {
      const data = d.data();
      attemptByNisn.set(String(data.nisn), data);
    });

    return eligibleStudents.map((s) => {
      const att = attemptByNisn.get(s.nisn);
      if (!att) {
        return {
          nisn: s.nisn,
          nama: s.nama,
          kelas: s.kelas,
          status_ujian: 'belum_mulai',
          pelanggaran_tab: 0,
          nilai_objektif: 0,
          nilai_uraian: 0,
          nilai_akhir: 0,
          skor_uraian: {},
          jawaban: {},
          last_sync: null,
        };
      }
      const jawMap = (att.jawaban as Record<string, unknown>) || {};
      const skorUraian = (att.skor_uraian as Record<string, number>) || {};
      const scores = calculateExamScores(soalList, jawMap, skorUraian);

      return {
        nisn: s.nisn,
        nama: s.nama,
        kelas: s.kelas,
        status_ujian: (att.status_ujian as StatusUjian) || 'berlangsung',
        pelanggaran_tab: Number(att.pelanggaran_tab || 0),
        nilai_objektif: scores.nilai_objektif,
        nilai_uraian: scores.nilai_uraian,
        nilai_akhir: scores.nilai_akhir,
        skor_uraian: skorUraian,
        jawaban: jawMap,
        last_sync: tsToMs(att.updatedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'jawaban_siswa');
  }
}

// ============================================================================
// 9. Proktor: Admins / Delegation Management
// ============================================================================
export async function listAdmins(): Promise<AdminUser[]> {
  try {
    const snap = await getDocs(collection(db, 'admins'));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          email: String(data.email || d.id),
          nama: String(data.nama || ''),
          role: (data.role as AdminRole) || 'proktor',
          created_at: tsToMs(data.createdAt),
        };
      })
      .sort((a, b) => (a.role === 'super_admin' ? -1 : 1) || a.nama.localeCompare(b.nama));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'admins');
  }
}

export async function addOrUpdateAdmin(input: {
  email: string;
  nama: string;
  role: AdminRole;
}): Promise<void> {
  const email = input.email.trim().toLowerCase();
  const nama = input.nama.trim().slice(0, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Format email Google tidak valid.');
  }
  if (nama.length < 2) {
    throw new Error('Nama Proktor minimal 2 karakter.');
  }

  const ref = doc(db, 'admins', email);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        nama,
        role: input.role,
      });
    } else {
      await setDoc(ref, {
        email,
        nama,
        role: input.role,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `admins/${email}`);
  }
}

export async function removeAdmin(email: string): Promise<void> {
  const clean = email.trim().toLowerCase();
  if (clean === SUPER_ADMIN_EMAIL) {
    throw new Error('Akun Super Admin utama tidak dapat dihapus.');
  }
  try {
    await deleteDoc(doc(db, 'admins', clean));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `admins/${clean}`);
  }
}

// ============================================================================
// 10. Full Database Backup & Restore (.json) — Cross-Database Migration Safe
// ============================================================================
export interface BackupJawabanSiswaItem {
  id: string;
  id_ujian: string;
  nisn: string;
  nama: string;
  kelas: string;
  jawaban: Record<string, unknown>;
  ragu: Record<string, boolean>;
  sisa_waktu_detik: number;
  pelanggaran_tab: number;
  status_ujian: StatusUjian;
  nilai_objektif: number;
  skor_uraian: Record<string, number>;
  nilai_akhir: number;
}

export interface CbtDatabaseBackup {
  format: 'cbt_madrasah_backup_v1';
  exportedAt: string;
  sourceProjectId: string;
  sourceDatabaseId: string;
  pengaturan: PengaturanMadrasah;
  admins: AdminUser[];
  users_siswa: Array<{
    nisn: string;
    nama: string;
    kelas: string;
    password: string;
  }>;
  jadwal_ujian: JadwalUjian[];
  bank_soal: BankSoal[];
  jawaban_siswa: BackupJawabanSiswaItem[];
}

export interface RestoreSummary {
  pengaturanRestored: boolean;
  adminsRestored: number;
  pesertaRestored: number;
  jadwalRestored: number;
  soalRestored: number;
  jawabanRestored: number;
}

export async function exportDatabaseBackup(options: {
  includeJawaban: boolean;
  onProgress?: (status: string) => void;
}): Promise<CbtDatabaseBackup> {
  const report = options.onProgress || (() => {});

  report('Membaca identitas madrasah & daftar proktor…');
  const [pengaturan, admins] = await Promise.all([
    getPublicPengaturan(true),
    listAdmins(),
  ]);

  report('Membaca daftar peserta ujian…');
  const peserta = await listPeserta(true);

  report('Membaca seluruh jadwal ujian…');
  const jadwalList = await listJadwalUjian();

  report('Membaca seluruh bank soal (termasuk gambar & kunci)…');
  let soalList: BankSoal[] = [];
  try {
    const soalSnap = await getDocs(collection(db, 'bank_soal'));
    soalList = soalSnap.docs
      .map((d) => mapDocToBankSoal(d.id, d.data()))
      .sort((a, b) => a.id_ujian.localeCompare(b.id_ujian) || a.nomor - b.nomor);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bank_soal');
  }

  let jawabanList: BackupJawabanSiswaItem[] = [];
  if (options.includeJawaban) {
    report('Membaca riwayat jawaban & nilai siswa…');
    try {
      const jawSnap = await getDocs(collection(db, 'jawaban_siswa'));
      jawabanList = jawSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          id_ujian: String(data.id_ujian || ''),
          nisn: String(data.nisn || ''),
          nama: String(data.nama || ''),
          kelas: String(data.kelas || ''),
          jawaban: (data.jawaban as Record<string, unknown>) || {},
          ragu: (data.ragu as Record<string, boolean>) || {},
          sisa_waktu_detik: Number(data.sisa_waktu_detik ?? 0),
          pelanggaran_tab: Number(data.pelanggaran_tab ?? 0),
          status_ujian: (data.status_ujian as StatusUjian) || 'berlangsung',
          nilai_objektif: Number(data.nilai_objektif ?? 0),
          skor_uraian: (data.skor_uraian as Record<string, number>) || {},
          nilai_akhir: Number(data.nilai_akhir ?? 0),
        };
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'jawaban_siswa');
    }
  }

  report('Menyusun file backup JSON…');
  return {
    format: 'cbt_madrasah_backup_v1',
    exportedAt: new Date().toISOString(),
    sourceProjectId: firebaseConfig.projectId,
    sourceDatabaseId: firebaseConfig.firestoreDatabaseId,
    pengaturan,
    admins,
    users_siswa: peserta.map((p) => ({
      nisn: p.nisn,
      nama: p.nama,
      kelas: p.kelas,
      password: p.password || '123456',
    })),
    jadwal_ujian: jadwalList,
    bank_soal: soalList,
    jawaban_siswa: jawabanList,
  };
}

export function parseAndValidateBackupJson(rawText: string): CbtDatabaseBackup {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('File bukan format JSON yang valid.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Struktur file backup tidak valid.');
  }

  const obj = parsed as Partial<CbtDatabaseBackup>;
  if (obj.format !== 'cbt_madrasah_backup_v1') {
    throw new Error('File ini bukan file backup resmi CBT Madrasah (format tidak cocok).');
  }

  return {
    format: 'cbt_madrasah_backup_v1',
    exportedAt: String(obj.exportedAt || new Date().toISOString()),
    sourceProjectId: String(obj.sourceProjectId || ''),
    sourceDatabaseId: String(obj.sourceDatabaseId || ''),
    pengaturan: obj.pengaturan || DEFAULT_PENGATURAN,
    admins: Array.isArray(obj.admins) ? obj.admins : [],
    users_siswa: Array.isArray(obj.users_siswa) ? obj.users_siswa : [],
    jadwal_ujian: Array.isArray(obj.jadwal_ujian) ? obj.jadwal_ujian : [],
    bank_soal: Array.isArray(obj.bank_soal) ? obj.bank_soal : [],
    jawaban_siswa: Array.isArray(obj.jawaban_siswa) ? obj.jawaban_siswa : [],
  };
}

export async function restoreDatabaseBackup(
  backup: CbtDatabaseBackup,
  options: {
    includeAdmins: boolean;
    includeJawaban: boolean;
    currentRole: AdminRole;
    onProgress?: (status: string) => void;
  }
): Promise<RestoreSummary> {
  const report = options.onProgress || (() => {});
  const summary: RestoreSummary = {
    pengaturanRestored: false,
    adminsRestored: 0,
    pesertaRestored: 0,
    jadwalRestored: 0,
    soalRestored: 0,
    jawabanRestored: 0,
  };

  // 1. Restore Pengaturan Madrasah
  if (backup.pengaturan?.nama_madrasah) {
    report('Memulihkan identitas & logo madrasah…');
    await updatePengaturanMadrasah({
      nama_madrasah: backup.pengaturan.nama_madrasah,
      tahun_ajaran: backup.pengaturan.tahun_ajaran || '2026/2027',
      logo_base64: backup.pengaturan.logo_base64 || '',
    });
    summary.pengaturanRestored = true;
  }

  // 2. Restore Admins / Proktor (Super Admin only per firestore.rules)
  if (options.includeAdmins && options.currentRole === 'super_admin' && backup.admins.length > 0) {
    report(`Memulihkan ${backup.admins.length} akun Proktor & Admin…`);
    for (const adm of backup.admins) {
      const email = String(adm.email || '').trim().toLowerCase();
      const nama = String(adm.nama || '').trim().slice(0, 120);
      const role: AdminRole = adm.role === 'super_admin' ? 'super_admin' : 'proktor';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || nama.length < 2) continue;
      await addOrUpdateAdmin({ email, nama, role });
      summary.adminsRestored++;
    }
  }

  // 3. Restore Users Siswa + Rebuild siswa_auth_lookup (status_login = 0 so ready on new DB)
  if (backup.users_siswa.length > 0) {
    for (let i = 0; i < backup.users_siswa.length; i += 100) {
      const chunk = backup.users_siswa.slice(i, i + 100);
      report(
        `Memulihkan peserta ujian (${Math.min(i + chunk.length, backup.users_siswa.length)}/${backup.users_siswa.length})…`
      );
      const batch = writeBatch(db);
      let chunkOps = 0;
      for (const p of chunk) {
        const nisn = String(p.nisn || '').trim();
        const nama = String(p.nama || '').trim().slice(0, 120);
        const kelas = String(p.kelas || 'IX-A').trim().slice(0, 32) || 'IX-A';
        const password = String(p.password || '123456').trim().slice(0, 64);
        if (!/^[a-zA-Z0-9_-]{4,32}$/.test(nisn) || nama.length < 2 || password.length < 3) {
          continue;
        }
        const credHash = await computeCredHash(nisn, password);
        batch.set(doc(db, 'users_siswa', nisn), {
          nisn,
          nama,
          kelas,
          password,
          credHash,
          status_login: 0,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'siswa_auth_lookup', credHash), {
          nisn,
          nama,
          kelas,
          updatedAt: serverTimestamp(),
        });
        chunkOps++;
        summary.pesertaRestored++;
      }
      if (chunkOps > 0) {
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'users_siswa');
        }
      }
    }
    invalidatePesertaCache();
  }

  // 4. Restore Jadwal Ujian + token_lookup BEFORE bank_soal (rules require jadwal exists)
  const restoredJadwalIds = new Set<string>();
  if (backup.jadwal_ujian.length > 0) {
    report(`Memulihkan ${backup.jadwal_ujian.length} jadwal ujian & token…`);
    const existingJadwalSnap = await getDocs(collection(db, 'jadwal_ujian'));
    const existingJadwalIds = new Set(existingJadwalSnap.docs.map((d) => d.id));

    for (let i = 0; i < backup.jadwal_ujian.length; i += 100) {
      const chunk = backup.jadwal_ujian.slice(i, i + 100);
      const batch = writeBatch(db);
      let ops = 0;
      for (const j of chunk) {
        const id = String(j.id || '').trim();
        if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) continue;
        const cleanToken = String(j.token || '')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '');
        const token = cleanToken.length === 6 ? cleanToken : generateExamToken6();
        const status: StatusJadwal =
          j.status === 'aktif' || j.status === 'selesai' ? j.status : 'nonaktif';

        const commonPayload = {
          nama_ujian: String(j.nama_ujian || 'Ujian Madrasah').trim().slice(0, 160),
          mapel: String(j.mapel || 'Umum').trim().slice(0, 120),
          kelas_target: String(j.kelas_target || 'SEMUA').trim().slice(0, 64),
          token,
          durasi_menit: Math.max(5, Math.min(360, Math.floor(Number(j.durasi_menit) || 90))),
          acak_soal: j.acak_soal ? 1 : 0,
          acak_opsi: j.acak_opsi ? 1 : 0,
          status,
          jumlah_soal: Math.max(0, Math.min(200, Math.floor(Number(j.jumlah_soal) || 0))),
          updatedAt: serverTimestamp(),
        };

        if (existingJadwalIds.has(id)) {
          batch.update(doc(db, 'jadwal_ujian', id), commonPayload);
        } else {
          batch.set(doc(db, 'jadwal_ujian', id), {
            ...commonPayload,
            createdAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'token_lookup', token), {
          jadwalId: id,
          status,
          updatedAt: serverTimestamp(),
        });
        restoredJadwalIds.add(id);
        summary.jadwalRestored++;
        ops++;
      }
      if (ops > 0) {
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'jadwal_ujian');
        }
      }
    }
  }

  // 5. Restore Bank Soal in size-safe batches (max 15 items OR ~2.5 MB per batch for base64 images)
  if (backup.bank_soal.length > 0) {
    report('Memeriksa bank soal yang sudah ada…');
    const existingSoalSnap = await getDocs(collection(db, 'bank_soal'));
    const existingSoalIdUjian = new Map<string, string>();
    existingSoalSnap.docs.forEach((d) => {
      existingSoalIdUjian.set(d.id, String(d.data().id_ujian || ''));
    });

    let batch = writeBatch(db);
    let batchCount = 0;
    let batchBytes = 0;

    const flushBatch = async () => {
      if (batchCount === 0) return;
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'bank_soal');
      }
      batch = writeBatch(db);
      batchCount = 0;
      batchBytes = 0;
    };

    for (let idx = 0; idx < backup.bank_soal.length; idx++) {
      const s = backup.bank_soal[idx];
      const id = String(s.id || '').trim();
      const idUjian = String(s.id_ujian || '').trim();
      const konten = String(s.konten_html || '').trim().slice(0, 50000);
      if (
        !/^[a-zA-Z0-9_-]{1,128}$/.test(id) ||
        !/^[a-zA-Z0-9_-]{1,128}$/.test(idUjian) ||
        !konten
      ) {
        continue;
      }

      const tipe: TipeSoal =
        s.tipe_soal === 'PGK' ||
        s.tipe_soal === 'BS' ||
        s.tipe_soal === 'MENJODOHKAN' ||
        s.tipe_soal === 'URAIAN'
          ? s.tipe_soal
          : 'PG';
      const gambar = String(s.gambar_url || '').slice(0, 450000);
      const itemBytes = konten.length + gambar.length + (s.opsi_json?.length || 0) + 1024;

      if (batchCount >= 15 || batchBytes + itemBytes > 2_500_000) {
        await flushBatch();
      }

      const mutableFields = {
        nomor: Math.max(1, Math.min(500, Math.floor(Number(s.nomor) || 1))),
        tipe_soal: tipe,
        konten_html: konten,
        gambar_url: gambar,
        opsi: wrapOpsiMap(s.opsi_json),
        kunci: wrapKunciMap(tipe, s.kunci_json),
        bobot: Math.max(0.5, Math.min(100, Number(s.bobot) || 2)),
        updatedAt: serverTimestamp(),
      };

      const existingOwnerJadwal = existingSoalIdUjian.get(id);
      if (existingOwnerJadwal && existingOwnerJadwal === idUjian) {
        batch.update(doc(db, 'bank_soal', id), mutableFields);
      } else {
        const targetId = existingOwnerJadwal ? generateDocId('soal') : id;
        batch.set(doc(db, 'bank_soal', targetId), {
          id_ujian: idUjian,
          ...mutableFields,
        });
      }

      restoredJadwalIds.add(idUjian);
      batchCount++;
      batchBytes += itemBytes;
      summary.soalRestored++;

      if (summary.soalRestored % 10 === 0 || idx === backup.bank_soal.length - 1) {
        report(`Memulihkan bank soal (${summary.soalRestored}/${backup.bank_soal.length})…`);
      }
    }
    await flushBatch();
  }

  // 6. Rebuild paket_soal_publik for every restored schedule
  const jadwalIdsArr = Array.from(restoredJadwalIds);
  for (let i = 0; i < jadwalIdsArr.length; i++) {
    report(`Menyusun paket soal publik (${i + 1}/${jadwalIdsArr.length})…`);
    await syncPaketSoalPublik(jadwalIdsArr[i]);
  }

  // 7. Optional: Restore Jawaban Siswa
  if (options.includeJawaban && backup.jawaban_siswa.length > 0) {
    report(`Memulihkan ${backup.jawaban_siswa.length} lembar jawaban siswa…`);
    const existingJawSnap = await getDocs(collection(db, 'jawaban_siswa'));
    const existingJawIds = new Set(existingJawSnap.docs.map((d) => d.id));

    // Delete colliding attempt docs first so fresh create passes all field rules cleanly
    const toDelete: string[] = [];
    for (const att of backup.jawaban_siswa) {
      const attemptId = `${att.id_ujian}_${att.nisn}`;
      if (existingJawIds.has(attemptId)) toDelete.push(attemptId);
    }
    for (let i = 0; i < toDelete.length; i += 200) {
      const delBatch = writeBatch(db);
      for (const delId of toDelete.slice(i, i + 200)) {
        delBatch.delete(doc(db, 'jawaban_siswa', delId));
      }
      await delBatch.commit();
    }

    for (let i = 0; i < backup.jawaban_siswa.length; i += 100) {
      const chunk = backup.jawaban_siswa.slice(i, i + 100);
      report(
        `Menyimpan jawaban siswa (${Math.min(i + chunk.length, backup.jawaban_siswa.length)}/${backup.jawaban_siswa.length})…`
      );
      const batch = writeBatch(db);
      let ops = 0;
      for (const att of chunk) {
        const idUjian = String(att.id_ujian || '').trim();
        const nisn = String(att.nisn || '').trim();
        const attemptId = `${idUjian}_${nisn}`;
        if (
          !/^[a-zA-Z0-9_-]{1,128}$/.test(idUjian) ||
          !/^[a-zA-Z0-9_-]{4,32}$/.test(nisn)
        ) {
          continue;
        }
        const statusUjian: StatusUjian =
          att.status_ujian === 'terkunci' || att.status_ujian === 'selesai'
            ? att.status_ujian
            : 'berlangsung';
        batch.set(doc(db, 'jawaban_siswa', attemptId), {
          id_ujian: idUjian,
          nisn,
          nama: String(att.nama || 'Peserta').trim().slice(0, 120),
          kelas: String(att.kelas || 'IX-A').trim().slice(0, 32),
          ownerUid: '',
          jawaban: stripUndefined(att.jawaban || {}),
          ragu: stripUndefined(att.ragu || {}),
          sisa_waktu_detik: Math.max(0, Math.min(86400, Math.floor(Number(att.sisa_waktu_detik) || 0))),
          pelanggaran_tab: Math.max(0, Math.min(20, Math.floor(Number(att.pelanggaran_tab) || 0))),
          status_ujian: statusUjian,
          nilai_objektif: Math.max(0, Math.min(100, Number(att.nilai_objektif) || 0)),
          skor_uraian: stripUndefined(att.skor_uraian || {}),
          nilai_akhir: Math.max(0, Math.min(100, Number(att.nilai_akhir) || 0)),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        summary.jawabanRestored++;
        ops++;
      }
      if (ops > 0) {
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'jawaban_siswa');
        }
      }
    }
  }

  report('Pemulihan selesai!');
  return summary;
}
