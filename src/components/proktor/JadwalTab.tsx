import React, { useState } from 'react';
import { Copy, Edit3, Plus, RefreshCw, Trash2 } from 'lucide-react';
import {
  createJadwalUjian,
  deleteJadwalUjian,
  regenerateJadwalToken,
  updateJadwalUjian,
} from '../../services/firestoreCbt';
import type { JadwalUjian, StatusJadwal } from '../../types/cbt';

interface JadwalTabProps {
  jadwalList: JadwalUjian[];
  onRefresh: () => Promise<void>;
}

const EMPTY_FORM = {
  id: '',
  nama_ujian: '',
  mapel: '',
  kelas_target: 'IX',
  token: '',
  durasi_menit: 90,
  acak_soal: true,
  acak_opsi: true,
  status: 'nonaktif' as StatusJadwal,
};

export const JadwalTab: React.FC<JadwalTabProps> = ({ jadwalList, onRefresh }) => {
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormOpen(true);
    setMessage(null);
  };

  const openEdit = (j: JadwalUjian) => {
    setForm({
      id: j.id,
      nama_ujian: j.nama_ujian,
      mapel: j.mapel,
      kelas_target: j.kelas_target,
      token: j.token,
      durasi_menit: j.durasi_menit,
      acak_soal: j.acak_soal === 1,
      acak_opsi: j.acak_opsi === 1,
      status: j.status,
    });
    setFormOpen(true);
    setMessage(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const payload = {
        nama_ujian: form.nama_ujian,
        mapel: form.mapel,
        kelas_target: form.kelas_target,
        token: form.token || undefined,
        durasi_menit: Number(form.durasi_menit),
        acak_soal: form.acak_soal ? 1 : 0,
        acak_opsi: form.acak_opsi ? 1 : 0,
        status: form.status,
      };
      if (form.id) {
        await updateJadwalUjian(form.id, payload);
        setMessage('Jadwal ujian berhasil diperbarui.');
      } else {
        await createJadwalUjian(payload);
        setMessage('Jadwal ujian baru berhasil dibuat.');
      }
      setFormOpen(false);
      await onRefresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menyimpan jadwal.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangeStatus = async (j: JadwalUjian, status: StatusJadwal) => {
    try {
      await updateJadwalUjian(j.id, { status });
      await onRefresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal mengubah status jadwal.');
    }
  };

  const handleGenerateToken = async (j: JadwalUjian) => {
    try {
      const token = await regenerateJadwalToken(j.id);
      setMessage(`Token baru untuk ${j.nama_ujian}: ${token}`);
      await onRefresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal memperbarui token.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteJadwalUjian(id);
      setDeleteConfirmId(null);
      setMessage('Jadwal ujian berhasil dihapus.');
      await onRefresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menghapus jadwal.');
    }
  };

  const copyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      setMessage(`Token ${token} disalin ke papan klip.`);
    } catch {
      setMessage(`Token ujian: ${token}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Jadwal Ujian & Token</h2>
          <p className="text-xs text-slate-500">
            Atur sesi asesmen, target kelas, durasi, pengacakan soal/opsi, serta token 6 karakter.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          Buat Jadwal Baru
        </button>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {message}
        </div>
      )}

      {formOpen && (
        <form
          onSubmit={handleSave}
          className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4"
        >
          <h3 className="text-base font-bold text-slate-900">
            {form.id ? 'Edit Jadwal Ujian' : 'Tambah Jadwal Ujian Baru'}
          </h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Nama Ujian</label>
              <input
                type="text"
                required
                value={form.nama_ujian}
                onChange={(e) => setForm({ ...form, nama_ujian: e.target.value })}
                placeholder="Asesmen Madrasah — IPA"
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Mata Pelajaran</label>
              <input
                type="text"
                required
                value={form.mapel}
                onChange={(e) => setForm({ ...form, mapel: e.target.value })}
                placeholder="Ilmu Pengetahuan Alam"
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Tingkat / Kelas Target (misal: VII, VIII, IX, VII.1, atau SEMUA)
              </label>
              <input
                type="text"
                required
                value={form.kelas_target}
                onChange={(e) => setForm({ ...form, kelas_target: e.target.value })}
                placeholder="VII, VII.1, IX-A, atau SEMUA"
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Durasi (Menit)</label>
              <input
                type="number"
                required
                min={5}
                max={360}
                value={form.durasi_menit}
                onChange={(e) => setForm({ ...form, durasi_menit: Number(e.target.value) })}
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Token 6 Karakter (kosongkan = acak otomatis)
              </label>
              <input
                type="text"
                maxLength={6}
                value={form.token}
                onChange={(e) => setForm({ ...form, token: e.target.value.toUpperCase() })}
                placeholder="Otomatis"
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm uppercase tracking-widest focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Status</label>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as StatusJadwal })}
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm focus:border-emerald-600 focus:outline-none"
              >
                <option value="nonaktif">Nonaktif</option>
                <option value="aktif">Aktif</option>
                <option value="selesai">Selesai</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-6 pt-1">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={form.acak_soal}
                onChange={(e) => setForm({ ...form, acak_soal: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600"
              />
              Acak Urutan Soal (Deterministik per Siswa)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={form.acak_opsi}
                onChange={(e) => setForm({ ...form, acak_opsi: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-emerald-600"
              />
              Acak Urutan Opsi Jawaban
            </label>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-10 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              {saving ? 'Menyimpan…' : 'Simpan Jadwal'}
            </button>
          </div>
        </form>
      )}

      {/* Schedule Table */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Jadwal & Mapel</th>
                <th className="px-4 py-3">Target & Durasi</th>
                <th className="px-4 py-3">Token 6 Karakter</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {jadwalList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-xs text-slate-500">
                    Belum ada jadwal ujian. Klik "Buat Jadwal Baru" untuk memulai.
                  </td>
                </tr>
              ) : (
                jadwalList.map((j) => (
                  <tr key={j.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold text-slate-900">{j.nama_ujian}</div>
                      <div className="text-xs text-slate-500">
                        {j.mapel} · <span className="font-mono tabular-nums">{j.jumlah_soal ?? 0} soal</span>
                        {' · '}
                        {j.acak_soal ? 'Acak Soal' : 'Urut'} / {j.acak_opsi ? 'Acak Opsi' : 'Opsi Tetap'}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      <div className="font-semibold">Kelas {j.kelas_target}</div>
                      <div className="font-mono text-slate-500 tabular-nums">{j.durasi_menit} menit</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="inline-flex items-center gap-1.5">
                        <span className="font-mono text-sm font-bold tracking-widest text-amber-700 tabular-nums">
                          {j.token}
                        </span>
                        <button
                          type="button"
                          onClick={() => void copyToken(j.token)}
                          title="Salin Token"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleGenerateToken(j)}
                          title="Generate Token Baru"
                          className="rounded-md p-1.5 text-emerald-600 hover:bg-emerald-50"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                        {(['aktif', 'nonaktif', 'selesai'] as StatusJadwal[]).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() => void handleChangeStatus(j, st)}
                            className={`rounded-md px-2.5 py-1 text-xs font-semibold capitalize transition-colors ${
                              j.status === st
                                ? st === 'aktif'
                                  ? 'bg-emerald-600 text-white'
                                  : st === 'selesai'
                                    ? 'bg-slate-800 text-white'
                                    : 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(j)}
                          className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
                          title="Edit Jadwal"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        {deleteConfirmId === j.id ? (
                          <button
                            type="button"
                            onClick={() => void handleDelete(j.id)}
                            className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-red-700"
                          >
                            Hapus?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeleteConfirmId(j.id)}
                            className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                            title="Hapus Jadwal"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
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
