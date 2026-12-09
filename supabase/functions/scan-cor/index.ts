import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { isIP } from 'node:net';
import { readClearPhoto } from './photoQuality.ts';
import { readScanRequest } from './requestBody.ts';

/**
 * Scan COR — reads a Yanga's Colleges Certificate of Registration photo and pulls out the sign-up details.
 *
 * The mobile app sends { image: <base64 JPEG> }. This function reads the text with the free OCR.space
 * service and extracts its fields. Successful account verification stores only the school ID.
 *
 * Deploy with gateway JWT checking off for pre-signup scans. Activation checks the token below. Free key: https://ocr.space/ocrapi
 * Apply migration 032 before deploying this version.
 *   supabase secrets set OCR_SPACE_API_KEY=your-key
 *   supabase functions deploy scan-cor --no-verify-jwt
 */

const MAX_BASE64_LENGTH = 1_400_000; // OCR.space's free plan accepts files up to 1 MB

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'Retry-After',
};
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });

function readStudentNumber(text: string): string | null {
  const labeled = Array.from(text.matchAll(
    /\bstudent[ \t]+(?:no\.?|number)[ \t:.#]*\s*(\d{4})[ \t]*[-\u2010-\u2014\u2212]?[ \t]*(\d{5})\b/gi,
  ), (match) => `${match[1]}-${match[2]}`);
  if (labeled.length) return new Set(labeled).size === 1 ? labeled[0] : null;
  const numbers = new Set(Array.from(text.matchAll(/\b(\d{4})\s*[-\u2013\u2014]\s*(\d{5})\b/g),
    (match) => `${match[1]}-${match[2]}`));
  return numbers.size === 1 ? [...numbers][0] : null;
}

const schoolName = /\b(?:DYCI|YANGA[\s.'`’‘ʼ?]*S\s+COLLEGES)\b/i;
const corTitle = /\bCERT[I1]F[I1]CATE[\s:.-]+OF[\s:.-]+REG[I1]STRAT[I1]ON\b/i;

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'-])\S/g, (c) => c.toUpperCase());

/** Finds the sign-up fields in the OCR text. Same output shape the app expects. */
function parseCor(text: string) {
  const issues: string[] = [];
  const upper = text.toUpperCase();
  const hasTitle = corTitle.test(upper);
  const hasSchool = schoolName.test(upper);
  const is_cor = hasTitle && hasSchool;
  const empty = {
    student_no: null, last_name: null, first_name: null, middle_name: null,
    year_level: null, section: null, course: null, irregular: null,
    enrolled: null,
  };
  if (!is_cor) {
    const issue = hasTitle ? 'Could not read the DYCI school name on your COR.'
      : hasSchool ? 'Could not read the Certificate of Registration title.'
      : 'Could not read the DYCI school name or the Certificate of Registration title.';
    return { is_cor, ...empty, confidence: 'low', issues: [issue] };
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

  const enrolled = /\bENROLLED\b/.test(upper) && !/\b(?:NOT[\s-]+(?:YET[\s-]+)?ENROLLED|UNENROLLED)\b/.test(upper);

  const missing = [
    ['Student No.', student_no],
    ['name', last_name && first_name],
    ['middle name', middle_name],
    ['course', course],
  ].filter(([, v]) => !v);
  for (const [label] of missing) issues.push(`Could not read the ${label}.`);
  if (courseMismatch) issues.push(`The Course field (${courseLabel![1]}) does not match ${section}.`);
  if (!enrolled) issues.push('The COR does not show "ENROLLED".');

  const confidence = courseMismatch ? 'low' : missing.length === 0 ? 'high' : missing.length === 1 ? 'medium' : 'low';
  return {
    is_cor, student_no, last_name, first_name, middle_name, year_level, section, course,
    irregular, enrolled, confidence, issues,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST.' }, 405);

  let payload: unknown;
  try {
    payload = await readScanRequest(req);
  } catch (error) {
    if (error instanceof RangeError) return json({ error: 'Photo request is too large. Try again with smaller photos.' }, 413);
    return json({ error: 'Bad request.' }, 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return json({ error: 'Bad request.' }, 400);
  }
  const body = payload as IdentityRequest & { image?: unknown; document?: unknown };

  try {
    const admin = verificationClient();
    // Missing gateway IPs share a bucket. Do not fall back to client-provided forwarding chains.
    const clientIp = req.headers.get('cf-connecting-ip')?.trim() ?? '';
    const { data: retryAfter, error } = await admin.rpc('consume_scan_cor_quota', {
      p_client_ip: isIP(clientIp) && !clientIp.includes('%') ? clientIp : null,
    });
    if (error || typeof retryAfter !== 'number') {
      console.error('Identity scanner rate limiter unavailable');
      return json({ error: 'Identity check is temporarily unavailable. Try again.' }, 503);
    }
    if (retryAfter > 0) {
      return json({ error: 'Too many photo checks. Wait and try again.' }, 429, { 'Retry-After': String(retryAfter) });
    }
    if (body.action === 'check_identity' || body.action === 'complete_identity') {
      return await verifyIdentity(req, body, admin);
    }
    const { image, document } = body;
    if (typeof image !== 'string' || !image.length || image.length > MAX_BASE64_LENGTH) {
      return json({ error: 'Photo is too large or unreadable. Try again.' }, 400);
    }
    if (document === 'school_id') return json({ student_no: readStudentNumber(await readText(image)) });
    return json(await readCor(image));
  } catch (error) {
    console.error('Identity scanner failed', error instanceof Error ? error.message : 'Unknown error');
    return json({ error: 'Identity check is temporarily unavailable. Try again.' }, 502);
  }
});

async function readCor(image: string): Promise<ReturnType<typeof parseCor>> {
  const scan = parseCor(await readText(image));
  if (scan.is_cor && scan.enrolled && scan.student_no) return scan;

  try {
    const alternate = parseCor(await readText(image, '3'));
    if (alternate.is_cor && alternate.enrolled && alternate.student_no) return alternate;
  } catch {
    // Keep the first scan's feedback if the alternate engine is unavailable.
  }
  return scan;
}

async function readText(image: string, engine = '2'): Promise<string> {
  const response = await fetch('https://api.ocr.space/parse/image', {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({
      apikey: Deno.env.get('OCR_SPACE_API_KEY') ?? '',
      base64Image: 'data:image/jpeg;base64,' + image,
      language: 'eng',
      OCREngine: engine,
      scale: 'true',
    }),
  });
  const result = await response.json();
  if (!response.ok || result.IsErroredOnProcessing) throw new Error('OCR service rejected the scan.');
  return result.ParsedResults?.[0]?.ParsedText ?? '';
}

type IdentityRequest = {
  action: 'check_identity' | 'complete_identity';
  memberType?: string;
  studentId?: string;
  docs?: { id?: string; cor?: string };
};

function verificationClient() {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
}

async function verifyIdentity(
  req: Request,
  body: IdentityRequest,
  admin: ReturnType<typeof verificationClient>,
): Promise<Response> {
  let memberType = body.memberType;
  let studentId = body.studentId;
  let account: { admin: ReturnType<typeof verificationClient>; id: string } | undefined;

  if (body.action === 'complete_identity') {
    const token = req.headers.get('Authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1];
    if (!token) return json({ error: 'Sign in to verify your identity.' }, 401);
    const { data: { user }, error } = await admin.auth.getUser(token);
    if (error || !user?.email_confirmed_at) return json({ error: 'Verify your email first.' }, 401);

    const { data: profile, error: profileError } = await admin.from('profiles')
      .select('member_type, student_id, verification_status').eq('id', user.id).single();
    if (profileError || !profile) throw new Error('Could not load the account for verification.');
    if (profile.verification_status === 'approved') return json({ passed: true });
    memberType = profile.member_type;
    studentId = profile.student_id;
    account = { admin, id: user.id };
  }

  const student = memberType === 'student';
  if ((!student && memberType !== 'faculty') || typeof studentId !== 'string' || !studentId.trim()) {
    return json({ error: 'Enter your school ID number and account type.' }, 400);
  }
  const entered = studentId.trim();
  const id = readClearPhoto(body.docs?.id);
  if (!id) return json({ error: 'Retake your school ID photo. Use good lighting and keep the card in focus.' }, 422);
  if (student && !readClearPhoto(body.docs?.cor)) {
    return json({ error: 'Upload a clear COR with its title, student number, and ENROLLED stamp visible.' }, 422);
  }

  const [idText, cor] = await Promise.all([
    readText(body.docs!.id!),
    student ? readCor(body.docs!.cor!) : null,
  ]);
  if (cor) {
    const number = readStudentNumber(idText);
    if (!number) return json({ error: 'Could not read the student number on your ID. Retake the photo.' }, 422);
    if (number !== entered) return json({ error: 'The school ID number differs from the number you entered.' }, 422);
    if (!cor.is_cor) return json({ error: cor.issues[0] }, 422);
    if (!cor.enrolled) return json({ error: 'Your COR must show a readable ENROLLED stamp.' }, 422);
    if (!cor.student_no) return json({ error: 'Could not read the student number on your COR.' }, 422);
    if (cor.student_no !== entered) return json({ error: 'The student number on your COR must match your school ID.' }, 422);
  } else {
    const compactId = entered.toUpperCase().replace(/\s+/g, '');
    const tokens = idText.toUpperCase().replace(/\s*([-/.])\s*/g, '$1').match(/[A-Z0-9]+(?:[-/.][A-Z0-9]+)*/g);
    if (!schoolName.test(idText) || !/\b(?:FACULTY|STAFF|EMPLOYEE)\b/i.test(idText) || corTitle.test(idText) || !tokens?.includes(compactId)) {
      return json({ error: 'Use a clear DYCI faculty or staff ID with the same ID number you entered.' }, 422);
    }
  }

  if (account) {
    const { admin, id: userId } = account;
    const { error: uploadError } = await admin.storage.from('verification')
      .upload(userId + '/id.jpg', id, { contentType: 'image/jpeg', upsert: true });
    if (uploadError) throw new Error('Could not save the verified school ID.');
    const { error } = await admin.rpc('complete_identity_verification', {
      p_user_id: userId, p_member_type: memberType, p_school_id: studentId,
    });
    if (error) throw new Error('Could not activate the verified account.');
    const { error: cleanupError } = await admin.storage.from('verification')
      .remove([userId + '/cor.jpg', userId + '/selfie.jpg']);
    if (cleanupError) console.error('Could not remove legacy verification photos.');
  }
  return json({ passed: true });
}
