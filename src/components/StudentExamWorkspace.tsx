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
  Maximize2,
  RefreshCw,
  Send,
  ShieldAlert,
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
import { isFullscreenSupportedOnDevice, requestExamFullscreen } from './ExamConfirmPage';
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

// ============================================================================
// Firestore Ultra-Hemat Hybrid Write Quota Policy (Safe for 2 Mapel/Hari x 150-300+ Siswa)
// - Every answer click saves INSTANTLY to localStorage (0 Firestore writes)
// - Flushes to Firestore only every 8 answer changes OR every 120s ONLY when dirty
// - Zero idle heartbeat writes (~8–10 writes/student/mapel = ~2,700 writes/day for 150 siswa x 2 mapel)
// ============================================================================
const SYNC_BATCH_CHANGES = 8;
const SYNC_DIRTY_INTERVAL_MS = 120_000;
const TAB_SWITCH_THRESHOLD_MS = 900; // >= 0.9s away from tab/app
const ACCIDENTAL_BLUR_THRESHOLD_MS = 2200; // < 2.2s in-window blur ignored
const FULLSCREEN_GRACE_SECONDS = 5;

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

function isEditableFormElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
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
  const supportsFullscreen = useMemo(() => isFullscreenSupportedOnDevice(), []);

  // Deterministically shuffle questions per student if jadwal.acak_soal = 1
  const orderedSoal = useMemo(() => {
    if (jadwal.acak_soal === 1) {
      return seededShuffle(soalList, `${siswa.nisn}:${jadwal.id}:soal`);
    }
    return [...soalList].sort((a, b) => a.nomor - b.nomor);
  }, [soalList, jadwal.acak_soal, jadwal.id, siswa.nisn]);

  // Restore local draft merged with server state (zero data loss on reload/crash)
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

  const [sisaDetik, setSisaDetik] = useState<number>(() => {
    if (isDemo) return initialSisaDetik;
    try {
      const cached = localStorage.getItem(draftStorageKey);
      if (cached) {
        const parsed = JSON.parse(cached) as { sisaDetik?: number };
        if (typeof parsed.sisaDetik === 'number' && parsed.sisaDetik > 0) {
          return Math.min(initialSisaDetik, parsed.sisaDetik);
        }
      }
    } catch {
      // ignore
    }
    return initialSisaDetik;
  });

  const [currentIdx, setCurrentIdx] = useState(0);
  const [fontScale, setFontScale] = useState<FontScale>('base');
  const [pelanggaran, setPelanggaran] = useState(initialPelanggaran);
  const [statusUjian, setStatusUjian] = useState<StatusUjian>(initialStatus);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerFilter, setDrawerFilter] = useState<'semua' | 'belum' | 'ragu'>('semua');
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
  const [warningModal, setWarningModal] = useState<string | null>(null);
  const [guardToast, setGuardToast] = useState<string | null>(null);
  const [confirmFinishOpen, setConfirmFinishOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [checkingUnlock, setCheckingUnlock] = useState(false);

  // Fullscreen lock overlay state (with 5-second accidental exit grace timer)
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() =>
    supportsFullscreen ? Boolean(document.fullscreenElement) : true
  );
  const [fsGraceRemaining, setFsGraceRemaining] = useState<number>(0);

  const [finishedSummary, setFinishedSummary] = useState<{
    nilai_objektif?: number;
    nilai_akhir?: number;
    has_uraian: boolean;
    terjawab: number;
    total_soal: number;
  } | null>(null);

  // Refs for ultra-hemat dirty-only sync & smart anti-cheat filtering
  const changesSinceSyncRef = useRef(0);
  const pendingSyncRef = useRef(false);
  const syncingRef = useRef(false);
  const lastViolationTsRef = useRef(0);
  const fullscreenTransitionUntilRef = useRef(Date.now() + 2000);
  const lastViewportResizeRef = useRef(0);
  const lastFormFocusRef = useRef(0);
  const hiddenTimerRef = useRef<number | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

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

  const showGuardToast = useCallback((text: string) => {
    setGuardToast(text);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setGuardToast(null);
    }, 3000);
  }, []);

  // Persist instant draft to localStorage on every answer/ragu/time milestone (0 Firestore writes)
  useEffect(() => {
    if (isDemo || statusUjian === 'selesai') return;
    try {
      localStorage.setItem(
        draftStorageKey,
        JSON.stringify({
          jawaban,
          ragu,
          sisaDetik: latestStateRef.current.sisaDetik,
          updatedAt: Date.now(),
        })
      );
    } catch {
      // storage full fallback
    }
  }, [jawaban, ragu, draftStorageKey, isDemo, statusUjian]);

  // Save remaining time to localStorage every 10 seconds locally (0 Firestore writes)
  useEffect(() => {
    if (isDemo || statusUjian !== 'berlangsung') return;
    const id = window.setInterval(() => {
      try {
        const st = latestStateRef.current;
        localStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            jawaban: st.jawaban,
            ragu: st.ragu,
            sisaDetik: st.sisaDetik,
            updatedAt: Date.now(),
          })
        );
      } catch {
        // ignore
      }
    }, 10_000);
    return () => window.clearInterval(id);
  }, [draftStorageKey, isDemo, statusUjian]);

  const syncToServer = useCallback(
    async (
      overrideStatus?: StatusUjian,
      overridePelanggaran?: number,
      force = false
    ) => {
      if (isDemo) return;
      const st = latestStateRef.current;
      if (st.statusUjian === 'selesai') return;
      if (!force && changesSinceSyncRef.current === 0 && !pendingSyncRef.current) {
        return; // Zero idle heartbeat writes!
      }
      if (syncingRef.current && !force) return;

      if (!navigator.onLine) {
        pendingSyncRef.current = true;
        setIsOffline(true);
        return;
      }

      syncingRef.current = true;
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
      } finally {
        syncingRef.current = false;
      }
    },
    [isDemo, jadwal.id, siswa.nisn]
  );

  // Offline / Online listeners: flush queued dirty sync when reconnected
  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      if (pendingSyncRef.current || changesSinceSyncRef.current > 0) {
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

  // Dirty-only periodic safety flush every 120 seconds (zero writes if nothing changed!)
  useEffect(() => {
    if (isDemo || statusUjian !== 'berlangsung') return;
    const id = window.setInterval(() => {
      if (changesSinceSyncRef.current > 0 || pendingSyncRef.current) {
        void syncToServer();
      }
    }, SYNC_DIRTY_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [isDemo, statusUjian, syncToServer]);

  // Best-effort flush on pagehide if there are unsaved changes
  useEffect(() => {
    if (isDemo || statusUjian !== 'berlangsung') return;
    const handlePageHide = () => {
      if (changesSinceSyncRef.current > 0 || pendingSyncRef.current) {
        void syncToServer();
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    return () => window.removeEventListener('pagehide', handlePageHide);
  }, [isDemo, statusUjian, syncToServer]);

  // ============================================================================
  // Screen Wake Lock (Keep mobile screen awake while reading long questions)
  // ============================================================================
  useEffect(() => {
    if (statusUjian !== 'berlangsung') return;
    let wakeLock: { release: () => Promise<void> } | null = null;
    let active = true;

    const acquireWakeLock = async () => {
      try {
        const nav = navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        };
        if (nav.wakeLock && !document.hidden && active) {
          wakeLock = await nav.wakeLock.request('screen');
        }
      } catch {
        // Unsupported or battery saver active — fail silently
      }
    };

    void acquireWakeLock();
    const onVisibility = () => {
      if (!document.hidden) void acquireWakeLock();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      if (wakeLock) {
        void wakeLock.release().catch(() => {});
      }
    };
  }, [statusUjian]);

  // ============================================================================
  // Fullscreen Lock + 5-Second Grace Period (Auto-fallback on iPhone Safari)
  // ============================================================================
  useEffect(() => {
    if (!supportsFullscreen || statusUjian !== 'berlangsung') return;

    const handleFsChange = () => {
      fullscreenTransitionUntilRef.current = Date.now() + 1800;
      const inFs = Boolean(document.fullscreenElement);
      setIsFullscreen(inFs);
      if (!inFs) {
        setFsGraceRemaining(FULLSCREEN_GRACE_SECONDS);
      } else {
        setFsGraceRemaining(0);
      }
    };

    // Check current fullscreen state immediately on mount
    if (!document.fullscreenElement) {
      setIsFullscreen(false);
      setFsGraceRemaining(FULLSCREEN_GRACE_SECONDS);
    }

    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, [supportsFullscreen, statusUjian]);

  // Countdown the 5-second grace timer when exited fullscreen
  useEffect(() => {
    if (!supportsFullscreen || isFullscreen || statusUjian !== 'berlangsung' || fsGraceRemaining <= 0) {
      return;
    }
    const id = window.setTimeout(() => {
      setFsGraceRemaining((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [supportsFullscreen, isFullscreen, statusUjian, fsGraceRemaining]);

  const handleReEnterFullscreen = async () => {
    fullscreenTransitionUntilRef.current = Date.now() + 1800;
    const ok = await requestExamFullscreen();
    if (ok) {
      setIsFullscreen(true);
      setFsGraceRemaining(0);
    }
  };

  // ============================================================================
  // Back Button / Gesture Trap + Context Menu / Copy / Cheat Shortcut Block
  // ============================================================================
  useEffect(() => {
    if (statusUjian !== 'berlangsung') return;

    // Trap browser/Android back gesture
    window.history.pushState({ cbtExamLock: true }, '', window.location.href);
    const onPopState = () => {
      window.history.pushState({ cbtExamLock: true }, '', window.location.href);
      showGuardToast('Tombol Kembali dinonaktifkan selama ujian berlangsung.');
    };

    // Disable right-click / long-press context menu
    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
    };

    // Disable copy/cut outside editable essay inputs
    const onCopyCut = (e: ClipboardEvent) => {
      if (!isEditableFormElement(document.activeElement)) {
        e.preventDefault();
        showGuardToast('Menyalin teks soal dinonaktifkan selama ujian.');
      }
    };

    // Block DevTools & browser cheat shortcuts (F12, Ctrl/Cmd+C/U/P/S, Ctrl+Shift+I/J/C)
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = e.ctrlKey || e.metaKey;
      const inEditable = isEditableFormElement(document.activeElement);

      if (e.key === 'F12') {
        e.preventDefault();
        return;
      }
      if (mod && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) {
        e.preventDefault();
        return;
      }
      if (mod && (key === 'u' || key === 'p' || key === 's')) {
        e.preventDefault();
        return;
      }
      if (mod && (key === 'c' || key === 'x') && !inEditable) {
        e.preventDefault();
        showGuardToast('Menyalin teks soal dinonaktifkan selama ujian.');
      }
    };

    // Track legitimate form/dropdown/keyboard interactions to prevent false-positive violations
    const onFocusIn = (e: FocusEvent) => {
      if (isEditableFormElement(e.target as Element)) {
        lastFormFocusRef.current = Date.now();
      }
    };
    const onViewportResize = () => {
      lastViewportResizeRef.current = Date.now();
    };

    window.addEventListener('popstate', onPopState);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('copy', onCopyCut);
    document.addEventListener('cut', onCopyCut);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('resize', onViewportResize);
    window.visualViewport?.addEventListener('resize', onViewportResize);

    return () => {
      window.removeEventListener('popstate', onPopState);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('copy', onCopyCut);
      document.removeEventListener('cut', onCopyCut);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      window.removeEventListener('resize', onViewportResize);
      window.visualViewport?.removeEventListener('resize', onViewportResize);
    };
  }, [statusUjian, showGuardToast]);

  // ============================================================================
  // Submit Exam (Firestore or Local Demo Calculation)
  // ============================================================================
  const handleSubmitExam = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    setConfirmFinishOpen(false);

    // Exit fullscreen cleanly on submission
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }

    const st = latestStateRef.current;

    if (isDemo) {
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
      changesSinceSyncRef.current = 0;
      pendingSyncRef.current = false;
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

  // Real-time countdown timer (1s tick, auto-submit at 00:00)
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

  // ============================================================================
  // Smart Anti-Cheat Violation Filter (Anti Salah Sentuh HP)
  // - Tab/App switch (>= 0.9s hidden) -> violation
  // - In-window blur (>= 2.2s unfocused) ignoring select/keyboard/fullscreen -> violation
  // - Violations 1 & 2 -> warning modal; Violation 3 -> auto-lock until Proktor unlocks
  // ============================================================================
  useEffect(() => {
    if (statusUjian !== 'berlangsung') return;

    const recordViolation = () => {
      const now = Date.now();
      // Cooldown 3 seconds so visibilitychange + blur never double-count the same event
      if (now - lastViolationTsRef.current < 3000) return;
      lastViolationTsRef.current = now;

      setPelanggaran((prev) => {
        const next = prev + 1;
        if (next >= 3) {
          setStatusUjian('terkunci');
          setWarningModal(null);
          void syncToServer('terkunci', next, true);
        } else {
          setWarningModal(
            `Peringatan Pelanggaran ${next} dari 3: Anda terdeteksi berpindah tab atau meninggalkan layar ujian. Jika mencapai 3 kali pelanggaran, ujian akan terkunci otomatis.`
          );
          void syncToServer('berlangsung', next, true);
        }
        return next;
      });
    };

    const clearPendingTimers = () => {
      if (hiddenTimerRef.current) {
        window.clearTimeout(hiddenTimerRef.current);
        hiddenTimerRef.current = null;
      }
      if (blurTimerRef.current) {
        window.clearTimeout(blurTimerRef.current);
        blurTimerRef.current = null;
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        // Ignore if inside fullscreen transition window
        if (Date.now() < fullscreenTransitionUntilRef.current) return;
        if (hiddenTimerRef.current) window.clearTimeout(hiddenTimerRef.current);
        hiddenTimerRef.current = window.setTimeout(() => {
          if (document.hidden) {
            recordViolation();
          }
        }, TAB_SWITCH_THRESHOLD_MS);
      } else {
        clearPendingTimers();
      }
    };

    const onBlur = () => {
      const now = Date.now();
      // Ignore legitimate dropdown/keyboard/fullscreen interactions
      if (
        now < fullscreenTransitionUntilRef.current ||
        now - lastViewportResizeRef.current < 1500 ||
        now - lastFormFocusRef.current < 1500 ||
        isEditableFormElement(document.activeElement)
      ) {
        return;
      }

      if (blurTimerRef.current) window.clearTimeout(blurTimerRef.current);
      blurTimerRef.current = window.setTimeout(() => {
        const checkNow = Date.now();
        if (
          !document.hasFocus() &&
          !document.hidden &&
          checkNow >= fullscreenTransitionUntilRef.current &&
          checkNow - lastViewportResizeRef.current >= 1500 &&
          !isEditableFormElement(document.activeElement)
        ) {
          recordViolation();
        }
      }, ACCIDENTAL_BLUR_THRESHOLD_MS);
    };

    const onFocus = () => {
      clearPendingTimers();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      clearPendingTimers();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [statusUjian, syncToServer]);

  const currentSoal = orderedSoal[currentIdx];

  const handleAnswerChange = (val: unknown) => {
    if (!currentSoal || statusUjian !== 'berlangsung') return;
    setJawaban((prev) => ({ ...prev, [currentSoal.id]: val }));
    changesSinceSyncRef.current += 1;
    // Ultra-hemat Firestore batching: sync every 8 answer changes
    if (changesSinceSyncRef.current >= SYNC_BATCH_CHANGES) {
      window.setTimeout(() => {
        void syncToServer();
      }, 80);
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
      if (supportsFullscreen) void handleReEnterFullscreen();
      return;
    }
    setCheckingUnlock(true);
    try {
      const uid = auth.currentUser?.uid || '';
      const res = await getStudentAttemptStatus(jadwal.id, siswa.nisn, uid);
      if (res.status_ujian === 'berlangsung') {
        setPelanggaran(res.pelanggaran_tab || 0);
        if (res.sisa_waktu_detik > sisaDetik) {
          setSisaDetik(res.sisa_waktu_detik);
        }
        setStatusUjian('berlangsung');
        if (supportsFullscreen) void handleReEnterFullscreen();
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
            Silakan lapor kepada <strong>Proktor ruangan</strong> agar membuka kunci ujian (dan
            menambah waktu bila perlu) pada menu Ruang Proktor Live.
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
  const showFullscreenOverlay = supportsFullscreen && !isFullscreen;

  return (
    <div className="cbt-exam-locked min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Compact Sticky Exam Top Bar */}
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

      {/* Non-punitive guard toast (Back button / copy block feedback) */}
      {guardToast && (
        <div className="bg-slate-900 px-4 py-2 text-center text-xs font-medium text-white">
          {guardToast}
        </div>
      )}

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

      {/* Mandatory Fullscreen Dark Overlay (when exited fullscreen on supported devices) */}
      {showFullscreenOverlay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-5 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-7 text-center text-white space-y-5">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400">
              <ShieldAlert className="h-7 w-7" />
            </div>
            <div className="space-y-2">
              <h2 className="text-lg font-bold">Mode Layar Penuh Wajib Aktif</h2>
              <p className="text-xs leading-relaxed text-slate-300">
                Soal ujian ditutup sementara karena layar keluar dari mode penuh. Aktifkan kembali
                layar penuh untuk melanjutkan pengerjaan soal.
              </p>
              {fsGraceRemaining > 0 && (
                <p className="font-mono text-xs font-semibold text-amber-400 tabular-nums">
                  Masa tenggang salah sentuh: {fsGraceRemaining} detik
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void handleReEnterFullscreen()}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-500"
            >
              <Maximize2 className="h-4 w-4" />
              Aktifkan Layar Penuh Kembali
            </button>
          </div>
        </div>
      )}

      {/* Mobile Slide-Over Question Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/50 lg:hidden">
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
              onClick={() => {
                setWarningModal(null);
                if (supportsFullscreen && !document.fullscreenElement) {
                  void handleReEnterFullscreen();
                }
              }}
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
