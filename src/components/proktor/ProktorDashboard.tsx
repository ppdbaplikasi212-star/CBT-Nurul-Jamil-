import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  CalendarClock,
  LogOut,
  Menu,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { getPublicPengaturan, listJadwalUjian } from '../../services/firestoreCbt';
import type { AdminUser, JadwalUjian, PengaturanMadrasah } from '../../types/cbt';
import { MadrasahLogo } from '../MadrasahLogo';
import { BankSoalTab } from './BankSoalTab';
import { JadwalTab } from './JadwalTab';
import { LiveMonitorTab } from './LiveMonitorTab';
import { NilaiAnalisisTab } from './NilaiAnalisisTab';
import { PengaturanProktorTab } from './PengaturanProktorTab';
import { PesertaTab } from './PesertaTab';

interface ProktorDashboardProps {
  admin: AdminUser;
  pengaturan: PengaturanMadrasah;
  onUpdatedPengaturan: (next: PengaturanMadrasah) => void;
  onLogout: () => void;
}

type TabId = 'monitor' | 'jadwal' | 'soal' | 'peserta' | 'nilai' | 'pengaturan';

const NAV_ITEMS: { id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'monitor', label: 'Ruang Proktor Live', icon: Activity },
  { id: 'jadwal', label: 'Jadwal & Token', icon: CalendarClock },
  { id: 'soal', label: 'Bank Soal', icon: BookOpen },
  { id: 'peserta', label: 'Peserta & Kartu', icon: Users },
  { id: 'nilai', label: 'Koreksi & Analisis', icon: Award },
  { id: 'pengaturan', label: 'Identitas & Akses', icon: Settings },
];

export const ProktorDashboard: React.FC<ProktorDashboardProps> = ({
  admin,
  pengaturan,
  onUpdatedPengaturan,
  onLogout,
}) => {
  const [activeTab, setActiveTab] = useState<TabId>('monitor');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [jadwalList, setJadwalList] = useState<JadwalUjian[]>([]);

  const loadJadwal = useCallback(async () => {
    try {
      const data = await listJadwalUjian();
      setJadwalList(data);
    } catch {
      // error boundary or inline feedback handles failures
    }
  }, []);

  useEffect(() => {
    void loadJadwal();
  }, [loadJadwal]);

  const handleLogout = async () => {
    onLogout();
  };

  const activeNav = NAV_ITEMS.find((n) => n.id === activeTab)!;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex">
      {/* Desktop Sidebar (256px) */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-slate-200 lg:bg-white lg:shrink-0">
        <div className="flex items-center gap-3 border-b border-slate-200 px-5 py-4">
          <MadrasahLogo logoBase64={pengaturan.logo_base64} size={36} />
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-slate-900">
              {pengaturan.nama_madrasah}
            </div>
            <div className="text-xs text-slate-500">Panel Proktor · {pengaturan.tahun_ajaran}</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-50 text-emerald-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          <div className="min-w-0">
            <div className="truncate text-xs font-bold text-slate-900">{admin.nama}</div>
            <div className="truncate text-[11px] text-slate-500">
              {admin.email} · {admin.role === 'super_admin' ? 'Super Admin' : 'Proktor'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" />
            Keluar Panel
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {sidebarOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setSidebarOpen(false)}
          />
          <div className="relative flex w-72 max-w-[85vw] flex-col bg-white">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <MadrasahLogo logoBase64={pengaturan.logo_base64} size={32} />
                <span className="truncate text-sm font-bold text-slate-900">
                  {pengaturan.nama_madrasah}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSidebarOpen(false)}
                className="rounded-lg p-1.5 text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setSidebarOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold ${
                      active ? 'bg-emerald-50 text-emerald-800' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-4">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="flex h-10 w-full items-center justify-center gap-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                <LogOut className="h-4 w-4" />
                Keluar Panel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Buka menu navigasi"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="hidden sm:inline text-slate-400">CBT Proktor</span>
              <span className="hidden sm:inline text-slate-300">/</span>
              <h1 className="font-bold text-slate-900 truncate">{activeNav.label}</h1>
            </div>
          </div>

          <div className="text-xs text-slate-500 whitespace-nowrap shrink-0">
            {admin.nama} ·{' '}
            <span className="font-semibold text-emerald-700">
              {admin.role === 'super_admin' ? 'Super Admin' : 'Proktor'}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6 print:max-w-none print:p-0">
          {activeTab === 'monitor' && <LiveMonitorTab jadwalList={jadwalList} />}
          {activeTab === 'jadwal' && (
            <JadwalTab jadwalList={jadwalList} onRefresh={loadJadwal} />
          )}
          {activeTab === 'soal' && (
            <BankSoalTab
              jadwalList={jadwalList}
              pengaturan={pengaturan}
              onRefreshJadwal={loadJadwal}
            />
          )}
          {activeTab === 'peserta' && <PesertaTab pengaturan={pengaturan} />}
          {activeTab === 'nilai' && (
            <NilaiAnalisisTab jadwalList={jadwalList} pengaturan={pengaturan} />
          )}
          {activeTab === 'pengaturan' && (
            <PengaturanProktorTab
              currentAdmin={admin}
              pengaturan={pengaturan}
              onUpdatedPengaturan={onUpdatedPengaturan}
              onRestoredAll={async () => {
                await loadJadwal();
                const refreshed = await getPublicPengaturan(true);
                onUpdatedPengaturan(refreshed);
              }}
            />
          )}
        </main>

        <footer className="no-print border-t border-slate-200 bg-white px-4 py-3.5 sm:px-6">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              {pengaturan.nama_madrasah} · Sistem CBT Asesmen Madrasah Terpadu
            </span>
            <span className="font-semibold text-slate-700">
              Pengembang Aplikasi BY Arman S.,S.Pd
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
};
