import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  PlayCircle,
  Shield,
  UserCheck,
} from 'lucide-react';
import type { AdminUser, PengaturanMadrasah, StudentSessionPayload } from '../types/cbt';
import { ApiError, apiFetch, setAdminToken, setStudentToken } from '../utils/api';
import { MadrasahLogo } from './MadrasahLogo';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: {
            client_id: string;
            callback: (res: { credential: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            options: {
              theme?: string;
              size?: string;
              width?: number;
              text?: string;
              shape?: string;
            }
          ) => void;
        };
      };
    };
  }
}

interface PublicConfig {
  pengaturan: PengaturanMadrasah;
  google_client_id: string;
  local_auth_enabled: boolean;
  local_proktor_claimed: boolean;
}

interface PortalLoginProps {
  config: PublicConfig;
  onStudentLogin: (payload: StudentSessionPayload) => void;
  onAdminLogin: (admin: AdminUser) => void;
  onStartDemo: () => void;
  onRefreshConfig: () => Promise<void>;
}

export const PortalLogin: React.FC<PortalLoginProps> = ({
  config,
  onStudentLogin,
  onAdminLogin,
  onStartDemo,
  onRefreshConfig,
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

  // Proktor form state (first-run claim or local login or Google Identity Services)
  const [proktorEmail, setProktorEmail] = useState('');
  const [proktorNama, setProktorNama] = useState('');
  const [proktorPasscode, setProktorPasscode] = useState('');
  const [proktorLoading, setProktorLoading] = useState(false);
  const [proktorError, setProktorError] = useState('');
  const googleBtnRef = useRef<HTMLDivElement>(null);

  // Load Google Identity Services SDK when GOOGLE_CLIENT_ID is configured
  useEffect(() => {
    if (mode !== 'proktor' || !config.google_client_id) return;

    const initGsi = () => {
      if (!window.google || !googleBtnRef.current) return;
      googleBtnRef.current.innerHTML = '';
      window.google.accounts.id.initialize({
        client_id: config.google_client_id,
        callback: async (response) => {
          setProktorError('');
          setProktorLoading(true);
          try {
            const res = await apiFetch<{ token: string; admin: AdminUser }>(
              '/api/auth/proktor/google',
              {
                method: 'POST',
                body: JSON.stringify({ credential: response.credential }),
              }
            );
            setAdminToken(res.token);
            onAdminLogin(res.admin);
          } catch (err) {
            setProktorError(err instanceof Error ? err.message : 'Gagal masuk dengan Google.');
          } finally {
            setProktorLoading(false);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 340,
        text: 'signin_with',
        shape: 'rectangular',
      });
    };

    if (window.google?.accounts?.id) {
      initGsi();
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initGsi;
    document.head.appendChild(script);
  }, [mode, config.google_client_id, onAdminLogin]);

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStudentError('');
    setStudentLoading(true);
    try {
      const payload = await apiFetch<StudentSessionPayload>('/api/auth/siswa/login', {
        method: 'POST',
        body: JSON.stringify({
          nisn: nisn.trim(),
          password: password.trim(),
          token: examToken.trim().toUpperCase(),
        }),
      });
      setStudentToken(payload.token);
      onStudentLogin(payload);
    } catch (err) {
      setStudentError(err instanceof ApiError ? err.message : 'Gagal login peserta.');
    } finally {
      setStudentLoading(false);
    }
  };

  const handleLocalClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    setProktorError('');
    setProktorLoading(true);
    try {
      const res = await apiFetch<{ token: string; admin: AdminUser }>('/api/auth/proktor/claim', {
        method: 'POST',
        body: JSON.stringify({
          email: proktorEmail.trim(),
          nama: proktorNama.trim(),
          passcode: proktorPasscode.trim(),
        }),
      });
      setAdminToken(res.token);
      await onRefreshConfig();
      onAdminLogin(res.admin);
    } catch (err) {
      setProktorError(err instanceof Error ? err.message : 'Gagal mengaktifkan akun Proktor.');
    } finally {
      setProktorLoading(false);
    }
  };

  const handleLocalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setProktorError('');
    setProktorLoading(true);
    try {
      const res = await apiFetch<{ token: string; admin: AdminUser }>(
        '/api/auth/proktor/local-login',
        {
          method: 'POST',
          body: JSON.stringify({
            email: proktorEmail.trim(),
            passcode: proktorPasscode.trim(),
          }),
        }
      );
      setAdminToken(res.token);
      onAdminLogin(res.admin);
    } catch (err) {
      setProktorError(err instanceof Error ? err.message : 'Gagal masuk ke panel Proktor.');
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
            <MadrasahLogo logoBase64={config.pengaturan.logo_base64} size={36} />
            <span className="text-base font-bold tracking-tight text-slate-900">
              {config.pengaturan.nama_madrasah}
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
              Asesmen Madrasah · Tahun Ajaran {config.pengaturan.tahun_ajaran}
            </p>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl [text-wrap:balance]">
              Sistem Computer-Based Testing {config.pengaturan.nama_madrasah}
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-600">
              Platform asesmen digital standar AKMI dengan dukungan lima tipe soal, perenderan
              rumus matematika KaTeX, naskah Arab RTL, penyimpanan jawaban luring otomatis, dan
              pengawasan proktor secara real-time.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-6 sm:grid-cols-3">
            <div>
              <div className="font-mono text-lg font-bold text-emerald-700 tabular-nums">5 Tipe</div>
              <div className="mt-0.5 text-xs text-slate-600">
                PG, PGK, Benar/Salah, Menjodohkan & Uraian
              </div>
            </div>
            <div>
              <div className="font-mono text-lg font-bold text-amber-600 tabular-nums">1 : 1</div>
              <div className="mt-0.5 text-xs text-slate-600">
                Kunci sesi perangkat & deteksi pindah tab
              </div>
            </div>
            <div>
              <div className="font-mono text-lg font-bold text-slate-900 tabular-nums">KaTeX · RTL</div>
              <div className="mt-0.5 text-xs text-slate-600">
                Rumus sains presisi & font Arab Amiri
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
                  Mode Simulasi Lokal memuat 5 contoh soal lengkap tanpa memerlukan login server.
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

        {/* Right Login Card (Single-elevation surface) */}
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

                {/* Collapsible Local Seeded Accounts Helper for Testing */}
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
                    Kelola jadwal, bank soal, kartu peserta, koreksi uraian, dan ruang pengawasan.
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

                {/* Official Google Identity Services Button when GOOGLE_CLIENT_ID is configured */}
                {config.google_client_id && (
                  <div className="space-y-3">
                    <div className="text-xs font-semibold text-slate-700">
                      Masuk dengan Akun Google Madrasah
                    </div>
                    <div ref={googleBtnRef} className="flex justify-center" />
                  </div>
                )}

                {/* First-Run Bootstrap Claim or Local Proktor Sign-In when GOOGLE_CLIENT_ID is not yet configured */}
                {config.local_auth_enabled && (
                  <div className={config.google_client_id ? 'border-t border-slate-200 pt-4' : ''}>
                    {!config.local_proktor_claimed ? (
                      <form onSubmit={handleLocalClaim} className="space-y-3.5">
                        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-slate-700">
                          <strong>Aktivasi Pertama Kali:</strong> Tetapkan akun Super Admin awal
                          dan kata sandi Proktor untuk mengelola CBT (Google OAuth dapat diaktifkan
                          kapan saja lewat <code className="font-mono">GOOGLE_CLIENT_ID</code>).
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Email Super Admin
                          </label>
                          <input
                            type="email"
                            required
                            value={proktorEmail}
                            onChange={(e) => setProktorEmail(e.target.value)}
                            placeholder="proktor@mtsn3bombana.sch.id"
                            className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Nama Lengkap Proktor
                          </label>
                          <input
                            type="text"
                            required
                            value={proktorNama}
                            onChange={(e) => setProktorNama(e.target.value)}
                            placeholder="Nama Guru / Proktor Utama"
                            className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Buat Kata Sandi Proktor (Min. 6 Karakter)
                          </label>
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={proktorPasscode}
                            onChange={(e) => setProktorPasscode(e.target.value)}
                            placeholder="Masukkan kata sandi baru"
                            className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={proktorLoading}
                          className="flex h-11 w-full items-center justify-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {proktorLoading ? 'Mengaktifkan…' : 'Aktifkan & Masuk Super Admin'}
                        </button>
                      </form>
                    ) : (
                      <form onSubmit={handleLocalLogin} className="space-y-3.5">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Email Proktor (Opsional)
                          </label>
                          <input
                            type="email"
                            value={proktorEmail}
                            onChange={(e) => setProktorEmail(e.target.value)}
                            placeholder="Kosongkan untuk Super Admin utama"
                            className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-700">
                            Kata Sandi Proktor
                          </label>
                          <input
                            type="password"
                            required
                            value={proktorPasscode}
                            onChange={(e) => setProktorPasscode(e.target.value)}
                            placeholder="Masukkan kata sandi Proktor"
                            className="mt-1 h-11 w-full rounded-xl border border-slate-300 px-3.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={proktorLoading}
                          className="flex h-11 w-full items-center justify-center rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60"
                        >
                          {proktorLoading ? 'Memverifikasi…' : 'Masuk Panel Proktor'}
                        </button>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-slate-500 sm:px-6">
          <span>
            {config.pengaturan.nama_madrasah} · Asesmen Madrasah {config.pengaturan.tahun_ajaran}
          </span>
          <span>Computer-Based Testing (CBT)</span>
        </div>
      </footer>
    </div>
  );
};
