import React, { useEffect, useRef, useState } from 'react';
import { Image } from 'react-native';
import { CorScan, scanCor } from '../services/corService';
import { colors } from '../theme';
import { Button, Card, T } from './ui';

export function CorStatus({ uri, studentId }: { uri: string; studentId?: string }) {
  const [result, setResult] = useState<CorScan | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef<{ uri: string; attempt: number; scan: Promise<CorScan> } | null>(null);

  useEffect(() => {
    let current = true;
    setChecking(true);
    setError(false);
    setResult(null);
    if (request.current?.uri !== uri || request.current.attempt !== attempt) {
      request.current = { uri, attempt, scan: Image.getSize(uri).then(({ width }) => scanCor(uri, width)) };
    }
    request.current.scan.then(
      (scan) => { if (current) setResult(scan); },
      () => { if (current) setError(true); },
    ).finally(() => { if (current) setChecking(false); });
    return () => { current = false; };
  }, [uri, attempt]);

  const entered = studentId?.trim();
  const matches = !!entered && entered === result?.student_no;
  return (
    <Card style={{ gap: 8 }}>
      <T variant="h3">COR check</T>
      {checking && <T variant="small">Checking enrollment and student number…</T>}
      {result?.is_cor ? (
        <>
          <T style={{ fontWeight: '700', color: result.enrolled ? colors.success : colors.onSurface }}>
            {result.enrolled ? 'ENROLLED' : 'Enrollment not confirmed'}
          </T>
          <T variant="small">
            {!result.student_no ? 'Student number could not be read.'
              : !entered ? `Student number read: ${result.student_no}. Enter your student number to compare.`
              : matches ? 'Student number matches the COR.'
              : `The COR shows ${result.student_no}. Check your student number or choose a clearer COR.`}
          </T>
        </>
      ) : result || error ? (
        <T variant="small">Could not verify the COR. Try a clearer photo or continue for staff review.</T>
      ) : null}
      {!checking && (error || !result?.is_cor || !result.student_no || result.enrolled !== true) && (
        <Button label="Check COR again" onPress={() => setAttempt((value) => value + 1)} />
      )}
    </Card>
  );
}
