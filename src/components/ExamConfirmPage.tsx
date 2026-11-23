import React from 'react';
import { AlertTriangle, ArrowRight, Clock, FileText, LogOut, ShieldCheck } from 'lucide-react';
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

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <MadrasahLogo logoBase64={pengaturan.logo_base64} size={36} />
            <span className="truncate text-base font-bold tracking-tight text-slate-900">
              {pengaturan.nama_madrasah}
            </span>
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
                {isDemo ? 'Mode Simulasi Lokal' : `Asesmen Madrasah · Tahun Ajaran ${pengaturan.tahun_ajaran}`}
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
                <p className="font-semibold text-slate-900">Tata Tertib Ujian Berbasis Komputer</p>
                <ul className="list-disc space-y-1 pl-4 text-xs sm:text-sm text-slate-700">
                  <li>Dilarang berpindah tab, membuka aplikasi lain, atau keluar dari jendela ujian.</li>
                  <li>
                    Sistem mencatat pelanggaran fokus secara otomatis. Pada pelanggaran ke-3, ujian
                    akan <strong>terkunci otomatis</strong> dan hanya dapat dibuka oleh Proktor.
                  </li>
                  <li>
                    Jawaban tersimpan otomatis di perangkat dan disinkronkan secara berkala ke server.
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
              onClick={onStart}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-emerald-600 whitespace-nowrap"
            >
              Mulai Mengerjakan
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
};
