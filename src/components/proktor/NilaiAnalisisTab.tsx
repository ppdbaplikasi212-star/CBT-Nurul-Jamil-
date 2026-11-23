import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart3, CheckSquare, FileSpreadsheet, Save } from 'lucide-react';
import {
  getAnalisisButirData,
  getKoreksiUraianData,
  getRekapNilaiData,
  type KoreksiSubmission,
  saveEssayScore,
} from '../../services/firestoreCbt';
import type {
  AnalisisButirRow,
  BankSoal,
  JadwalUjian,
  PengaturanMadrasah,
  RekapNilaiRow,
} from '../../types/cbt';
import { exportAnalisisButirExcel, exportRekapNilaiExcel } from '../../utils/docTransfer';
import { AcademicText } from '../AcademicText';

interface NilaiAnalisisTabProps {
  jadwalList: JadwalUjian[];
  pengaturan: PengaturanMadrasah;
}

export const NilaiAnalisisTab: React.FC<NilaiAnalisisTabProps> = ({ jadwalList, pengaturan }) => {
  const [selectedJadwalId, setSelectedJadwalId] = useState(jadwalList[0]?.id || '');
  const [subTab, setSubTab] = useState<'koreksi' | 'analisis' | 'rekap'>('koreksi');

  // Koreksi Uraian state
  const [uraianSoal, setUraianSoal] = useState<BankSoal[]>([]);
  const [submissions, setSubmissions] = useState<KoreksiSubmission[]>([]);
  const [koreksiGroupBy, setKoreksiGroupBy] = useState<'soal' | 'siswa'>('soal');
  const [scoreInputs, setScoreInputs] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Analisis Butir state
  const [analisisRows, setAnalisisRows] = useState<AnalisisButirRow[]>([]);
  const [analisisPeserta, setAnalisisPeserta] = useState(0);

  // Rekap Nilai state
  const [rekapRows, setRekapRows] = useState<RekapNilaiRow[]>([]);
  const [rekapKelas, setRekapKelas] = useState('SEMUA');

  useEffect(() => {
    if (!selectedJadwalId && jadwalList[0]?.id) setSelectedJadwalId(jadwalList[0].id);
  }, [jadwalList, selectedJadwalId]);

  const selectedJadwal = useMemo(
    () => jadwalList.find((j) => j.id === selectedJadwalId) || null,
    [jadwalList, selectedJadwalId]
  );

  const loadData = useCallback(async () => {
    if (!selectedJadwalId) return;
    if (subTab === 'koreksi') {
      const res = await getKoreksiUraianData(selectedJadwalId);
      setUraianSoal(res.uraian_soal);
      setSubmissions(res.submissions);
      const initialInputs: Record<string, string> = {};
      for (const sub of res.submissions) {
        for (const s of res.uraian_soal) {
          const val = sub.skor_uraian[s.id];
          initialInputs[`${sub.nisn}_${s.id}`] = val !== undefined ? String(val) : '';
        }
      }
      setScoreInputs(initialInputs);
    } else if (subTab === 'analisis') {
      const res = await getAnalisisButirData(selectedJadwalId);
      setAnalisisRows(res.rows);
      setAnalisisPeserta(res.total_peserta);
    } else {
      const rows = await getRekapNilaiData(selectedJadwalId);
      setRekapRows(rows);
    }
  }, [selectedJadwalId, subTab]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveEssayScore = async (nisn: string, idSoal: string, maxBobot: number) => {
    if (!selectedJadwalId) return;
    const key = `${nisn}_${idSoal}`;
    const num = Number(scoreInputs[key]);
    if (isNaN(num) || num < 0 || num > maxBobot) {
      setFeedback(`Skor harus berada di antara 0 sampai ${maxBobot}.`);
      return;
    }
    setSavingKey(key);
    setFeedback(null);
    try {
      const scores = await saveEssayScore(selectedJadwalId, nisn, idSoal, num);
      setSubmissions((prev) =>
        prev.map((sub) =>
          sub.nisn === nisn
            ? {
                ...sub,
                skor_uraian: { ...sub.skor_uraian, [idSoal]: num },
                nilai_objektif: scores.nilai_objektif,
                nilai_akhir: scores.nilai_akhir,
              }
            : sub
        )
      );
      setFeedback(
        `Skor uraian disimpan. Nilai akhir otomatis diperbarui menjadi ${scores.nilai_akhir.toFixed(2)}.`
      );
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Gagal menyimpan skor uraian.');
    } finally {
      setSavingKey(null);
    }
  };

  const rekapKelasOptions = useMemo(() => {
    const s = new Set<string>();
    rekapRows.forEach((r) => s.add(r.kelas));
    return Array.from(s).sort();
  }, [rekapRows]);

  const filteredRekap = useMemo(() => {
    return rekapKelas === 'SEMUA'
      ? rekapRows
      : rekapRows.filter((r) => r.kelas === rekapKelas);
  }, [rekapRows, rekapKelas]);

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex-1 min-w-0 max-w-md">
          <label className="block text-xs font-semibold text-slate-600">Pilih Jadwal Ujian</label>
          <select
            value={selectedJadwalId}
            onChange={(e) => setSelectedJadwalId(e.target.value)}
            className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900"
          >
            {jadwalList.map((j) => (
              <option key={j.id} value={j.id}>
                {j.nama_ujian} ({j.mapel})
              </option>
            ))}
          </select>
        </div>

        {/* Sub-tab Segmented Bar */}
        <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1">
          {(
            [
              ['koreksi', 'Koreksi Uraian', CheckSquare],
              ['analisis', 'Analisis Butir', BarChart3],
              ['rekap', 'Rekap Nilai', FileSpreadsheet],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === id
                  ? 'bg-white text-emerald-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {feedback}
        </div>
      )}

      {/* SUB-TAB 1: KOREKSI URAIAN */}
      {subTab === 'koreksi' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              Ditemukan <strong className="font-mono">{uraianSoal.length}</strong> soal uraian dan{' '}
              <strong className="font-mono">{submissions.length}</strong> lembar jawaban peserta.
            </p>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
              <button
                type="button"
                onClick={() => setKoreksiGroupBy('soal')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  koreksiGroupBy === 'soal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Per Nomor Soal
              </button>
              <button
                type="button"
                onClick={() => setKoreksiGroupBy('siswa')}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                  koreksiGroupBy === 'siswa' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                Per Siswa
              </button>
            </div>
          </div>

          {uraianSoal.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
              Jadwal ujian ini tidak memiliki soal bertipe Uraian. Seluruh soal objektif sudah
              dinilai otomatis oleh sistem.
            </div>
          ) : koreksiGroupBy === 'soal' ? (
            <div className="space-y-5">
              {uraianSoal.map((soal) => {
                let rubrik = '';
                try {
                  rubrik = String(JSON.parse(soal.kunci_json || '""'));
                } catch {
                  rubrik = soal.kunci_json || '';
                }
                return (
                  <div key={soal.id} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                    <div className="border-b border-slate-200 pb-4 space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-mono font-bold text-slate-900">
                          Soal Uraian No. {soal.nomor}
                        </span>
                        <span className="font-mono font-semibold text-emerald-700">
                          Bobot Maksimal: {soal.bobot}
                        </span>
                      </div>
                      <AcademicText html={soal.konten_html} className="text-sm" />
                      {rubrik && (
                        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600">
                          <strong className="text-slate-800">Pedoman Kunci:</strong> {rubrik}
                        </div>
                      )}
                    </div>

                    <div className="divide-y divide-slate-200">
                      {submissions.map((sub) => {
                        const ansText = String(sub.jawaban[soal.id] || '').trim();
                        const key = `${sub.nisn}_${soal.id}`;
                        return (
                          <div
                            key={sub.nisn}
                            className="py-3.5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="text-xs font-semibold text-slate-900">
                                {sub.nama}{' '}
                                <span className="font-mono font-normal text-slate-500">
                                  ({sub.kelas} · {sub.nisn}) · Nilai Akhir:{' '}
                                  <strong className="text-emerald-700">
                                    {sub.nilai_akhir.toFixed(2)}
                                  </strong>
                                </span>
                              </div>
                              <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-800 whitespace-pre-wrap">
                                {ansText || (
                                  <span className="italic text-slate-400">Tidak dijawab</span>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 sm:pt-5">
                              <input
                                type="number"
                                step="0.5"
                                min={0}
                                max={soal.bobot}
                                value={scoreInputs[key] ?? ''}
                                onChange={(e) =>
                                  setScoreInputs((prev) => ({ ...prev, [key]: e.target.value }))
                                }
                                placeholder={`0-${soal.bobot}`}
                                className="h-9 w-20 rounded-lg border border-slate-300 px-2.5 text-center font-mono text-sm font-bold"
                              />
                              <button
                                type="button"
                                disabled={savingKey === key}
                                onClick={() => void handleSaveEssayScore(sub.nisn, soal.id, soal.bobot)}
                                className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <Save className="h-3.5 w-3.5" />
                                Simpan
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4">
              {submissions.map((sub) => (
                <div key={sub.nisn} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">{sub.nama}</h3>
                      <p className="font-mono text-xs text-slate-500">
                        {sub.nisn} · Kelas {sub.kelas}
                      </p>
                    </div>
                    <div className="text-right font-mono text-xs">
                      <div className="text-slate-500">Nilai Akhir</div>
                      <div className="text-lg font-bold text-emerald-700 tabular-nums">
                        {sub.nilai_akhir.toFixed(2)}
                      </div>
                    </div>
                  </div>
                  {uraianSoal.map((soal) => {
                    const key = `${sub.nisn}_${soal.id}`;
                    const ansText = String(sub.jawaban[soal.id] || '').trim();
                    return (
                      <div key={soal.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex-1 space-y-1">
                          <div className="text-xs font-semibold text-slate-600">
                            Soal No. {soal.nomor} (Maks {soal.bobot})
                          </div>
                          <div className="rounded-lg bg-slate-50 p-2.5 text-sm text-slate-800 whitespace-pre-wrap">
                            {ansText || <span className="italic text-slate-400">Tidak dijawab</span>}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={soal.bobot}
                            value={scoreInputs[key] ?? ''}
                            onChange={(e) =>
                              setScoreInputs((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            placeholder={`0-${soal.bobot}`}
                            className="h-9 w-20 rounded-lg border border-slate-300 px-2.5 text-center font-mono text-sm font-bold"
                          />
                          <button
                            type="button"
                            disabled={savingKey === key}
                            onClick={() => void handleSaveEssayScore(sub.nisn, soal.id, soal.bobot)}
                            className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            <Save className="h-3.5 w-3.5" />
                            Simpan
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 2: ANALISIS BUTIR SOAL */}
      {subTab === 'analisis' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Analisis Butir Soal</h3>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                Sampel: {analisisPeserta} peserta
              </span>
            </div>
            <button
              type="button"
              disabled={!selectedJadwal || analisisRows.length === 0}
              onClick={() =>
                selectedJadwal &&
                exportAnalisisButirExcel(selectedJadwal, analisisRows, pengaturan.nama_madrasah)
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Ekspor Analisis (.xlsx)
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3 w-14">No</th>
                  <th className="px-4 py-3 w-28">Tipe</th>
                  <th className="px-4 py-3">Ringkasan Butir</th>
                  <th className="px-4 py-3 text-right">Menjawab</th>
                  <th className="px-4 py-3 text-right">Benar</th>
                  <th className="px-4 py-3 w-44">Persentase Benar</th>
                  <th className="px-4 py-3 text-right">Kesukaran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {analisisRows.map((row) => (
                  <tr key={row.id_soal} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">
                      {row.nomor}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-600">
                      {row.tipe_soal}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 max-w-md truncate">
                      {row.ringkasan_soal}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {row.jumlah_menjawab}/{row.total_peserta}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                      {row.jumlah_benar}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{ width: `${Math.min(100, row.persen_benar)}%` }}
                          />
                        </div>
                        <span className="w-11 text-right font-mono text-xs font-bold tabular-nums">
                          {row.persen_benar.toFixed(1)}%
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right text-xs font-semibold">
                      <span
                        className={
                          row.tingkat_kesukaran === 'Mudah'
                            ? 'text-emerald-700'
                            : row.tingkat_kesukaran === 'Sukar'
                              ? 'text-red-600'
                              : 'text-amber-700'
                        }
                      >
                        {row.tingkat_kesukaran}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: REKAP NILAI & EKSPOR EXCEL */}
      {subTab === 'rekap' && (
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
            <select
              value={rekapKelas}
              onChange={(e) => setRekapKelas(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold"
            >
              <option value="SEMUA">Semua Kelas ({rekapRows.length} peserta)</option>
              {rekapKelasOptions.map((k) => (
                <option key={k} value={k}>
                  Kelas {k}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={!selectedJadwal || filteredRekap.length === 0}
              onClick={() =>
                selectedJadwal &&
                exportRekapNilaiExcel(selectedJadwal, filteredRekap, pengaturan.nama_madrasah)
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-4 w-4" />
              Ekspor Rekap Nilai (.xlsx)
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">NISN</th>
                  <th className="px-4 py-3">Nama Peserta</th>
                  <th className="px-4 py-3">Kelas</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Objektif</th>
                  <th className="px-4 py-3 text-right">Uraian</th>
                  <th className="px-4 py-3 text-right">Nilai Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredRekap.map((r) => (
                  <tr key={r.nisn} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                      {r.nisn}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">{r.nama}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">{r.kelas}</td>
                    <td className="px-4 py-3 text-xs capitalize text-slate-600">
                      {r.status_ujian.replace('_', ' ')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {r.nilai_objektif.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {r.nilai_uraian.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sm font-bold text-emerald-700 tabular-nums">
                      {r.nilai_akhir.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
