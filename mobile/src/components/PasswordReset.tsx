import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createPasswordRecoveryClient } from '../lib/supabase';
import { colors } from '../theme';
import { Button, Card, Field, T } from './ui';

export function PasswordReset({ initialEmail, onClose, onDone }: {
  initialEmail: string;
  onClose: () => void;
  onDone: (email: string) => void;
}) {
  const [client] = useState(createPasswordRecoveryClient);
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (busy) return;
    const address = email.trim().toLowerCase();
    setError('');
    setBusy(true);
    try {
      if (step === 'email') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) throw new Error('Enter your registered school email.');
        const { error } = await client.auth.resetPasswordForEmail(address);
        if (error) throw error;
        setEmail(address);
        setCode('');
        setStep('code');
      } else if (step === 'code') {
        if (!/^\d{6}$/.test(code)) throw new Error('Enter the six-digit code from your email.');
        const { error } = await client.auth.verifyOtp({ email: address, token: code, type: 'recovery' });
        if (error) throw error;
        setCode('');
        setStep('password');
      } else {
        if (password.length < 8) throw new Error('Use at least eight characters.');
        if (password !== confirmation) throw new Error('The passwords do not match.');
        const { error } = await client.auth.updateUser({ password });
        if (error) throw error;
        await client.auth.signOut({ scope: 'local' });
        onDone(address);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not complete password recovery. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function close() {
    if (busy) return;
    if (step === 'password') void client.auth.signOut({ scope: 'local' });
    onClose();
  }

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaView style={styles.safe}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Card style={styles.card}>
            <T variant="h2">Reset your password</T>
            {step === 'email' && <Field label="School email" icon="mail" value={email}
              onChangeText={setEmail} keyboardType="email-address" />}
            {step === 'code' && <>
              <T>If {email} has an account, a reset code was sent. Check your inbox and spam folder.</T>
              <Field label="Six-digit reset code" icon="lock" value={code}
                onChangeText={(value) => setCode(value.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" />
              <Button label="Change email or resend code" variant="ghost" disabled={busy}
                onPress={() => { setError(''); setStep('email'); }} />
            </>}
            {step === 'password' && <>
              <Field label="New password" icon="lock" value={password} onChangeText={setPassword} secure />
              <Field label="Confirm new password" icon="lock" value={confirmation} onChangeText={setConfirmation} secure />
            </>}
            {error ? <T variant="small" style={{ color: colors.error }}>{error}</T> : null}
            <Button label={step === 'email' ? 'Send reset code' : step === 'code' ? 'Verify code' : 'Save new password'}
              loading={busy} disabled={busy} onPress={submit} />
            <Button label="Back to login" variant="ghost" disabled={busy} onPress={close} />
          </Card>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  card: { gap: 14, width: '100%', maxWidth: 480, alignSelf: 'center' },
});
