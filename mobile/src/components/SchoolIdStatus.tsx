import React, { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { scanSchoolId, SchoolIdScannerUnavailableError } from '../services/corService';
import { colors } from '../theme';
import type { Photo } from './IdentityPhotos';
import { Button, Card, T } from './ui';

export function useSchoolIdCheck(idPhoto?: Photo | null, studentId?: string) {
  const [idScan, setIdScan] = useState<{ photo: Photo; studentNumber: string | null; unavailable: boolean; unsupported?: boolean }>();
  const [retryPhoto, setRetryPhoto] = useState<{ photo: Photo; focusOnNumber: boolean }>();

  useEffect(() => {
    if (!idPhoto) return;
    let active = true;
    Image.getSize(idPhoto.uri)
      .then(({ width, height }) => scanSchoolId(idPhoto.uri, width, height,
        retryPhoto?.photo === idPhoto && retryPhoto.focusOnNumber))
      .then(
        (studentNumber) => { if (active) setIdScan({ photo: idPhoto, studentNumber, unavailable: false }); },
        (error: unknown) => {
          if (active) setIdScan({
            photo: idPhoto, studentNumber: null, unavailable: true,
            unsupported: error instanceof SchoolIdScannerUnavailableError,
          });
        },
      );
    return () => { active = false; };
  }, [idPhoto, retryPhoto]);

  const currentIdScan = idScan?.photo === idPhoto ? idScan : undefined;
  const idIssue = !currentIdScan ? 'Reading your school ID?'
    : currentIdScan.unsupported ? 'The scanner needs an update before it can verify school IDs. Try again later.'
    : currentIdScan.unavailable ? 'The ID check is unavailable. Try checking this photo again.'
    : !currentIdScan.studentNumber ? 'Could not read the student number. Try scanning again, or retake the photo with the card filling the frame.'
    : !studentId?.trim() ? 'Enter your student number to complete the ID check.'
    : currentIdScan.studentNumber !== studentId?.trim()
      ? 'The school ID number differs from the number you entered. Check your entry.'
      : null;

  return {
    issue: idIssue,
    canSubmit: idIssue === null,
    retry: currentIdScan && !currentIdScan.studentNumber ? () => {
      setIdScan(undefined);
      setRetryPhoto({ photo: currentIdScan.photo, focusOnNumber: !currentIdScan.unavailable });
    } : undefined,
  };
}

export function SchoolIdStatus({ check }: { check: ReturnType<typeof useSchoolIdCheck> }) {
  return (
    <Card style={{ gap: 8 }}>
      <T variant="h3">School ID check</T>
      <T variant="small" style={{ color: check.issue ? colors.onSurface : colors.success }}>
        {check.issue ?? 'School ID is readable and your student number matches.'}
      </T>
      {check.retry && <Button label="Check ID again" onPress={check.retry} />}
    </Card>
  );
}
