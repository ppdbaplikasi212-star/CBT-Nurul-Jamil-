import React, { useCallback, useEffect, useState } from 'react';
import { ImagePlus, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import {
  addOrUpdateAdmin,
  listAdmins,
  removeAdmin,
  updatePengaturanMadrasah,
} from '../../services/firestoreCbt';
import type { AdminRole, AdminUser, PengaturanMadrasah } from '../../types/cbt';
import { compressImageFile } from '../../utils/imageCompress';
import { MadrasahLogo } from '../MadrasahLogo';

interface PengaturanProktorTabProps {
  currentAdmin: AdminUser;
  pengaturan: PengaturanMadrasah;
  onUpdatedPengaturan: (next: PengaturanMadrasah) => void;
}

export const PengaturanProktorTab: React.FC<PengaturanProktorTabProps> = ({
  currentAdmin,
  pengaturan,
  onUpdatedPengaturan,
}) => {
  const [namaMadrasah, setNamaMadrasah] = useState(pengaturan.nama_madrasah);
  const [tahunAjaran, setTahunAjaran] = useState(pengaturan.tahun_ajaran);
  const [logoBase64, setLogoBase64] = useState(pengaturan.logo_base64 || '');
  const [savingSettings, setSavingSettings] = useState(false);

  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [newEmail, setNewEmail] = useState('');
  const [newNama, setNewNama] = useState('');
  const [newRole, setNewRole] = useState<AdminRole>('proktor');
  const [message, setMessage] = useState<string | null>(null);

  const loadAdmins = useCallback(async () => {
    try {
      const data = await listAdmins();
      setAdmins(data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadAdmins();
  }, [loadAdmins]);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFile(file, 240, 240, 0.85);
      setLogoBase64(compressed);
      setMessage('Logo berhasil dikompresi otomatis. Klik Simpan Identitas untuk menerapkan.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal memproses logo.');
    }
    e.target.value = '';
  };

  const handleSavePengaturan = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setMessage(null);
    try {
      const updated = await updatePengaturanMadrasah({
        nama_madrasah: namaMadrasah.trim(),
        tahun_ajaran: tahunAjaran.trim(),
        logo_base64: logoBase64,
      });
      onUpdatedPengaturan(updated);
      setMessage(
        'Identitas madrasah, tahun ajaran, dan logo berhasil disimpan dan langsung diterapkan.'
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    try {
      await addOrUpdateAdmin({
        email: newEmail.trim(),
        nama: newNama.trim(),
        role: newRole,
      });
      setNewEmail('');
      setNewNama('');
      setNewRole('proktor');
      setMessage('Wewenang Proktor berhasil ditambahkan.');
      await loadAdmins();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menambahkan proktor.');
    }
  };

  const handleRemoveAdmin = async (email: string) => {
    setMessage(null);
    try {
      await removeAdmin(email);
      setMessage(`Akses ${email} berhasil dicabut.`);
      await loadAdmins();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menghapus proktor.');
    }
  };

  return (
    <div className="space-y-6">
      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {message}
        </div>
      )}

      {/* 1. Identitas, Logo & Tahun Ajaran Madrasah */}
      <form
        onSubmit={handleSavePengaturan}
        className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5"
      >
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Identitas, Logo & Tahun Ajaran Madrasah
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Perubahan langsung diterapkan ke header aplikasi, halaman login, dan kop kartu ujian cetak A4.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
          <div className="md:col-span-4 flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-5 text-center space-y-3">
            <MadrasahLogo logoBase64={logoBase64} size={76} />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <ImagePlus className="h-3.5 w-3.5 text-emerald-600" />
                Unggah Logo
                <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
              </label>
              {logoBase64 && (
                <button
                  type="button"
                  onClick={() => setLogoBase64('')}
                  className="text-xs font-semibold text-red-600 hover:underline"
                >
                  Reset Default
                </button>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              Otomatis dikompresi via Canvas ke WebP/JPEG ringan (&le;240px).
            </p>
          </div>

          <div className="md:col-span-8 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Nama Madrasah</label>
              <input
                type="text"
                required
                value={namaMadrasah}
                onChange={(e) => setNamaMadrasah(e.target.value)}
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Tahun Ajaran Aktif
              </label>
              <input
                type="text"
                required
                value={tahunAjaran}
                onChange={(e) => setTahunAjaran(e.target.value)}
                placeholder="2026/2027"
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3.5 font-mono text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                <Save className="h-4 w-4" />
                {savingSettings ? 'Menyimpan…' : 'Simpan Identitas Madrasah'}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* 2. Kelola Wewenang Proktor (Super Admin) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Kelola Wewenang Proktor & Admin</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Delegasikan akses guru/proktor ruangan menggunakan alamat email Google mereka.
            </p>
          </div>
          <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0" />
        </div>

        {currentAdmin.role === 'super_admin' && (
          <form onSubmit={handleAddAdmin} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="guru.proktor@gmail.com"
              className="h-10 sm:col-span-4 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="text"
              required
              value={newNama}
              onChange={(e) => setNewNama(e.target.value)}
              placeholder="Nama Guru / Proktor"
              className="h-10 sm:col-span-4 rounded-xl border border-slate-300 px-3 text-sm"
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as AdminRole)}
              className="h-10 sm:col-span-2 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold"
            >
              <option value="proktor">Proktor</option>
              <option value="super_admin">Super Admin</option>
            </select>
            <button
              type="submit"
              className="inline-flex h-10 sm:col-span-2 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              Tambah
            </button>
          </form>
        )}

        <div className="divide-y divide-slate-200 border-t border-slate-200">
          {admins.map((a) => (
            <div key={a.email} className="flex items-center justify-between gap-3 py-3">
              <div>
                <div className="text-sm font-semibold text-slate-900">{a.nama}</div>
                <div className="text-xs text-slate-500">
                  {a.email} ·{' '}
                  <span className="font-semibold text-emerald-700">
                    {a.role === 'super_admin' ? 'Super Admin' : 'Proktor'}
                  </span>
                </div>
              </div>
              {currentAdmin.role === 'super_admin' &&
                a.email.toLowerCase() !== currentAdmin.email.toLowerCase() && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveAdmin(a.email)}
                    className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                    title="Cabut akses Proktor"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
            </div>
          ))}
        </div>
      </div>

      {/* 3. Firebase Firestore Architecture & Quota Summary */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Arsitektur Hemat Kuota Firebase Firestore (Aman 2 Mapel/Hari)
        </h3>
        <div className="grid grid-cols-1 gap-4 text-xs text-slate-600 sm:grid-cols-3">
          <div>
            <div className="font-semibold text-slate-900">1-Read Paket Soal & Cache 30 Menit</div>
            <p className="mt-1">
              Seluruh butir soal dipublikasikan ke{' '}
              <code className="font-mono">paket_soal_publik</code> tanpa kunci jawaban (1 operasi
              baca per ujian) dan identitas madrasah disimpan di cache sesi 30 menit.
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900">
              Auto-Save Hibrida (~8–10 Write/Siswa/Mapel)
            </div>
            <p className="mt-1">
              Jawaban tersimpan instan di <code className="font-mono">localStorage</code> dan
              disinkronkan ke Firestore hanya tiap 8 perubahan atau 120 detik saat ada perubahan
              (0 idle heartbeat). Untuk 150 siswa &times; 2 mapel/hari hanya memakai ~2.700 write
              (aman di bawah batas 20.000 write/hari Spark).
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900">Pengawasan Real-Time & Kunci 1:1</div>
            <p className="mt-1">
              Ruang Proktor Live memantau status siswa secara langsung via{' '}
              <code className="font-mono">onSnapshot</code>, menegakkan kunci perangkat 1 akun di{' '}
              <code className="font-mono">firestore.rules</code>, serta mendukung Buka Kunci (+15
              menit otomatis) dan Ujian Ulang.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
