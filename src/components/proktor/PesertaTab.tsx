import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Download,
  Edit3,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  bulkImportPeserta,
  bulkResetPesertaLogin,
  deletePeserta,
  listPeserta,
  resetPesertaLogin,
  savePeserta,
} from '../../services/firestoreCbt';
import type { PengaturanMadrasah, UserSiswa } from '../../types/cbt';
import { downloadTemplatePesertaExcel, parsePesertaFromExcel } from '../../utils/docTransfer';
import { MadrasahLogo } from '../MadrasahLogo';

interface PesertaTabProps {
  pengaturan: PengaturanMadrasah;
}

const EMPTY_FORM = { id: '', nisn: '', nama: '', kelas: 'IX-A', password: '' };

export const PesertaTab: React.FC<PesertaTabProps> = ({ pengaturan }) => {
  const [peserta, setPeserta] = useState<UserSiswa[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [kelasFilter, setKelasFilter] = useState('SEMUA');
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmMassReset, setConfirmMassReset] = useState(false);
  const [resettingMass, setResettingMass] = useState(false);

  // Print Card View State
  const [printMode, setPrintMode] = useState(false);
  const [printLayout, setPrintLayout] = useState<'kartu' | 'tabel'>('kartu');
  const [printScope, setPrintScope] = useState<'semua' | 'kelas' | 'satuan'>('semua');
  const [printKelas, setPrintKelas] = useState('');
  const [printSingleId, setPrintSingleId] = useState('');

  const loadPeserta = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listPeserta();
      setPeserta(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPeserta();
  }, [loadPeserta]);

  const kelasList = useMemo(() => {
    const s = new Set<string>();
    peserta.forEach((p) => s.add(p.kelas));
    return Array.from(s).sort();
  }, [peserta]);

  useEffect(() => {
    if (!printKelas && kelasList[0]) setPrintKelas(kelasList[0]);
    if (!printSingleId && peserta[0]) setPrintSingleId(peserta[0].id);
  }, [kelasList, peserta, printKelas, printSingleId]);

  const filteredPeserta = useMemo(() => {
    const q = search.trim().toLowerCase();
    return peserta.filter((p) => {
      if (kelasFilter !== 'SEMUA' && p.kelas !== kelasFilter) return false;
      if (q && !p.nama.toLowerCase().includes(q) && !p.nisn.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [peserta, kelasFilter, search]);

  const printTargets = useMemo(() => {
    if (printScope === 'satuan') {
      return peserta.filter((p) => p.id === printSingleId);
    }
    if (printScope === 'kelas') {
      return peserta.filter((p) => p.kelas === printKelas);
    }
    return peserta;
  }, [peserta, printScope, printKelas, printSingleId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    try {
      await savePeserta(form);
      setMessage(form.id ? 'Data peserta berhasil diperbarui.' : 'Peserta baru berhasil ditambahkan.');
      setFormOpen(false);
      await loadPeserta();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menyimpan peserta.');
    }
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const items = await parsePesertaFromExcel(file);
      const imported = await bulkImportPeserta(items);
      setMessage(`Berhasil mengimpor/memperbarui ${imported} peserta dari Excel.`);
      await loadPeserta();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal mengimpor Excel peserta.');
    }
    e.target.value = '';
  };

  const handleResetLogin = async (p: UserSiswa) => {
    try {
      await resetPesertaLogin(p.nisn);
      setMessage(`Sesi login ${p.nama} berhasil direset.`);
      await loadPeserta();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal mereset sesi login.');
    }
  };

  const activeLoginCountInFilter = useMemo(
    () => filteredPeserta.filter((p) => p.status_login === 1).length,
    [filteredPeserta]
  );

  const handleBulkResetLogin = async () => {
    setResettingMass(true);
    setConfirmMassReset(false);
    setMessage(null);
    try {
      const targetNisns = filteredPeserta.map((p) => p.nisn);
      const count = await bulkResetPesertaLogin(targetNisns);
      setMessage(
        count > 0
          ? `Berhasil melepas kunci perangkat untuk ${count} peserta secara massal.`
          : 'Tidak ada sesi perangkat terkunci pada daftar peserta yang dipilih.'
      );
      await loadPeserta();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal melakukan reset login massal.');
    } finally {
      setResettingMass(false);
    }
  };

  const handleDelete = async (nisn: string) => {
    try {
      await deletePeserta(nisn);
      setMessage('Peserta dihapus.');
      await loadPeserta();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menghapus peserta.');
    }
  };

  // ============================================================================
  // A4 PRINT PREVIEW & PRINT EXECUTION MODE
  // ============================================================================
  if (printMode) {
    return (
      <div className="space-y-5">
        {/* Controls (hidden during actual printing via .no-print) */}
        <div className="no-print rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">Cetak Kartu Ujian (A4)</h2>
              <p className="text-xs text-slate-500">
                Elemen navigasi otomatis disembunyikan saat dicetak ke kertas A4 / PDF.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPrintMode(false)}
                className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Kembali ke Daftar
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Printer className="h-4 w-4" />
                Cetak Sekarang (A4)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-600">Pilihan Layout</label>
              <select
                value={printLayout}
                onChange={(e) => setPrintLayout(e.target.value as 'kartu' | 'tabel')}
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
              >
                <option value="kartu">Kartu Potong (Grid 2 Kolom)</option>
                <option value="tabel">Daftar Tabel per Kelas</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-600">Cakupan Peserta</label>
              <select
                value={printScope}
                onChange={(e) => setPrintScope(e.target.value as 'semua' | 'kelas' | 'satuan')}
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
              >
                <option value="semua">Semua Kelas ({peserta.length} siswa)</option>
                <option value="kelas">Per Kelas</option>
                <option value="satuan">Satuan Siswa</option>
              </select>
            </div>

            {printScope === 'kelas' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600">Pilih Kelas</label>
                <select
                  value={printKelas}
                  onChange={(e) => setPrintKelas(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                >
                  {kelasList.map((k) => (
                    <option key={k} value={k}>
                      Kelas {k}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {printScope === 'satuan' && (
              <div>
                <label className="block text-xs font-semibold text-slate-600">Pilih Siswa</label>
                <select
                  value={printSingleId}
                  onChange={(e) => setPrintSingleId(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
                >
                  {peserta.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nama} ({p.kelas} · {p.nisn})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 print:border-0 print:p-0">
          {printLayout === 'kartu' ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 print:grid-cols-2 print:gap-3">
              {printTargets.map((p) => (
                <div
                  key={p.id}
                  className="print-card rounded-xl border border-dashed border-slate-400 p-4 bg-white"
                >
                  <div className="flex items-center gap-3 border-b border-slate-300 pb-2.5">
                    <MadrasahLogo logoBase64={pengaturan.logo_base64} size={36} />
                    <div className="min-w-0">
                      <div className="text-xs font-bold uppercase tracking-wide text-slate-900">
                        Kartu Peserta Asesmen Madrasah
                      </div>
                      <div className="text-xs font-semibold text-emerald-700">
                        {pengaturan.nama_madrasah} · TA {pengaturan.tahun_ajaran}
                      </div>
                    </div>
                  </div>
                  <table className="mt-3 w-full text-xs">
                    <tbody>
                      <tr>
                        <td className="w-24 py-1 text-slate-500">Nama Peserta</td>
                        <td className="py-1 font-bold text-slate-900">: {p.nama}</td>
                      </tr>
                      <tr>
                        <td className="py-1 text-slate-500">Kelas</td>
                        <td className="py-1 font-semibold text-slate-800">: {p.kelas}</td>
                      </tr>
                      <tr>
                        <td className="py-1 text-slate-500">NISN / User</td>
                        <td className="py-1 font-mono font-bold text-slate-900 tabular-nums">
                          : {p.nisn}
                        </td>
                      </tr>
                      <tr>
                        <td className="py-1 text-slate-500">Password</td>
                        <td className="py-1 font-mono font-bold text-emerald-800 tabular-nums">
                          : {p.password}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <div className="mt-3 border-t border-slate-200 pt-2 text-[10px] text-slate-500 flex justify-between">
                    <span>Simpan kartu ini selama ujian berlangsung.</span>
                    <span>Panitia CBT</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-3 border-b-2 border-slate-800 pb-3">
                <MadrasahLogo logoBase64={pengaturan.logo_base64} size={44} />
                <div>
                  <h3 className="text-base font-bold uppercase text-slate-900">
                    Daftar Akun Peserta Asesmen Madrasah
                  </h3>
                  <p className="text-xs text-slate-600">
                    {pengaturan.nama_madrasah} · Tahun Ajaran {pengaturan.tahun_ajaran}
                    {printScope === 'kelas' ? ` · Kelas ${printKelas}` : ''}
                  </p>
                </div>
              </div>

              <table className="print-table w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-300 px-2.5 py-2 w-10 text-center">No</th>
                    <th className="border border-slate-300 px-2.5 py-2">NISN</th>
                    <th className="border border-slate-300 px-2.5 py-2">Nama Peserta</th>
                    <th className="border border-slate-300 px-2.5 py-2 w-20">Kelas</th>
                    <th className="border border-slate-300 px-2.5 py-2 w-28">Password</th>
                    <th className="border border-slate-300 px-2.5 py-2 w-24">Paraf</th>
                  </tr>
                </thead>
                <tbody>
                  {printTargets.map((p, idx) => (
                    <tr key={p.id}>
                      <td className="border border-slate-300 px-2.5 py-2 text-center font-mono">
                        {idx + 1}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 font-mono font-semibold">
                        {p.nisn}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 font-semibold text-slate-900">
                        {p.nama}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2 font-mono">{p.kelas}</td>
                      <td className="border border-slate-300 px-2.5 py-2 font-mono font-bold">
                        {p.password}
                      </td>
                      <td className="border border-slate-300 px-2.5 py-2" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Peserta Ujian & Kartu A4</h2>
          <p className="text-xs text-slate-500">
            Kelola akun NISN peserta, impor massal Excel, reset sesi login, dan cetak kartu ujian.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={downloadTemplatePesertaExcel}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Template Excel
          </button>
          <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap">
            <Upload className="h-3.5 w-3.5 text-emerald-600" />
            Impor Excel
            <input type="file" accept=".xlsx,.xls" onChange={handleImportExcel} className="hidden" />
          </label>
          <button
            type="button"
            onClick={() => setPrintMode(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 whitespace-nowrap"
          >
            <Printer className="h-4 w-4" />
            Cetak Kartu A4
          </button>
          <button
            type="button"
            onClick={() => {
              setForm(EMPTY_FORM);
              setFormOpen(true);
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Tambah Peserta
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {message}
        </div>
      )}

      {formOpen && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900">
            {form.id ? 'Edit Data Peserta' : 'Tambah Peserta Baru'}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input
              type="text"
              required
              value={form.nisn}
              onChange={(e) => setForm({ ...form, nisn: e.target.value })}
              placeholder="NISN (contoh: 0091234509)"
              className="h-10 rounded-xl border border-slate-300 px-3 font-mono text-sm"
            />
            <input
              type="text"
              required
              value={form.nama}
              onChange={(e) => setForm({ ...form, nama: e.target.value })}
              placeholder="Nama Lengkap Siswa"
              className="h-10 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="text"
              required
              value={form.kelas}
              onChange={(e) => setForm({ ...form, kelas: e.target.value })}
              placeholder="Kelas (contoh: IX-A)"
              className="h-10 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="text"
              required
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Password Ujian"
              className="h-10 rounded-xl border border-slate-300 px-3 font-mono text-sm"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            <button
              type="submit"
              className="h-9 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Simpan
            </button>
          </div>
        </form>
      )}

      {/* Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau NISN…"
              className="h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={kelasFilter}
              onChange={(e) => {
                setKelasFilter(e.target.value);
                setConfirmMassReset(false);
              }}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium"
            >
              <option value="SEMUA">Semua Kelas ({peserta.length})</option>
              {kelasList.map((k) => (
                <option key={k} value={k}>
                  Kelas {k}
                </option>
              ))}
            </select>

            {confirmMassReset ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={resettingMass}
                  onClick={() => void handleBulkResetLogin()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {resettingMass ? 'Mereset…' : `Konfirmasi Reset (${activeLoginCountInFilter})`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmMassReset(false)}
                  className="h-9 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={resettingMass || activeLoginCountInFilter === 0}
                onClick={() => setConfirmMassReset(true)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-45 whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Login Massal ({activeLoginCountInFilter})
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">NISN</th>
                <th className="px-4 py-3">Nama Peserta</th>
                <th className="px-4 py-3">Kelas</th>
                <th className="px-4 py-3">Password</th>
                <th className="px-4 py-3">Status Sesi</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-xs text-slate-500">
                    Memuat data peserta…
                  </td>
                </tr>
              ) : (
                filteredPeserta.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800 tabular-nums">
                      {p.nisn}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{p.nama}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{p.kelas}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{p.password}</td>
                    <td className="px-4 py-3 text-xs font-semibold">
                      {p.status_login === 1 ? (
                        <span className="text-emerald-700">Aktif di Perangkat</span>
                      ) : (
                        <span className="text-slate-400">Siap Login</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {p.status_login === 1 && (
                          <button
                            type="button"
                            onClick={() => void handleResetLogin(p)}
                            title="Reset Sesi Login"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            Reset
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setForm({
                              id: p.id,
                              nisn: p.nisn,
                              nama: p.nama,
                              kelas: p.kelas,
                              password: p.password || '',
                            });
                            setFormOpen(true);
                          }}
                          className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(p.id)}
                          className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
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
