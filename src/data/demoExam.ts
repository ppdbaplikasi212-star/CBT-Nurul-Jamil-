import type { BankSoal, JadwalUjian } from '../types/cbt';

const DEMO_GEOMETRY_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 190" width="360" height="190">
      <rect width="360" height="190" rx="12" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/>
      <circle cx="180" cy="95" r="64" fill="#ECFDF5" stroke="#059669" stroke-width="2.5"/>
      <line x1="180" y1="95" x2="244" y2="95" stroke="#D97706" stroke-width="2.5"/>
      <circle cx="180" cy="95" r="4" fill="#0F172A"/>
      <text x="196" y="86" font-family="monospace" font-size="14" font-weight="700" fill="#B45309">r = 14 cm</text>
      <text x="167" y="114" font-family="sans-serif" font-size="13" font-weight="700" fill="#0F172A">O</text>
    </svg>`
  );

export const DEMO_JADWAL: JadwalUjian = {
  id: 'demo_lokal_akmi',
  nama_ujian: 'Simulasi Lokal AKMI & Asesmen Madrasah',
  mapel: 'Literasi Numerasi & Keagamaan',
  kelas_target: 'SIMULASI',
  token: 'DEMO01',
  durasi_menit: 15,
  acak_soal: 0,
  acak_opsi: 0,
  status: 'aktif',
  created_at: Date.now(),
};

export const DEMO_SOAL: BankSoal[] = [
  {
    id: 'demo_1',
    id_ujian: 'demo_lokal_akmi',
    nomor: 1,
    tipe_soal: 'PG',
    konten_html:
      '<p>Perhatikan gambar lingkaran berpusat di titik $O$ dengan panjang jari-jari $r = 14\\text{ cm}$ (klik gambar untuk memperbesar). Dengan menggunakan $\\pi = \\frac{22}{7}$, berapakah luas lingkaran tersebut?</p>',
    gambar_url: DEMO_GEOMETRY_SVG,
    opsi_json: JSON.stringify([
      { kode: 'A', teks: '$154\\text{ cm}^2$' },
      { kode: 'B', teks: '$308\\text{ cm}^2$' },
      { kode: 'C', teks: '$616\\text{ cm}^2$' },
      { kode: 'D', teks: '$1.232\\text{ cm}^2$' },
    ]),
    kunci_json: JSON.stringify('C'),
    bobot: 2,
  },
  {
    id: 'demo_2',
    id_ujian: 'demo_lokal_akmi',
    nomor: 2,
    tipe_soal: 'PGK',
    konten_html:
      '<p>Perhatikan lafaz basmalah berikut:</p><p dir="rtl" class="font-arabic text-2xl leading-loose">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p><p>Pilih <strong>semua pernyataan yang benar</strong> mengenai hukum bacaan tajwid dan makna ayat tersebut!</p>',
    gambar_url: null,
    opsi_json: JSON.stringify([
      { kode: 'A', teks: 'Lafaz <em>Allāh</em> dibaca <em>tarqīq</em> (tipis) karena didahului huruf berharakat kasrah' },
      { kode: 'B', teks: 'Kata <em>Ar-Raḥmān</em> mengandung hukum bacaan <em>Alif Lam Syamsiyah</em>' },
      { kode: 'C', teks: 'Kata <em>Ar-Raḥīm</em> di akhir ayat dibaca dengan <em>Mad Arid Lissukun</em> saat waqaf' },
      { kode: 'D', teks: 'Lafaz basmalah hanya terdapat pada awal Surah Al-Fatihah saja' },
    ]),
    kunci_json: JSON.stringify(['A', 'B', 'C']),
    bobot: 3,
  },
  {
    id: 'demo_3',
    id_ujian: 'demo_lokal_akmi',
    nomor: 3,
    tipe_soal: 'BS',
    konten_html:
      '<p>Sebuah fungsi linear didefinisikan sebagai $$f(x) = 3x - 5$$ Tentukan <strong>Benar</strong> atau <strong>Salah</strong> untuk setiap pernyataan di bawah ini!</p>',
    gambar_url: null,
    opsi_json: JSON.stringify([
      { id: 'd1', pernyataan: 'Nilai $f(4) = 7$' },
      { id: 'd2', pernyataan: 'Gradien garis tersebut adalah $-5$' },
      { id: 'd3', pernyataan: 'Grafik fungsi memotong sumbu-$y$ di titik $(0, -5)$' },
    ]),
    kunci_json: JSON.stringify({ d1: 'B', d2: 'S', d3: 'B' }),
    bobot: 3,
  },
  {
    id: 'demo_4',
    id_ujian: 'demo_lokal_akmi',
    nomor: 4,
    tipe_soal: 'MENJODOHKAN',
    konten_html:
      '<p>Pasangkan istilah Bahasa Arab di sebelah kiri dengan arti yang tepat di sebelah kanan!</p>',
    gambar_url: null,
    opsi_json: JSON.stringify({
      premis: [
        { id: 'dp1', teks: 'طَالِبٌ' },
        { id: 'dp2', teks: 'مُدَرِّسٌ' },
        { id: 'dp3', teks: 'فَصْلٌ' },
      ],
      respon: [
        { id: 'dr1', teks: 'Ruang Kelas' },
        { id: 'dr2', teks: 'Guru / Pengajar' },
        { id: 'dr3', teks: 'Pelajar / Siswa' },
        { id: 'dr4', teks: 'Laboratorium' },
      ],
    }),
    kunci_json: JSON.stringify({ dp1: 'dr3', dp2: 'dr2', dp3: 'dr1' }),
    bobot: 3,
  },
  {
    id: 'demo_5',
    id_ujian: 'demo_lokal_akmi',
    nomor: 5,
    tipe_soal: 'URAIAN',
    konten_html:
      '<p>Jelaskan secara singkat bagaimana penerapan kejujuran akademik saat mengikuti Asesmen Madrasah berbasis komputer (CBT), serta tuliskan satu dalil atau hikmah pentingnya sifat jujur (<em>ash-shidq</em>)!</p>',
    gambar_url: null,
    opsi_json: JSON.stringify({
      placeholder: 'Tuliskan jawaban uraian Anda dengan jelas dan terstruktur...',
    }),
    kunci_json: JSON.stringify(
      'Mengerjakan soal secara mandiri tanpa menyontek/berpindah tab; kejujuran membawa kepada kebaikan dan keberkahan ilmu.'
    ),
    bobot: 4,
  },
];
