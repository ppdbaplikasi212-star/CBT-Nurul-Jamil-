import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import type {
  AnalisisButirRow,
  BankSoal,
  JadwalUjian,
  RekapNilaiRow,
  TipeSoal,
  UserSiswa,
} from '../types/cbt';

// ============================================================================
// 1. TEMPLATE & IMPOR BANK SOAL EXCEL (.xlsx)
// ============================================================================
export function downloadTemplateSoalExcel() {
  const rows = [
    {
      Nomor: 1,
      Tipe: 'PG',
      Pertanyaan: 'Hasil dari $\\sqrt{144} + 3^2$ adalah…',
      Opsi_A: '18',
      Opsi_B: '21',
      Opsi_C: '24',
      Opsi_D: '27',
      Opsi_E: '',
      Kunci: 'B',
      Bobot: 2,
    },
    {
      Nomor: 2,
      Tipe: 'PGK',
      Pertanyaan: 'Pilih semua bilangan prima di bawah ini:',
      Opsi_A: '2',
      Opsi_B: '9',
      Opsi_C: '11',
      Opsi_D: '15',
      Opsi_E: '17',
      Kunci: 'A,C,E',
      Bobot: 3,
    },
    {
      Nomor: 3,
      Tipe: 'BS',
      Pertanyaan: 'Tentukan Benar (B) atau Salah (S) untuk setiap pernyataan (pisahkan pernyataan dengan tanda | pada kolom Opsi_A):',
      Opsi_A: 'Jumlah sudut segitiga adalah 180 derajat | Bilangan 1 adalah bilangan prima | Rumus luas lingkaran adalah $\\pi r^2$',
      Opsi_B: '',
      Opsi_C: '',
      Opsi_D: '',
      Opsi_E: '',
      Kunci: 'B,S,B',
      Bobot: 3,
    },
    {
      Nomor: 4,
      Tipe: 'MENJODOHKAN',
      Pertanyaan: 'Pasangkan kosakata Arab (kolom Opsi_A dipisah |) dengan artinya (kolom Opsi_B dipisah |):',
      Opsi_A: 'الْمَدْرَسَةُ | الْكِتَابُ | الْقَلَمُ',
      Opsi_B: 'Pena | Sekolah | Buku',
      Opsi_C: '',
      Opsi_D: '',
      Opsi_E: '',
      Kunci: '1-2,2-3,3-1',
      Bobot: 3,
    },
    {
      Nomor: 5,
      Tipe: 'URAIAN',
      Pertanyaan: 'Jelaskan 3 adab menuntut ilmu menurut ajaran Islam!',
      Opsi_A: '',
      Opsi_B: '',
      Opsi_C: '',
      Opsi_D: '',
      Opsi_E: '',
      Kunci: 'Niat ikhlas karena Allah, menghormati guru, bersungguh-sungguh dan mengamalkan ilmu.',
      Bobot: 4,
    },
  ];

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 8 },
    { wch: 14 },
    { wch: 48 },
    { wch: 30 },
    { wch: 26 },
    { wch: 20 },
    { wch: 20 },
    { wch: 16 },
    { wch: 24 },
    { wch: 8 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Soal_CBT');
  XLSX.writeFile(wb, 'Template_Bank_Soal_MTs_Nurul_Jamil_Bombana.xlsx');
}

export async function parseSoalFromExcel(file: File): Promise<Partial<BankSoal>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  const out: Partial<BankSoal>[] = [];

  for (const row of rawRows) {
    const nomor = Number(row.Nomor || row.nomor || row.NO || 0);
    const tipeRaw = String(row.Tipe || row.tipe || row.TIPE || 'PG').trim().toUpperCase();
    const tipe: TipeSoal = (['PG', 'PGK', 'BS', 'MENJODOHKAN', 'URAIAN'] as TipeSoal[]).includes(
      tipeRaw as TipeSoal
    )
      ? (tipeRaw as TipeSoal)
      : 'PG';
    const pertanyaan = String(row.Pertanyaan || row.pertanyaan || row.Soal || '').trim();
    if (!pertanyaan) continue;

    const bobot = Number(row.Bobot || row.bobot || 1) || 1;
    const kunciRaw = String(row.Kunci || row.kunci || '').trim();

    if (tipe === 'PG' || tipe === 'PGK') {
      const opsi: { kode: string; teks: string }[] = [];
      for (const kode of ['A', 'B', 'C', 'D', 'E']) {
        const val = String(row[`Opsi_${kode}`] ?? row[kode] ?? '').trim();
        if (val) opsi.push({ kode, teks: val });
      }
      const kunci =
        tipe === 'PG'
          ? kunciRaw.toUpperCase().slice(0, 1) || 'A'
          : kunciRaw
              .split(/[,;\s]+/)
              .map((k) => k.trim().toUpperCase())
              .filter(Boolean);

      out.push({
        nomor,
        tipe_soal: tipe,
        konten_html: `<p>${pertanyaan}</p>`,
        opsi_json: JSON.stringify(opsi),
        kunci_json: JSON.stringify(kunci),
        bobot,
      });
    } else if (tipe === 'BS') {
      const statements = String(row.Opsi_A || '')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      const keys = kunciRaw
        .split(/[,;\s]+/)
        .map((k) => (k.trim().toUpperCase().startsWith('B') ? 'B' : 'S'));
      const opsi = statements.map((pernyataan, idx) => ({ id: `p${idx + 1}`, pernyataan }));
      const kunciObj: Record<string, string> = {};
      opsi.forEach((item, idx) => {
        kunciObj[item.id] = keys[idx] || 'B';
      });
      out.push({
        nomor,
        tipe_soal: 'BS',
        konten_html: `<p>${pertanyaan}</p>`,
        opsi_json: JSON.stringify(opsi),
        kunci_json: JSON.stringify(kunciObj),
        bobot,
      });
    } else if (tipe === 'MENJODOHKAN') {
      const premisList = String(row.Opsi_A || '')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);
      const responList = String(row.Opsi_B || '')
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean);

      const premis = premisList.map((teks, i) => ({ id: `m${i + 1}`, teks }));
      const respon = responList.map((teks, i) => ({ id: `r${i + 1}`, teks }));
      const kunciObj: Record<string, string> = {};
      kunciRaw.split(',').forEach((pair) => {
        const [l, r] = pair.split('-').map((x) => Number(x.trim()));
        if (l >= 1 && r >= 1 && premis[l - 1] && respon[r - 1]) {
          kunciObj[premis[l - 1].id] = respon[r - 1].id;
        }
      });

      out.push({
        nomor,
        tipe_soal: 'MENJODOHKAN',
        konten_html: `<p>${pertanyaan}</p>`,
        opsi_json: JSON.stringify({ premis, respon }),
        kunci_json: JSON.stringify(kunciObj),
        bobot,
      });
    } else {
      out.push({
        nomor,
        tipe_soal: 'URAIAN',
        konten_html: `<p>${pertanyaan}</p>`,
        opsi_json: JSON.stringify({ placeholder: 'Tuliskan jawaban Anda di sini...' }),
        kunci_json: JSON.stringify(kunciRaw),
        bobot,
      });
    }
  }

  return out;
}

// ============================================================================
// 2. TEMPLATE & IMPOR BANK SOAL WORD (.docx / .doc / Tempel Teks)
// ============================================================================
export function downloadTemplateSoalWord() {
  const htmlDoc = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8"><title>Template Soal Word CBT MTs Nurul Jamil Bombana</title>
<style>
  body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; line-height: 1.5; }
  h2 { color: #059669; }
  .box { border: 1px solid #cbd5e1; padding: 10px; margin-bottom: 14px; }
</style>
</head>
<body>
<h2>Template Impor Bank Soal Word — CBT MTs Nurul Jamil Bombana</h2>
<p>Gunakan format blok di bawah ini (simpan sebagai <strong>.docx</strong> di Microsoft Word atau langsung tempel teksnya pada tab Impor Word/Teks).</p>

<div class="box">
<p>[SOAL]</p>
<p>TIPE: PG</p>
<p>BOBOT: 2</p>
<p>PERTANYAAN: Nilai dari $2^4 + \\sqrt{81}$ adalah...</p>
<p>A. 20</p>
<p>B. 25</p>
<p>C. 28</p>
<p>D. 32</p>
<p>KUNCI: B</p>
</div>

<div class="box">
<p>[SOAL]</p>
<p>TIPE: PGK</p>
<p>BOBOT: 3</p>
<p>PERTANYAAN: Pilih semua faktor dari bilangan 12!</p>
<p>A. 2</p>
<p>B. 4</p>
<p>C. 5</p>
<p>D. 6</p>
<p>KUNCI: A, B, D</p>
</div>

<div class="box">
<p>[SOAL]</p>
<p>TIPE: BS</p>
<p>BOBOT: 3</p>
<p>PERTANYAAN: Tentukan Benar (B) atau Salah (S) pernyataan berikut!</p>
<p>P1: Al-Qur'an diturunkan dalam bahasa Arab. | B</p>
<p>P2: Jumlah surah dalam Al-Qur'an adalah 110 surah. | S</p>
</div>

<div class="box">
<p>[SOAL]</p>
<p>TIPE: URAIAN</p>
<p>BOBOT: 4</p>
<p>PERTANYAAN: Tuliskan terjemahan dari kalimat Arab: طَلَبُ الْعِلْمِ فَرِيضَةٌ عَلَى كُلِّ مُسْلِمٍ</p>
<p>KUNCI: Menuntut ilmu adalah kewajiban bagi setiap muslim.</p>
</div>
</body></html>`;

  const blob = new Blob(['\ufeff', htmlDoc], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Template_Bank_Soal_MTs_Nurul_Jamil_Bombana.doc';
  a.click();
  URL.revokeObjectURL(url);
}

export function parseSoalFromPlainText(rawText: string): Partial<BankSoal>[] {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Split either by [SOAL] tag (ignoring any document header before the first [SOAL]) or by numbered lines
  const firstSoalIdx = normalized.search(/\[SOAL\]/i);
  const blocks =
    firstSoalIdx >= 0
      ? normalized
          .slice(firstSoalIdx)
          .split(/\[SOAL\]/i)
          .map((b) => b.trim())
          .filter(Boolean)
      : normalized
          .split(/\n(?=\d+\.\s)/)
          .map((b) => b.trim())
          .filter(Boolean);

  const parsed: Partial<BankSoal>[] = [];

  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    let tipe: TipeSoal = 'PG';
    let bobot = 1;
    let kunciRaw = '';
    const questionLines: string[] = [];
    const opsiPG: { kode: string; teks: string }[] = [];
    const opsiBS: { id: string; pernyataan: string; kunci: string }[] = [];
    const premisMatch: { id: string; teks: string }[] = [];
    const responMatch: { id: string; teks: string }[] = [];

    for (const line of lines) {
      if (
        /^\(Nomor Urut Asli\s*:/i.test(line) ||
        /\(Kelas\s+.+,\s+\d+\s+Soal,\s+Token:/i.test(line) ||
        /^Belum ada butir soal pada jadwal ini\.?$/i.test(line)
      ) {
        continue;
      }
      const tipeMatch = /^TIPE\s*:\s*(PGK|PG|BS|MENJODOHKAN|URAIAN)/i.exec(line);
      if (tipeMatch) {
        tipe = tipeMatch[1].toUpperCase() as TipeSoal;
        continue;
      }
      const bobotMatch = /^BOBOT\s*:\s*([0-9.]+)/i.exec(line);
      if (bobotMatch) {
        bobot = Number(bobotMatch[1]) || 1;
        continue;
      }
      const kunciMatch = /^KUNCI\s*:\s*(.+)$/i.exec(line);
      if (kunciMatch) {
        kunciRaw = kunciMatch[1].trim();
        continue;
      }
      const qMatch = /^PERTANYAAN\s*:\s*(.+)$/i.exec(line);
      if (qMatch) {
        questionLines.push(qMatch[1].trim());
        continue;
      }
      const bsMatch = /^P(\d+)\s*[:.]\s*(.+?)\s*\|\s*(B|S|BENAR|SALAH)$/i.exec(line);
      if (bsMatch) {
        opsiBS.push({
          id: `p${bsMatch[1]}`,
          pernyataan: bsMatch[2].trim(),
          kunci: bsMatch[3].toUpperCase().startsWith('B') ? 'B' : 'S',
        });
        continue;
      }
      const mMatch = /^PREMIS\s*(\d+)\s*[:.]\s*(.+)$/i.exec(line);
      if (mMatch) {
        premisMatch.push({ id: `m${mMatch[1]}`, teks: mMatch[2].trim() });
        continue;
      }
      const rMatch = /^RESPON\s*(\d+)\s*[:.]\s*(.+)$/i.exec(line);
      if (rMatch) {
        responMatch.push({ id: `r${rMatch[1]}`, teks: rMatch[2].trim() });
        continue;
      }
      const optMatch = /^([A-E])[.)]\s+(.+)$/.exec(line);
      if (optMatch) {
        opsiPG.push({ kode: optMatch[1].toUpperCase(), teks: optMatch[2].trim() });
        continue;
      }

      // Otherwise treat as part of question body (strip leading "1. ")
      questionLines.push(line.replace(/^\d+\.\s*/, ''));
    }

    const kontenText = questionLines.join('<br/>').trim();
    if (!kontenText) continue;

    if (tipe === 'BS' || opsiBS.length > 0) {
      const kunciObj: Record<string, string> = {};
      opsiBS.forEach((p) => {
        kunciObj[p.id] = p.kunci;
      });
      parsed.push({
        tipe_soal: 'BS',
        konten_html: `<p>${kontenText}</p>`,
        opsi_json: JSON.stringify(opsiBS.map(({ id, pernyataan }) => ({ id, pernyataan }))),
        kunci_json: JSON.stringify(kunciObj),
        bobot,
      });
    } else if (tipe === 'MENJODOHKAN' || premisMatch.length > 0) {
      const kunciObj: Record<string, string> = {};
      kunciRaw.split(',').forEach((pair) => {
        const [l, r] = pair.split('-').map((x) => Number(x.trim()));
        if (l >= 1 && r >= 1 && premisMatch[l - 1] && responMatch[r - 1]) {
          kunciObj[premisMatch[l - 1].id] = responMatch[r - 1].id;
        }
      });
      parsed.push({
        tipe_soal: 'MENJODOHKAN',
        konten_html: `<p>${kontenText}</p>`,
        opsi_json: JSON.stringify({ premis: premisMatch, respon: responMatch }),
        kunci_json: JSON.stringify(kunciObj),
        bobot,
      });
    } else if (tipe === 'URAIAN' || opsiPG.length === 0) {
      parsed.push({
        tipe_soal: 'URAIAN',
        konten_html: `<p>${kontenText}</p>`,
        opsi_json: JSON.stringify({ placeholder: 'Tuliskan jawaban Anda di sini...' }),
        kunci_json: JSON.stringify(kunciRaw),
        bobot,
      });
    } else if (tipe === 'PGK') {
      const keys = kunciRaw
        .split(/[,;\s]+/)
        .map((k) => k.trim().toUpperCase())
        .filter(Boolean);
      parsed.push({
        tipe_soal: 'PGK',
        konten_html: `<p>${kontenText}</p>`,
        opsi_json: JSON.stringify(opsiPG),
        kunci_json: JSON.stringify(keys.length > 0 ? keys : ['A']),
        bobot,
      });
    } else {
      parsed.push({
        tipe_soal: 'PG',
        konten_html: `<p>${kontenText}</p>`,
        opsi_json: JSON.stringify(opsiPG),
        kunci_json: JSON.stringify(kunciRaw.toUpperCase().slice(0, 1) || 'A'),
        bobot,
      });
    }
  }

  return parsed;
}

export async function parseSoalFromWordFile(file: File): Promise<Partial<BankSoal>[]> {
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer });
  return parseSoalFromPlainText(result.value || '');
}

// ============================================================================
// 3. TEMPLATE & IMPOR PESERTA EXCEL (.xlsx)
// ============================================================================
export function downloadTemplatePesertaExcel() {
  const rows = [
    { NISN: '0091234510', Nama: 'Ahmad Zaki Pratama', Kelas: 'IX-A', Password: 'm3b10' },
    { NISN: '0091234511', Nama: 'Fatimah Azzahra', Kelas: 'IX-A', Password: 'm3b11' },
    { NISN: '0091234512', Nama: 'Muhammad Al-Fath', Kelas: 'IX-B', Password: 'm3b12' },
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 16 }, { wch: 28 }, { wch: 12 }, { wch: 14 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Peserta');
  XLSX.writeFile(wb, 'Template_Peserta_MTs_Nurul_Jamil_Bombana.xlsx');
}

export async function parsePesertaFromExcel(file: File): Promise<Partial<UserSiswa>[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const sheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

  return rawRows
    .map((r) => ({
      nisn: String(r.NISN || r.nisn || '').trim(),
      nama: String(r.Nama || r.nama || r.NAMA || '').trim(),
      kelas: String(r.Kelas || r.kelas || r.KELAS || '').trim(),
      password: String(r.Password || r.password || r.PASSWORD || '').trim(),
    }))
    .filter((r) => r.nisn && r.nama && r.kelas);
}

// ============================================================================
// 4. EKSPOR REKAP NILAI KE EXCEL (.xlsx)
// ============================================================================
export function exportRekapNilaiExcel(
  jadwal: JadwalUjian,
  rows: RekapNilaiRow[],
  madrasahName: string
) {
  const data = rows.map((r, idx) => ({
    No: idx + 1,
    NISN: r.nisn,
    'Nama Peserta': r.nama,
    Kelas: r.kelas,
    Status:
      r.status_ujian === 'selesai'
        ? 'Selesai'
        : r.status_ujian === 'berlangsung'
          ? 'Berlangsung'
          : r.status_ujian === 'terkunci'
            ? 'Terkunci'
            : 'Belum Mulai',
    'Pelanggaran Tab': r.pelanggaran_tab,
    'Nilai Objektif': r.nilai_objektif,
    'Nilai Uraian': r.nilai_uraian,
    'Nilai Akhir': r.nilai_akhir,
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 16 },
    { wch: 28 },
    { wch: 10 },
    { wch: 14 },
    { wch: 15 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap_Nilai');
  const safeName = `${madrasahName}_${jadwal.mapel}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `Rekap_Nilai_${safeName}.xlsx`);
}

// ============================================================================
// 5. EKSPOR ANALISIS BUTIR SOAL KE EXCEL (.xlsx)
// ============================================================================
export function exportAnalisisButirExcel(
  jadwal: JadwalUjian,
  rows: AnalisisButirRow[],
  madrasahName: string
) {
  const data = rows.map((r) => ({
    'No Soal': r.nomor,
    'Tipe Soal': r.tipe_soal,
    Bobot: r.bobot,
    'Ringkasan Butir': r.ringkasan_soal,
    'Total Peserta': r.total_peserta,
    'Jumlah Menjawab': r.jumlah_menjawab,
    'Jumlah Benar': r.jumlah_benar,
    'Persentase Benar (%)': r.persen_benar,
    'Tingkat Kesukaran': r.tingkat_kesukaran,
  }));

  const ws = XLSX.utils.json_to_sheet(data);
  ws['!cols'] = [
    { wch: 9 },
    { wch: 14 },
    { wch: 8 },
    { wch: 52 },
    { wch: 14 },
    { wch: 16 },
    { wch: 14 },
    { wch: 20 },
    { wch: 18 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Analisis_Butir');
  const safeName = `${madrasahName}_${jadwal.mapel}`.replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `Analisis_Butir_${safeName}.xlsx`);
}

// ============================================================================
// 6. EKSPOR BANK SOAL KE MICROSOFT WORD (.doc) — SIAP CETAK & IMPOR ULANG
// ============================================================================
function escapeHtmlWord(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function htmlToCleanInlineText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function safeParseWordJson<T>(raw: string | undefined | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function renderSingleSoalWordHtml(soal: BankSoal): string {
  const questionText = htmlToCleanInlineText(soal.konten_html || '');
  const questionLinesHtml = questionText
    .split('\n')
    .map((line, idx) => {
      const escaped = escapeHtmlWord(line.trim());
      return idx === 0 ? `<p>PERTANYAAN: ${escaped}</p>` : `<p>${escaped}</p>`;
    })
    .join('\n');

  const imgHtml = soal.gambar_url
    ? `<p><img src="${soal.gambar_url}" style="max-width:460px;height:auto;border:1px solid #cbd5e1;padding:4px;" alt="Gambar Soal ${soal.nomor}" /></p>`
    : '';

  let bodyHtml = '';

  if (soal.tipe_soal === 'PG' || soal.tipe_soal === 'PGK') {
    const opsi = safeParseWordJson<{ kode: string; teks: string }[]>(soal.opsi_json, []);
    const opsiLines = opsi
      .map((o) => `<p>${escapeHtmlWord(o.kode)}. ${escapeHtmlWord(o.teks)}</p>`)
      .join('\n');
    const kunciRaw =
      soal.tipe_soal === 'PG'
        ? String(safeParseWordJson(soal.kunci_json, 'A'))
        : safeParseWordJson<string[]>(soal.kunci_json, []).join(', ');
    bodyHtml = `${opsiLines}\n<p><strong>KUNCI: ${escapeHtmlWord(kunciRaw)}</strong></p>`;
  } else if (soal.tipe_soal === 'BS') {
    const list = safeParseWordJson<{ id: string; pernyataan: string }[]>(soal.opsi_json, []);
    const kMap = safeParseWordJson<Record<string, string>>(soal.kunci_json, {});
    bodyHtml = list
      .map((item, idx) => {
        const k = String(kMap[item.id] || 'B').toUpperCase().startsWith('B') ? 'B' : 'S';
        return `<p>P${idx + 1}: ${escapeHtmlWord(item.pernyataan)} | ${k}</p>`;
      })
      .join('\n');
  } else if (soal.tipe_soal === 'MENJODOHKAN') {
    const parsed = safeParseWordJson<{
      premis: { id: string; teks: string }[];
      respon: { id: string; teks: string }[];
    }>(soal.opsi_json, { premis: [], respon: [] });
    const kMap = safeParseWordJson<Record<string, string>>(soal.kunci_json, {});

    const premisHtml = parsed.premis
      .map((p, i) => `<p>PREMIS ${i + 1}: ${escapeHtmlWord(p.teks)}</p>`)
      .join('\n');
    const responHtml = parsed.respon
      .map((r, i) => `<p>RESPON ${i + 1}: ${escapeHtmlWord(r.teks)}</p>`)
      .join('\n');

    const pairs: string[] = [];
    parsed.premis.forEach((p, pIdx) => {
      const targetRespId = kMap[p.id];
      const rIdx = parsed.respon.findIndex((r) => r.id === targetRespId);
      if (rIdx >= 0) pairs.push(`${pIdx + 1}-${rIdx + 1}`);
    });
    bodyHtml = `${premisHtml}\n${responHtml}\n<p><strong>KUNCI: ${escapeHtmlWord(pairs.join(', '))}</strong></p>`;
  } else {
    const rubrik = String(safeParseWordJson(soal.kunci_json, ''));
    bodyHtml = `<p><strong>KUNCI: ${escapeHtmlWord(rubrik)}</strong></p>`;
  }

  return `<div class="soal-box">
<p class="tag">[SOAL]</p>
<p class="meta">TIPE: ${soal.tipe_soal}</p>
<p class="meta">BOBOT: ${soal.bobot}</p>
<p class="nomor-note"><em>(Nomor Urut Asli: ${soal.nomor})</em></p>
${questionLinesHtml}
${imgHtml}
${bodyHtml}
</div>`;
}

function buildWordHtmlShell(title: string, bodyContent: string): string {
  return `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8" />
<title>${escapeHtmlWord(title)}</title>
<style>
  body { font-family: Calibri, "Traditional Arabic", Arial, sans-serif; font-size: 11pt; line-height: 1.5; color: #0f172a; }
  h1 { font-size: 15pt; color: #059669; margin: 0 0 4px 0; }
  h2 { font-size: 13pt; color: #0f172a; margin: 18px 0 8px 0; border-bottom: 1.5px solid #059669; padding-bottom: 4px; }
  .header-box { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 16px; }
  .subtitle { font-size: 10pt; color: #475569; margin: 2px 0; }
  .soal-box { border: 1px solid #cbd5e1; padding: 10px 14px; margin-bottom: 12px; page-break-inside: avoid; }
  .soal-box p { margin: 3px 0; }
  .tag { font-weight: bold; color: #059669; font-family: Consolas, monospace; }
  .meta { font-family: Consolas, monospace; font-size: 10pt; color: #334155; }
  .nomor-note { font-size: 9pt; color: #64748b; }
</style>
</head>
<body>
${bodyContent}
</body>
</html>`;
}

function triggerWordDownload(htmlDoc: string, filename: string) {
  const blob = new Blob(['\ufeff', htmlDoc], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportBankSoalToWord(
  jadwal: JadwalUjian,
  soalList: BankSoal[],
  madrasahName: string,
  tahunAjaran = ''
) {
  const sorted = [...soalList].sort((a, b) => a.nomor - b.nomor);
  const title = `Bank Soal ${jadwal.mapel} — ${madrasahName}`;
  const headerHtml = `<div class="header-box">
  <h1>${escapeHtmlWord(madrasahName)}</h1>
  <p class="subtitle"><strong>${escapeHtmlWord(jadwal.nama_ujian)}</strong> · Mata Pelajaran: ${escapeHtmlWord(jadwal.mapel)} · Target Kelas: ${escapeHtmlWord(jadwal.kelas_target)}${tahunAjaran ? ` · Tahun Pelajaran ${escapeHtmlWord(tahunAjaran)}` : ''}</p>
  <p class="subtitle">Jumlah Soal: ${sorted.length} butir · Durasi: ${jadwal.durasi_menit} menit · Format siap cetak Word &amp; siap impor ulang ke CBT (simpan sebagai .docx atau salin blok [SOAL]).</p>
</div>`;

  const itemsHtml = sorted.map((s) => renderSingleSoalWordHtml(s)).join('\n');
  const htmlDoc = buildWordHtmlShell(title, `${headerHtml}\n${itemsHtml}`);
  const safeName = `${madrasahName}_${jadwal.mapel}_${jadwal.kelas_target}`
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 80);
  triggerWordDownload(htmlDoc, `Bank_Soal_${safeName}.doc`);
}

export function exportAllBankSoalToWord(
  jadwalList: JadwalUjian[],
  allSoalList: BankSoal[],
  madrasahName: string,
  tahunAjaran = ''
) {
  const byJadwal = new Map<string, BankSoal[]>();
  for (const s of allSoalList) {
    const arr = byJadwal.get(s.id_ujian) || [];
    arr.push(s);
    byJadwal.set(s.id_ujian, arr);
  }

  const title = `Cadangan Seluruh Bank Soal — ${madrasahName}`;
  const headerHtml = `<div class="header-box">
  <h1>Cadangan Seluruh Bank Soal — ${escapeHtmlWord(madrasahName)}</h1>
  <p class="subtitle">Tahun Pelajaran ${escapeHtmlWord(tahunAjaran || '-')} · Total Jadwal: ${jadwalList.length} · Total Butir Soal: ${allSoalList.length} · Diekspor: ${escapeHtmlWord(new Date().toLocaleString('id-ID'))}</p>
  <p class="subtitle">Dokumen ini dapat dibuka langsung di Microsoft Word, dicetak, atau diimpor ulang ke database CBT baru per mata pelajaran menggunakan blok [SOAL].</p>
</div>`;

  const sections = jadwalList
    .map((j) => {
      const list = (byJadwal.get(j.id) || []).sort((a, b) => a.nomor - b.nomor);
      const sectionHeader = `<h2>${escapeHtmlWord(j.nama_ujian)} — ${escapeHtmlWord(j.mapel)} (Kelas ${escapeHtmlWord(j.kelas_target)}, ${list.length} Soal, Token: ${escapeHtmlWord(j.token)})</h2>`;
      if (list.length === 0) {
        return `${sectionHeader}<p><em>Belum ada butir soal pada jadwal ini.</em></p>`;
      }
      return `${sectionHeader}\n${list.map((s) => renderSingleSoalWordHtml(s)).join('\n')}`;
    })
    .join('\n');

  const htmlDoc = buildWordHtmlShell(title, `${headerHtml}\n${sections}`);
  const stamp = new Date().toISOString().slice(0, 10);
  const safeMadrasah = madrasahName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40);
  triggerWordDownload(htmlDoc, `Semua_Bank_Soal_${safeMadrasah}_${stamp}.doc`);
}
