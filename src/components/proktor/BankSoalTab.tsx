import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownUp,
  Copy,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  ImagePlus,
  LayoutGrid,
  List,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  bulkImportBankSoal,
  createBankSoal,
  deleteBankSoal,
  duplicateBankSoal,
  listBankSoal,
  reorderBankSoal,
  updateBankSoal,
} from '../../services/firestoreCbt';
import type { BankSoal, JadwalUjian, PengaturanMadrasah, TipeSoal } from '../../types/cbt';
import {
  downloadTemplateSoalExcel,
  downloadTemplateSoalWord,
  exportBankSoalToWord,
  parseSoalFromExcel,
  parseSoalFromPlainText,
  parseSoalFromWordFile,
} from '../../utils/docTransfer';
import { compressImageFile } from '../../utils/imageCompress';
import { AcademicText } from '../AcademicText';
import { QuestionRenderer } from '../QuestionRenderer';

interface BankSoalTabProps {
  jadwalList: JadwalUjian[];
  pengaturan: PengaturanMadrasah;
  onRefreshJadwal: () => Promise<void>;
}

const TIPE_LABELS: Record<TipeSoal, string> = {
  PG: 'Pilihan Ganda',
  PGK: 'PG Kompleks',
  BS: 'Benar / Salah',
  MENJODOHKAN: 'Menjodohkan',
  URAIAN: 'Uraian',
};

function safeParse<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const BankSoalTab: React.FC<BankSoalTabProps> = ({
  jadwalList,
  pengaturan,
  onRefreshJadwal,
}) => {
  const [selectedJadwalId, setSelectedJadwalId] = useState(jadwalList[0]?.id || '');
  const [soalList, setSoalList] = useState<BankSoal[]>([]);
  const [loading, setLoading] = useState(false);
  const [viewMode, setViewMode] = useState<'lengkap' | 'ringkas'>('lengkap');
  const [panelMode, setPanelMode] = useState<'list' | 'manual' | 'import'>('list');
  const [message, setMessage] = useState<string | null>(null);

  // Manual Editor State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nomor, setNomor] = useState<number>(1);
  const [tipeSoal, setTipeSoal] = useState<TipeSoal>('PG');
  const [bobot, setBobot] = useState<number>(2);
  const [kontenHtml, setKontenHtml] = useState('');
  const [gambarUrl, setGambarUrl] = useState<string | null>(null);

  // Type-specific editor states
  const [pgOptions, setPgOptions] = useState([
    { kode: 'A', teks: '' },
    { kode: 'B', teks: '' },
    { kode: 'C', teks: '' },
    { kode: 'D', teks: '' },
  ]);
  const [pgKey, setPgKey] = useState('A');
  const [pgkKeys, setPgkKeys] = useState<string[]>(['A']);
  const [bsItems, setBsItems] = useState([
    { id: 'p1', pernyataan: '', kunci: 'B' as 'B' | 'S' },
    { id: 'p2', pernyataan: '', kunci: 'S' as 'B' | 'S' },
  ]);
  const [matchPremis, setMatchPremis] = useState([
    { id: 'm1', teks: '' },
    { id: 'm2', teks: '' },
  ]);
  const [matchRespon, setMatchRespon] = useState([
    { id: 'r1', teks: '' },
    { id: 'r2', teks: '' },
  ]);
  const [matchKeys, setMatchKeys] = useState<Record<string, string>>({ m1: 'r1', m2: 'r2' });
  const [uraianRubrik, setUraianRubrik] = useState('');

  // Import state (Excel, Word .docx, or Paste text)
  const [pasteText, setPasteText] = useState('');
  const [importing, setImporting] = useState(false);

  // Student preview modal state
  const [previewSoal, setPreviewSoal] = useState<BankSoal | null>(null);
  const [previewAnswer, setPreviewAnswer] = useState<unknown>(undefined);

  useEffect(() => {
    if (!selectedJadwalId && jadwalList[0]?.id) {
      setSelectedJadwalId(jadwalList[0].id);
    }
  }, [jadwalList, selectedJadwalId]);

  const loadSoal = useCallback(async () => {
    if (!selectedJadwalId) return;
    setLoading(true);
    try {
      const data = await listBankSoal(selectedJadwalId);
      setSoalList(data);
    } finally {
      setLoading(false);
    }
  }, [selectedJadwalId]);

  useEffect(() => {
    void loadSoal();
  }, [loadSoal]);

  const resetManualForm = (nextNo: number) => {
    setEditingId(null);
    setNomor(nextNo);
    setTipeSoal('PG');
    setBobot(2);
    setKontenHtml('');
    setGambarUrl(null);
    setPgOptions([
      { kode: 'A', teks: '' },
      { kode: 'B', teks: '' },
      { kode: 'C', teks: '' },
      { kode: 'D', teks: '' },
    ]);
    setPgKey('A');
    setPgkKeys(['A']);
    setBsItems([
      { id: 'p1', pernyataan: '', kunci: 'B' },
      { id: 'p2', pernyataan: '', kunci: 'S' },
    ]);
    setMatchPremis([
      { id: 'm1', teks: '' },
      { id: 'm2', teks: '' },
    ]);
    setMatchRespon([
      { id: 'r1', teks: '' },
      { id: 'r2', teks: '' },
    ]);
    setMatchKeys({ m1: 'r1', m2: 'r2' });
    setUraianRubrik('');
  };

  const openCreateManual = () => {
    resetManualForm((soalList[soalList.length - 1]?.nomor || 0) + 1);
    setPanelMode('manual');
    setMessage(null);
  };

  const openEditSoal = (s: BankSoal) => {
    setEditingId(s.id);
    setNomor(s.nomor);
    setTipeSoal(s.tipe_soal);
    setBobot(s.bobot);
    setKontenHtml(s.konten_html);
    setGambarUrl(s.gambar_url || null);

    if (s.tipe_soal === 'PG' || s.tipe_soal === 'PGK') {
      const opts = safeParse<{ kode: string; teks: string }[]>(s.opsi_json, []);
      setPgOptions(opts.length > 0 ? opts : [{ kode: 'A', teks: '' }, { kode: 'B', teks: '' }]);
      if (s.tipe_soal === 'PG') {
        setPgKey(String(safeParse(s.kunci_json, 'A')));
      } else {
        setPgkKeys(safeParse<string[]>(s.kunci_json, ['A']));
      }
    } else if (s.tipe_soal === 'BS') {
      const list = safeParse<{ id: string; pernyataan: string }[]>(s.opsi_json, []);
      const kMap = safeParse<Record<string, 'B' | 'S'>>(s.kunci_json, {});
      setBsItems(list.map((it) => ({ ...it, kunci: kMap[it.id] || 'B' })));
    } else if (s.tipe_soal === 'MENJODOHKAN') {
      const parsed = safeParse<{
        premis: { id: string; teks: string }[];
        respon: { id: string; teks: string }[];
      }>(s.opsi_json, { premis: [], respon: [] });
      setMatchPremis(parsed.premis);
      setMatchRespon(parsed.respon);
      setMatchKeys(safeParse<Record<string, string>>(s.kunci_json, {}));
    } else {
      setUraianRubrik(String(safeParse(s.kunci_json, '')));
    }

    setPanelMode('manual');
    setMessage(null);
  };

  const handleImageUpload = async (file: File) => {
    try {
      const compressed = await compressImageFile(file, 900, 680, 0.78);
      if (compressed.length > 440_000) {
        const smaller = await compressImageFile(file, 640, 480, 0.65);
        setGambarUrl(smaller);
      } else {
        setGambarUrl(compressed);
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    }
  };

  const handleSaveManual = async (e: React.FormEvent, saveAndContinue = false) => {
    e.preventDefault();
    if (!selectedJadwalId) return;

    let opsiPayload: unknown = [];
    let kunciPayload: unknown = '';

    if (tipeSoal === 'PG') {
      opsiPayload = pgOptions.filter((o) => o.teks.trim());
      kunciPayload = pgKey;
    } else if (tipeSoal === 'PGK') {
      opsiPayload = pgOptions.filter((o) => o.teks.trim());
      kunciPayload = pgkKeys;
    } else if (tipeSoal === 'BS') {
      opsiPayload = bsItems.filter((b) => b.pernyataan.trim()).map(({ id, pernyataan }) => ({ id, pernyataan }));
      const kMap: Record<string, string> = {};
      bsItems.forEach((b) => {
        if (b.pernyataan.trim()) kMap[b.id] = b.kunci;
      });
      kunciPayload = kMap;
    } else if (tipeSoal === 'MENJODOHKAN') {
      opsiPayload = {
        premis: matchPremis.filter((p) => p.teks.trim()),
        respon: matchRespon.filter((r) => r.teks.trim()),
      };
      kunciPayload = matchKeys;
    } else {
      opsiPayload = { placeholder: 'Tuliskan jawaban Anda di sini...' };
      kunciPayload = uraianRubrik;
    }

    const payload = {
      id_ujian: selectedJadwalId,
      nomor,
      tipe_soal: tipeSoal,
      konten_html: kontenHtml,
      gambar_url: gambarUrl,
      opsi_json: JSON.stringify(opsiPayload),
      kunci_json: JSON.stringify(kunciPayload),
      bobot,
    };

    try {
      if (editingId) {
        await updateBankSoal(editingId, payload);
        setMessage(`Soal nomor ${nomor} berhasil diperbarui.`);
      } else {
        await createBankSoal(payload);
        setMessage(`Soal nomor ${nomor} berhasil ditambahkan.`);
      }
      await loadSoal();
      await onRefreshJadwal();
      if (saveAndContinue && !editingId) {
        resetManualForm(nomor + 1);
      } else {
        setPanelMode('list');
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal menyimpan soal.');
    }
  };

  const handleBulkImport = async (items: Partial<BankSoal>[], sourceLabel: string) => {
    if (!selectedJadwalId || items.length === 0) {
      setMessage(`Tidak ditemukan soal valid dari ${sourceLabel}.`);
      return;
    }
    setImporting(true);
    try {
      const inserted = await bulkImportBankSoal(selectedJadwalId, items);
      setMessage(`Berhasil mengimpor ${inserted} soal dari ${sourceLabel}.`);
      setPasteText('');
      setPanelMode('list');
      await loadSoal();
      await onRefreshJadwal();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal mengimpor soal.');
    } finally {
      setImporting(false);
    }
  };

  const handleExcelFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const items = await parseSoalFromExcel(file);
      await handleBulkImport(items, 'file Excel (.xlsx)');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal membaca file Excel.');
    }
    e.target.value = '';
  };

  const handleWordFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const items = await parseSoalFromWordFile(file);
      await handleBulkImport(items, 'dokumen Word (.docx)');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Gagal membaca file Word (.docx).');
    }
    e.target.value = '';
  };

  const handleReorder = async () => {
    if (!selectedJadwalId) return;
    await reorderBankSoal(selectedJadwalId);
    setMessage('Nomor soal berhasil diurutkan ulang secara otomatis (1..N).');
    await loadSoal();
  };

  const handleDuplicate = async (soal: BankSoal) => {
    await duplicateBankSoal(soal);
    setMessage('Soal berhasil diduplikasi.');
    await loadSoal();
    await onRefreshJadwal();
  };

  const handleDelete = async (id: string) => {
    if (!selectedJadwalId) return;
    await deleteBankSoal(id, selectedJadwalId);
    setMessage('Soal berhasil dihapus.');
    await loadSoal();
    await onRefreshJadwal();
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex-1 min-w-0 max-w-md">
          <label className="block text-xs font-semibold text-slate-600">Paket Jadwal Ujian</label>
          <select
            value={selectedJadwalId}
            onChange={(e) => {
              setSelectedJadwalId(e.target.value);
              setPanelMode('list');
            }}
            className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
          >
            {jadwalList.map((j) => (
              <option key={j.id} value={j.id}>
                {j.nama_ujian} ({j.mapel}) — {j.jumlah_soal ?? 0} soal
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openCreateManual}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Input Soal Manual
          </button>
          <button
            type="button"
            onClick={() => setPanelMode(panelMode === 'import' ? 'list' : 'import')}
            className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold whitespace-nowrap ${
              panelMode === 'import'
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Upload className="h-4 w-4" />
            Impor Excel / Word
          </button>
          <button
            type="button"
            disabled={soalList.length === 0}
            onClick={() => {
              const currentJadwal = jadwalList.find((j) => j.id === selectedJadwalId);
              if (!currentJadwal || soalList.length === 0) return;
              exportBankSoalToWord(
                currentJadwal,
                soalList,
                pengaturan.nama_madrasah,
                pengaturan.tahun_ajaran
              );
              setMessage(
                `Berhasil mengekspor ${soalList.length} soal (${currentJadwal.mapel}) ke Microsoft Word (.doc). File siap dicetak atau diimpor ulang.`
              );
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-45 whitespace-nowrap"
          >
            <FileText className="h-4 w-4" />
            Ekspor ke Word
          </button>
          <button
            type="button"
            onClick={() => void handleReorder()}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <ArrowDownUp className="h-4 w-4" />
            Urutkan Nomor
          </button>
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {message}
        </div>
      )}

      {/* IMPORT EXCEL / WORD / PASTE TEXT PANEL */}
      {panelMode === 'import' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Excel Import */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Impor dari Excel (.xlsx)</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Mendukung semua 5 tipe soal (PG, PGK, BS, Menjodohkan, Uraian), KaTeX, dan Arab.
                </p>
              </div>
              <FileSpreadsheet className="h-6 w-6 text-emerald-600 shrink-0" />
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={downloadTemplateSoalExcel}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Template Excel
              </button>
              <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700">
                <Upload className="h-3.5 w-3.5" />
                Pilih File .xlsx
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={handleExcelFile}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {/* Word Import */}
          <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Impor dari Word (.docx)</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Gunakan template Word berformat blok [SOAL] lalu unggah file .docx di sini.
                </p>
              </div>
              <FileText className="h-6 w-6 text-amber-600 shrink-0" />
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={downloadTemplateSoalWord}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Template Word
              </button>
              <label className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-xl bg-amber-600 px-4 text-xs font-semibold text-white hover:bg-amber-700">
                <Upload className="h-3.5 w-3.5" />
                Pilih File .docx
                <input type="file" accept=".docx" onChange={handleWordFile} className="hidden" />
              </label>
            </div>
          </div>

          {/* Direct Paste Text Parser (Multi-Nomor) */}
          <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
            <h3 className="text-base font-bold text-slate-900">
              Tempel Teks Soal Multi-Nomor Langsung
            </h3>
            <p className="text-xs text-slate-500">
              Tempel banyak soal sekaligus dengan pemisah <code className="font-mono">[SOAL]</code>{' '}
              (mendukung rumus <code className="font-mono">$...$</code> dan teks Arab).
            </p>
            <textarea
              rows={7}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`[SOAL]\nTIPE: PG\nBOBOT: 2\nPERTANYAAN: Hasil dari $3^2 + 4^2$ adalah...\nA. 20\nB. 25\nC. 30\nD. 35\nKUNCI: B`}
              className="w-full rounded-xl border border-slate-300 p-3.5 font-mono text-xs text-slate-800 focus:border-emerald-600 focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPanelMode('list')}
                className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={importing || !pasteText.trim()}
                onClick={() =>
                  void handleBulkImport(parseSoalFromPlainText(pasteText), 'tempel teks')
                }
                className="h-10 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {importing ? 'Memproses…' : 'Parse & Simpan Semua Soal'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MANUAL QUESTION EDITOR */}
      {panelMode === 'manual' && (
        <form
          onSubmit={(e) => void handleSaveManual(e, false)}
          className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <h3 className="text-base font-bold text-slate-900">
              {editingId ? `Edit Soal Nomor ${nomor}` : 'Tambah Soal Manual'}
            </h3>
            <button
              type="button"
              onClick={() => setPanelMode('list')}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700">Nomor Soal</label>
              <input
                type="number"
                min={1}
                required
                value={nomor}
                onChange={(e) => setNomor(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Tipe Soal (AKMI)</label>
              <select
                value={tipeSoal}
                onChange={(e) => setTipeSoal(e.target.value as TipeSoal)}
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
              >
                {(Object.keys(TIPE_LABELS) as TipeSoal[]).map((t) => (
                  <option key={t} value={t}>
                    {t} — {TIPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700">Bobot Nilai</label>
              <input
                type="number"
                step="0.5"
                min={0.5}
                required
                value={bobot}
                onChange={(e) => setBobot(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-xl border border-slate-300 px-3 font-mono text-sm"
              />
            </div>
          </div>

          {/* Question Body & Live KaTeX/Arabic Preview */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Isi Pertanyaan (Mendukung HTML, KaTeX $...$ / $$...$$, & Teks Arab)
              </label>
              <textarea
                rows={5}
                required
                value={kontenHtml}
                onChange={(e) => setKontenHtml(e.target.value)}
                placeholder="Contoh: Hitunglah nilai $\sqrt{81} + 2^3$ atau tuliskan teks Arab langsung..."
                className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm focus:border-emerald-600 focus:outline-none"
              />
              <div className="mt-2 flex items-center gap-3">
                <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                  <ImagePlus className="h-3.5 w-3.5 text-emerald-600" />
                  {gambarUrl ? 'Ganti Gambar Soal' : 'Unggah Gambar (Auto-Kompres)'}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleImageUpload(f);
                    }}
                    className="hidden"
                  />
                </label>
                {gambarUrl && (
                  <button
                    type="button"
                    onClick={() => setGambarUrl(null)}
                    className="text-xs font-semibold text-red-600 hover:underline"
                  >
                    Hapus Gambar
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="mb-2 text-xs font-semibold text-slate-500">
                Pratinjau Langsung (KaTeX & Arab RTL)
              </div>
              {kontenHtml ? (
                <AcademicText html={kontenHtml} className="text-sm" />
              ) : (
                <p className="text-xs text-slate-400">Pratinjau soal tampil otomatis di sini…</p>
              )}
              {gambarUrl && (
                <img
                  src={gambarUrl}
                  alt="Pratinjau gambar soal"
                  referrerPolicy="no-referrer"
                  className="mt-3 max-h-36 rounded-lg border border-slate-200 bg-white p-1"
                />
              )}
            </div>
          </div>

          {/* Type-specific Answer & Key Builders */}
          {(tipeSoal === 'PG' || tipeSoal === 'PGK') && (
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Opsi Jawaban & Kunci ({tipeSoal === 'PG' ? 'Pilih 1 Kunci' : 'Centang Semua Kunci Benar'})
                </span>
                {pgOptions.length < 5 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPgOptions([
                        ...pgOptions,
                        { kode: String.fromCharCode(65 + pgOptions.length), teks: '' },
                      ])
                    }
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    + Tambah Opsi E
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {pgOptions.map((opt, idx) => (
                  <div key={opt.kode} className="flex items-center gap-2.5">
                    {tipeSoal === 'PG' ? (
                      <input
                        type="radio"
                        name="pg_key_editor"
                        checked={pgKey === opt.kode}
                        onChange={() => setPgKey(opt.kode)}
                        className="h-4 w-4 text-emerald-600"
                      />
                    ) : (
                      <input
                        type="checkbox"
                        checked={pgkKeys.includes(opt.kode)}
                        onChange={() =>
                          setPgkKeys((prev) =>
                            prev.includes(opt.kode)
                              ? prev.filter((k) => k !== opt.kode)
                              : [...prev, opt.kode]
                          )
                        }
                        className="h-4 w-4 rounded text-emerald-600"
                      />
                    )}
                    <span className="w-6 font-mono text-xs font-bold text-slate-600">
                      {opt.kode}.
                    </span>
                    <input
                      type="text"
                      value={opt.teks}
                      onChange={(e) => {
                        const next = [...pgOptions];
                        next[idx] = { ...opt, teks: e.target.value };
                        setPgOptions(next);
                      }}
                      placeholder={`Teks opsi ${opt.kode} (bisa memuat $rumus$ atau Arab)`}
                      className="h-10 flex-1 rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {tipeSoal === 'BS' && (
            <div className="space-y-3 border-t border-slate-200 pt-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">
                  Daftar Pernyataan & Kunci Benar/Salah
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setBsItems([
                      ...bsItems,
                      { id: `p${bsItems.length + 1}`, pernyataan: '', kunci: 'B' },
                    ])
                  }
                  className="text-xs font-semibold text-emerald-700 hover:underline"
                >
                  + Tambah Pernyataan
                </button>
              </div>
              {bsItems.map((it, idx) => (
                <div key={it.id} className="flex items-center gap-2">
                  <span className="w-6 font-mono text-xs text-slate-500">{idx + 1}.</span>
                  <input
                    type="text"
                    value={it.pernyataan}
                    onChange={(e) => {
                      const next = [...bsItems];
                      next[idx] = { ...it, pernyataan: e.target.value };
                      setBsItems(next);
                    }}
                    placeholder="Tulis pernyataan…"
                    className="h-10 flex-1 rounded-lg border border-slate-300 px-3 text-sm"
                  />
                  <select
                    value={it.kunci}
                    onChange={(e) => {
                      const next = [...bsItems];
                      next[idx] = { ...it, kunci: e.target.value as 'B' | 'S' };
                      setBsItems(next);
                    }}
                    className="h-10 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  >
                    <option value="B">Benar</option>
                    <option value="S">Salah</option>
                  </select>
                </div>
              ))}
            </div>
          )}

          {tipeSoal === 'MENJODOHKAN' && (
            <div className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 lg:grid-cols-2">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Premis Kiri & Kunci</span>
                  <button
                    type="button"
                    onClick={() =>
                      setMatchPremis([...matchPremis, { id: `m${matchPremis.length + 1}`, teks: '' }])
                    }
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    + Premis
                  </button>
                </div>
                {matchPremis.map((p, i) => (
                  <div key={p.id} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={p.teks}
                      onChange={(e) => {
                        const next = [...matchPremis];
                        next[i] = { ...p, teks: e.target.value };
                        setMatchPremis(next);
                      }}
                      placeholder={`Premis ${i + 1}`}
                      className="h-9 flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                    <select
                      value={matchKeys[p.id] || ''}
                      onChange={(e) => setMatchKeys({ ...matchKeys, [p.id]: e.target.value })}
                      className="h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs font-mono"
                    >
                      <option value="">Kunci</option>
                      {matchRespon.map((r, rIdx) => (
                        <option key={r.id} value={r.id}>
                          Respon {String.fromCharCode(65 + rIdx)}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Pilihan Respon Kanan</span>
                  <button
                    type="button"
                    onClick={() =>
                      setMatchRespon([...matchRespon, { id: `r${matchRespon.length + 1}`, teks: '' }])
                    }
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    + Respon
                  </button>
                </div>
                {matchRespon.map((r, i) => (
                  <div key={r.id} className="flex items-center gap-2">
                    <span className="w-5 font-mono text-xs font-bold text-slate-500">
                      {String.fromCharCode(65 + i)}.
                    </span>
                    <input
                      type="text"
                      value={r.teks}
                      onChange={(e) => {
                        const next = [...matchRespon];
                        next[i] = { ...r, teks: e.target.value };
                        setMatchRespon(next);
                      }}
                      placeholder={`Respon ${String.fromCharCode(65 + i)}`}
                      className="h-9 flex-1 rounded-lg border border-slate-300 px-2.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {tipeSoal === 'URAIAN' && (
            <div className="border-t border-slate-200 pt-4">
              <label className="block text-xs font-semibold text-slate-700">
                Pedoman Penskoran / Kunci Jawaban Uraian (tampil di panel koreksi guru)
              </label>
              <textarea
                rows={3}
                value={uraianRubrik}
                onChange={(e) => setUraianRubrik(e.target.value)}
                placeholder="Tuliskan poin-poin jawaban benar sebagai acuan koreksi..."
                className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm"
              />
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setPanelMode('list')}
              className="h-10 rounded-xl border border-slate-200 px-4 text-xs font-semibold text-slate-700"
            >
              Batal
            </button>
            {!editingId && (
              <button
                type="button"
                onClick={(e) => void handleSaveManual(e, true)}
                className="h-10 rounded-xl border border-emerald-600 bg-emerald-50 px-4 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                Simpan & Tambah Nomor Berikutnya
              </button>
            )}
            <button
              type="submit"
              className="h-10 rounded-xl bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Simpan Soal
            </button>
          </div>
        </form>
      )}

      {/* QUESTION LIST */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="text-sm font-bold text-slate-900">
            Daftar Butir Soal{' '}
            <span className="font-mono text-xs font-normal text-slate-500 tabular-nums">
              ({soalList.length} soal)
            </span>
          </div>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('lengkap')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                viewMode === 'lengkap' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" /> Lengkap
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ringkas')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold ${
                viewMode === 'ringkas' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <List className="h-3.5 w-3.5" /> Ringkas
            </button>
          </div>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Memuat bank soal…</div>
        ) : soalList.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Belum ada soal pada jadwal ini. Tambahkan manual atau impor dari Excel/Word.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {soalList.map((s) => (
              <div key={s.id} className="p-4 sm:px-5 hover:bg-slate-50/60">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono font-bold text-slate-900 tabular-nums">
                        No. {s.nomor}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-emerald-700">
                        {TIPE_LABELS[s.tipe_soal]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">Bobot {s.bobot}</span>
                    </div>

                    {viewMode === 'lengkap' ? (
                      <div className="space-y-2">
                        <AcademicText html={s.konten_html} className="text-sm" />
                        {s.gambar_url && (
                          <img
                            src={s.gambar_url}
                            alt={`Gambar soal ${s.nomor}`}
                            referrerPolicy="no-referrer"
                            className="max-h-28 rounded-lg border border-slate-200 bg-white p-1"
                          />
                        )}
                      </div>
                    ) : (
                      <p className="truncate text-sm text-slate-700">
                        {s.konten_html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewSoal(s);
                        setPreviewAnswer(undefined);
                      }}
                      title="Pratinjau Tampilan Siswa"
                      className="inline-flex h-8 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Pratinjau
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditSoal(s)}
                      title="Edit Soal"
                      className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDuplicate(s)}
                      title="Duplikat Soal"
                      className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDelete(s.id)}
                      title="Hapus Soal"
                      className="rounded-lg border border-red-200 p-2 text-red-600 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Student View Preview Modal */}
      {previewSoal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setPreviewSoal(null)}
        >
          <div
            className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-white p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <p className="text-xs font-semibold text-emerald-700">Pratinjau Tampilan Siswa</p>
                <h3 className="text-base font-bold text-slate-900">
                  Soal No. {previewSoal.nomor} · {TIPE_LABELS[previewSoal.tipe_soal]}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSoal(null)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <QuestionRenderer
              soal={previewSoal}
              value={previewAnswer}
              onChange={setPreviewAnswer}
            />

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
              <strong className="text-slate-800">Kunci Jawaban (khusus Proktor):</strong>{' '}
              <span className="font-mono">{previewSoal.kunci_json}</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
