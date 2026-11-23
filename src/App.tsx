import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import { ExamConfirmPage } from './components/ExamConfirmPage';
import { PortalLogin } from './components/PortalLogin';
import { StudentExamWorkspace } from './components/StudentExamWorkspace';
import { ProktorDashboard } from './components/proktor/ProktorDashboard';
import { DEMO_JADWAL, DEMO_SOAL } from './data/demoExam';
import { auth } from './firebase';
import {
  DEFAULT_PENGATURAN,
  getPublicPengaturan,
  verifyAndBootstrapAdmin,
} from './services/firestoreCbt';
import type { AdminUser, PengaturanMadrasah, StudentSessionPayload } from './types/cbt';

type AppView =
  | { kind: 'portal' }
  | { kind: 'student_confirm'; session: StudentSessionPayload; isDemo: boolean }
  | { kind: 'student_exam'; session: StudentSessionPayload; isDemo: boolean }
  | { kind: 'proktor'; admin: AdminUser };

const ACTIVE_ROLE_KEY = 'cbt_active_role';

export default function App() {
  const [pengaturan, setPengaturan] = useState<PengaturanMadrasah>(DEFAULT_PENGATURAN);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [view, setView] = useState<AppView>({ kind: 'portal' });

  const loadPengaturan = useCallback(async () => {
    const cfg = await getPublicPengaturan();
    setPengaturan(cfg);
  }, []);

  useEffect(() => {
    let mounted = true;
    void loadPengaturan();

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!mounted) return;
      setFirebaseUser(user);

      // Restore Proktor dashboard cleanly on reload if user was actively in Proktor mode
      if (user && sessionStorage.getItem(ACTIVE_ROLE_KEY) === 'proktor') {
        try {
          const admin = await verifyAndBootstrapAdmin(user);
          if (mounted && admin) {
            await loadPengaturan();
            setView({ kind: 'proktor', admin });
          } else {
            sessionStorage.removeItem(ACTIVE_ROLE_KEY);
          }
        } catch {
          sessionStorage.removeItem(ACTIVE_ROLE_KEY);
        }
      }

      if (mounted) setBooting(false);
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [loadPengaturan]);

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

  const handleStudentExit = () => {
    setView({ kind: 'portal' });
  };

  const handleAdminLogin = (admin: AdminUser) => {
    sessionStorage.setItem(ACTIVE_ROLE_KEY, 'proktor');
    void loadPengaturan();
    setView({ kind: 'proktor', admin });
  };

  const handleAdminLogout = async () => {
    sessionStorage.removeItem(ACTIVE_ROLE_KEY);
    try {
      await signOut(auth);
    } catch {
      // ignore signOut failure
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
        pengaturan={pengaturan}
        siswa={view.session.siswa}
        jadwal={view.session.jadwal}
        jumlahSoal={view.session.soal.length}
        sisaWaktuDetik={view.session.progress.sisa_waktu_detik}
        isDemo={view.isDemo}
        onStart={() =>
          setView({ kind: 'student_exam', session: view.session, isDemo: view.isDemo })
        }
        onCancel={handleStudentExit}
      />
    );
  }

  if (view.kind === 'student_exam') {
    return (
      <StudentExamWorkspace
        pengaturan={pengaturan}
        siswa={view.session.siswa}
        jadwal={view.session.jadwal}
        soalList={view.session.soal}
        initialJawaban={view.session.progress.jawaban}
        initialRagu={view.session.progress.ragu}
        initialSisaDetik={view.session.progress.sisa_waktu_detik}
        initialPelanggaran={view.session.progress.pelanggaran_tab}
        initialStatus={view.session.progress.status_ujian}
        isDemo={view.isDemo}
        onExit={handleStudentExit}
      />
    );
  }

  if (view.kind === 'proktor') {
    return (
      <ProktorDashboard
        admin={view.admin}
        pengaturan={pengaturan}
        onUpdatedPengaturan={(next) => setPengaturan(next)}
        onLogout={() => void handleAdminLogout()}
      />
    );
  }

  return (
    <PortalLogin
      pengaturan={pengaturan}
      firebaseUser={firebaseUser}
      onStudentLogin={(session) =>
        setView({ kind: 'student_confirm', session, isDemo: false })
      }
      onAdminLogin={handleAdminLogin}
      onStartDemo={handleStartDemo}
    />
  );
}
