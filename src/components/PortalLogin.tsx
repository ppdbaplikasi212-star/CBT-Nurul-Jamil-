import { signInWithPopup, signOut, type User } from 'firebase/auth';
import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  PlayCircle,
  Shield,
  UserCheck,
} from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import {
  loginStudentWithFirestore,
  verifyAndBootstrapAdmin,
} from '../services/firestoreCbt';
import type { AdminUser, PengaturanMadrasah, StudentSessionPayload } from '../types/cbt';
import { MadrasahLogo } from './MadrasahLogo';

interface PortalLoginProps {
  pengaturan: PengaturanMadrasah;
  firebaseUser: User | null;
  onStudentLogin: (payload: StudentSessionPayload) => void;
  onAdminLogin: (admin: AdminUser) => void;
  onStartDemo: () => void;
}

function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('auth/popup-closed-by-user')) {
    return 'Jendela login Google ditutup sebelum selesai. Silakan coba lagi.';
  }
  if (msg.includes('auth/popup-blocked')) {
    return 'Popup login Google diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.';
  }
  if (msg.includes('auth/unauthorized-domain')) {
    return 'Domain ini belum terdaftar di Firebase Auth. Hubungi administrator.';
  }
  return msg || 'Terjadi kesalahan saat verifikasi akun.';
}

export const PortalLogin: React.FC<PortalLoginProps> = ({
  pengaturan,
  firebaseUser,
  onStudentLogin,
  onAdminLogin,
  onStartDemo,
}) => {
  const [mode, setMode] = useState<'siswa' | 'proktor'>('siswa');

  // Student form state
  const [nisn, setNisn] = useState('');
  const [password, setPassword] = useState('');
  const [examToken, setExamToken] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [studentLoading, setStudentLoading] = useState(false);
  const [studentError, setStudentError] = useState('');
  const [showPreviewHint, setShowPreviewHint] = useState(false);

  // Proktor state
  const [proktorLoading, setProktorLoading] = useState(false);
  const [proktorError, setProktorError] = useState('');

  const handleGoogleDeviceVerify = async () => {
    setStudentError('');
    setStudentLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setStudentError(formatAuthError(err));
    } finally {
      setStudentLoading(false);
    }
  };

  const handleSwitchGoogleAccount = async () => {
    setStudentError('');
    setProktorError('');
    try {
      await signOut(auth);
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const text = formatAuthError(err);
      if (mode === 'proktor') setProktorError(text);
      else setStudentError(text);
    }
  };

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStudentError('');
    setStudentLoading(true);
    try {
      let currentUser = auth.currentUser || firebaseUser;
      if (!currentUser) {
        const cred = await signInWithPopup(auth, googleProvider);
        currentUser = cred.user;
      }
      const payload = await loginStudentWithFirestore(
        currentUser,
        nisn.trim(),
        password.trim(),
        examToken.trim().toUpperCase()
      );
      onStudentLogin(payload);
    } catch (err) {
      setStudentError(formatAuthError(err));
    } finally {
      setStudentLoading(false);
    }
  };

  const handleProktorGoogleLogin = async (forceSelectAccount = false) => {
    setProktorError('');
    setProktorLoading(true);
    try {
      let currentUser = auth.currentUser || firebaseUser;
      if (!currentUser || forceSelectAccount) {
        if (forceSelectAccount && currentUser) {
          await signOut(auth);
        }
        const cred = await signInWithPopup(auth, googleProvider);
        currentUser = cred.user;
      }

      const admin = await verifyAndBootstrapAdmin(currentUser);
      if (!admin) {
        setProktorError(
          `Akun ${currentUser.email} belum terdaftar sebagai Proktor atau Super Admin. Minta Super Admin menambahkan email Anda pada menu Identitas & Akses.`
        );
        return;
      }
      onAdminLogin(admin);
    } catch (err) {
      setProktorError(formatAuthError(err));
    } finally {
      setProktorLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
            <MadrasahLogo logoBase64={pengaturan.logo_base64} size={36} />
            <span className="text-base font-bold tracking-tight text-slate-900">
              {pengaturan.nama_madrasah}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setMode('siswa')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                mode === 'siswa' ? 'text-emerald-700 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Portal Peserta
            </button>
            <button
              type="button"
              onClick={() => setMode('proktor')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                mode === 'proktor' ? 'text-emerald-700 font-semibold' : 'hover:text-slate-900'
              }`}
            >
              Ruang Proktor
            </button>
          </nav>

          <button
            type="button"
            onClick={onStartDemo}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-600 px-3.5 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 whitespace-nowrap shrink-0"
          >
            <PlayCircle className="h-3.5 w-3.5" />
            Simulasi Lokal
          </button>
        </div>
      </header>

      {/* Main Split Content */}
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-12 lg:py-14">
        {/* Left Institutional Overview */}
        <section className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-emerald-700">
              Kementerian Agama RI · Tahun Pelajaran {pengaturan.tahun_ajaran}
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
              Sistem CBT Asesmen Madrasah Terpadu — {pengaturan.nama_madrasah}
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-600">
              Platform asesmen digital standar AKMI responsif Mobile-First dengan 5 tipe soal,
              rumus KaTeX, naskah Arab RTL, penguncian layar penuh anti salah sentuh HP, serta
              auto-save hibrida hemat kuota Firestore.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-6 sm:grid-cols-3">
            <div>
              <div className="font-mono text-lg font-bold text-emerald-700 tabular-nums">5 Tipe</div>
              <div className="mt-0.5 text-xs text-slate-600">
                PG, PGK, Benar/Salah, Menjodohkan & Isian/Uraian
              </div>
            </div>
            <div>
              <div className="font-mono text-lg font-bold text-amber-600 tabular-nums">
                Fullscreen
              </div>
              <div className="mt-0.5 text-xs text-slate-600">
                Kunci 1 perangkat, layar penuh & anti salah sentuh HP
              </div>
            </div>
            <div>
              <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">KaTeX · RTL</div>
              <div className="mt-0.5 text-xs text-slate-600">
                Rumus sains presisi, Arab Amiri & hemat kuota 2 mapel/hari
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Ingin mencoba tampilan lembar soal dulu?
                </h2>
                <p className="text-xs text-slate-600">
                  Mode Simulasi Lokal memuat 5 contoh soal lengkap tanpa memerlukan login akun.
                </p>
              </div>
              <button
                type="button"
                onClick={onStartDemo}
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-amber-600 whitespace-nowrap shrink-0"
              >
                <BookOpen className="h-4 w-4" />
                Coba Simulasi (5 Soal)
              </button>
            </div>
          </div>
        </section>

        {/* Right Login Card */}
        <section className="lg:col-span-6">
          <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
            {/* Segmented Mode Control */}
            <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setMode('siswa')}
                className={`flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'siswa'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCheck className="h-4 w-4" />
                Peserta Ujian
              </button>
              <button
                type="button"
                onClick={() => setMode('proktor')}
                className={`flex min-h-[40px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  mode === 'proktor'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Shield className="h-4 w-4" />
                Proktor / Admin
              </button>
            </div>

            {mode === 'siswa' ? (
              <form onSubmit={handleStudentSubmit} className="mt-6 space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Masuk Peserta Ujian</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Masukkan NISN, password kartu ujian, dan token aktif dari Proktor.
                  </p>
                </div>

                {/* Device Verification Strip */}
                {firebaseUser ? (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span className="truncate font-medium text-emerald-900">
                        Perangkat terverifikasi ({firebaseUser.email})
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSwitchGoogleAccount()}
                      className="text-[11px] font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0"
                    >
                      Ganti
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
                    <span>Verifikasi perangkat Google otomatis saat masuk ujian.</span>
                    <button
                      type="button"
                      onClick={() => void handleGoogleDeviceVerify()}
                      className="font-semibold text-emerald-700 hover:underline whitespace-nowrap shrink-0"
                    >
                      Verifikasi
                    </button>
                  </div>
                )}

                {studentError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{studentError}</span>
                  </div>
                )}

                <div>
                  <label htmlFor="nisn" className="block text-xs font-semibold text-slate-700">
                    NISN Peserta
                  </label>
                  <input
                    id="nisn"
                    type="text"
                    required
                    autoComplete="username"
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    placeholder="Contoh: 0091234501"
                    className="mt-1.5 h-11 w-full rounded-xl border border-slate-300 px-3.5 font-mono text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                  />
                </div>

                <div>
                  <label htmlFor="password" className="block text-xs font-semibold text-slate-700">
                    Password Kartu Ujian
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="password"
                      type={showPass ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan password"
                      className="h-11 w-full rounded-xl border border-slate-300 px-3.5 pr-11 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      aria-label={showPass ? 'Sembunyikan password' : 'Tampilkan password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="token" className="block text-xs font-semibold text-slate-700">
                    Token Ujian (6 Karakter)
                  </label>
                  <div className="relative mt-1.5">
                    <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-amber-600" />
                    <input
                      id="token"
                      type="text"
                      required
                      maxLength={6}
                      value={examToken}
                      onChange={(e) => setExamToken(e.target.value.toUpperCase())}
                      placeholder="M3B926"
                      className="h-11 w-full rounded-xl border border-slate-300 pl-10 pr-3.5 font-mono text-sm font-bold uppercase tracking-widest text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={studentLoading}
                  className="mt-2 flex h-12 w-full items-center justify-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                >
                  {studentLoading ? 'Memverifikasi Sesi…' : 'Masuk & Konfirmasi Tes'}
                </button>

                {/* Collapsible Seeded Accounts Helper */}
                <div className="border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setShowPreviewHint((v) => !v)}
                    className="flex w-full items-center justify-between text-xs font-medium text-slate-500 hover:text-slate-700"
                  >
                    <span>Panduan Uji Coba Data Bawaan</span>
                    {showPreviewHint ? (
                      <ChevronUp className="h-4 w-4" />
                    ) : (
                      <ChevronDown className="h-4 w-4" />
                    )}
                  </button>
                  {showPreviewHint && (
                    <div className="mt-2.5 space-y-1.5 rounded-xl bg-slate-50 p-3 text-xs text-slate-600 font-mono">
                      <div>NISN: 0091234501 · Pass: mtsn01 · Kelas IX-A</div>
                      <div>Token Matematika: M3B926 · Token PAI/Arab: ARB309</div>
                      <p className="font-sans text-[11px] text-slate-500">
                        Catatan: Login sekali ke Panel Proktor terlebih dahulu agar data contoh
                        terisi otomatis ke Firestore.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setNisn('0091234501');
                          setPassword('mtsn01');
                          setExamToken('M3B926');
                        }}
                        className="mt-1 font-sans text-xs font-semibold text-emerald-700 hover:underline"
                      >
                        Isi form dengan data contoh di atas
                      </button>
                    </div>
                  )}
                </div>
              </form>
            ) : (
              <div className="mt-6 space-y-5">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Panel Proktor & Admin</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Masuk menggunakan akun Google terdaftar untuk mengelola jadwal, bank soal, kartu
                    peserta, koreksi uraian, dan pengawasan real-time Firestore.
                  </p>
                </div>

                {proktorError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{proktorError}</span>
                  </div>
                )}

                {firebaseUser && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                    <div className="text-xs text-slate-500">Akun Google aktif saat ini:</div>
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {firebaseUser.displayName || 'Pengguna Google'}
                    </div>
                    <div className="font-mono text-xs text-slate-600 truncate">
                      {firebaseUser.email}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        disabled={proktorLoading}
                        onClick={() => void handleProktorGoogleLogin(false)}
                        className="flex h-10 flex-1 items-center justify-center rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                      >
                        {proktorLoading ? 'Memverifikasi…' : 'Buka Panel Proktor'}
                      </button>
                      <button
                        type="button"
                        disabled={proktorLoading}
                        onClick={() => void handleProktorGoogleLogin(true)}
                        className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Ganti Akun
                      </button>
                    </div>
                  </div>
                )}

                {!firebaseUser && (
                  <button
                    type="button"
                    disabled={proktorLoading}
                    onClick={() => void handleProktorGoogleLogin(false)}
                    className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-60"
                  >
                    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                    {proktorLoading ? 'Menghubungkan ke Google…' : 'Masuk dengan Akun Google'}
                  </button>
                )}

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 space-y-1">
                  <div className="font-semibold text-slate-800">Akses Super Admin & Delegasi</div>
                  <p>
                    Login pertama kali dengan akun Super Admin akan menginisialisasi data contoh
                    MTs Nurul Jamil Bombana secara otomatis di database Firestore.
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-slate-500 sm:px-6">
          <span>
            {pengaturan.nama_madrasah} · Kementerian Agama RI · Tahun Pelajaran{' '}
            {pengaturan.tahun_ajaran}
          </span>
          <span className="font-semibold text-slate-700">
            Pengembang Aplikasi BY Arman S.,S.Pd
          </span>
        </div>
      </footer>
    </div>
  );
};
