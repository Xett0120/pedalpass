import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { BicycleItem, ScreenType } from '../types';
import { colors, radius } from '../theme';
import { Icon } from '../components/Icon';
import { Badge, Button, Card, Header, Row, Screen, T } from '../components/ui';
import { InspectionResult, RideExperienceSheet } from '../components/InspectionSheet';
import { confirmLocked, getLockStatus, LockLightState, LockTransport, resumeRideBike, tempLockBike } from '../services/lockService';
import { recordRideLockTap } from '../services/rideService';

const RETURN_STATION = 'Elida Covered Court';

export type BikeCondition = 'good' | 'minor' | 'damaged';

/** The rider's experience feedback decides the condition end_ride records. */
export const conditionOf = (r: InspectionResult): BikeCondition =>
  r.unsafe ? 'damaged' : r.problems.length ? 'minor' : 'good';

type Props = {
  bike: BicycleItem | null;
  startedAt: number | null;
  rideLimitMinutes: number;
  rideId: string | null;
  onNavigate: (screen: ScreenType) => void;
  returnPending: boolean;
  onEndRide: (inspection: InspectionResult) => Promise<void>;
};

const pad = (n: number) => n.toString().padStart(2, '0');
const formatTimer = (s: number) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;

const LIGHTS: { state: LockLightState; label: string; detail: string; color: string }[] = [
  { state: 'go', label: 'GO', detail: 'Ride', color: colors.success },
  { state: 'stop', label: 'STOP', detail: 'Temporary park', color: colors.gold },
  { state: 'locked', label: 'LOCKED', detail: 'Lock closed', color: colors.error },
];

function LockLightIndicator({ state, children }: { state: LockLightState; children?: React.ReactNode }) {
  return (
    <Card style={styles.lightCard}>
      <Row style={styles.lightHeader}>
        <View>
          <T variant="h3">Smart lock light</T>
          <T variant="tiny">Match the app status with the light on the bicycle.</T>
        </View>
        <Badge
          label={state === 'go' ? 'GO' : state === 'stop' ? 'STOP' : 'LOCKED'}
          bg={state === 'go' ? colors.successContainer : state === 'stop' ? colors.tertiaryContainer : colors.errorContainer}
          fg={state === 'go' ? colors.success : state === 'stop' ? colors.tertiary : colors.error}
        />
      </Row>
      <View style={styles.lightRow} accessibilityRole="text" accessibilityLabel={`Smart lock status: ${state}`}>
        {LIGHTS.map((light) => {
          const active = state === light.state;
          return (
            <View key={light.state} style={[styles.lightItem, active && { borderColor: light.color, backgroundColor: `${light.color}12` }]}>
              <View
                style={[
                  styles.lightDot,
                  { backgroundColor: light.color, opacity: active ? 1 : 0.2 },
                  active && styles.activeLightDot,
                ]}
              />
              <T variant="label" style={{ color: active ? light.color : colors.onSurfaceVariant }}>
                {light.label}
              </T>
              <T variant="tiny" style={styles.lightDetail}>{light.detail}</T>
            </View>
          );
        })}
      </View>
      {children ? <View style={styles.lockActions}>{children}</View> : null}
    </Card>
  );
}

export function ActiveRideScreen({ bike, startedAt, rideLimitMinutes, rideId, returnPending, onNavigate, onEndRide }: Props) {
  const [now, setNow] = useState(Date.now());
  const [docking, setDocking] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [tempLocked, setTempLocked] = useState(false);
  const [parkBusy, setParkBusy] = useState(false);
  const [lockConfirmed, setLockConfirmed] = useState(false);
  const [lockTransport, setLockTransport] = useState<LockTransport | null>(null);
  const [returnedRideId, setReturnedRideId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setTempLocked(false);
    setLockConfirmed(false);
    setLockTransport(null);
    if (bike) {
      getLockStatus(bike).then((status) => {
        if (cancelled || !status) return;
        setLockTransport(status.transport);
        setTempLocked(status.light === 'stop');
        setLockConfirmed(status.light === 'locked');
      });
    }
    return () => {
      cancelled = true;
    };
  }, [bike?.id]);

  const toggleTempLock = async () => {
    if (!bike) return;
    setParkBusy(true);
    try {
      if (!tempLocked) {
        setLockTransport(await tempLockBike(bike, rideId));
        if (rideId) void recordRideLockTap(rideId, 'park');
        setTempLocked(true);
        setLockConfirmed(false);
      } else {
        setLockTransport(await resumeRideBike(bike, rideId));
        setTempLocked(false);
        setLockConfirmed(false);
      }
    } catch (error) {
      Alert.alert(tempLocked ? 'Could not resume ride' : 'Could not park bike', (error as Error).message);
    } finally {
      setParkBusy(false);
    }
  };

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!bike || !startedAt) {
    return (
      <Screen header={<Header title="My Ride" subtitle="No active session" onBack={() => onNavigate('ride_history')} />}>
        <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 30 }}>
          <View style={styles.emptyIcon}>
            <Icon name="pedal_bike" size={36} color={colors.primary} />
          </View>
          <T variant="h2">No active ride</T>
          <T variant="small" style={{ textAlign: 'center', color: colors.onSurfaceVariant }}>
            Scan the QR code on any available campus bicycle to start riding.
          </T>
          <Button label="Scan Bicycle QR" icon="qr_code_scanner" onPress={() => onNavigate('scan')} />
        </Card>
      </Screen>
    );
  }

  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const overLimit = elapsed >= rideLimitMinutes * 60;
  const lightState: LockLightState = returnPending || lockConfirmed ? 'locked' : tempLocked ? 'stop' : 'go';

  const endRide = async (inspection: InspectionResult) => {
    setDocking(true);
    let confirmed = returnedRideId !== null && returnedRideId === rideId;
    try {
      if (!confirmed) {
        setLockTransport(await confirmLocked(bike, rideId));
        confirmed = true;
        setReturnedRideId(rideId);
      }
      setLockConfirmed(true);
      await onEndRide(inspection);
      setInspecting(false);
    } catch (error) {
      setInspecting(false);
      Alert.alert(confirmed ? 'Bike locked, return needs retry' : 'Could not confirm return', (error as Error).message);
    } finally {
      setDocking(false);
    }
  };

  return (
    <Screen
      header={
        <Header
          title="Active Ride"
          subtitle={`${bike.id} • In transit`}
          onBack={() => onNavigate('ride_history')}
        />
      }
    >
      {/* Timer */}
      <Card style={styles.timerCard}>
        <T variant="tiny" style={{ color: colors.onPrimaryContainer, fontWeight: '800', letterSpacing: 0.6 }}>
          SESSION DURATION
        </T>
        <T style={styles.timer}>{formatTimer(elapsed)}</T>
        <Row gap={8} style={{ flexWrap: 'wrap' }}>
          <Badge
            label={overLimit ? `Over ${rideLimitMinutes}-min limit` : `Within ${rideLimitMinutes}-min limit`}
            bg={overLimit ? colors.errorContainer : 'rgba(255,255,255,0.18)'}
            fg={overLimit ? colors.onErrorContainer : '#fff'}
            icon="schedule"
          />
        </Row>
      </Card>

      <LockLightIndicator state={lightState}>
        {lockTransport && <T variant="tiny">Last lock connection · {lockTransport}</T>}
        <Button
          label={
            parkBusy
              ? tempLocked
                ? 'Opening smart lock...'
                : 'Engaging park lock...'
              : tempLocked
                ? 'Resume Ride'
                : 'Temporary Stop'
          }
          icon={tempLocked ? 'lock_open' : 'pause_circle_filled'}
          variant={tempLocked ? 'primary' : 'outline'}
          loading={parkBusy}
          disabled={returnPending || lockConfirmed || docking}
          onPress={toggleTempLock}
        />
        <Button
          label={returnPending ? 'Return Pending' : docking ? 'Confirming Lock…' : 'End Ride & Lock Bicycle'}
          icon="lock"
          loading={docking}
          disabled={parkBusy || returnPending}
          onPress={() => setInspecting(true)}
        />
      </LockLightIndicator>

      {/* Information only: intentionally styled as a reminder, not a tappable card. */}
      <View style={styles.returnReminder} accessibilityRole="text">
        <View style={styles.reminderIcon}>
          <Icon name="notifications_active" size={22} color={colors.tertiary} />
        </View>
        <View style={styles.reminderContent}>
          <T variant="tiny" style={styles.reminderEyebrow}>RETURN REMINDER</T>
          <T variant="h3">{RETURN_STATION}</T>
          <T variant="tiny" style={styles.reminderMeta}>Bicycle {bike.id}</T>
          <T variant="small" style={styles.reminderText}>
            Return the bike to this station, then fully close the smart ring lock.
            Your ride ends after the lock sensor confirms it is closed.
          </T>
        </View>
      </View>

      <RideExperienceSheet
        visible={inspecting}
        bikeId={bike.id}
        busy={docking}
        onClose={() => setInspecting(false)}
        onDone={endRide}
      />

    </Screen>
  );
}

const styles = StyleSheet.create({
  emptyIcon: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: colors.secondaryContainer,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerCard: { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill, gap: 8, borderRadius: radius.xl },
  lightCard: { gap: 12 },
  lightHeader: { justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 },
  lightRow: { flexDirection: 'row', gap: 8 },
  lightItem: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 4,
    paddingVertical: 10,
    borderWidth: 1.5,
    borderColor: colors.outlineVariant,
    borderRadius: radius.md,
  },
  lightDot: { width: 22, height: 22, borderRadius: 11 },
  activeLightDot: { borderWidth: 4, borderColor: 'rgba(255,255,255,0.75)' },
  lightDetail: { textAlign: 'center', fontSize: 9 },
  lockActions: { gap: 9, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.outlineVariant },
  returnReminder: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 16,
    borderLeftWidth: 4,
    borderLeftColor: colors.gold,
    borderRadius: radius.md,
    backgroundColor: colors.tertiaryContainer,
  },
  reminderIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.72)',
  },
  reminderContent: { flex: 1, gap: 3 },
  reminderEyebrow: { color: colors.tertiary, fontWeight: '900', letterSpacing: 0.8 },
  reminderMeta: { color: colors.tertiary, fontWeight: '800' },
  reminderText: { color: colors.onSurfaceVariant, marginTop: 3 },
  // lineHeight must match the font size: T's default (body) line height of 19 cuts the digits off
  timer: { fontSize: 44, lineHeight: 54, fontWeight: '800', color: '#fff', fontVariant: ['tabular-nums'], letterSpacing: 1 },
});
