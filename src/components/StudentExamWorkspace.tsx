import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  Grid2X2,
  Lock,
  RefreshCw,
  Send,
  WifiOff,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  getStudentAttemptStatus,
  submitStudentExam,
  syncStudentExam,
} from '../services/firestoreCbt';
import type { BankSoal, JadwalUjian, PengaturanMadrasah, StatusUjian } from '../types/cbt';
import { seededShuffle } from '../utils/prng';
import { MadrasahLogo } from './MadrasahLogo';
import { type FontScale, QuestionRenderer } from './QuestionRenderer';

interface StudentExamWorkspaceProps {
  pengaturan: PengaturanMadrasah;
  siswa: { nisn: string; nama: string; kelas: string };
  jadwal: JadwalUjian;
  soalList: BankSoal[];
  initialJawaban: Record<string, unknown>;
  initialRagu: Record<string, boolean>;
  initialSisaDetik: number;
  initialPelanggaran: number;
  initialStatus: StatusUjian;
  isDemo?: boolean;
  onExit: () => void;
}

const TIPE_LABEL: Record<BankSoal['tipe_soal'], string> = {
  PG: 'Pilihan Ganda',
  PGK: 'Pilihan Ganda Kompleks',
  BS: 'Benar / Salah',
  MENJODOHKAN: 'Menjodohkan',
  URAIAN: 'Uraian',
};

function isAnswered(val: unknown): boolean {
  if (val === undefined || val === null || val === '') return false;
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === 'object') {
    return Object.values(val as Record<string, unknown>).some(
      (v) => v !== undefined && v !== null && v !== ''
    );
  }
  return String(val).trim().length > 0;
}

function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export const StudentExamWorkspace: React.FC<StudentExamWorkspaceProps> = ({
  pengaturan,
  siswa,
  jadwal,
  soalList,
  initialJawaban,
  initialRagu,
  initialSisaDetik,
  initialPelanggaran,
  initialStatus,
  isDemo = false,
  onExit,
}) => {
  const draftStorageKey = `cbt_draft_${jadwal.id}_${siswa.nisn}`;

  // Deterministically shuffle questions per student if jadwal.acak_soal = 1
  const orderedSoal = useMemo(() => {
    if (jadwal.acak_soal === 1) {
      return seededShuffle(soalList, `${siswa.nisn}:${jadwal.id}:soal`);
    }
    return [...soalList].sort((a, b) => a.nomor - b.nomor);
  }, [soalList, jadwal.acak_soal, jadwal.id, siswa.nisn]);

  // Restore local draft merged with server state (drafts are non-sensitive answer caches, never tokens)
  const [jawaban, setJawaban] = useState<Record<string, unknown>>(() => {
    if (isDemo) return initialJawaban;
    try {
      const cached = localStorage.getItem(draftStorageKey);
      if (cached) {
        const parsed = JSON.parse(cached) as { jawaban?: Record<string, unknown> };
        return { ...initialJawaban, ...(parsed.jawaban || {}) };
      }
    } catch {
      // ignore
    }
    return initialJawaban;
  });

  const [ragu, setRagu] = useState<Record<string, boolean>>(() => {
    if (isDemo) return initialRagu;
    try {
      const cached = localStorage.getItem(draftStorageKey);
      if (cached) {
        const parsed = JSON.parse(cached) as { ragu?: Record<string, boolean> };
        return { ...initialRagu, ...(parsed.ragu || {}) };
      }
    } catch {
      // ignore
    }
    return initialRagu;
  });

  const [currentIdx, setCurrentIdx] = useState(0);
  const [fontScale, setFontScale] = useState<FontScale>('base');
  const [sisaDetik, setSisaDetik] = useState(initialSisaDetik);
  const [pelanggaran, setPelanggaran] = useState(initialPelanggaran);
  const [statusUjian, setStatusUjian] = useState<StatusUjian>(initialStatus);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerFilter, setDrawerFilter] = useState<'semua' | 'belum' | 'ragu'>('semua');
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [warningModal, setWarningModal] = useState<string | null>(null);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [checkingUnlock, setCheckingUnlock] = useState(false);
  const [finishedSummary, setFinishedSummary] = useState<{
    nilai_objektif?: number;
    nilai_akhir?: number;
    has_uraian: boolean;
    terjawab: number;
    total_soal: number;
  } | null>(null);

  // Refs for smart batch syncing (every 4 answer changes OR every 35 seconds)
  const changesSinceSyncRef = useRef(0);
  const pendingSyncRef = useRef(false);
  const lastViolationTsRef = useRef(0);
  const latestStateRef = useRef({
    jawaban,
    ragu,
    sisaDetik,
    pelanggaran,
    statusUjian,
  });

  useEffect(() => {
    latestStateRef.current = { jawaban, ragu, sisaDetik, pelanggaran, statusUjian };
  }, [jawaban, ragu, sisaDetik, pelanggaran, statusUjian]);

  // Persist instant draft to localStorage on every answer/ragu change
  useEffect(() => {
    if (isDemo) return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({ jawaban, ragu, updatedAt: Date.now() })
      );
    } catch {
      // storage full fallback
    }
  }, [jawaban, ragu, draftStorageKey, isDemo]);

  const syncToServer = useCallback(
    async (overrideStatus?: StatusUjian, overridePelanggaran?: number) => {
      if (isDemo) return;
      const st = latestStateRef.current;
      if (st.statusUjian === 'selesai') return;

      if (!navigator.onLine) {
        pendingSyncRef.current = true;
        setIsOffline(true);
        return;
      }

      try {
        const res = await syncStudentExam({
          jadwalId: jadwal.id,
          nisn: siswa.nisn,
          jawaban: st.jawaban,
          ragu: st.ragu,
          sisa_waktu_detik: st.sisaDetik,
          pelanggaran_tab: overridePelanggaran ?? st.pelanggaran,
          status_ujian: overrideStatus ?? st.statusUjian,
        });
        changesSinceSyncRef.current = 0;
        pendingSyncRef.current = false;
        setIsOffline(false);
        if (res.status_ujian === 'terkunci') {
          setStatusUjian('terkunci');
        } else if (res.status_ujian === 'selesai') {
          setStatusUjian('selesai');
        }
      } catch {
        pendingSyncRef.current = true;
        if (!navigator.onLine) setIsOffline(true);
      }
    },
    [isDemo, jadwal.id, siswa.nisn]
  );

  // Offline / Online listeners: flush queued sync when reconnected
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      if (pendingSyncRef.current) {
        void syncToServer();
      }
    };
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncToServer]);

  // Periodic batch sync every 35 seconds (Firestore write quota optimization)
  useEffect(() => {
    if (isDemo || statusUjian !== 'berlangsung') return;
    const id = window.setInterval(() => {
      if (changesSinceSyncRef.current > 0 || pendingSyncRef.current) {
        void syncToServer();
      } else {
        // Light heartbeat sync to update remaining time
        void syncToServer();
      }
    }, 35_000);
    return () => window.clearInterval(id);
  }, [isDemo, statusUjian, syncToServer]);

  // Submit exam (Server or Local Demo calculation)
  const handleSubmitExam = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    setConfirmFinishOpen(false);

    const st = latestStateRef.current;

    if (isDemo) {
      // Calculate local objective score for demo mode
      let maxB = 0;
      let earnedObj = 0;
      let terjawab = 0;
      for (const s of orderedSoal) {
        const b = Number(s.bobot || 1);
        maxB += b;
        const ans = st.jawaban[s.id];
        if (isAnswered(ans)) terjawab++;
        if (s.tipe_soal === 'URAIAN') continue;
        try {
          const key = JSON.parse(s.kunci_json || 'null');
          if (s.tipe_soal === 'PG' && String(ans || '') === String(key)) earnedObj += b;
          if (s.tipe_soal === 'PGK' && Array.isArray(ans) && Array.isArray(key)) {
            const kSet = new Set(key);
            let ok = 0;
            let bad = 0;
            ans.forEach((a) => (kSet.has(a) ? ok++ : bad++));
            earnedObj += Math.max(0, Math.min(1, (ok - bad * 0.5) / kSet.size)) * b;
          }
          if (
            (s.tipe_soal === 'BS' || s.tipe_soal === 'MENJODOHKAN') &&
            ans &&
            typeof ans === 'object' &&
            key &&
            typeof key === 'object'
          ) {
            const keys = Object.keys(key);
            const matched = keys.filter(
              (k) => (ans as Record<string, string>)[k] === (key as Record<string, string>)[k]
            ).length;
            if (keys.length > 0) earnedObj += (matched / keys.length) * b;
          }
        } catch {
          // ignore
        }
      }
      const score = maxB > 0 ? Math.round((earnedObj / maxB) * 10000) / 100 : 0;
      setStatusUjian('selesai');
      setFinishedSummary({
        nilai_objektif: score,
        nilai_akhir: score,
        has_uraian: orderedSoal.some((s) => s.tipe_soal === 'URAIAN'),
        terjawab,
        total_soal: orderedSoal.length,
      });
      setSubmitting(false);
      return;
    }

    try {
      const res = await submitStudentExam({
        jadwalId: jadwal.id,
        nisn: siswa.nisn,
        jawaban: st.jawaban,
        ragu: st.ragu,
        sisa_waktu_detik: st.sisaDetik,
        pelanggaran_tab: st.pelanggaran,
        soalList: orderedSoal,
      });
      localStorage.removeItem(draftStorageKey);
      setStatusUjian('selesai');
      setFinishedSummary(res);
    } catch (err) {
      setWarningModal(
        err instanceof Error
          ? `Gagal mengirim jawaban: ${err.message}. Pastikan koneksi internet aktif lalu coba lagi.`
          : 'Gagal mengirim jawaban.'
      );
    } finally {
      setSubmitting(false);
    }
  }, [submitting, isDemo, orderedSoal, draftStorageKey, jadwal.id, siswa.nisn]);

  // Real-time countdown timer (drift-corrected 1s tick, auto-submit at 00:00)
  useEffect(() => {
    if (statusUjian !== 'berlangsung') return;
    const id = window.setInterval(() => {
      setSisaDetik((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          void handleSubmitExam();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [statusUjian, handleSubmitExam]);

  // Anti-cheat tab/focus monitoring (visibilitychange & window.blur)
  useEffect(() => {
    if (statusUjian !== 'berlangsung') return;

    const recordViolation = () => {
      const now = Date.now();
      // Debounce 2.5s so visibilitychange + blur don't double-count the same switch
      if (now - lastViolationTsRef.current < 2500) return;
      lastViolationTsRef.current = now;

      setPelanggaran((prev) => {
        const next = prev + 1;
        if (next >= 3) {
          setStatusUjian('terkunci');
          setWarningModal(null);
          void syncToServer('terkunci', next);
        } else {
          setWarningModal(
            `Peringatan Pelanggaran ${next} dari 3: Anda terdeteksi meninggalkan layar ujian. Jika mencapai 3 kali pelanggaran, ujian akan terkunci otomatis.`
          );
          void syncToServer('berlangsung', next);
        }
        return next;
      });
    };

    const onVisibility = () => {
      if (document.hidden) recordViolation();
    };
    const onBlur = () => {
      // Ignore blur caused by clicking inside native form elements inside the window
      window.setTimeout(() => {
        if (!document.hasFocus()) {
          recordViolation();
        }
      }, 150);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
    };
  }, [statusUjian, syncToServer]);

  const currentSoal = orderedSoal[currentIdx];

  const handleAnswerChange = (val: unknown) => {
    if (!currentSoal || statusUjian !== 'berlangsung') return;
    setJawaban((prev) => ({ ...prev, [currentSoal.id]: val }));
    changesSinceSyncRef.current += 1;
    // Batch sync every 4 answer changes
    if (changesSinceSyncRef.current >= 4) {
      window.setTimeout(() => {
        void syncToServer();
      }, 50);
    }
  };

  const toggleRagu = () => {
    if (!currentSoal) return;
    setRagu((prev) => ({ ...prev, [currentSoal.id]: !prev[currentSoal.id] }));
    changesSinceSyncRef.current += 1;
  };

  const handleCheckUnlock = async () => {
    if (isDemo) {
      setPelanggaran(0);
      setStatusUjian('berlangsung');
      return;
    }
    setCheckingUnlock(true);
    try {
      const uid = auth.currentUser?.uid || '';
      const res = await getStudentAttemptStatus(jadwal.id, siswa.nisn, uid);
      if (res.status_ujian === 'berlangsung') {
        setPelanggaran(res.pelanggaran_tab || 0);
        setStatusUjian('berlangsung');
      } else if (res.status_ujian === 'selesai') {
        setStatusUjian('selesai');
      }
    } catch {
      onExit();
    } finally {
      setCheckingUnlock(false);
    }
  };

  const answeredCount = useMemo(
    () => orderedSoal.filter((s) => isAnswered(jawaban[s.id])).length,
    [orderedSoal, jawaban]
  );

  const raguCount = useMemo(
    () => orderedSoal.filter((s) => Boolean(ragu[s.id])).length,
    [orderedSoal, ragu]
  );

  const filteredNavIndices = useMemo(() => {
    return orderedSoal
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => {
        if (drawerFilter === 'belum') return !isAnswered(jawaban[s.id]);
        if (drawerFilter === 'ragu') return Boolean(ragu[s.id]);
        return true;
      });
  }, [orderedSoal, drawerFilter, jawaban, ragu]);

  // ============================================================================
  // LOCKED EXAM SCREEN (3rd Anti-Cheat Violation)
  // ============================================================================
  if (statusUjian === 'terkunci') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 text-red-600">
            <Lock className="h-7 w-7" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-bold text-slate-900">Ujian Terkunci Otomatis</h1>
            <p className="text-sm text-slate-600">
              Anda telah mencapai batas pelanggaran keluar fokus/tab sebanyak{' '}
              <span className="font-mono font-bold text-red-600">{pelanggaran} kali</span>. Seluruh
              jawaban Anda sebelumnya tetap aman tersimpan.
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs text-slate-600 text-left">
            Silakan lapor kepada <strong>Proktor ruangan</strong> agar membuka kunci ujian dan
            mereset sesi login Anda pada menu Ruang Proktor Live.
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={handleCheckUnlock}
              disabled={checkingUnlock}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${checkingUnlock ? 'animate-spin' : ''}`} />
              {isDemo ? 'Buka Kunci (Simulasi)' : 'Cek Status Buka Kunci'}
            </button>
            <button
              type="button"
              onClick={onExit}
              className="h-10 w-full rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Kembali ke Halaman Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // FINISHED EXAM SUMMARY SCREEN
  // ============================================================================
  if (statusUjian === 'selesai') {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 space-y-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-semibold text-emerald-700">
                {isDemo ? 'Simulasi Lokal Selesai' : 'Ujian Berhasil Dikirim'}
              </p>
              <h1 className="text-xl font-bold text-slate-900">{jadwal.nama_ujian}</h1>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div>
              <div className="text-xs text-slate-500">Peserta</div>
              <div className="mt-0.5 text-sm font-semibold text-slate-900">{siswa.nama}</div>
              <div className="font-mono text-xs text-slate-500 tabular-nums">
                {siswa.nisn} · {siswa.kelas}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Soal Terjawab</div>
              <div className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {finishedSummary?.terjawab ?? answeredCount} / {orderedSoal.length}
              </div>
            </div>
          </div>

          {finishedSummary && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-1.5">
              {typeof finishedSummary.nilai_objektif === 'number' ? (
                <>
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-semibold text-slate-700">
                      Skor Simulasi (Soal Objektif)
                    </span>
                    <span className="font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                      {finishedSummary.nilai_objektif.toFixed(2)}
                    </span>
                  </div>
                  {finishedSummary.has_uraian && (
                    <p className="text-xs text-slate-600">
                      Paket simulasi ini memuat soal Uraian yang dinilai oleh Guru/Proktor pada
                      ujian sesungguhnya.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-700 leading-relaxed">
                  Seluruh jawaban Anda telah tercatat aman di database Firestore.{' '}
                  {finishedSummary.has_uraian
                    ? 'Paket ujian ini memuat soal Uraian; nilai akhir akan dihitung otomatis setelah Guru/Proktor menyelesaikan koreksi.'
                    : 'Nilai ujian akan diumumkan melalui rekap resmi Proktor Madrasah.'}
                </p>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onExit}
            className="flex h-12 w-full items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            Selesai & Kembali ke Portal
          </button>
        </div>
      </div>
    );
  }

  const isUrgent = sisaDetik < 300;
  const shuffleSeed = jadwal.acak_opsi === 1 ? `${siswa.nisn}:${jadwal.id}` : null;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Compact Sticky Exam Top Bar (<= 15% mobile viewport height) */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-3 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <MadrasahLogo logoBase64={pengaturan.logo_base64} size={32} />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-slate-900">{jadwal.mapel}</div>
              <div className="hidden sm:block truncate text-xs text-slate-500">
                {siswa.nama} · {siswa.kelas}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Countdown Timer */}
            <div
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-sm font-bold tabular-nums ${
                isUrgent
                  ? 'timer-urgent'
                  : 'border border-slate-200 bg-slate-50 text-slate-900'
              }`}
              aria-live="polite"
            >
              <Clock className="h-4 w-4 shrink-0" />
              <span>{formatTimer(sisaDetik)}</span>
            </div>

            {/* Mobile Question Drawer Trigger */}
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex lg:hidden h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Grid2X2 className="h-4 w-4 text-emerald-600" />
              <span className="font-mono tabular-nums">
                {answeredCount}/{orderedSoal.length}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Offline banner only when genuinely offline */}
      {isOffline && !isDemo && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-center text-xs font-medium text-amber-800 flex items-center justify-center gap-2">
          <WifiOff className="h-3.5 w-3.5 shrink-0" />
          <span>
            Koneksi terputus. Jawaban Anda tetap tersimpan di perangkat dan akan dikirim otomatis
            saat online kembali.
          </span>
        </div>
      )}

      {/* Main Two-Column Exam Layout */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-3 py-5 sm:px-6 lg:grid-cols-12">
        {/* Left/Center: Active Question Stage */}
        <main className="lg:col-span-8 xl:col-span-9 flex flex-col">
          {currentSoal ? (
            <div className="flex flex-1 flex-col rounded-2xl border border-slate-200 bg-white">
              {/* Question Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
                <div className="flex items-center gap-2 text-sm text-slate-600">
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    Soal No. {currentIdx + 1}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-xs font-medium text-slate-600">
                    {TIPE_LABEL[currentSoal.tipe_soal]}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    Bobot {currentSoal.bobot}
                  </span>
                </div>

                {/* Font Size Accessibility Controls */}
                <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                  {(['sm', 'base', 'lg'] as FontScale[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => setFontScale(sc)}
                      aria-label={`Ukuran huruf ${sc}`}
                      className={`h-8 rounded-md px-2.5 text-xs font-semibold transition-colors ${
                        fontScale === sc
                          ? 'bg-white text-emerald-700 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {sc === 'sm' ? 'A-' : sc === 'base' ? 'A' : 'A+'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Question Body */}
              <div className="flex-1 p-5 sm:p-7">
                <QuestionRenderer
                  soal={currentSoal}
                  value={jawaban[currentSoal.id]}
                  onChange={handleAnswerChange}
                  fontScale={fontScale}
                  shuffleOptionsSeed={shuffleSeed}
                  onZoomImage={(url) => setZoomImageUrl(url)}
                />
              </div>

              {/* Bottom Navigation Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-4 rounded-b-2xl">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-xs sm:text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <ChevronLeft className="h-4 w-4" />
                  Sebelumnya
                </button>

                <button
                  type="button"
                  onClick={toggleRagu}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-4 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                    ragu[currentSoal.id]
                      ? 'border-amber-500 bg-amber-500 text-white'
                      : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                  }`}
                >
                  <Flag className="h-4 w-4" />
                  Ragu-ragu
                </button>

                {currentIdx < orderedSoal.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setCurrentIdx((i) => Math.min(orderedSoal.length - 1, i + 1))}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-600 px-5 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-emerald-700 whitespace-nowrap"
                  >
                    Berikutnya
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmFinishOpen(true)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-emerald-700 px-5 text-xs sm:text-sm font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap"
                  >
                    <Send className="h-4 w-4" />
                    Selesai Ujian
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Belum ada butir soal pada paket ujian ini.
            </div>
          )}
        </main>

        {/* Right Desktop Navigation Panel */}
        <aside className="hidden lg:block lg:col-span-4 xl:col-span-3">
          <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Daftar Soal</h2>
              <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                {answeredCount}/{orderedSoal.length} dijawab
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
              {(
                [
                  ['semua', 'Semua'],
                  ['belum', 'Belum'],
                  ['ragu', `Ragu (${raguCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setDrawerFilter(key)}
                  className={`rounded-md py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    drawerFilter === key
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-5 gap-2 max-h-[340px] overflow-y-auto pr-1">
              {filteredNavIndices.map(({ s, idx }) => {
                const answered = isAnswered(jawaban[s.id]);
                const isRagu = Boolean(ragu[s.id]);
                const isCurrent = idx === currentIdx;
                let stateCls = 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300';
                if (isRagu) stateCls = 'border-amber-500 bg-amber-400 text-slate-950';
                else if (answered) stateCls = 'border-emerald-600 bg-emerald-600 text-white';

                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setCurrentIdx(idx)}
                    className={`flex h-10 items-center justify-center rounded-lg border font-mono text-xs font-bold tabular-nums transition-transform ${stateCls} ${
                      isCurrent ? 'ring-2 ring-slate-900 ring-offset-1' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-slate-200 pt-3 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm bg-emerald-600" /> Dijawab
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm bg-amber-400" /> Ragu
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-sm border border-slate-300 bg-slate-100" /> Kosong
              </span>
            </div>

            <button
              type="button"
              onClick={() => setConfirmFinishOpen(true)}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-50 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100"
            >
              <Send className="h-4 w-4" />
              Kumpulkan Jawaban
            </button>
          </div>
        </aside>
      </div>

      {/* Mobile Slide-Over Question Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/50 lg:hidden">
          <div className="flex h-full w-80 max-w-[85vw] flex-col bg-white p-5">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Daftar Soal</h2>
                <p className="font-mono text-xs text-slate-500 tabular-nums">
                  {answeredCount} dari {orderedSoal.length} soal dijawab
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-5 gap-2 overflow-y-auto flex-1 content-start">
              {orderedSoal.map((s, idx) => {
                const answered = isAnswered(jawaban[s.id]);
                const isRagu = Boolean(ragu[s.id]);
                const isCurrent = idx === currentIdx;
                let stateCls = 'border-slate-200 bg-slate-50 text-slate-700';
                if (isRagu) stateCls = 'border-amber-500 bg-amber-400 text-slate-950';
                else if (answered) stateCls = 'border-emerald-600 bg-emerald-600 text-white';

                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setCurrentIdx(idx);
                      setDrawerOpen(false);
                    }}
                    className={`flex h-11 items-center justify-center rounded-lg border font-mono text-xs font-bold tabular-nums ${stateCls} ${
                      isCurrent ? 'ring-2 ring-slate-900 ring-offset-1' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                setConfirmFinishOpen(true);
              }}
              className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-semibold text-white"
            >
              <Send className="h-4 w-4" />
              Selesai Ujian
            </button>
          </div>
        </div>
      )}

      {/* Image Zoom Modal */}
      {zoomImageUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
          onClick={() => setZoomImageUrl(null)}
        >
          <div
            className="relative max-h-[90vh] max-w-4xl rounded-2xl bg-white p-3"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setZoomImageUrl(null)}
              aria-label="Tutup pratinjau gambar"
              className="absolute right-3 top-3 rounded-lg bg-slate-900/80 p-2 text-white hover:bg-slate-900"
            >
              <X className="h-4 w-4" />
            </button>
            <img
              src={zoomImageUrl}
              alt="Perbesaran gambar soal"
              referrerPolicy="no-referrer"
              className="max-h-[82vh] w-auto max-w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}

      {/* Anti-Cheat Hard Warning Modal (Violations 1 & 2) */}
      {warningModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-300 bg-white p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Peringatan Pengawasan Ujian</h3>
                <p className="mt-1 text-sm text-slate-700">{warningModal}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWarningModal(null)}
              className="h-11 w-full rounded-xl bg-amber-600 text-sm font-semibold text-white hover:bg-amber-700"
            >
              Saya Mengerti & Lanjutkan Ujian
            </button>
          </div>
        </div>
      )}

      {/* Confirm Submit Modal */}
      {confirmFinishOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
            <div>
              <h3 className="text-lg font-bold text-slate-900">Akhiri & Kumpulkan Ujian?</h3>
              <p className="mt-1 text-sm text-slate-600">
                Pastikan seluruh soal telah diperiksa. Setelah dikumpulkan, Anda tidak dapat
                mengubah jawaban kembali.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3 text-center">
              <div>
                <div className="font-mono text-lg font-bold text-emerald-700 tabular-nums">
                  {answeredCount}
                </div>
                <div className="text-xs text-slate-500">Dijawab</div>
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-amber-600 tabular-nums">
                  {raguCount}
                </div>
                <div className="text-xs text-slate-500">Ragu-ragu</div>
              </div>
              <div>
                <div className="font-mono text-lg font-bold text-slate-700 tabular-nums">
                  {orderedSoal.length - answeredCount}
                </div>
                <div className="text-xs text-slate-500">Kosong</div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmFinishOpen(false)}
                className="h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Periksa Lagi
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitExam()}
                className="h-11 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting ? 'Mengirim…' : 'Ya, Kumpulkan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
