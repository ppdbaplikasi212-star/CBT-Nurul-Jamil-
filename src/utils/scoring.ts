import type { BankSoal } from '../types/cbt';

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeGradeToken(raw: string): { grade: string; rombel: string } | null {
  const clean = raw.trim().toUpperCase();
  if (!clean) return null;
  // Match leading Roman (IX, VIII, VII, XII, XI, X) or Arabic (7, 8, 9, 10, 11, 12) grade + optional rombel
  const m = /^(VIII|VII|IX|XII|XI|X|12|11|10|9|8|7)(.*)$/.exec(clean);
  if (!m) return null;
  const romanToNum: Record<string, string> = {
    VII: '7',
    VIII: '8',
    IX: '9',
    X: '10',
    XI: '11',
    XII: '12',
  };
  const grade = romanToNum[m[1]] || m[1];
  const rawSuffix = m[2].replace(/^[\s.\-_]+/, '').trim();
  // Strip any inner punctuation/spaces from rombel suffix for canonical comparison (e.g. "VII.1" == "7-1" == "7.1")
  const rombel = rawSuffix.replace(/[\s.\-_]+/g, '');
  return { grade, rombel };
}

export function kelasMatchesTarget(siswaKelas: string, kelasTarget: string): boolean {
  const k = siswaKelas.trim().toUpperCase();
  const targetRaw = kelasTarget.trim().toUpperCase();
  if (!targetRaw || targetRaw === 'SEMUA' || targetRaw === 'ALL' || targetRaw === '*') {
    return true;
  }

  const studentParsed = normalizeGradeToken(k);
  const targets = targetRaw
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  return targets.some((t) => {
    if (k === t) return true;
    const targetParsed = normalizeGradeToken(t);
    if (studentParsed && targetParsed) {
      if (studentParsed.grade !== targetParsed.grade) return false;
      // Target is a grade-level (e.g., "VII" or "7") -> matches ALL rombels in that grade (VII.1, VII-A, 7A, etc.)
      if (targetParsed.rombel === '') return true;
      // Target is a specific rombel (e.g., "VII.1" or "7A") -> match exact rombel only
      return studentParsed.rombel === targetParsed.rombel;
    }
    return false;
  });
}

/**
 * Evaluates a single objective question and returns ratio in [0, 1].
 */
export function evaluateObjectiveRatio(soal: BankSoal, studentAnswer: unknown): number {
  if (studentAnswer === undefined || studentAnswer === null || studentAnswer === '') {
    return 0;
  }
  const kunci = safeJsonParse<unknown>(soal.kunci_json, null);
  if (kunci === null || kunci === undefined) return 0;

  switch (soal.tipe_soal) {
    case 'PG': {
      const ans = String(studentAnswer).trim().toUpperCase();
      const key = String(kunci).trim().toUpperCase();
      return ans === key ? 1 : 0;
    }

    case 'PGK': {
      const keyArr = Array.isArray(kunci)
        ? kunci.map((x) => String(x).trim().toUpperCase()).filter(Boolean)
        : [];
      const ansArr = Array.isArray(studentAnswer)
        ? studentAnswer.map((x) => String(x).trim().toUpperCase()).filter(Boolean)
        : [];
      if (keyArr.length === 0 || ansArr.length === 0) return 0;

      const keySet = new Set(keyArr);
      const ansSet = new Set(ansArr);
      let benar = 0;
      let salah = 0;
      ansSet.forEach((item) => {
        if (keySet.has(item)) benar++;
        else salah++;
      });
      const rawRatio = (benar - salah * 0.5) / keySet.size;
      return Math.max(0, Math.min(1, rawRatio));
    }

    case 'BS': {
      const keyMap =
        typeof kunci === 'object' && !Array.isArray(kunci)
          ? (kunci as Record<string, string>)
          : {};
      const ansMap =
        typeof studentAnswer === 'object' && !Array.isArray(studentAnswer)
          ? (studentAnswer as Record<string, string>)
          : {};
      const keys = Object.keys(keyMap);
      if (keys.length === 0) return 0;
      let matched = 0;
      for (const id of keys) {
        if (
          ansMap[id] &&
          String(ansMap[id]).trim().toUpperCase() === String(keyMap[id]).trim().toUpperCase()
        ) {
          matched++;
        }
      }
      return matched / keys.length;
    }

    case 'MENJODOHKAN': {
      const keyMap =
        typeof kunci === 'object' && !Array.isArray(kunci)
          ? (kunci as Record<string, string>)
          : {};
      const ansMap =
        typeof studentAnswer === 'object' && !Array.isArray(studentAnswer)
          ? (studentAnswer as Record<string, string>)
          : {};
      const keys = Object.keys(keyMap);
      if (keys.length === 0) return 0;
      let matched = 0;
      for (const premisId of keys) {
        if (
          ansMap[premisId] &&
          String(ansMap[premisId]).trim() === String(keyMap[premisId]).trim()
        ) {
          matched++;
        }
      }
      return matched / keys.length;
    }

    case 'URAIAN':
    default:
      return 0;
  }
}

export interface ScoreBreakdown {
  nilai_objektif: number;
  nilai_uraian: number;
  nilai_akhir: number;
  max_bobot: number;
}

export function calculateExamScores(
  soalList: BankSoal[],
  jawabanMap: Record<string, unknown>,
  skorUraianMap: Record<string, number> = {}
): ScoreBreakdown {
  if (soalList.length === 0) {
    return { nilai_objektif: 0, nilai_uraian: 0, nilai_akhir: 0, max_bobot: 0 };
  }

  let totalMaxBobot = 0;
  let earnedObjektif = 0;
  let earnedUraian = 0;

  for (const soal of soalList) {
    const bobot = Number(soal.bobot) > 0 ? Number(soal.bobot) : 1;
    totalMaxBobot += bobot;

    if (soal.tipe_soal === 'URAIAN') {
      const manual = Number(skorUraianMap[soal.id] ?? 0);
      earnedUraian += Math.max(0, Math.min(bobot, isNaN(manual) ? 0 : manual));
    } else {
      const ratio = evaluateObjectiveRatio(soal, jawabanMap[soal.id]);
      earnedObjektif += ratio * bobot;
    }
  }

  const toScale100 = (val: number) =>
    totalMaxBobot > 0 ? Math.round((val / totalMaxBobot) * 10000) / 100 : 0;

  const nilai_objektif = toScale100(earnedObjektif);
  const nilai_uraian = toScale100(earnedUraian);
  const nilai_akhir = toScale100(earnedObjektif + earnedUraian);

  return {
    nilai_objektif,
    nilai_uraian,
    nilai_akhir,
    max_bobot: totalMaxBobot,
  };
}

export function countAnsweredQuestions(
  jawabanMap: Record<string, unknown>,
  validSoalIds?: Set<string>
): number {
  let count = 0;
  for (const [soalId, val] of Object.entries(jawabanMap)) {
    if (validSoalIds && !validSoalIds.has(soalId)) continue;
    if (val === null || val === undefined || val === '') continue;
    if (Array.isArray(val)) {
      if (val.length > 0) count++;
    } else if (typeof val === 'object') {
      const entries = Object.values(val as Record<string, unknown>).filter(
        (v) => v !== null && v !== undefined && v !== ''
      );
      if (entries.length > 0) count++;
    } else if (String(val).trim().length > 0) {
      count++;
    }
  }
  return count;
}
