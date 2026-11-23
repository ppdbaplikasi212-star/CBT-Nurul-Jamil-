import { useCallback, useEffect, useState } from 'react';
import { ExamConfirmPage } from './components/ExamConfirmPage';
import { PortalLogin } from './components/PortalLogin';
import { StudentExamWorkspace } from './components/StudentExamWorkspace';
import { ProktorDashboard } from './components/proktor/ProktorDashboard';
import { DEMO_JADWAL, DEMO_SOAL } from './data/demoExam';
import type { AdminUser, PengaturanMadrasah, StudentSessionPayload } from './types/cbt';
import { apiFetch, setAdminToken, setStudentToken } from './utils/api';

interface PublicConfig {
  pengaturan: PengaturanMadrasah;
  google_client_id: string;
  local_auth_enabled: boolean;
  local_proktor_claimed: boolean;
}

type AppView =
  | { kind: 'portal' }
  | { kind: 'student_confirm'; session: StudentSessionPayload; isDemo: boolean }
  | { kind: 'student_exam'; session: StudentSessionPayload; isDemo: boolean }
  | { kind: 'proktor'; admin: AdminUser };

const DEFAULT_CONFIG: PublicConfig = {
  pengaturan: {
    id: 1,
    nama_madrasah: 'MTsN 3 Bombana',
    tahun_ajaran: '2026/2027',
    logo_base64: '',
  },
  google_client_id: '',
  local_auth_enabled: true,
  local_proktor_claimed: false,
};

export default function App() {
  const [config, setConfig] = useState<PublicConfig>(DEFAULT_CONFIG);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<AppView>({ kind: 'portal' });

  const loadConfig = useCallback(async () => {
    try {
      const res = await apiFetch<PublicConfig>('/api/config/public');
      setConfig(res);
    } catch {
      // fallback to default branding
    }
  }, []);

  // Bootstrap public branding + restore active HttpOnly session on reload
  useEffect(() => {
    let active = true;
    (async () => {
      await loadConfig();

      // Try restoring active student exam session (refresh resilience)
      try {
        const stSession = await apiFetch<StudentSessionPayload>('/api/auth/siswa/session', {
          scope: 'student',
        });
        if (active && stSession?.siswa && stSession?.jadwal && stSession?.progress) {
          if (stSession.token) setStudentToken(stSession.token);
          if (stSession.progress.status_ujian !== 'selesai') {
            setView({ kind: 'student_exam', session: stSession, isDemo: false });
            setBooting(false);
            return;
          }
        }
      } catch {
        // no active student session
      }

      // Try restoring active proktor session
      try {
        const pr = await apiFetch<{ admin: AdminUser }>('/api/proktor/me', { scope: 'admin' });
        if (active && pr?.admin) {
          setView({ kind: 'proktor', admin: pr.admin });
          setBooting(false);
          return;
        }
      } catch {
        // no active proktor session
      }

      if (active) setBooting(false);
    })();
    return () => {
      active = false;
    };
  }, [loadConfig]);

  const handleStartDemo = () => {
    const demoSession: StudentSessionPayload = {
      token: 'demo',
      siswa: {
        id: 'demo_siswa',
        nisn: '0000000000',
        nama: 'Peserta Simulasi Lokal',
        kelas: 'IX-SIMULASI',
      },
      jadwal: DEMO_JADWAL,
      soal: DEMO_SOAL,
      progress: {
        jawaban: {},
        ragu: {},
        sisa_waktu_detik: DEMO_JADWAL.durasi_menit * 60,
        pelanggaran_tab: 0,
        status_ujian: 'berlangsung',
      },
    };
    setView({ kind: 'student_confirm', session: demoSession, isDemo: true });
  };

  const handleStudentExit = async (isDemo: boolean) => {
    if (!isDemo) {
      try {
        await apiFetch('/api/auth/siswa/logout', { method: 'POST', scope: 'student' });
      } catch {
        // ignore
      }
      setStudentToken(null);
    }
    setView({ kind: 'portal' });
  };

  if (booting) {
    return (
      <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
          <p className="text-xs font-medium text-slate-500">Memuat Sistem CBT Madrasah…</p>
        </div>
      </div>
    );
  }

  if (view.kind === 'student_confirm') {
    return (
      <ExamConfirmPage
        pengaturan={config.pengaturan}
        siswa={view.session.siswa}
        jadwal={view.session.jadwal}
        jumlahSoal={view.session.soal.length}
        sisaWaktuDetik={view.session.progress.sisa_waktu_detik}
        isDemo={view.isDemo}
        onStart={() =>
          setView({ kind: 'student_exam', session: view.session, isDemo: view.isDemo })
        }
        onCancel={() => void handleStudentExit(view.isDemo)}
      />
    );
  }

  if (view.kind === 'student_exam') {
    return (
      <StudentExamWorkspace
        pengaturan={config.pengaturan}
        siswa={view.session.siswa}
        jadwal={view.session.jadwal}
        soalList={view.session.soal}
        initialJawaban={view.session.progress.jawaban}
        initialRagu={view.session.progress.ragu}
        initialSisaDetik={view.session.progress.sisa_waktu_detik}
        initialPelanggaran={view.session.progress.pelanggaran_tab}
        initialStatus={view.session.progress.status_ujian}
        isDemo={view.isDemo}
        onExit={() => void handleStudentExit(view.isDemo)}
      />
    );
  }

  if (view.kind === 'proktor') {
    return (
      <ProktorDashboard
        admin={view.admin}
        pengaturan={config.pengaturan}
        onUpdatedPengaturan={(next) => setConfig((prev) => ({ ...prev, pengaturan: next }))}
        onLogout={() => {
          setAdminToken(null);
          setView({ kind: 'portal' });
        }}
      />
    );
  }

  return (
    <PortalLogin
      config={config}
      onStudentLogin={(session) =>
        setView({ kind: 'student_confirm', session, isDemo: false })
      }
      onAdminLogin={(admin) => setView({ kind: 'proktor', admin })}
      onStartDemo={handleStartDemo}
      onRefreshConfig={loadConfig}
    />
  );
}
