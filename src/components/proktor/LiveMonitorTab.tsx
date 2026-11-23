import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Unlock,
} from 'lucide-react';
import {
  allowRetakeStudentAttempt,
  forceFinishStudentAttempt,
  type LiveMonitorSnapshot,
  subscribeLiveMonitor,
  unlockAndResetStudentAttempt,
} from '../../services/firestoreCbt';
import type { JadwalUjian, MonitorRow } from '../../types/cbt';

interface LiveMonitorTabProps {
  jadwalList: JadwalUjian[];
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const LiveMonitorTab: React.FC<LiveMonitorTabProps> = ({ jadwalList }) => {
  const defaultId = useMemo(() => {
    const active = jadwalList.find((j) => j.status === 'aktif');
    return active?.id || jadwalList[0]?.id || '';
  }, [jadwalList]);

  const [selectedJadwalId, setSelectedJadwalId] = useState(defaultId);
  const [data, setData] = useState<LiveMonitorSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [liveStreamActive, setLiveStreamActive] = useState(true);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [kelasFilter, setKelasFilter] = useState('SEMUA');
  const [statusFilter, setStatusFilter] = useState('SEMUA');
  const [search, setSearch] = useState('');
  const [busyNisn, setBusyNisn] = useState<string | null>(null);
  const [confirmRetakeNisn, setConfirmRetakeNisn] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedJadwalId && defaultId) setSelectedJadwalId(defaultId);
  }, [defaultId, selectedJadwalId]);

  // Real-time Firestore onSnapshot subscription
  useEffect(() => {
    if (!selectedJadwalId || !liveStreamActive) return;
    setLoading(true);
    const unsub = subscribeLiveMonitor(
      selectedJadwalId,
      (snapshot) => {
        setData(snapshot);
        setLoading(false);
      },
      (err) => {
        setLoading(false);
        setFeedback(`Gagal memuat stream real-time: ${err.message}`);
      }
    );
    return () => unsub();
  }, [selectedJadwalId, liveStreamActive, refreshNonce]);

  const handleManualReload = useCallback(() => {
    setLiveStreamActive(true);
    setRefreshNonce((n) => n + 1);
  }, []);

  const kelasOptions = useMemo(() => {
    const set = new Set<string>();
    (data?.rows || []).forEach((r) => set.add(r.kelas));
    return Array.from(set).sort();
  }, [data?.rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.rows || []).filter((r) => {
      if (kelasFilter !== 'SEMUA' && r.kelas !== kelasFilter) return false;
      if (statusFilter !== 'SEMUA' && r.status_ujian !== statusFilter) return false;
      if (q && !r.nama.toLowerCase().includes(q) && !r.nisn.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data?.rows, kelasFilter, statusFilter, search]);

  const handleUnlock = async (row: MonitorRow) => {
    if (!selectedJadwalId) return;
    setBusyNisn(row.nisn);
    setConfirmRetakeNisn(null);
    setFeedback(null);
    try {
      const { addedExtraMinutes } = await unlockAndResetStudentAttempt(selectedJadwalId, row.nisn);
      setFeedback(
        addedExtraMinutes > 0
          ? `Kunci & sesi login ${row.nama} berhasil dibuka tanpa menghapus jawaban (+${addedExtraMinutes} menit tambahan otomatis).`
          : `Kunci & sesi login ${row.nama} berhasil dibuka tanpa menghapus jawaban.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal membuka kunci peserta.');
    } finally {
      setBusyNisn(null);
    }
  };

  const handleForceFinish = async (row: MonitorRow) => {
    if (!selectedJadwalId) return;
    setBusyNisn(row.nisn);
    setConfirmRetakeNisn(null);
    setFeedback(null);
    try {
      await forceFinishStudentAttempt(selectedJadwalId, row.nisn);
      setFeedback(`Ujian ${row.nama} berhasil diselesaikan paksa dan skor objektif dihitung.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal menyelesaikan paksa.');
    } finally {
      setBusyNisn(null);
    }
  };

  const handleRetake = async (row: MonitorRow) => {
    if (!selectedJadwalId) return;
    setBusyNisn(row.nisn);
    setConfirmRetakeNisn(null);
    setFeedback(null);
    try {
      await allowRetakeStudentAttempt(selectedJadwalId, row.nisn);
      setFeedback(
        `Ujian ulang diizinkan untuk ${row.nama}. Lembar jawaban lama dihapus dan sesi login dibuka kembali.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal mereset ujian peserta.');
    } finally {
      setBusyNisn(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Filter & Polling Controls */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex-1 min-w-0 max-w-md">
          <label className="block text-xs font-semibold text-slate-600">
            Pilih Jadwal Ujian Dipantau
          </label>
          <select
            value={selectedJadwalId}
            onChange={(e) => setSelectedJadwalId(e.target.value)}
            className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            {jadwalList.length === 0 && <option value="">Belum ada jadwal</option>}
            {jadwalList.map((j) => (
              <option key={j.id} value={j.id}>
                {j.nama_ujian} ({j.kelas_target}) — Token: {j.token}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {data?.jadwal && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2">
              <KeyRound className="h-4 w-4 text-amber-600" />
              <span className="text-xs font-medium text-slate-600">Token:</span>
              <span className="font-mono text-sm font-bold tracking-widest text-amber-700 tabular-nums">
                {data.jadwal.token}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => setLiveStreamActive((p) => !p)}
            className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
              liveStreamActive
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {liveStreamActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {liveStreamActive ? 'Live Real-Time Aktif' : 'Stream Dijeda'}
          </button>

          <button
            type="button"
            onClick={handleManualReload}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
        </div>
      </div>

      {/* Summary Strip */}
      {data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          {[
            { label: 'Total Peserta', value: data.summary.total_peserta, tone: 'text-slate-900' },
            { label: 'Berlangsung', value: data.summary.berlangsung, tone: 'text-emerald-700' },
            { label: 'Terkunci', value: data.summary.terkunci, tone: 'text-red-600' },
            { label: 'Selesai', value: data.summary.selesai, tone: 'text-slate-700' },
            { label: 'Belum Mulai', value: data.summary.belum_mulai, tone: 'text-slate-500' },
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
              <div className="text-xs font-medium text-slate-500">{stat.label}</div>
              <div className={`mt-1 font-mono text-2xl font-bold tabular-nums ${stat.tone}`}>
                {stat.value}
              </div>
            </div>
          ))}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {feedback}
        </div>
      )}

      {/* Search & Filter Row + Live Data Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau NISN…"
              className="h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={kelasFilter}
              onChange={(e) => setKelasFilter(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"
            >
              <option value="SEMUA">Semua Kelas</option>
              {kelasOptions.map((k) => (
                <option key={k} value={k}>
                  Kelas {k}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              {(
                [
                  ['SEMUA', 'Semua'],
                  ['berlangsung', 'Aktif'],
                  ['terkunci', 'Terkunci'],
                  ['selesai', 'Selesai'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setStatusFilter(k)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    statusFilter === k
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Peserta</th>
                <th className="px-4 py-3">Kelas</th>
                <th className="px-4 py-3">Status Ujian</th>
                <th className="px-4 py-3 text-right">Progres</th>
                <th className="px-4 py-3 text-right">Sisa Waktu</th>
                <th className="px-4 py-3 text-right">Pelanggaran</th>
                <th className="px-4 py-3 text-right">Aksi Cepat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-xs text-slate-500">
                    Tidak ada peserta yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => (
                  <tr key={row.nisn} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{row.nama}</div>
                      <div className="font-mono text-xs text-slate-500 tabular-nums">
                        {row.nisn} {row.status_login === 1 ? '· Sesi Terkunci Perangkat' : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-700">
                      {row.kelas}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold">
                      {row.status_ujian === 'berlangsung' && (
                        <span className="text-emerald-700">Berlangsung</span>
                      )}
                      {row.status_ujian === 'terkunci' && (
                        <span className="inline-flex items-center gap-1 text-red-600">
                          <ShieldAlert className="h-3.5 w-3.5" /> Terkunci
                        </span>
                      )}
                      {row.status_ujian === 'selesai' && (
                        <span className="inline-flex items-center gap-1 text-slate-700">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Selesai (
                          <span className="font-mono tabular-nums">{row.nilai_akhir.toFixed(1)}</span>)
                        </span>
                      )}
                      {row.status_ujian === 'belum_mulai' && (
                        <span className="text-slate-400">Belum Mulai</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-800 tabular-nums">
                      {row.terjawab} / {row.total_soal}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {formatSec(row.sisa_waktu_detik)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-bold tabular-nums">
                      <span
                        className={
                          row.pelanggaran_tab >= 3
                            ? 'text-red-600'
                            : row.pelanggaran_tab > 0
                              ? 'text-amber-600'
                              : 'text-slate-400'
                        }
                      >
                        {row.pelanggaran_tab}x
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                        {(row.status_ujian === 'terkunci' || row.status_login === 1) && (
                          <button
                            type="button"
                            disabled={busyNisn === row.nisn}
                            onClick={() => void handleUnlock(row)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Unlock className="h-3.5 w-3.5" />
                            Buka Kunci & Lanjutkan
                          </button>
                        )}
                        {row.status_ujian !== 'selesai' && row.status_ujian !== 'belum_mulai' && (
                          <button
                            type="button"
                            disabled={busyNisn === row.nisn}
                            onClick={() => void handleForceFinish(row)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50 whitespace-nowrap"
                          >
                            Paksa Selesai
                          </button>
                        )}
                        {row.status_ujian !== 'belum_mulai' &&
                          (confirmRetakeNisn === row.nisn ? (
                            <button
                              type="button"
                              disabled={busyNisn === row.nisn}
                              onClick={() => void handleRetake(row)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-red-600 px-2.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50 whitespace-nowrap"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Hapus & Ulang?
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyNisn === row.nisn}
                              onClick={() => setConfirmRetakeNisn(row.nisn)}
                              title="Hapus lembar jawaban & izinkan ujian ulang dari awal"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              Ujian Ulang
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
