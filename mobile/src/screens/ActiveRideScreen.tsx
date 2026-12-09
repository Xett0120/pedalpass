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
  onNavigate?: (screen: ScreenType) => void;
  offline?: boolean;
  onLockBusyChange?: (busy: boolean) => void;
  returnPending: boolean;
  onEndRide: (inspection: InspectionResult) => Promise<void>;
};

const pad = (n: number) => n.toString().padStart(2, '0');
const formatTimer = (s: number) => `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;

const LIGHTS: { state: LockLightState; label: string; detail: string; color: string }[] = [
  { state: 'locked', label: 'LOCKED', detail: 'Lock closed', color: '#FF453A' },
  { state: 'stop', label: 'STOP', detail: 'Temporarily parked', color: '#FFD60A' },
  { state: 'go', label: 'GO', detail: 'Ready to ride', color: '#32D74B' },
];

function LockLightIndicator({ state, children }: { state: LockLightState; children?: React.ReactNode }) {
  const currentLight = LIGHTS.find((light) => light.state === state)!;

  return (
    <Card style={styles.lightCard}>
      <T variant="h3">Smart lock light</T>
      <View style={styles.lightHousing} aria-hidden>
        {LIGHTS.map((light) => (
          <View key={light.state} style={styles.lightRim}>
            <View style={[styles.lightLens, { backgroundColor: light.color, opacity: light.state === state ? 1 : 0.25 }]}>
              <View style={styles.lightHighlight} />
            </View>
          </View>
        ))}
      </View>
      <Row gap={8} style={styles.lightStatus}>
        <Badge
          label={currentLight.label}
          bg={state === 'go' ? colors.successContainer : state === 'stop' ? colors.tertiaryContainer : colors.errorContainer}
          fg={state === 'go' ? colors.success : state === 'stop' ? colors.tertiary : colors.error}
        />
        <T variant="small">{currentLight.detail}</T>
      </Row>
      {children ? <View style={styles.lockActions}>{children}</View> : null}
    </Card>
  );
}

export function ActiveRideScreen({ bike, startedAt, rideLimitMinutes, rideId, returnPending, onNavigate, onEndRide, offline = false, onLockBusyChange }: Props) {
  const [now, setNow] = useState(Date.now());
  const [docking, setDocking] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [tempLocked, setTempLocked] = useState(false);
  const [parkBusy, setParkBusy] = useState(false);
  const [lockConfirmed, setLockConfirmed] = useState(false);
  const [lockTransport, setLockTransport] = useState<LockTransport | null>(null);
  const [returnedRideId, setReturnedRideId] = useState<string | null>(null);
  const [statusAttempt, setStatusAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setTempLocked(false);
    setLockConfirmed(false);
    setLockTransport(null);
    if (bike && !returnPending) {
      getLockStatus(bike, offline).then((status) => {
        if (cancelled || !status) return;
        setLockTransport(status.transport);
        setTempLocked(status.light === 'stop');
        setLockConfirmed(status.light === 'locked');
      });
    }
    return () => {
      cancelled = true;
    };
  }, [bike?.id, offline, returnPending, statusAttempt]);

  const toggleTempLock = async () => {
    if (!bike) return;
    onLockBusyChange?.(true);
    setParkBusy(true);
    try {
      if (!tempLocked) {
        setLockTransport(await tempLockBike(bike, rideId, offline));
        if (rideId && !offline) void recordRideLockTap(rideId, 'park');
        setTempLocked(true);
        setLockConfirmed(false);
      } else {
        setLockTransport(await resumeRideBike(bike, rideId, offline));
        setTempLocked(false);
        setLockConfirmed(false);
      }
    } catch (error) {
      Alert.alert(tempLocked ? 'Could not resume ride' : 'Could not park bike', (error as Error).message);
    } finally {
      onLockBusyChange?.(false);
      setParkBusy(false);
    }
  };

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!bike || !startedAt) {
    return (
      <Screen header={<Header title="My Ride" subtitle="No active session" onBack={onNavigate ? () => onNavigate('ride_history') : undefined} />}>
        <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 30 }}>
          <View style={styles.emptyIcon}>
            <Icon name="pedal_bike" size={36} color={colors.primary} />
          </View>
          <T variant="h2">No active ride</T>
          <T variant="small" style={{ textAlign: 'center', color: colors.onSurfaceVariant }}>
            Scan the QR code on any available campus bicycle to start riding.
          </T>
          {onNavigate && <Button label="Scan Bicycle QR" icon="qr_code_scanner" onPress={() => onNavigate('scan')} />}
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
        setLockTransport(await confirmLocked(bike, rideId, offline));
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
      onLockBusyChange?.(false);
      setDocking(false);
    }
  };

  return (
    <Screen
      header={
        <Header
          title="Active Ride"
          subtitle={`${bike.id} • In transit`}
          onBack={onNavigate ? () => onNavigate('ride_history') : undefined}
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

      {offline && (
        <Card>
          <T variant="small">{returnPending
            ? 'The bike is locked. Your return will sync when internet access is available.'
            : 'Ride restored from this phone. Connect to the lock over Bluetooth to continue.'}</T>
        </Card>
      )}
      {offline && !lockTransport && !returnPending && (
        <Button label="Reconnect to smart lock" onPress={() => setStatusAttempt((attempt) => attempt + 1)} />
      )}
      {(!offline || lockTransport || returnPending) && <LockLightIndicator state={lightState}>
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
          onPress={() => {
            onLockBusyChange?.(true);
            setInspecting(true);
          }}
        />
      </LockLightIndicator>}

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
        onClose={() => {
          setInspecting(false);
          onLockBusyChange?.(false);
        }}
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
  lightHousing: {
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    borderWidth: 2,
    borderColor: '#4A4842',
    borderRadius: 22,
    backgroundColor: '#252525',
  },
  lightRim: { padding: 4, borderRadius: 22, backgroundColor: '#141414' },
  lightLens: { width: 36, height: 36, borderRadius: 18 },
  lightHighlight: {
    width: 20,
    height: 15,
    marginTop: 3,
    marginLeft: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.36)',
  },
  lightStatus: { justifyContent: 'center', flexWrap: 'wrap' },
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
