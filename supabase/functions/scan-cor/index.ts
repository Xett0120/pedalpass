/**
 * Scan COR — reads a Yanga's Colleges Certificate of Registration photo and pulls out the sign-up details.
 *
 * The mobile app sends { image: <base64 JPEG> }. This function reads the text with the free OCR.space
 * service, then finds the fields with fixed rules (no AI). The photo is never saved.
 *
 * Deploy (sign-up happens before login, so JWT checking is off). Free key: https://ocr.space/ocrapi
 *   supabase secrets set OCR_SPACE_API_KEY=your-key
 *   supabase functions deploy scan-cor --no-verify-jwt
 */

const MAX_BASE64_LENGTH = 1_400_000; // OCR.space's free plan accepts files up to 1 MB

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function readStudentNumber(text: string): string | null {
  const numbers = new Set(Array.from(text.matchAll(/\b(\d{4})\s*[-\u2013\u2014]\s*(\d{5})\b/g),
    (match) => `${match[1]}-${match[2]}`));
  return numbers.size === 1 ? [...numbers][0] : null;
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'-])\S/g, (c) => c.toUpperCase());

const normalizeSchoolYear = (s: string) => s.trim().replace(/[–—]/g, '-');

function semesterNumber(s: string | undefined): number | null {
  if (!s) return null;
  const value = s.trim().toUpperCase();
  if (/^(?:1|1ST|FIRST)(?:\s+SEM(?:ESTER)?)?$/.test(value)) return 1;
  if (/^(?:2|2ND|SECOND)(?:\s+SEM(?:ESTER)?)?$/.test(value)) return 2;
  return null;
}

/** Finds the sign-up fields in the OCR text. Same output shape the app expects. */
function parseCor(text: string) {
  const issues: string[] = [];
  const upper = text.toUpperCase();
  const is_cor = /REGISTRATION/.test(upper);
  const empty = {
    student_no: null, last_name: null, first_name: null, middle_name: null,
    year_level: null, section: null, course: null, irregular: null,
    school_year: null, semester: null, term_current: null, enrolled: null,
  };
  if (!is_cor) {
    return { is_cor, ...empty, confidence: 'low', issues: ["This does not look like a Yanga's Colleges COR."] };
  }

  const student_no = readStudentNumber(upper);

  // "STUDENT NAME: LASTNAME, FIRSTNAME(S) MIDDLENAME" — on the label's line or the next one
  const name =
    upper.match(/NAME[\s:|]*([A-ZÑ][A-ZÑ.'-]*(?: [A-ZÑ.'-]+)*)\s*,\s*([A-ZÑ][A-ZÑ.'-]*(?: [A-ZÑ.'-]+)*)/) ??
    upper.match(/^([A-ZÑ][A-ZÑ.'-]*(?: [A-ZÑ.'-]+)*)\s*,\s*([A-ZÑ][A-ZÑ.'-]*(?: [A-ZÑ.'-]+)*)$/m);
  let last_name: string | null = null;
  let first_name: string | null = null;
  let middle_name: string | null = null;
  if (name) {
    last_name = titleCase(name[1]);
    const given = name[2].split(' ');
    if (given.length > 1) {
      middle_name = titleCase(given.pop()!);
      first_name = titleCase(given.join(' '));
    } else {
      first_name = titleCase(given[0]);
    }
  }

  // Section like BSIT-3B, or an irregular marker like BSIT-IRREG. The year level is
  // the digit after the dash for regular sections, or a separate "3RD YEAR" label.
  // OCR often mixes up look-alikes (BSIT-3B read as "8SIT-38"), so the code is fixed up after matching
  const raw =
    upper.match(/YEAR\s*[-–—]?\s*([A-Z0-9]{3,6})\s*[-–—]\s*([1-4])\s*([A-Z0-9])\b/) ??
    upper.match(/\b([A-Z]{2,6})\s*[-–—]\s*([1-4])\s*([A-Z])\b/);
  const irregularRaw = upper.match(/\b([A-Z0-9]{2,6})\s*[-–—]\s*IRREG(?:ULAR)?\b/);
  const fix = (s: string, map: Record<string, string>) => s.replace(/[0158]/g, (c) => map[c] ?? c);
  const sec = raw && [fix(raw[1], { 8: 'B', 0: 'O', 5: 'S', 1: 'I' }), raw[2], fix(raw[3], { 8: 'B', 0: 'D' })];
  const irregularCourse = irregularRaw ? fix(irregularRaw[1], { 8: 'B', 0: 'O', 5: 'S', 1: 'I' }) : null;
  const irregular = Boolean(irregularCourse);
  const section = irregularCourse ? `${irregularCourse}-IRREG` : sec ? `${sec[0]}-${sec[1]}${sec[2]}` : null;
  const yr = upper.match(/\b([1-4])\s*(?:ST|ND|RD|TH)?\s*YEAR\b/);
  const year_level = yr ? Number(yr[1]) : sec ? Number(sec[1]) : null;
  // A subject table also has the heading "Course Code". Ignore that heading and
  // use the actual student-information field, e.g. "COURSE  BSIT".
  const courseLabels = [...upper.matchAll(/\bCOURSE[\s:|]+([A-Z]{2,6})\b/g)];
  const courseLabel = courseLabels.find((match) => !['CODE', 'DESCRIPTION', 'TITLE'].includes(match[1]));
  const course = courseLabel?.[1] ?? irregularCourse ?? sec?.[0] ?? null;
  const sectionCourse = irregularCourse ?? sec?.[0] ?? null;
  const courseMismatch = Boolean(courseLabel?.[1] && sectionCourse && courseLabel[1] !== sectionCourse);

  // The supplied COR layout prints: "S.Y./SEMESTER  2026-2027 / 1st Sem".
  const term = upper.match(/S\s*\.?\s*Y\s*\.?\s*\/\s*SEMESTER[\s:|]*(\d{4}\s*[-–—]\s*\d{4})\s*\/\s*(1ST|2ND|FIRST|SECOND)\s*SEM(?:ESTER)?\b/);
  const school_year = term ? normalizeSchoolYear(term[1]).replace(/\s/g, '') : null;
  const semester = semesterNumber(term?.[2]);
  const configuredSchoolYear = Deno.env.get('CURRENT_SCHOOL_YEAR');
  const configuredSemester = semesterNumber(Deno.env.get('CURRENT_SEMESTER'));
  const termConfigured = Boolean(configuredSchoolYear && configuredSemester);
  const term_current = school_year && semester && termConfigured
    ? school_year === normalizeSchoolYear(configuredSchoolYear!) && semester === configuredSemester
    : null;

  const enrolled = /\bENROLLED\b/.test(upper) && !/NOT\s+ENROLLED/.test(upper);

  const missing = [
    ['Student No.', student_no],
    ['name', last_name && first_name],
    ['middle name', middle_name],
    ['course', course],
    ['school year and semester', school_year && semester],
  ].filter(([, v]) => !v);
  for (const [label] of missing) issues.push(`Could not read the ${label}.`);
  if (courseMismatch) issues.push(`The Course field (${courseLabel![1]}) does not match ${section}.`);
  if (term_current === false) {
    issues.push(`This COR is for ${school_year} / ${semester === 1 ? '1st' : '2nd'} Sem, not the current semester.`);
  }
  if (!enrolled) issues.push('The COR does not show "ENROLLED".');

  const confidence = courseMismatch || term_current === false ? 'low' : missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low';
  return {
    is_cor, student_no, last_name, first_name, middle_name, year_level, section, course,
    irregular, school_year, semester, term_current, enrolled, confidence, issues,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  let image: unknown;
  let document: unknown;
  try {
    ({ image, document } = await req.json());
  } catch {
    return json({ error: 'Bad request.' }, 400);
  }
  if (typeof image !== 'string' || image.length === 0 || image.length > MAX_BASE64_LENGTH) {
    return json({ error: 'Photo is too large. Try again.' }, 400);
  }

  try {
    const res = await fetch('https://api.ocr.space/parse/image', {
      method: 'POST',
      body: new URLSearchParams({
        apikey: Deno.env.get('OCR_SPACE_API_KEY') ?? '',
        base64Image: `data:image/jpeg;base64,${image}`,
        language: 'eng',
        OCREngine: '2',
        scale: 'true',
      }),
    });
    const data = await res.json();
    if (!res.ok || data.IsErroredOnProcessing) {
      const detail = JSON.stringify(data.ErrorMessage ?? data.error ?? data).slice(0, 200);
      console.error('OCR.space error', res.status, detail);
      return json({ error: `Scan failed, please try again. (${detail})` }, 502);
    }
    const text: string = data.ParsedResults?.[0]?.ParsedText ?? '';
    if (document === 'school_id') return json({ student_no: readStudentNumber(text) });
    return json(parseCor(text));
  } catch (e) {
    console.error('scan-cor failed', e);
    return json({ error: 'Scan failed, please try again.' }, 502);
  }
});
