export type TipeSoal = 'PG' | 'PGK' | 'BS' | 'MENJODOHKAN' | 'URAIAN';

export type StatusJadwal = 'aktif' | 'nonaktif' | 'selesai';
export type StatusUjian = 'berlangsung' | 'terkunci' | 'selesai';
export type AdminRole = 'super_admin' | 'proktor';

export interface PengaturanMadrasah {
  id: number;
  nama_madrasah: string;
  tahun_ajaran: string;
  logo_base64: string;
}

export interface UserSiswa {
  id: string;
  nisn: string;
  nama: string;
  kelas: string;
  password?: string;
  status_login: number;
  session_token?: string | null;
  updated_at?: number;
}

export interface JadwalUjian {
  id: string;
  nama_ujian: string;
  mapel: string;
  kelas_target: string;
  token: string;
  durasi_menit: number;
  acak_soal: number;
  acak_opsi: number;
  status: StatusJadwal;
  created_at: number;
  jumlah_soal?: number;
}

export interface OpsiItem {
  kode: string;
  teks: string;
}

export interface OpsiBSItem {
  id: string;
  pernyataan: string;
}

export interface OpsiMenjodohkan {
  premis: { id: string; teks: string }[];
  respon: { id: string; teks: string }[];
}

export interface BankSoal {
  id: string;
  id_ujian: string;
  nomor: number;
  tipe_soal: TipeSoal;
  konten_html: string;
  gambar_url?: string | null;
  opsi_json: string;
  kunci_json?: string;
  bobot: number;
}

export interface JawabanSiswaRecord {
  id: string;
  id_ujian: string;
  nisn: string;
  jawaban_json: string;
  ragu_json: string;
  sisa_waktu_detik: number;
  pelanggaran_tab: number;
  status_ujian: StatusUjian;
  nilai_objektif: number;
  skor_uraian_json: string;
  nilai_akhir: number;
  last_sync: number;
}

export interface AdminUser {
  email: string;
  nama: string;
  role: AdminRole;
  created_at: number;
}

export interface StudentSessionPayload {
  token: string;
  siswa: {
    id: string;
    nisn: string;
    nama: string;
    kelas: string;
  };
  jadwal: JadwalUjian;
  soal: BankSoal[];
  progress: {
    jawaban: Record<string, unknown>;
    ragu: Record<string, boolean>;
    sisa_waktu_detik: number;
    pelanggaran_tab: number;
    status_ujian: StatusUjian;
    nilai_objektif?: number;
    nilai_akhir?: number;
  };
}

export interface MonitorRow {
  nisn: string;
  nama: string;
  kelas: string;
  status_login: number;
  status_ujian: StatusUjian | 'belum_mulai';
  terjawab: number;
  total_soal: number;
  sisa_waktu_detik: number;
  pelanggaran_tab: number;
  nilai_akhir: number;
  last_sync: number | null;
}

export interface AnalisisButirRow {
  id_soal: string;
  nomor: number;
  tipe_soal: TipeSoal;
  bobot: number;
  total_peserta: number;
  jumlah_menjawab: number;
  jumlah_benar: number;
  persen_benar: number;
  tingkat_kesukaran: 'Mudah' | 'Sedang' | 'Sukar' | 'Manual';
  ringkasan_soal: string;
}

export interface RekapNilaiRow {
  nisn: string;
  nama: string;
  kelas: string;
  status_ujian: StatusUjian | 'belum_mulai';
  pelanggaran_tab: number;
  nilai_objektif: number;
  nilai_uraian: number;
  nilai_akhir: number;
  skor_uraian: Record<string, number>;
  jawaban: Record<string, unknown>;
  last_sync: number | null;
}
