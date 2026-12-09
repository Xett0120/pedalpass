import { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { CorScan, scanCor } from '../services/corService';
import { colors } from '../theme';
import { Button, Card, T } from './ui';

export function useCorCheck(uri?: string, studentId?: string) {
  const [attempt, setAttempt] = useState(0);
  const [response, setResponse] = useState<{ uri: string; attempt: number; scan: CorScan | null }>();

  useEffect(() => {
    if (!uri) return;
    let current = true;
    Image.getSize(uri).then(({ width }) => scanCor(uri, width)).then(
      (scan) => { if (current) setResponse({ uri, attempt, scan }); },
      () => { if (current) setResponse({ uri, attempt, scan: null }); },
    );
    return () => { current = false; };
  }, [uri, attempt]);

  const latest = response?.uri === uri && response?.attempt === attempt ? response : undefined;
  const scan = latest?.scan;
  const issue = !latest ? 'Checking your COR for the ENROLLED stamp?'
    : !scan ? 'The COR check is unavailable. Try checking this photo again.'
    : !scan.is_cor ? (scan.issues[0] ?? 'Upload a clearer photo showing the DYCI school name and COR title.')
    : scan.enrolled !== true ? 'Could not read the ENROLLED stamp. Take or upload a clearer photo with the stamp visible.'
    : !scan.student_no ? 'Could not read the student number on your COR. Upload a clearer photo.'
    : scan.student_no !== studentId?.trim() ? 'The student number on your COR must match the number you entered.'
    : null;

  return { passed: issue === null, issue, retry: latest && !scan ? () => setAttempt((value) => value + 1) : undefined };
}

export function CorStatus({ check }: { check: ReturnType<typeof useCorCheck> }) {
  return (
    <Card style={{ gap: 8 }}>
      <T variant="h3">COR check</T>
      <T variant="small" style={{ color: check.passed ? colors.success : colors.onSurface }}>
        {check.issue ?? 'ENROLLED stamp found and student number matches.'}
      </T>
      {check.retry && <Button label="Check COR again" onPress={check.retry} />}
    </Card>
  );
}
