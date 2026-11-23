import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  FileText,
  LogOut,
  Maximize2,
  ShieldCheck,
} from 'lucide-react';
import type { JadwalUjian, PengaturanMadrasah } from '../types/cbt';
import { MadrasahLogo } from './MadrasahLogo';

interface ExamConfirmPageProps {
  pengaturan: PengaturanMadrasah;
  siswa: { nisn: string; nama: string; kelas: string };
  jadwal: JadwalUjian;
  jumlahSoal: number;
  sisaWaktuDetik: number;
  isDemo?: boolean;
  onStart: () => void;
  onCancel: () => void;
}

export function isFullscreenSupportedOnDevice(): boolean {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return false;
  // iPhone/iPod Safari does not support Element.requestFullscreen reliably — auto-fallback safely
  if (/iPhone|iPod/i.test(navigator.userAgent)) return false;
  const el = document.documentElement as HTMLElement & {
    webkitRequestFullscreen?: () => Promise<void> | void;
  };
  return typeof el.requestFullscreen === 'function' || typeof el.webkitRequestFullscreen === 'function';
}

export async function requestExamFullscreen(): Promise<boolean> {
  if (!isFullscreenSupportedOnDevice()) return false;
  try {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (document.fullscreenElement) return true;
    if (typeof el.requestFullscreen === 'function') {
      await el.requestFullscreen();
      return true;
    }
    if (typeof el.webkitRequestFullscreen === 'function') {
      await el.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Graceful fallback if browser declines fullscreen
  }
  return false;
}

export const ExamConfirmPage: React.FC<ExamConfirmPageProps> = ({
  pengaturan,
  siswa,
  jadwal,
  jumlahSoal,
  sisaWaktuDetik,
  isDemo = false,
  onStart,
  onCancel,
}) => {
  const menitTersisa = Math.ceil(sisaWaktuDetik / 60);
  const canFullscreen = isFullscreenSupportedOnDevice();

  const handleStartWithFullscreen = () => {
    if (canFullscreen) {
      void requestExamFullscreen();
    }
    onStart();
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <MadrasahLogo logoBase64={pengaturan.logo_base64} size={36} />
            <div className="min-w-0">
              <div className="truncate text-base font-bold tracking-tight text-slate-900">
                {pengaturan.nama_madrasah}
              </div>
              <div className="truncate text-[11px] text-slate-500">
                Kementerian Agama RI · CBT Asesmen Madrasah Terpadu
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
            <div>
              <p className="text-xs font-semibold text-emerald-700">
                {isDemo
                  ? 'Mode Simulasi Lokal'
                  : `Asesmen Madrasah · Tahun Pelajaran ${pengaturan.tahun_ajaran}`}
              </p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
                Konfirmasi Data Peserta & Tes
              </h1>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Token Ujian</div>
              <div className="font-mono text-lg font-bold tracking-widest text-amber-600 tabular-nums">
                {jadwal.token}
              </div>
            </div>
          </div>

          {/* Identity & Exam Details Grid */}
          <dl className="mt-6 grid grid-cols-1 gap-x-8 gap-y-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Nama Peserta</dt>
              <dd className="mt-1 text-base font-semibold text-slate-900">{siswa.nama}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">NISN · Kelas</dt>
              <dd className="mt-1 font-mono text-sm font-semibold text-slate-800 tabular-nums">
                {siswa.nisn} · {siswa.kelas}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Nama Ujian</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">{jadwal.nama_ujian}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Mata Pelajaran</dt>
              <dd className="mt-1 text-sm font-semibold text-slate-900">{jadwal.mapel}</dd>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3.5 border border-slate-200/80">
              <FileText className="h-5 w-5 text-emerald-600 shrink-0" />
              <div>
                <div className="text-xs text-slate-500">Jumlah Butir Soal</div>
                <div className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {jumlahSoal} Soal
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3.5 border border-slate-200/80">
              <Clock className="h-5 w-5 text-amber-600 shrink-0" />
              <div>
                <div className="text-xs text-slate-500">Alokasi Waktu</div>
                <div className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {menitTersisa} Menit
                </div>
              </div>
            </div>
          </dl>

          {/* Exam Integrity Rules */}
          <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="space-y-1.5 text-sm text-slate-700">
                <p className="font-semibold text-slate-900">
                  Tata Tertib & Penguncian Layar Ujian CBT
                </p>
                <ul className="list-disc space-y-1 pl-4 text-xs sm:text-sm text-slate-700">
                  <li>
                    Ujian berlangsung dalam <strong>Mode Layar Penuh (Fullscreen)</strong> terkunci;
                    tombol Kembali, salin teks, dan klik kanan dinonaktifkan selama tes.
                  </li>
                  <li>
                    Dilarang berpindah tab atau membuka aplikasi lain. Pada pelanggaran ke-3, ujian
                    akan <strong>terkunci otomatis</strong> hingga dibuka oleh Proktor ruangan.
                  </li>
                  <li>
                    Jawaban otomatis tersimpan instan di perangkat dan disinkronkan hemat kuota ke
                    server Firestore.
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {/* Primary Action */}
          <div className="mt-7 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>Kunci sesi perangkat aktif · 1 akun 1 perangkat</span>
            </div>
            <button
              type="button"
              onClick={handleStartWithFullscreen}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600 whitespace-nowrap"
            >
              {canFullscreen && <Maximize2 className="h-4 w-4" />}
              {canFullscreen ? 'Mulai Mengerjakan (Layar Penuh)' : 'Mulai Mengerjakan'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-3.5 text-xs text-slate-500 sm:px-6">
          <span>
            {pengaturan.nama_madrasah} · Kementerian Agama RI
          </span>
          <span className="font-semibold text-slate-700">
            Pengembang Aplikasi BY Arman S.,S.Pd
          </span>
        </div>
      </footer>
    </div>
  );
};
