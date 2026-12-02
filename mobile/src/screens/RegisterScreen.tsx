import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { ScreenType, UserProfile } from '../types';
import { colors, radius } from '../theme';
import { Icon } from '../components/Icon';
import { Button, Card, Field, HeaderMascot, NotificationButton, Row, Screen, SectionTitle, T } from '../components/ui';
import { IdentityDocs, signUp, submitIdentity } from '../services/authService';
import { FaceCheckCard, Photo, PhotoCard, useFaceCheck } from '../components/IdentityPhotos';
import { CorStatus } from '../components/CorStatus';

type Props = {
  onNavigate: (screen: ScreenType) => void;
  onSignedIn: (profile: UserProfile) => void;
  /** Step 2: the requirement photos are uploaded once the email code is verified */
  onNeedsVerification: (email: string, docs: IdentityDocs) => void;
};

export function RegisterScreen({ onNavigate, onSignedIn, onNeedsVerification }: Props) {
  const [memberType, setMemberType] = useState<'student' | 'faculty'>('student');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState(''); // faculty only
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [course, setCourse] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const headerOpacity = useRef(new Animated.Value(0)).current;
  const headerY = useRef(new Animated.Value(-20)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const contentY = useRef(new Animated.Value(24)).current;
  const progressAnimation = useRef(new Animated.Value(0)).current;

  // Identity requirements — students upload a COR, school ID, and selfie.
  const [corPhoto, setCorPhoto] = useState<Photo | null>(null);
  const [idPhoto, setIdPhoto] = useState<Photo | null>(null);
  const [selfie, setSelfie] = useState<Photo | null>(null);
  const [consent, setConsent] = useState(false);
  const face = useFaceCheck(idPhoto, selfie);
  const isStudent = memberType === 'student';

  useEffect(() => {
    const entrance = Animated.sequence([
      Animated.parallel([
        Animated.timing(headerOpacity, { toValue: 1, duration: 280, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.spring(headerY, { toValue: 0, damping: 15, stiffness: 125, useNativeDriver: true }),
      ]),
      Animated.parallel([
        Animated.timing(contentOpacity, { toValue: 1, duration: 360, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(contentY, { toValue: 0, duration: 440, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      ]),
    ]);
    entrance.start();
    return () => entrance.stop();
  }, [contentOpacity, contentY, headerOpacity, headerY]);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
  const checks = useMemo(
    () => [
      { label: '8+ characters', ok: password.length >= 8 },
      { label: 'Uppercase', ok: /[A-Z]/.test(password) },
      { label: 'Number', ok: /\d/.test(password) },
      { label: 'Special symbol', ok: /[^A-Za-z0-9]/.test(password) },
    ],
    [password],
  );
  const strength = checks.filter((c) => c.ok).length;
  const matches = password.length > 0 && password === confirm;
  const strengthLabel = ['Very weak', 'Weak', 'Fair', 'Good', 'Strong'][strength];
  const strengthColor = strength >= 4 ? colors.success : strength >= 2 ? colors.tertiary : colors.error;

  const submit = async () => {
    if (!emailValid) {
      Alert.alert('Check your email', 'Enter a valid email address you can open.');
      return;
    }
    if (memberType === 'faculty' && (!fullName.trim() || !studentId.trim())) {
      Alert.alert('Missing details', 'Full name and school ID are required.');
      return;
    }
    if (memberType === 'student') {
      if (!course) {
        Alert.alert('Course missing', 'Enter your course.');
        return;
      }
      if (![lastName, firstName, middleName, studentId].every((v) => v.trim())) {
        Alert.alert('Missing details', 'Fill in every visible student information field.');
        return;
      }
      // DYCI student numbers look like 2024-09536 (printed under the photo on the ID)
      if (!/^\d{4}-\d{5}$/.test(studentId.trim())) {
        Alert.alert('Check your Student No.', 'Type it exactly as on your DYCI ID, e.g. 2024-09536.');
        return;
      }
    }
    if (!idPhoto || (isStudent && (!corPhoto || !selfie))) {
      const missing = [isStudent && !corPhoto && 'COR (upload it below)', !idPhoto && (isStudent ? 'School ID' : 'Faculty / Staff ID'), isStudent && !selfie && 'Selfie'];
      Alert.alert('Requirements missing', `Add: ${missing.filter(Boolean).join(', ')}`);
      return;
    }
    if (isStudent && !face.green) {
      Alert.alert('Face match too low', 'Your selfie must strongly match your ID photo (green). Retake the photos and try again.');
      return;
    }
    if (!consent) {
      Alert.alert('Consent required', 'Please agree to the Data Privacy notice.');
      return;
    }
    if (strength < 4) {
      Alert.alert('Weak password', 'Your password must meet all 4 policy criteria.');
      return;
    }
    if (!matches) {
      Alert.alert('Passwords do not match', 'Please re-type your password.');
      return;
    }
    setSubmitting(true);
    try {
      const profile = await signUp({
        email,
        password,
        memberType,
        name: memberType === 'student' ? `${firstName.trim()} ${middleName.trim()} ${lastName.trim()}` : fullName,
        studentId,
        ...(memberType === 'student' ? { course } : {}),
      });
      // Faculty/staff only send their ID
      const docs: IdentityDocs = isStudent
        ? { id: idPhoto.base64, cor: corPhoto!.base64, selfie: selfie!.base64 }
        : { id: idPhoto.base64 };
      // profile is null when Supabase emailed a verification code (step 2 uploads the photos)
      if (profile) onSignedIn(await submitIdentity(profile.id, docs));
      else onNeedsVerification(email.trim(), docs);
    } catch (e) {
      setSubmitting(false);
      Alert.alert('Could not create account', (e as Error).message);
    }
  };

  // Step 1 progress: every requirement that is done
  const requirements = isStudent
    ? [
        emailValid,
        [lastName, firstName, middleName, course].every((v) => v.trim()) && /^\d{4}-\d{5}$/.test(studentId.trim()),
        !!corPhoto,
        !!idPhoto,
        !!selfie,
        face.green,
        consent,
        strength >= 4 && matches,
      ]
    : [emailValid, !!fullName.trim() && !!studentId.trim(), !!idPhoto, consent, strength >= 4 && matches];
  const progress = Math.round((requirements.filter(Boolean).length / requirements.length) * 100);

  useEffect(() => {
    Animated.timing(progressAnimation, {
      toValue: progress,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [progress, progressAnimation]);

  return (
    <Screen
      bottomPad={40}
      header={
        <Animated.View style={[styles.hero, { opacity: headerOpacity, transform: [{ translateY: headerY }] }]}>
          <StatusBar style="light" />
          <Pressable onPress={() => onNavigate('login')} style={styles.backButton} hitSlop={8} accessibilityLabel="Go back">
            <Icon name="arrow_back" size={22} color="#fff" />
          </Pressable>
          <View style={styles.heroCopy}>
            <Text style={styles.heroEyebrow}>PEDALPASS MEMBERSHIP</Text>
            <Text style={styles.heroTitle}>Create your account</Text>
            <Text style={styles.heroSubtitle}>Register once, verify your identity, and start riding on campus.</Text>
          </View>
          <View style={styles.heroActions}>
            <HeaderMascot size={42} />
            <NotificationButton compact />
          </View>
          <View style={styles.heroAccent} />
        </Animated.View>
      }
    >
      <Animated.View style={[styles.content, { opacity: contentOpacity, transform: [{ translateY: contentY }] }]}>
        {face.element}

      <Card style={styles.progressCard}>
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <T variant="tiny" style={styles.progressEyebrow}>YOUR PROGRESS</T>
            <T variant="h3">Complete your requirements</T>
          </View>
          <View style={styles.progressPill}>
            <T variant="small" style={{ fontWeight: '900', color: progress === 100 ? colors.success : colors.primary }}>
              {progress}%
            </T>
          </View>
        </Row>
        <View style={styles.stepRow}>
          <View style={styles.stepItem}>
            <View style={[styles.stepDot, styles.stepDotActive]}><Text style={styles.stepNumberActive}>1</Text></View>
            <Text style={styles.stepLabelActive}>Account details</Text>
          </View>
          <View style={styles.stepLine} />
          <View style={styles.stepItem}>
            <View style={styles.stepDot}><Text style={styles.stepNumber}>2</Text></View>
            <Text style={styles.stepLabel}>Email verification</Text>
          </View>
        </View>
        <View style={styles.track}>
          <Animated.View
            style={[
              styles.fill,
              {
                width: progressAnimation.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }),
                backgroundColor: progress === 100 ? colors.success : colors.primary,
              },
            ]}
          />
        </View>
        <T variant="tiny">
          {isStudent
            ? 'Add your school details, COR, school ID, and selfie.'
            : 'Add your school details and faculty or staff ID.'}{' '}
          We will email your verification code in step 2.
        </T>
      </Card>

      <Card style={{ gap: 18 }}>
        <Field
          label="Email Address *"
          icon="mail"
          value={email}
          onChangeText={setEmail}
          placeholder="e.g. juan.delacruz@gmail.com"
          keyboardType="email-address"
          hint={
            email.length > 0 ? (
              <Row gap={4}>
                <Icon
                  name={emailValid ? 'task_alt' : 'error_outline'}
                  size={15}
                  color={emailValid ? colors.success : colors.error}
                />
                <T variant="tiny" style={{ color: emailValid ? colors.success : colors.error, fontWeight: '700' }}>
                  {emailValid ? 'Valid email' : 'Enter a valid email address'}
                </T>
              </Row>
            ) : null
          }
        />

        <View style={{ gap: 6 }}>
          <T variant="label">I am a *</T>
          <Row gap={8}>
            {(['student', 'faculty'] as const).map((r) => {
              const active = memberType === r;
              return (
                <Pressable key={r} onPress={() => setMemberType(r)} style={[styles.roleBtn, active && styles.roleBtnActive]}>
                  <Icon name={r === 'student' ? 'school' : 'badge'} size={18} color={active ? '#fff' : colors.secondary} />
                  <T variant="small" style={{ fontWeight: '800', color: active ? '#fff' : colors.secondary }}>
                    {r === 'student' ? 'Student' : 'Faculty'}
                  </T>
                </Pressable>
              );
            })}
          </Row>
          <Row gap={6}>
            <Icon name="shield" size={15} color={colors.outline} />
            <T variant="tiny">Admin accounts are created by campus IT.</T>
          </Row>
        </View>
      </Card>

      <Card style={{ gap: 16 }}>
        <SectionTitle icon="assignment_ind">Academic Information</SectionTitle>
        {memberType === 'faculty' && (
          <Field label="Full Name" icon="person" value={fullName} onChangeText={setFullName} autoCapitalize="words" />
        )}
        {memberType === 'student' && (
          <>
            <Field
              label="Last Name *"
              icon="person"
              value={lastName}
              onChangeText={setLastName}
              autoCapitalize="words"
            />
            <Field
              label="First Name *"
              icon="person"
              value={firstName}
              onChangeText={setFirstName}
              autoCapitalize="words"
            />
            <Field
              label="Middle Name *"
              icon="person"
              value={middleName}
              onChangeText={setMiddleName}
              autoCapitalize="words"
            />
          </>
        )}
        <Field
          label={memberType === 'student' ? 'Student No. (as on your ID)' : 'Employee / School ID No.'}
          icon="pin"
          value={studentId}
          onChangeText={setStudentId}
          placeholder={memberType === 'student' ? 'e.g. 2024-09536' : undefined}
          keyboardType={memberType === 'student' ? 'numbers-and-punctuation' : 'default'}
        />
        {memberType === 'student' && (
          <Field
            label="Course *"
            icon="auto_stories"
            value={course}
            onChangeText={setCourse}
            placeholder="e.g. BSIT"
            autoCapitalize="characters"
          />
        )}
      </Card>

      <SectionTitle icon="badge">Identity Requirements</SectionTitle>
      {isStudent && (
        <>
          <PhotoCard
            title="Certificate of Registration (COR)"
            hint="Choose a clear current-semester COR. The photo is sent to OCR.space to check enrollment and student number."
            icon="description"
            photo={corPhoto}
            onChange={setCorPhoto}
          />
          {corPhoto && <CorStatus key={corPhoto.uri} uri={corPhoto.uri} studentId={studentId} />}
        </>
      )}
      <PhotoCard
        title={isStudent ? 'School ID' : 'Faculty / Staff ID'}
        hint={
          isStudent
            ? 'Front of your DYCI ID, out of the plastic holder if possible'
            : 'Front of your DYCI faculty or staff ID — this is your only requirement'
        }
        icon="badge"
        photo={idPhoto}
        onChange={setIdPhoto}
      />
      {isStudent && (
        <>
          <PhotoCard
            title="Selfie"
            hint="Face the camera in good light, no mask or sunglasses"
            icon="face"
            photo={selfie}
            selfie
            onChange={setSelfie}
          />
          <FaceCheckCard check={face.check} onRetry={face.retry} />
        </>
      )}

      <Pressable onPress={() => setConsent(!consent)}>
        <Card style={{ flexDirection: 'row', gap: 14 }}>
          <Icon
            name={consent ? 'check_box' : 'check_box_outline_blank'}
            size={22}
            color={consent ? colors.primary : colors.outline}
          />
          <T variant="tiny" style={{ flex: 1 }}>
            {isStudent
              ? 'I agree that PedalPass may collect my school ID, COR and selfie only to verify my identity, under the Data Privacy Act of 2012 (RA 10173). My selfie is compared with my ID photo on this phone, and PedalPass admins review the photos before approving me. Only admins can view them. My selfie and COR are deleted after review; my ID photo is kept while I have a PedalPass account so admins can identify who rode a bike.'
              : 'I agree that PedalPass may collect a photo of my ID only to verify my identity, under the Data Privacy Act of 2012 (RA 10173). PedalPass admins review it before approving me. Only admins can view it, and it is kept while I have a PedalPass account so admins can identify who rode a bike.'}
          </T>
        </Card>
      </Pressable>

      <Card style={{ gap: 16 }}>
        <SectionTitle icon="key">Security Credentials</SectionTitle>
        <Field label="Account Password *" icon="lock" value={password} onChangeText={setPassword} secure />
        <Field
          label="Confirm Password *"
          icon="lock"
          value={confirm}
          onChangeText={setConfirm}
          secure
          hint={
            confirm.length > 0 ? (
              <Row gap={4}>
                <Icon name={matches ? 'check_circle' : 'cancel'} size={15} color={matches ? colors.success : colors.error} />
                <T variant="tiny" style={{ color: matches ? colors.success : colors.error, fontWeight: '700' }}>
                  {matches ? 'Passwords match' : 'Passwords do not match'}
                </T>
              </Row>
            ) : null
          }
        />

        <View style={{ gap: 6 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="tiny" style={{ fontWeight: '700' }}>
              Password Strength
            </T>
            <T variant="tiny" style={{ fontWeight: '800', color: strengthColor }}>
              {strengthLabel}
            </T>
          </Row>
          <Row gap={4}>
            {[0, 1, 2, 3].map((i) => (
              <View
                key={i}
                style={[styles.bar, { backgroundColor: i < strength ? strengthColor : colors.surfaceContainerHigh }]}
              />
            ))}
          </Row>
          <Row gap={10} style={{ flexWrap: 'wrap' }}>
            {checks.map((c) => (
              <Row key={c.label} gap={3}>
                <Icon name={c.ok ? 'check' : 'close'} size={14} color={c.ok ? colors.success : colors.outline} />
                <T variant="tiny">{c.label}</T>
              </Row>
            ))}
          </Row>
        </View>
      </Card>

      <Card style={{ flexDirection: 'row', gap: 14, backgroundColor: colors.secondaryContainer }}>
        <Icon name="mark_email_read" size={22} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <T variant="h3">Step 2 · Email Verification</T>
          <T variant="tiny">
            After you submit, a 6-digit code is sent to your email. Enter it to finish — your requirements are then sent
            to campus staff for approval.
          </T>
        </View>
      </Card>

      <Button
        label={submitting ? 'Creating Account...' : 'Submit Requirements & Verify Email'}
        iconRight="arrow_forward"
        loading={submitting}
        onPress={submit}
      />
      <Pressable onPress={() => onNavigate('login')} style={{ alignItems: 'center' }}>
        <T variant="small" style={{ color: colors.onSurfaceVariant }}>
          Already registered?{' '}
          <T variant="small" style={{ color: colors.primary, fontWeight: '800' }}>
            Log in
          </T>
        </T>
      </Pressable>
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    height: 108,
    overflow: 'hidden',
    backgroundColor: colors.primaryFill,
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 8,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.13)',
  },
  heroCopy: { position: 'absolute', left: 62, right: 98, top: 18 },
  heroEyebrow: { color: colors.gold, fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  heroTitle: { color: '#fff', fontSize: 18, fontWeight: '900', letterSpacing: -0.4, marginTop: 2 },
  heroSubtitle: { color: 'rgba(255,255,255,0.76)', fontSize: 10, lineHeight: 13, fontWeight: '600', marginTop: 3 },
  heroActions: {
    position: 'absolute',
    right: 8,
    top: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  heroAccent: {
    position: 'absolute',
    right: -24,
    bottom: -44,
    width: 140,
    height: 140,
    borderRadius: 70,
    backgroundColor: 'rgba(245,184,46,0.12)',
  },
  content: { gap: 20 },
  progressCard: { gap: 16, marginTop: -4, borderWidth: 1, borderColor: colors.outlineVariant },
  progressEyebrow: { color: colors.primary, fontWeight: '900', letterSpacing: 0.8, marginBottom: 2 },
  progressPill: {
    minWidth: 52,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.full,
    alignItems: 'center',
    backgroundColor: colors.secondaryContainer,
  },
  stepRow: { flexDirection: 'row', alignItems: 'center' },
  stepItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceContainer,
  },
  stepDotActive: { backgroundColor: colors.primaryFill },
  stepNumber: { color: colors.onSurfaceVariant, fontSize: 11, fontWeight: '900' },
  stepNumberActive: { color: '#fff', fontSize: 11, fontWeight: '900' },
  stepLabel: { color: colors.onSurfaceVariant, fontSize: 10, fontWeight: '700' },
  stepLabelActive: { color: colors.onSurface, fontSize: 10, fontWeight: '900' },
  stepLine: { flex: 1, height: 1, marginHorizontal: 8, backgroundColor: colors.outlineVariant },
  roleBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
  },
  roleBtnActive: { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill },
  bar: { flex: 1, height: 6, borderRadius: 3 },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.surfaceContainerHigh, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
});
