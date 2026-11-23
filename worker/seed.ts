import type { D1LikeDatabase } from './types';

// Clean geometric right-triangle SVG diagram encoded as lightweight data URL for math question preview/zoom
const TRIANGLE_DIAGRAM_SVG = `data:image/svg+xml;base64,${Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 210" width="360" height="210">
    <rect width="360" height="210" rx="12" fill="#F8FAFC" stroke="#CBD5E1" stroke-width="1.5"/>
    <polygon points="70,170 280,170 70,45" fill="#ECFDF5" stroke="#059669" stroke-width="2.5"/>
    <rect x="70" y="152" width="18" height="18" fill="none" stroke="#059669" stroke-width="2"/>
    <text x="52" y="42" font-family="sans-serif" font-size="15" font-weight="700" fill="#0F172A">A</text>
    <text x="50" y="182" font-family="sans-serif" font-size="15" font-weight="700" fill="#0F172A">B</text>
    <text x="288" y="182" font-family="sans-serif" font-size="15" font-weight="700" fill="#0F172A">C</text>
    <text x="22" y="114" font-family="monospace" font-size="14" font-weight="600" fill="#047857">8 cm</text>
    <text x="155" y="193" font-family="monospace" font-size="14" font-weight="600" fill="#047857">15 cm</text>
    <text x="188" y="96" font-family="monospace" font-size="14" font-weight="700" fill="#D97706">c = ?</text>
  </svg>`
).toString('base64')}`;

export async function seedInitialDataIfEmpty(db: D1LikeDatabase): Promise<void> {
  const existingJadwal = await db.prepare('SELECT COUNT(*) as total FROM jadwal_ujian').first<{
    total: number;
  }>();
  if (existingJadwal && Number(existingJadwal.total) > 0) {
    return;
  }

  const now = Date.now();

  // 1. Seed 2 realistic Asesmen Madrasah schedules
  await db.batch([
    db
      .prepare(
        `INSERT INTO jadwal_ujian (id, nama_ujian, mapel, kelas_target, token, durasi_menit, acak_soal, acak_opsi, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'jdw_am_mtk_ix',
        'Asesmen Madrasah — Matematika',
        'Matematika',
        'IX',
        'M3B926',
        90,
        1,
        1,
        'aktif',
        now
      ),
    db
      .prepare(
        `INSERT INTO jadwal_ujian (id, nama_ujian, mapel, kelas_target, token, durasi_menit, acak_soal, acak_opsi, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'jdw_am_pai_ix',
        'Asesmen Madrasah — Al-Qur\'an Hadis & Bahasa Arab',
        'Al-Qur\'an Hadis & Bahasa Arab',
        'IX',
        'ARB309',
        60,
        1,
        1,
        'aktif',
        now - 1000
      ),
  ]);

  // 2. Seed 5 AKMI question types for Matematika (including KaTeX, diagram zoom, & Arabic context)
  await db.batch([
    db
      .prepare(
        `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'soal_mtk_1',
        'jdw_am_mtk_ix',
        1,
        'PG',
        '<p>Perhatikan segitiga siku-siku $ABC$ pada gambar di bawah ini dengan panjang sisi tegak $AB = 8\\text{ cm}$ dan alas $BC = 15\\text{ cm}$. Berapakah panjang sisi miring $AC$ ($c$)?</p>',
        TRIANGLE_DIAGRAM_SVG,
        JSON.stringify([
          { kode: 'A', teks: '$16\\text{ cm}$' },
          { kode: 'B', teks: '$17\\text{ cm}$' },
          { kode: 'C', teks: '$19\\text{ cm}$' },
          { kode: 'D', teks: '$23\\text{ cm}$' },
        ]),
        JSON.stringify('B'),
        2
      ),
    db
      .prepare(
        `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'soal_mtk_2',
        'jdw_am_mtk_ix',
        2,
        'PGK',
        '<p>Diberikan persamaan kuadrat $$x^2 - 7x + 12 = 0$$ Pilih <strong>semua pernyataan yang benar</strong> terkait akar-akar persamaan kuadrat tersebut!</p>',
        null,
        JSON.stringify([
          { kode: 'A', teks: 'Akar-akarnya adalah $x_1 = 3$ dan $x_2 = 4$' },
          { kode: 'B', teks: 'Nilai diskriminan $D = b^2 - 4ac = 1$' },
          { kode: 'C', teks: 'Jumlah kedua akarnya bernilai $-7$' },
          { kode: 'D', teks: 'Hasil kali kedua akarnya adalah $12$' },
        ]),
        JSON.stringify(['A', 'B', 'D']),
        3
      ),
    db
      .prepare(
        `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'soal_mtk_3',
        'jdw_am_mtk_ix',
        3,
        'BS',
        '<p>Panitia zakat MTsN 3 Bombana mengumpulkan beras sebanyak $120\\text{ kg}$ untuk dibagikan merata kepada $24$ mustahik. Tentukan nilai kebenaran (<strong>Benar</strong> atau <strong>Salah</strong>) dari setiap pernyataan berikut!</p>',
        null,
        JSON.stringify([
          { id: 'p1', pernyataan: 'Setiap mustahik menerima tepat $5\\text{ kg}$ beras.' },
          { id: 'p2', pernyataan: 'Jika jumlah mustahik bertambah menjadi $30$ orang, masing-masing menerima $4{,}5\\text{ kg}$.' },
          { id: 'p3', pernyataan: 'Hubungan antara jumlah mustahik dan berat beras per orang merupakan perbandingan berbalik nilai.' },
        ]),
        JSON.stringify({ p1: 'B', p2: 'S', p3: 'B' }),
        3
      ),
    db
      .prepare(
        `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'soal_mtk_4',
        'jdw_am_mtk_ix',
        4,
        'MENJODOHKAN',
        '<p>Pasangkan setiap bentuk aljabar atau bangun ruang di sebelah kiri dengan rumus yang tepat di sebelah kanan!</p>',
        null,
        JSON.stringify({
          premis: [
            { id: 'm1', teks: 'Volume Tabung berjari-jari $r$ dan tinggi $t$' },
            { id: 'm2', teks: 'Luas Permukaan Bola berjari-jari $r$' },
            { id: 'm3', teks: 'Rumus Gradien garis melalui $(x_1, y_1)$ dan $(x_2, y_2)$' },
          ],
          respon: [
            { id: 'r1', teks: '$V = \\pi r^2 t$' },
            { id: 'r2', teks: '$L = 4\\pi r^2$' },
            { id: 'r3', teks: '$m = \\frac{y_2 - y_1}{x_2 - x_1}$' },
            { id: 'r4', teks: '$V = \\frac{1}{3}\\pi r^2 t$' },
          ],
        }),
        JSON.stringify({ m1: 'r1', m2: 'r2', m3: 'r3' }),
        3
      ),
    db
      .prepare(
        `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'soal_mtk_5',
        'jdw_am_mtk_ix',
        5,
        'URAIAN',
        '<p>Sebuah taman berbentuk persegi panjang di halaman MTsN 3 Bombana memiliki keliling $54\\text{ meter}$. Jika panjang taman $3\\text{ meter}$ lebih panjang dari lebarnya, tentukan panjang, lebar, dan luas taman tersebut beserta langkah perhitungannya!</p>',
        null,
        JSON.stringify({ placeholder: 'Tuliskan langkah perhitungan panjang, lebar, dan luas taman...' }),
        JSON.stringify('Keliling = 2(p + l) = 54 => p + l = 27. Karena p = l + 3, maka 2l + 3 = 27 => l = 12 m, p = 15 m. Luas = 15 x 12 = 180 m².'),
        4
      ),
  ]);

  // 3. Seed Arabic RTL & PAI questions
  await db.batch([
    db
      .prepare(
        `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'soal_pai_1',
        'jdw_am_pai_ix',
        1,
        'PG',
        '<p>Perhatikan potongan hadis berikut:</p><p dir="rtl" class="font-arabic text-2xl leading-loose">طَلَبُ الْعِلْمِ فَرِيضَةٌ عَلَى كُلِّ مُسْلِمٍ</p><p>Makna yang paling tepat dari potongan hadis tersebut adalah…</p>',
        null,
        JSON.stringify([
          { kode: 'A', teks: 'Menuntut ilmu adalah kewajiban bagi setiap muslim' },
          { kode: 'B', teks: 'Menuntut ilmu hanya diwajibkan bagi para ulama' },
          { kode: 'C', teks: 'Menuntut ilmu disunnahkan ketika waktu luang' },
          { kode: 'D', teks: 'Ilmu yang bermanfaat akan terputus setelah wafat' },
        ]),
        JSON.stringify('A'),
        2
      ),
    db
      .prepare(
        `INSERT INTO bank_soal (id, id_ujian, nomor, tipe_soal, konten_html, gambar_url, opsi_json, kunci_json, bobot)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'soal_pai_2',
        'jdw_am_pai_ix',
        2,
        'MENJODOHKAN',
        '<p>Pasangkan kosakata Bahasa Arab berikut dengan artinya dalam Bahasa Indonesia!</p>',
        null,
        JSON.stringify({
          premis: [
            { id: 'a1', teks: 'الْمَدْرَسَةُ' },
            { id: 'a2', teks: 'الْمَكْتَبَةُ' },
            { id: 'a3', teks: 'الْكِتَابُ' },
          ],
          respon: [
            { id: 'ar1', teks: 'Perpustakaan' },
            { id: 'ar2', teks: 'Madrasah / Sekolah' },
            { id: 'ar3', teks: 'Buku / Kitab' },
          ],
        }),
        JSON.stringify({ a1: 'ar2', a2: 'ar1', a3: 'ar3' }),
        3
      ),
  ]);

  // 4. Seed realistic students across IX-A & IX-B
  const students = [
    ['sis_01', '0091234501', 'Ahmad Fauzan', 'IX-A', 'mtsn01', 0],
    ['sis_02', '0091234502', 'Siti Aisyah Rahmawati', 'IX-A', 'mtsn02', 1],
    ['sis_03', '0091234503', 'Muhammad Raihan', 'IX-A', 'mtsn03', 1],
    ['sis_04', '0091234504', 'Nurul Hikmah', 'IX-A', 'mtsn04', 0],
    ['sis_05', '0091234505', 'Fadhil Al-Farizi', 'IX-B', 'mtsn05', 0],
    ['sis_06', '0091234506', 'Zahra Maulida', 'IX-B', 'mtsn06', 0],
    ['sis_07', '0091234507', 'Rizky Ramadhan', 'IX-B', 'mtsn07', 0],
    ['sis_08', '0091234508', 'Aulia Khairunnisa', 'IX-B', 'mtsn08', 0],
  ] as const;

  await db.batch(
    students.map(([id, nisn, nama, kelas, password, statusLogin]) =>
      db
        .prepare(
          `INSERT INTO users_siswa (id, nisn, nama, kelas, password, status_login, session_token, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          id,
          nisn,
          nama,
          kelas,
          password,
          statusLogin,
          statusLogin ? `demo_sess_${nisn}` : null,
          now
        )
    )
  );

  // 5. Seed sample jawaban_siswa so Live Proctor, Essay Grading, Item Analysis & Excel Recap show real data immediately
  await db.batch([
    // Siti Aisyah: sedang berlangsung (3 terjawab, 1 pelanggaran tab)
    db
      .prepare(
        `INSERT INTO jawaban_siswa
         (id, id_ujian, nisn, jawaban_json, ragu_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_objektif, skor_uraian_json, nilai_akhir, last_sync)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'jdw_am_mtk_ix_0091234502',
        'jdw_am_mtk_ix',
        '0091234502',
        JSON.stringify({
          soal_mtk_1: 'B',
          soal_mtk_2: ['A', 'B', 'D'],
          soal_mtk_3: { p1: 'B', p2: 'S', p3: 'B' },
        }),
        JSON.stringify({ soal_mtk_2: true }),
        4120,
        1,
        'berlangsung',
        0,
        '{}',
        0,
        now - 18000
      ),
    // Muhammad Raihan: terkunci (3 pelanggaran tab -> bisa langsung dites tombol Buka Kunci!)
    db
      .prepare(
        `INSERT INTO jawaban_siswa
         (id, id_ujian, nisn, jawaban_json, ragu_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_objektif, skor_uraian_json, nilai_akhir, last_sync)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'jdw_am_mtk_ix_0091234503',
        'jdw_am_mtk_ix',
        '0091234503',
        JSON.stringify({
          soal_mtk_1: 'B',
          soal_mtk_2: ['A', 'D'],
        }),
        '{}',
        3890,
        3,
        'terkunci',
        0,
        '{}',
        0,
        now - 45000
      ),
    // Nurul Hikmah: selesai (siap dikoreksi uraiannya + muncul di analisis butir & rekap nilai)
    db
      .prepare(
        `INSERT INTO jawaban_siswa
         (id, id_ujian, nisn, jawaban_json, ragu_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_objektif, skor_uraian_json, nilai_akhir, last_sync)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'jdw_am_mtk_ix_0091234504',
        'jdw_am_mtk_ix',
        '0091234504',
        JSON.stringify({
          soal_mtk_1: 'B',
          soal_mtk_2: ['A', 'B', 'D'],
          soal_mtk_3: { p1: 'B', p2: 'S', p3: 'B' },
          soal_mtk_4: { m1: 'r1', m2: 'r2', m3: 'r3' },
          soal_mtk_5:
            'Diketahui K = 54 m, p = l + 3. Maka 2(p + l) = 54 -> p + l = 27 -> (l + 3) + l = 27 -> 2l = 24 -> l = 12 m, p = 15 m. Jadi Luas = 15 x 12 = 180 m².',
        }),
        '{}',
        1240,
        0,
        'selesai',
        73.33,
        JSON.stringify({ soal_mtk_5: 4 }),
        100,
        now - 120000
      ),
    // Fadhil Al-Farizi: selesai (uraian belum dinilai -> siap dites di menu Koreksi Uraian)
    db
      .prepare(
        `INSERT INTO jawaban_siswa
         (id, id_ujian, nisn, jawaban_json, ragu_json, sisa_waktu_detik, pelanggaran_tab, status_ujian, nilai_objektif, skor_uraian_json, nilai_akhir, last_sync)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        'jdw_am_mtk_ix_0091234505',
        'jdw_am_mtk_ix',
        '0091234505',
        JSON.stringify({
          soal_mtk_1: 'A',
          soal_mtk_2: ['A', 'B'],
          soal_mtk_3: { p1: 'B', p2: 'B', p3: 'B' },
          soal_mtk_4: { m1: 'r1', m2: 'r4', m3: 'r3' },
          soal_mtk_5:
            'Keliling 54 maka setengahnya 27. Lebar 12 meter dan panjang 15 meter. Luasnya 180 meter persegi.',
        }),
        '{}',
        950,
        0,
        'selesai',
        40,
        '{}',
        40,
        now - 90000
      ),
  ]);
}
