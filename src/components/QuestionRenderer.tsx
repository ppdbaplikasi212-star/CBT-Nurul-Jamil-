import React, { useMemo, useState } from 'react';
import { ZoomIn } from 'lucide-react';
import type { BankSoal, OpsiBSItem, OpsiItem, OpsiMenjodohkan } from '../types/cbt';
import { isMostlyArabic } from '../utils/academicContent';
import { seededShuffle } from '../utils/prng';
import { AcademicText } from './AcademicText';

export type FontScale = 'sm' | 'base' | 'lg';

interface QuestionRendererProps {
  soal: BankSoal;
  value: unknown;
  onChange: (nextVal: unknown) => void;
  fontScale?: FontScale;
  shuffleOptionsSeed?: string | null;
  onZoomImage?: (url: string) => void;
  readOnly?: boolean;
}

const SPECIAL_SYMBOLS = ['±', '×', '÷', '√', 'π', '°', '≤', '≥', '≠', '²', '³', '½', '⅓', '¼', '،', '؟'];

const FONT_SIZE_CLASS: Record<FontScale, string> = {
  sm: 'text-sm',
  base: 'text-base',
  lg: 'text-lg',
};

function safeParse<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export const QuestionRenderer: React.FC<QuestionRendererProps> = ({
  soal,
  value,
  onChange,
  fontScale = 'base',
  shuffleOptionsSeed = null,
  onZoomImage,
  readOnly = false,
}) => {
  const [selectedPremisId, setSelectedPremisId] = useState<string | null>(null);
  const sizeClass = FONT_SIZE_CLASS[fontScale];

  // Deterministic option ordering for PG / PGK
  const opsiPgList = useMemo(() => {
    if (soal.tipe_soal !== 'PG' && soal.tipe_soal !== 'PGK') return [];
    const list = safeParse<OpsiItem[]>(soal.opsi_json, []);
    return shuffleOptionsSeed ? seededShuffle(list, `${shuffleOptionsSeed}:${soal.id}:pg`) : list;
  }, [soal.id, soal.opsi_json, soal.tipe_soal, shuffleOptionsSeed]);

  // BS statements
  const opsiBsList = useMemo(() => {
    if (soal.tipe_soal !== 'BS') return [];
    return safeParse<OpsiBSItem[]>(soal.opsi_json, []);
  }, [soal.opsi_json, soal.tipe_soal]);

  // Menjodohkan premises & deterministically shuffled responses
  const opsiMatch = useMemo(() => {
    if (soal.tipe_soal !== 'MENJODOHKAN') return { premis: [], respon: [] };
    const parsed = safeParse<OpsiMenjodohkan>(soal.opsi_json, { premis: [], respon: [] });
    const respon = shuffleOptionsSeed
      ? seededShuffle(parsed.respon || [], `${shuffleOptionsSeed}:${soal.id}:match`)
      : parsed.respon || [];
    return { premis: parsed.premis || [], respon };
  }, [soal.id, soal.opsi_json, soal.tipe_soal, shuffleOptionsSeed]);

  const uraianPlaceholder = useMemo(() => {
    if (soal.tipe_soal !== 'URAIAN') return '';
    const parsed = safeParse<{ placeholder?: string }>(soal.opsi_json, {});
    return parsed.placeholder || 'Tuliskan jawaban Anda secara jelas dan lengkap di sini...';
  }, [soal.opsi_json, soal.tipe_soal]);

  const insertSymbol = (sym: string) => {
    if (readOnly) return;
    const current = typeof value === 'string' ? value : '';
    onChange(`${current}${sym}`);
  };

  return (
    <div className={`space-y-6 ${sizeClass}`}>
      {/* Question prompt body */}
      <AcademicText html={soal.konten_html} className={sizeClass} />

      {/* Optional question image with zoom modal trigger */}
      {soal.gambar_url && (
        <div className="my-3">
          <button
            type="button"
            onClick={() => onZoomImage?.(soal.gambar_url!)}
            className="group relative inline-block max-w-full rounded-xl border border-slate-200 bg-white p-2 text-left transition-colors hover:border-emerald-400 focus-visible:outline-2 focus-visible:outline-emerald-600"
          >
            <img
              src={soal.gambar_url}
              alt={`Ilustrasi soal nomor ${soal.nomor}`}
              referrerPolicy="no-referrer"
              className="max-h-72 w-auto max-w-full rounded-lg object-contain"
            />
            <span className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 group-hover:text-emerald-700">
              <ZoomIn className="h-3.5 w-3.5" />
              Klik gambar untuk memperbesar
            </span>
          </button>
        </div>
      )}

      {/* 1. PILIHAN GANDA (PG) */}
      {soal.tipe_soal === 'PG' && (
        <div className="space-y-2.5" role="radiogroup" aria-label="Pilihan Ganda">
          {opsiPgList.map((opt, idx) => {
            const displayLetter = String.fromCharCode(65 + idx);
            const checked = String(value || '') === opt.kode;
            const rtl = isMostlyArabic(opt.teks);
            return (
              <label
                key={opt.kode}
                className={`flex min-h-[48px] cursor-pointer items-start gap-3.5 rounded-xl border p-3.5 transition-colors ${
                  checked
                    ? 'border-emerald-600 bg-emerald-50/70'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                } ${readOnly ? 'pointer-events-none opacity-90' : ''}`}
              >
                <input
                  type="radio"
                  name={`pg_${soal.id}`}
                  checked={checked}
                  disabled={readOnly}
                  onChange={() => onChange(opt.kode)}
                  className="sr-only"
                />
                <span
                  className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border font-mono text-xs font-semibold transition-colors ${
                    checked
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 bg-slate-50 text-slate-700'
                  }`}
                >
                  {displayLetter}
                </span>
                <div className={`min-w-0 flex-1 pt-0.5 ${rtl ? 'text-right' : ''}`}>
                  <AcademicText html={opt.teks} className={sizeClass} />
                </div>
              </label>
            );
          })}
        </div>
      )}

      {/* 2. PILIHAN GANDA KOMPLEKS (PGK) */}
      {soal.tipe_soal === 'PGK' && (
        <div className="space-y-2.5">
          <p className="text-xs font-medium text-slate-500">
            Pilih lebih dari satu jawaban yang menurut Anda benar.
          </p>
          {opsiPgList.map((opt, idx) => {
            const displayLetter = String.fromCharCode(65 + idx);
            const selectedArr = Array.isArray(value) ? (value as string[]) : [];
            const checked = selectedArr.includes(opt.kode);
            const toggle = () => {
              if (readOnly) return;
              if (checked) {
                onChange(selectedArr.filter((k) => k !== opt.kode));
              } else {
                onChange([...selectedArr, opt.kode]);
              }
            };
            return (
              <label
                key={opt.kode}
                className={`flex min-h-[48px] cursor-pointer items-start gap-3.5 rounded-xl border p-3.5 transition-colors ${
                  checked
                    ? 'border-emerald-600 bg-emerald-50/70'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/70'
                } ${readOnly ? 'pointer-events-none opacity-90' : ''}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={readOnly}
                  onChange={toggle}
                  className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span className="mt-0.5 font-mono text-xs font-semibold text-slate-500">
                  {displayLetter}.
                </span>
                <div className="min-w-0 flex-1">
                  <AcademicText html={opt.teks} className={sizeClass} />
                </div>
              </label>
            );
          })}
        </div>
      )}

      {/* 3. BENAR / SALAH (BS) */}
      {soal.tipe_soal === 'BS' && (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Pernyataan</th>
                <th className="w-24 px-3 py-3 text-center">Benar</th>
                <th className="w-24 px-3 py-3 text-center">Salah</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {opsiBsList.map((item, idx) => {
                const mapVal =
                  value && typeof value === 'object' && !Array.isArray(value)
                    ? (value as Record<string, string>)
                    : {};
                const current = mapVal[item.id] || '';
                const choose = (choice: 'B' | 'S') => {
                  if (readOnly) return;
                  onChange({ ...mapVal, [item.id]: choice });
                };
                return (
                  <tr key={item.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3.5 align-top">
                      <div className="flex gap-2.5">
                        <span className="font-mono text-xs font-semibold text-slate-400 pt-1">
                          {idx + 1}.
                        </span>
                        <AcademicText html={item.pernyataan} className={sizeClass} />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center align-middle">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => choose('B')}
                        className={`inline-flex h-10 w-16 items-center justify-center rounded-lg border text-xs font-semibold transition-colors ${
                          current === 'B'
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-400'
                        }`}
                      >
                        Benar
                      </button>
                    </td>
                    <td className="px-3 py-3 text-center align-middle">
                      <button
                        type="button"
                        disabled={readOnly}
                        onClick={() => choose('S')}
                        className={`inline-flex h-10 w-16 items-center justify-center rounded-lg border text-xs font-semibold transition-colors ${
                          current === 'S'
                            ? 'border-amber-600 bg-amber-600 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-amber-400'
                        }`}
                      >
                        Salah
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* 4. MENJODOHKAN (Touch-Friendly Click Pair + Dropdown Selector) */}
      {soal.tipe_soal === 'MENJODOHKAN' && (
        <div className="space-y-4">
          <p className="text-xs font-medium text-slate-500">
            Pilih pasangan jawaban yang sesuai untuk setiap pernyataan di kiri (ketuk pernyataan lalu ketuk pasangan di kanan, atau gunakan daftar pilihan langsung).
          </p>
          {(() => {
            const mapVal =
              value && typeof value === 'object' && !Array.isArray(value)
                ? (value as Record<string, string>)
                : {};
            const setPair = (premisId: string, responId: string) => {
              if (readOnly) return;
              const next = { ...mapVal };
              if (!responId) delete next[premisId];
              else next[premisId] = responId;
              onChange(next);
            };
            const responLetters = opsiMatch.respon.map((r, i) => ({
              ...r,
              label: String.fromCharCode(65 + i),
            }));

            return (
              <div className="grid gap-4 lg:grid-cols-12">
                {/* Left: Premises with inline dropdown */}
                <div className="space-y-3 lg:col-span-7">
                  {opsiMatch.premis.map((p, idx) => {
                    const matchedResponId = mapVal[p.id] || '';
                    const isActive = selectedPremisId === p.id;
                    return (
                      <div
                        key={p.id}
                        onClick={() => !readOnly && setSelectedPremisId(isActive ? null : p.id)}
                        className={`rounded-xl border p-3.5 transition-colors cursor-pointer ${
                          isActive
                            ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500'
                            : matchedResponId
                              ? 'border-emerald-200 bg-white'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-start gap-2.5 min-w-0 flex-1">
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-700">
                              {idx + 1}
                            </span>
                            <AcademicText html={p.teks} className={sizeClass} />
                          </div>
                        </div>
                        <div
                          className="mt-3 flex items-center gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="text-xs font-medium text-slate-500 shrink-0">
                            Pasangan:
                          </span>
                          <select
                            disabled={readOnly}
                            value={matchedResponId}
                            onChange={(e) => setPair(p.id, e.target.value)}
                            aria-label={`Pasangan untuk pernyataan ${idx + 1}`}
                            className="h-10 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm font-medium text-slate-800 focus:border-emerald-600 focus:bg-white focus:outline-none"
                          >
                            <option value="">-- Pilih Pasangan --</option>
                            {responLetters.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.label}. {r.teks.replace(/<[^>]+>/g, '').replace(/\$/g, '')}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Right: Reference Response Cards (tap to assign to selected premise) */}
                <div className="space-y-2.5 lg:col-span-5">
                  <div className="text-xs font-semibold text-slate-500">
                    Daftar Pilihan Respon {selectedPremisId ? '(Ketuk untuk memasangkan)' : ''}
                  </div>
                  {responLetters.map((r) => {
                    const pairedPremisIdx = opsiMatch.premis.findIndex((p) => mapVal[p.id] === r.id);
                    return (
                      <button
                        type="button"
                        key={r.id}
                        disabled={readOnly || !selectedPremisId}
                        onClick={() => {
                          if (selectedPremisId) {
                            setPair(selectedPremisId, r.id);
                            setSelectedPremisId(null);
                          }
                        }}
                        className={`flex w-full min-h-[48px] items-start gap-3 rounded-xl border p-3 text-left transition-colors ${
                          selectedPremisId
                            ? 'cursor-pointer border-amber-300 bg-amber-50/40 hover:border-emerald-500 hover:bg-emerald-50/60'
                            : pairedPremisIdx >= 0
                              ? 'border-emerald-200 bg-emerald-50/40'
                              : 'border-slate-200 bg-slate-50/60'
                        }`}
                      >
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white border border-slate-200 font-mono text-xs font-semibold text-slate-700">
                          {r.label}
                        </span>
                        <div className="min-w-0 flex-1">
                          <AcademicText html={r.teks} className="text-sm" />
                          {pairedPremisIdx >= 0 && (
                            <span className="mt-1 block text-xs font-medium text-emerald-700">
                              Dipasangkan dengan No. {pairedPremisIdx + 1}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* 5. ISIAN SINGKAT / URAIAN */}
      {soal.tipe_soal === 'URAIAN' && (
        <div className="space-y-3">
          {!readOnly && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-slate-500">Karakter khusus:</span>
              {SPECIAL_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  onClick={() => insertSymbol(sym)}
                  className="flex h-8 min-w-[32px] items-center justify-center rounded-md border border-slate-200 bg-white px-2 font-mono text-sm text-slate-700 transition-colors hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-800"
                >
                  {sym}
                </button>
              ))}
            </div>
          )}
          <textarea
            rows={5}
            disabled={readOnly}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(e.target.value)}
            placeholder={uraianPlaceholder}
            className="w-full rounded-xl border border-slate-300 bg-white p-4 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/15"
          />
          <div className="flex justify-between text-xs text-slate-500">
            <span>Jawaban uraian disimpan otomatis dan dikoreksi oleh Guru/Proktor.</span>
            <span className="font-mono tabular-nums">
              {(typeof value === 'string' ? value : '').length} karakter
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
