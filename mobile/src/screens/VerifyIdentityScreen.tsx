import React, { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { UserProfile } from '../types';
import { colors } from '../theme';
import { Icon } from '../components/Icon';
import { Button, Card, Header, Screen, T } from '../components/ui';
import { prepareIdentityPhoto, submitIdentity, VerificationDoc } from '../services/authService';
import { Photo, PhotoCard } from '../components/IdentityPhotos';
import { CorStatus, useCorCheck } from '../components/CorStatus';
import { SchoolIdStatus, useSchoolIdCheck } from '../components/SchoolIdStatus';

type Props = {
  profile: UserProfile;
  onProfileChange: (profile: UserProfile) => void;
  onLogout: () => void;
};

const DOCS: { id: VerificationDoc; title: string; hint: string; icon: string }[] = [
  { id: 'id', title: 'School ID', hint: 'Take a clear photo of the front of your DYCI ID. The photo is sent to OCR.space to read the student number.', icon: 'badge' },
  { id: 'cor', title: 'Certificate of Registration (COR)', hint: 'Show the COR title and ENROLLED stamp. OCR.space scans the photo for the stamp.', icon: 'description' },
];

export function VerifyIdentityScreen({ profile, onProfileChange, onLogout }: Props) {
  const [photos, setPhotos] = useState<Partial<Record<VerificationDoc, Photo>>>({});
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const status = profile.verificationStatus;
  // Faculty/staff only submit their ID; students submit ID and COR
  const isStudent = profile.memberType !== 'faculty';
  const corCheck = useCorCheck(isStudent ? photos.cor?.uri : undefined, profile.studentId);
  const idCheck = useSchoolIdCheck(isStudent ? photos.id : undefined, profile.studentId);
  const docs = isStudent ? DOCS : [{ ...DOCS[0], title: 'Faculty / Staff ID', hint: 'Front of your DYCI faculty or staff ID' }];

  const submit = async () => {
    const missing = docs.filter((d) => !photos[d.id]);
    if (missing.length) {
      Alert.alert('Photos missing', `Add: ${missing.map((d) => d.title).join(', ')}`);
      return;
    }
    if (isStudent && !idCheck.canSubmit) {
      Alert.alert('Check your school ID', idCheck.issue ?? undefined);
      return;
    }
    if (isStudent && !corCheck.passed) {
      Alert.alert('Check your COR', corCheck.issue ?? undefined);
      return;
    }
    if (!consent) {
      Alert.alert('Consent required', 'Please agree to the Data Privacy notice.');
      return;
    }
    setSubmitting(true);
    try {
      onProfileChange(
        await submitIdentity(
          profile.id,
          isStudent
            ? { id: await prepareIdentityPhoto(photos.id!.uri), cor: await prepareIdentityPhoto(photos.cor!.uri) }
            : { id: await prepareIdentityPhoto(photos.id!.uri) },
        ),
      );
    } catch (e) {
      Alert.alert('Identity check failed', (e as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Screen bottomPad={40} header={<Header title="Identity Check" subtitle="Account & Identity" />}>
      {status === 'rejected' ? (
        <Card style={{ flexDirection: 'row', gap: 10, backgroundColor: colors.errorContainer }}>
          <Icon name="error" size={22} color={colors.error} />
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="h3">Update your requirements</T>
            <T variant="small">{profile.rejectionReason ?? 'Please upload clearer photos.'}</T>
            <T variant="tiny">Fix the problem above and submit again.</T>
          </View>
        </Card>
      ) : (
        <Card style={{ flexDirection: 'row', gap: 10, backgroundColor: colors.secondaryContainer }}>
          <Icon name="verified_user" size={22} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <T variant="h3">Verify you're a DYCI student or faculty</T>
            <T variant="tiny">
              {isStudent
                ? 'Add your school ID and COR to complete the automatic identity check.'
                : 'Add your faculty or staff ID to complete the automatic identity check.'}
            </T>
          </View>
        </Card>
      )}

      {docs.map((d) => (
        <PhotoCard
          key={d.id}
          title={d.title}
          hint={d.hint}
          icon={d.icon}
          photo={photos[d.id]}
          verified={isStudent ? {
            id: !idCheck.issue, cor: corCheck.passed,
          }[d.id] : undefined}
          cameraOnly={isStudent && d.id !== 'cor'}
          uploadLabel={d.id === 'cor' ? 'Upload photo' : undefined}
          onChange={(p) => setPhotos((prev) => ({ ...prev, [d.id]: p }))}
        />
      ))}
      {isStudent && photos.id && <SchoolIdStatus check={idCheck} />}
      {isStudent && photos.cor && <CorStatus check={corCheck} />}

      <Pressable onPress={() => setConsent(!consent)}>
        <Card style={{ flexDirection: 'row', gap: 10 }}>
          <Icon
            name={consent ? 'check_box' : 'check_box_outline_blank'}
            size={22}
            color={consent ? colors.primary : colors.outline}
          />
          <T variant="tiny" style={{ flex: 1 }}>
            {isStudent
              ? 'I agree that PedalPass may use my school ID and COR to verify my identity. OCR.space reads my school ID and COR. PedalPass keeps my verified school ID in private storage while I have an account.'
              : 'I agree that PedalPass may use my faculty or staff ID to verify my identity. OCR.space reads my ID, and PedalPass keeps my verified ID in private storage while I have an account.'}
          </T>
        </Card>
      </Pressable>

      <Button label="Verify my identity" iconRight="send" loading={submitting} onPress={submit} />
      {submitting && (
        <T variant="tiny" style={{ textAlign: 'center' }}>
          Checking your requirements…
        </T>
      )}
      <Button label="Log out" icon="logout" variant="ghost" onPress={onLogout} />
    </Screen>
  );
}

