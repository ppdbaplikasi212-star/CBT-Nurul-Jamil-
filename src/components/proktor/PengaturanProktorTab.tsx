import React, { useCallback, useEffect, useState } from 'react';
import {
  DatabaseBackup,
  Download,
  FileText,
  ImagePlus,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  addOrUpdateAdmin,
  type CbtDatabaseBackup,
  exportDatabaseBackup,
  listAdmins,
  parseAndValidateBackupJson,
  removeAdmin,
  restoreDatabaseBackup,
  updatePengaturanMadrasah,
} from '../../services/firestoreCbt';
import type { AdminRole, AdminUser, PengaturanMadrasah } from '../../types/cbt';
import { exportAllBankSoalToWord } from '../../utils/docTransfer';
import { compressImageFile } from '../../utils/imageCompress';
import { MadrasahLogo } from '../MadrasahLogo';

interface PengaturanProktorTabProps {
  currentAdmin: AdminUser;
  pengaturan: PengaturanMadrasah;
  onUpdatedPengaturan: (next: PengaturanMadrasah) => void;
  onRestoredAll?: () => Promise<void>;
}

export const PengaturanProktorTab: React.FC<PengaturanProktorTabProps> = ({
  currentAdmin,
  pengaturan,
  onUpdatedPengaturan,
  onRestoredAll,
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

  // Backup & Restore State
  const [backupIncludeJawaban, setBackupIncludeJawaban] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [backupProgress, setBackupProgress] = useState<string | null>(null);

  const [pendingRestore, setPendingRestore] = useState<CbtDatabaseBackup | null>(null);
  const [restoreFileName, setRestoreFileName] = useState('');
  const [restoreIncludeAdmins, setRestoreIncludeAdmins] = useState(true);
  const [restoreIncludeJawaban, setRestoreIncludeJawaban] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<string | null>(null);

  useEffect(() => {
    setNamaMadrasah(pengaturan.nama_madrasah);
    setTahunAjaran(pengaturan.tahun_ajaran);
    setLogoBase64(pengaturan.logo_base64 || '');
  }, [pengaturan]);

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

  const handleExportBackup = async () => {
    setBackingUp(true);
    setMessage(null);
    setBackupProgress('Memulai proses cadangan database…');
    try {
      const backup = await exportDatabaseBackup({
        includeJawaban: backupIncludeJawaban,
        onProgress: (st) => setBackupProgress(st),
      });

      const jsonStr = JSON.stringify(backup, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
      const slug = (backup.pengaturan.nama_madrasah || 'madrasah')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 32);

      const a = document.createElement('a');
      a.href = url;
      a.download = `backup-cbt-${slug}-${stamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setMessage(
        `Backup berhasil diunduh (${backup.jadwal_ujian.length} jadwal, ${backup.bank_soal.length} soal, ${backup.users_siswa.length} peserta, ${backup.admins.length} proktor${
          backup.jawaban_siswa.length > 0 ? `, ${backup.jawaban_siswa.length} jawaban siswa` : ''
        }).`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal mengunduh backup database.');
    } finally {
      setBackingUp(false);
      setBackupProgress(null);
    }
  };

  const handleExportAllSoalWord = async () => {
    setBackingUp(true);
    setMessage(null);
    setBackupProgress('Menarik seluruh jadwal & bank soal untuk ekspor Word…');
    try {
      const backup = await exportDatabaseBackup({
        includeJawaban: false,
        onProgress: (st) => setBackupProgress(st),
      });
      exportAllBankSoalToWord(
        backup.jadwal_ujian,
        backup.bank_soal,
        backup.pengaturan.nama_madrasah || pengaturan.nama_madrasah,
        backup.pengaturan.tahun_ajaran || pengaturan.tahun_ajaran
      );
      setMessage(
        `Ekspor Word berhasil (${backup.bank_soal.length} soal dari ${backup.jadwal_ujian.length} jadwal). File .doc siap dibuka di Microsoft Word atau diimpor ulang ke database baru.`
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal mengekspor seluruh soal ke Word.');
    } finally {
      setBackingUp(false);
      setBackupProgress(null);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMessage(null);
    setConfirmRestore(false);
    try {
      const text = await file.text();
      const parsed = parseAndValidateBackupJson(text);
      setPendingRestore(parsed);
      setRestoreFileName(file.name);
      setRestoreIncludeJawaban(parsed.jawaban_siswa.length > 0);
    } catch (err) {
      setPendingRestore(null);
      setRestoreFileName('');
      setMessage(err instanceof Error ? err.message : 'File backup tidak valid.');
    }
  };

  const handleExecuteRestore = async () => {
    if (!pendingRestore) return;
    setRestoring(true);
    setConfirmRestore(false);
    setMessage(null);
    setRestoreProgress('Memulai pemulihan data ke database aktif…');
    try {
      const summary = await restoreDatabaseBackup(pendingRestore, {
        includeAdmins: restoreIncludeAdmins && currentAdmin.role === 'super_admin',
        includeJawaban: restoreIncludeJawaban,
        currentRole: currentAdmin.role,
        onProgress: (st) => setRestoreProgress(st),
      });

      await loadAdmins();
      if (onRestoredAll) {
        await onRestoredAll();
      }

      setMessage(
        `Pemulihan selesai! Dipulihkan: ${summary.jadwalRestored} jadwal, ${summary.soalRestored} bank soal, ${summary.pesertaRestored} peserta, ${summary.adminsRestored} proktor${
          summary.jawabanRestored > 0 ? `, ${summary.jawabanRestored} lembar jawaban` : ''
        }. Paket soal publik dan lookup login telah disusun ulang otomatis.`
      );
      setPendingRestore(null);
      setRestoreFileName('');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal memulihkan data backup.');
    } finally {
      setRestoring(false);
      setRestoreProgress(null);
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

      {/* 3. Backup & Restore Database (.json) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Backup & Restore Database (.json)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Cadangkan seluruh bank soal (beserta gambar &amp; kunci), jadwal, token, peserta, dan
              identitas madrasah ke 1 file JSON untuk dipindahkan ke database Firestore baru kapan
              saja.
            </p>
          </div>
          <DatabaseBackup className="h-5 w-5 text-emerald-600 shrink-0" />
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Backup Panel */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">1. Unduh Cadangan (Backup)</h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Mengekspor pengaturan madrasah, proktor, peserta, seluruh jadwal ujian, dan seluruh
                bank soal ke perangkat Anda.
              </p>
            </div>

            <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={backupIncludeJawaban}
                onChange={(e) => setBackupIncludeJawaban(e.target.checked)}
                disabled={backingUp}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
              />
              <span>
                Sertakan riwayat jawaban &amp; nilai siswa (<em>opsional; biarkan kosong jika hanya
                memindahkan soal, jadwal &amp; akun peserta agar hemat kuota baca</em>)
              </span>
            </label>

            {backupProgress && (
              <div className="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-medium text-emerald-800">
                {backupProgress}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={backingUp || restoring}
                onClick={() => void handleExportBackup()}
                className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {backingUp ? 'Memproses…' : 'Unduh Backup Lengkap (.json)'}
              </button>
              <button
                type="button"
                disabled={backingUp || restoring}
                onClick={() => void handleExportAllSoalWord()}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
              >
                <FileText className="h-4 w-4" />
                Ekspor Semua Soal ke Word (.doc)
              </button>
            </div>
          </div>

          {/* Restore Panel */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                2. Pulihkan ke Database Ini (Restore)
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Muat file <code className="font-mono">.json</code> hasil backup ke database baru.
                Paket soal publik, lookup token, dan login peserta akan dibangun ulang otomatis.
              </p>
            </div>

            <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Upload className="h-4 w-4 text-amber-600" />
              {restoreFileName ? `File: ${restoreFileName}` : 'Pilih File Backup (.json)'}
              <input
                type="file"
                accept=".json,application/json"
                disabled={restoring || backingUp}
                onChange={handleSelectRestoreFile}
                className="hidden"
              />
            </label>

            {pendingRestore && (
              <div className="rounded-xl border border-amber-200 bg-white p-3.5 space-y-3">
                <div className="text-xs font-semibold text-slate-800">
                  Pratinjau Isi Backup ({pendingRestore.pengaturan.nama_madrasah})
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px] text-slate-600 sm:grid-cols-3">
                  <div>Jadwal: {pendingRestore.jadwal_ujian.length}</div>
                  <div>Bank Soal: {pendingRestore.bank_soal.length}</div>
                  <div>Peserta: {pendingRestore.users_siswa.length}</div>
                  <div>Proktor: {pendingRestore.admins.length}</div>
                  <div>Jawaban: {pendingRestore.jawaban_siswa.length}</div>
                  <div>
                    Tgl: {new Date(pendingRestore.exportedAt).toLocaleDateString('id-ID')}
                  </div>
                </div>

                <div className="space-y-1.5 border-t border-slate-100 pt-2.5">
                  {currentAdmin.role === 'super_admin' && pendingRestore.admins.length > 0 && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={restoreIncludeAdmins}
                        onChange={(e) => setRestoreIncludeAdmins(e.target.checked)}
                        disabled={restoring}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                      />
                      Pulihkan daftar email Proktor &amp; Admin ({pendingRestore.admins.length})
                    </label>
                  )}
                  {pendingRestore.jawaban_siswa.length > 0 && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={restoreIncludeJawaban}
                        onChange={(e) => setRestoreIncludeJawaban(e.target.checked)}
                        disabled={restoring}
                        className="h-4 w-4 rounded border-slate-300 text-emerald-600"
                      />
                      Pulihkan riwayat jawaban &amp; nilai siswa (
                      {pendingRestore.jawaban_siswa.length})
                    </label>
                  )}
                </div>

                {restoreProgress && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
                    {restoreProgress}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {confirmRestore ? (
                    <>
                      <button
                        type="button"
                        disabled={restoring}
                        onClick={() => void handleExecuteRestore()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                      >
                        {restoring ? 'Memulihkan…' : 'Konfirmasi Restore Sekarang'}
                      </button>
                      <button
                        type="button"
                        disabled={restoring}
                        onClick={() => setConfirmRestore(false)}
                        className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                      >
                        Batal
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={restoring}
                      onClick={() => setConfirmRestore(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {restoring ? 'Memulihkan…' : 'Pulihkan Data ke Database Ini'}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4. Firebase Firestore Architecture & Quota Summary */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
        <h3 className="text-sm font-bold text-slate-900">
          Arsitektur Hemat Kuota Firebase Firestore (Aman 2 Mapel/Hari)
        </h3>
        <div className="grid grid-cols-1 gap-4 text-xs text-slate-600 sm:grid-cols-3">
          <div>
            <div className="font-semibold text-slate-900">1-Read Paket Soal &amp; Cache 30 Menit</div>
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
              (0 idle heartbeat). Untuk 150 siswa &times; 2 mapel/hari hanya memakai ~2.700 write.
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900">Ruang Proktor Hemat Read Units</div>
            <p className="mt-1">
              Ruang Proktor Live berjalan dalam <strong>Mode Hemat (Manual Refresh)</strong> secara
              default tanpa membaca gambar <code className="font-mono">bank_soal</code>, dengan
              cache peserta 10 menit dan auto-jeda saat tab berpindah.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
