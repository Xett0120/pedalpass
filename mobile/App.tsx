import React, { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Animated, AppState, BackHandler, Easing, Modal, Platform, StyleSheet, View } from 'react-native';

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = (title: string, message?: string, buttons?: any[]) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    if (buttons && buttons.length > 1) {
      const actionBtn = buttons.find((b) => b.style !== 'cancel') || buttons[buttons.length - 1];
      const cancelBtn = buttons.find((b) => b.style === 'cancel') || buttons[0];
      if (window.confirm(text)) {
        actionBtn?.onPress?.();
      } else {
        cancelBtn?.onPress?.();
      }
    } else {
      window.alert(text);
      buttons?.[0]?.onPress?.();
    }
  };
}
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BicycleItem, RideRecord, ScreenType, UserProfile } from './src/types';
import { fetchSuspensionNotice, offenseNoticeTitle, SuspensionContext, SuspensionNotice, suspensionTitle } from './src/services/suspensionService';
import { Button, Card, Header, Screen, SuspensionNoticeText, T } from './src/components/ui';
import { isSupabaseConfigured } from './src/lib/supabase';
import { completeAppGuide, IdentityDocs, restoreSession, signOut, submitIdentity } from './src/services/authService';
import * as rideService from './src/services/rideService';
import { clearLockSession } from './src/services/lockService';
import { clearActiveRide, readActiveRide, saveActiveRide, SavedActiveRide } from './src/services/activeRideRecovery';
import { clearPendingReturn, PendingReturn, readPendingReturn, savePendingReturn } from './src/services/returnQueue';
import { colors } from './src/theme';
import { BottomNavBar } from './src/components/BottomNavBar';
import { LoginScreen } from './src/screens/LoginScreen';
import { RegisterScreen } from './src/screens/RegisterScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { ScanScreen } from './src/screens/ScanScreen';
import { ActiveRideScreen } from './src/screens/ActiveRideScreen';
import { RideHistoryScreen } from './src/screens/RideHistoryScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { InspectionResult } from './src/components/InspectionSheet';
import { VerifyEmailScreen } from './src/screens/VerifyEmailScreen';
import { VerifyIdentityScreen } from './src/screens/VerifyIdentityScreen';
import { IntroScreen } from './src/screens/IntroScreen';
import { AppGuideScreen } from './src/screens/AppGuideScreen';
import {
  cancelRideLimitNotifications,
  scheduleRideLimitNotifications,
} from './src/services/rideNotificationService';

/** One consistent entrance motion for every signed-in screen. */
function AccountScreenTransition({ children }: { children: ReactNode }) {
  const opacity = useRef(new Animated.Value(0.88)).current;
  const translateY = useRef(new Animated.Value(4)).current;

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 150,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 170,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [opacity, translateY]);

  return <Animated.View style={[appStyles.accountScreen, { opacity, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

/**
 * PedalPass — Student / Faculty mobile app (Expo).
 * Staff (security, maintenance, admin) use the web portal in ../web.
 *
 * Bikes, rides and reports are stored in Supabase (src/services/rideService.ts)
 * and shared with the staff web portal.
 */
export default function App() {
  const [showIntro, setShowIntro] = useState(true);
  const [screen, setScreen] = useState<ScreenType>('login');
  const [bikes, setBikes] = useState<BicycleItem[]>([]);
  const [activeBike, setActiveBike] = useState<BicycleItem | null>(null);
  const [activeRideId, setActiveRideId] = useState<string | null>(null);
  const [pendingReturn, setPendingReturn] = useState<PendingReturn | null>(null);
  const [checkingLocalRide, setCheckingLocalRide] = useState(true);
  const [offlineRide, setOfflineRide] = useState<SavedActiveRide | null>(null);
  const [rideStartedAt, setRideStartedAt] = useState<number | null>(null);
  const [rideLimitMinutes, setRideLimitMinutes] = useState(45);
  const [rides, setRides] = useState<RideRecord[]>([]);
  const [rideDataLoading, setRideDataLoading] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null); // the signed-in user
  const [pendingEmail, setPendingEmail] = useState(''); // waiting for its 6-digit code
  const [pendingDocs, setPendingDocs] = useState<IdentityDocs | null>(null); // sign-up photos, verified again after the code
  const [showGuide, setShowGuide] = useState(false);
  const [suspensionEnd, setSuspensionEnd] = useState<SuspensionNotice | null>(null);
  const borrowingSuspended = !!suspensionEnd?.ends_at;
  const [showSuspensionNotice, setShowSuspensionNotice] = useState(false);
  const [scanCheck, setScanCheck] = useState<'checking' | 'allowed' | 'unavailable'>('checking');
  const lastSuspensionNotice = useRef<string | null>(null);
  const restoreOnLaunch = useRef(true);
  const offlineLockBusy = useRef(false);
  const finishIntro = useCallback(() => setShowIntro(false), []);

  const loggedIn = !['login', 'register', 'verify_email', 'verify_identity'].includes(screen);

  useEffect(() => {
    if (!loggedIn || !profile?.id || showIntro) return;
    let cancelled = false;
    let checking = false;
    const refresh = async () => {
      if (checking) return;
      checking = true;
      try {
        const end = await fetchSuspensionNotice();
        if (cancelled) return;
        setSuspensionEnd(end);
        setScanCheck('allowed');
        const noticeKey = end && (end.ends_at || end.offense_number === 3)
          ? `${end.offense_number}-${end.ends_at}` : null;
        if (noticeKey && lastSuspensionNotice.current !== noticeKey) {
          lastSuspensionNotice.current = noticeKey;
          setShowSuspensionNotice(true);
        } else if (!noticeKey) {
          lastSuspensionNotice.current = null;
          setShowSuspensionNotice(false);
        }
      } catch {
        if (!cancelled) setScanCheck('unavailable');
      } finally {
        checking = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 15000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [loggedIn, profile?.id, screen === 'scan', showIntro]);

  const navigate = (next: ScreenType) => {
    if (next === 'scan' && screen !== 'scan') setScanCheck('checking');
    setScreen(next);
  };

  // Restore local lock controls before contacting Supabase.
  useEffect(() => {
    let cancelled = false;
    const recover = async () => {
      try {
        const ride = await readActiveRide();
        if (!ride || cancelled) return;
        const pending = await readPendingReturn(ride.userId).catch(() => null);
        if (cancelled) return;
        setOfflineRide(ride);
        setShowIntro(false);
        if (pending?.rideId === ride.rideId) setPendingReturn(pending);
      } finally {
        if (!cancelled) setCheckingLocalRide(false);
      }
    };
    void recover().catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Restore the online account when Supabase is reachable.
  useEffect(() => {
    if (checkingLocalRide || !isSupabaseConfigured || !restoreOnLaunch.current || screen !== 'login') return;
    let cancelled = false;
    let checking = false;
    const restore = async () => {
      if (cancelled || checking || !restoreOnLaunch.current || offlineLockBusy.current) return;
      if (AppState.currentState && AppState.currentState !== 'active') return;
      checking = true;
      try {
        const restored = await restoreSession();
        const active = restored && offlineRide?.userId === restored.id
          ? await rideService.fetchActiveRide(restored.id)
          : undefined;
        if (!cancelled && restoreOnLaunch.current && !offlineLockBusy.current) {
          if (restored) signedIn(restored, offlineRide, active);
          else if (!offlineRide) restoreOnLaunch.current = false;
        }
      } catch {
        // A saved session can be restored after the phone reconnects.
      } finally {
        checking = false;
      }
    };
    void restore();
    const timer = setInterval(restore, 5000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void restore();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      appState.remove();
    };
  }, [checkingLocalRide, offlineRide, pendingReturn?.rideId, screen]);

  // Riders must pass the identity check (school ID and COR for students) before using the app
  const signedIn = (p: UserProfile, recovered: SavedActiveRide | null = null, activeOnServer?: rideService.ActiveRide | null) => {
    restoreOnLaunch.current = false;
    setProfile(p);
    const approved = !p.verificationStatus || p.verificationStatus === 'approved';
    const ride = recovered?.userId === p.id ? recovered : null;
    setOfflineRide(null);
    if (ride) {
      setActiveBike(ride.bike);
      setActiveRideId(ride.rideId);
      setRideStartedAt(ride.startedAt);
      setRideLimitMinutes(ride.limitMinutes);
      setScreen(!activeOnServer || pendingReturn?.rideId === ride.rideId ? 'ride_history' : 'active_ride');
      setShowGuide(false);
      void loadRideData(p.id, ride, activeOnServer);
      return;
    }
    setPendingReturn(null);
    setScreen(approved ? 'home' : 'verify_identity');
    if (approved) {
      loadRideData(p.id);
      // Migration 013 uses null only for accounts created after the guide feature was installed.
      // undefined means the migration is not installed, so existing deployments do not show it to everyone.
      setShowGuide(p.guideCompletedAt === null);
    } else {
      setShowGuide(false);
    }
  };

  // Bikes, ride history, and a ride still in progress (e.g. after the app was closed mid-ride)
  const loadRideData = async (userId: string, recovered?: SavedActiveRide, activeOnServer?: rideService.ActiveRide | null) => {
    setRideDataLoading(true);
    try {
      const [bikeResult, activeResult, historyResult] = await Promise.allSettled([
        rideService.fetchBikes(),
        activeOnServer === undefined ? rideService.fetchActiveRide(userId) : Promise.resolve(activeOnServer),
        rideService.fetchRideHistory(userId),
      ]);
      if (bikeResult.status === 'fulfilled') setBikes(bikeResult.value);
      if (historyResult.status === 'fulfilled') setRides(historyResult.value);
      if (activeResult.status === 'rejected') throw activeResult.reason;
      const active = activeResult.value;
      if (active) {
        setActiveBike(active.bike);
        setActiveRideId(active.rideId);
        setRideStartedAt(active.startedAt);
        setRideLimitMinutes(active.limitMinutes);
        scheduleRideLimitNotifications(active.rideId, active.bike.id, active.startedAt, active.limitMinutes).catch(() => {});
      } else {
        await clearActiveRide(userId, recovered?.rideId).catch(() => {});
        setActiveBike(null);
        setActiveRideId(null);
        setRideStartedAt(null);
        setRideLimitMinutes(45);
        if (recovered) setScreen((current) => current === 'active_ride' ? 'ride_history' : current);
        cancelRideLimitNotifications().catch(() => {});
      }
    } catch (e) {
      if (!recovered) Alert.alert('Could not load bikes and rides', (e as Error).message);
    } finally {
      setRideDataLoading(false);
    }
  };

  const refreshBikes = () => {
    rideService.fetchBikes().then(setBikes).catch(() => {});
  };

  const logOut = () => {
    if (profile) void clearActiveRide(profile.id).catch(() => {});
    signOut();
    lastSuspensionNotice.current = null;
    setSuspensionEnd(null);
    setShowSuspensionNotice(false);
    setScanCheck('checking');
    cancelRideLimitNotifications().catch(() => {});
    setProfile(null);
    setPendingReturn(null);
    setActiveBike(null);
    setActiveRideId(null);
    setRideStartedAt(null);
    setRideLimitMinutes(45);
    setBikes([]);
    setRides([]);
    setRideDataLoading(false);
    setShowGuide(false);
    setScreen('login');
  };

  const needsVerification = (email: string, docs?: IdentityDocs) => {
    setPendingEmail(email);
    setPendingDocs(docs ?? null);
    setScreen('verify_email');
  };

  // Complete identity verification after the email code is confirmed.
  const emailVerified = async (p: UserProfile) => {
    if (pendingDocs) {
      try {
        p = await submitIdentity(p.id, pendingDocs);
      } catch (e) {
        Alert.alert('Identity check failed', `${(e as Error).message}\nPlease add your requirements again.`);
      }
      setPendingDocs(null);
    }
    signedIn(p);
  };

  const finishGuide = () => {
    setShowGuide(false);
    setScreen('home');
    if (profile) {
      completeAppGuide(profile.id)
        .then((completedAt) => setProfile((current) => (current ? { ...current, guideCompletedAt: completedAt } : current)))
        .catch(() => {});
    }
  };

  // Android hardware back button: go Home instead of closing the app
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'register' || screen === 'verify_email') {
        setScreen('login');
        return true;
      }
      if (loggedIn && screen !== 'home') {
        setScreen('home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [screen, loggedIn]);

  const setBikeStatus = (id: string, status: BicycleItem['status']) =>
    setBikes((prev) => prev.map((b) => (b.id === id ? { ...b, status } : b)));

  /** Called by the Scan screen once the lock opens and the ride has been created. */
  const startRide = async (bike: BicycleItem, ride: { rideId: string; startedAt: number; limitMinutes: number }) => {
    const ridingBike: BicycleItem = { ...bike, status: 'in_use' };
    if (profile) {
      await saveActiveRide({ ...ride, bike: ridingBike, userId: profile.id }).catch(() => {
        Alert.alert('Ride started', 'The ride could not be saved for offline recovery. Keep the app open while riding.');
      });
    }
    setActiveBike(ridingBike);
    setActiveRideId(ride.rideId);
    setRideStartedAt(ride.startedAt);
    setRideLimitMinutes(ride.limitMinutes);
    setBikeStatus(bike.id, 'in_use');
    scheduleRideLimitNotifications(ride.rideId, bike.id, ride.startedAt, ride.limitMinutes).catch(() => {});
  };

  const queueReturn = async (inspection: InspectionResult) => {
    const rideId = offlineRide?.rideId ?? activeRideId;
    const userId = offlineRide?.userId ?? profile?.id;
    if (!rideId || !userId) throw new Error('The active ride could not be found.');
    const pending = { rideId, inspection };
    await savePendingReturn(userId, pending);
    setPendingReturn(pending);
    cancelRideLimitNotifications().catch(() => {});
    if (!offlineRide) setScreen('ride_history');
  };

  const returnSync = useRef<Promise<void> | null>(null);
  useEffect(() => {
    const userId = profile?.id;
    if (!userId || !loggedIn || rideDataLoading) return;
    let cancelled = false;

    const sync = async () => {
      if (cancelled || (AppState.currentState && AppState.currentState !== 'active')) return;
      if (returnSync.current) return;
      const attempt = (async () => {
        const pending = await readPendingReturn(userId);
        if (cancelled || !pending) return;
        setPendingReturn((current) => current?.rideId === pending.rideId ? current : pending);
        if (pending.rideId === activeRideId) cancelRideLimitNotifications().catch(() => {});
        const record = await rideService.syncRideReturn(pending.rideId, pending.inspection);
        if (cancelled) return;
        await clearActiveRide(userId, pending.rideId);
        await clearPendingReturn(userId);
        await clearLockSession(pending.rideId).catch(() => {});
        if (cancelled) return;
        setPendingReturn(null);
        setRides((current) => [record, ...current.filter((ride) => ride.id !== record.id)]);
        if (pending.rideId === activeRideId) {
          setActiveBike(null);
          setActiveRideId(null);
          setRideStartedAt(null);
          setRideLimitMinutes(45);
          setScreen((current) => current === 'active_ride' ? 'ride_history' : current);
        }
        rideService.fetchBikes().then((fresh) => {
          if (!cancelled) setBikes(fresh);
        }).catch(() => {});
      })();
      returnSync.current = attempt;
      try {
        await attempt;
      } catch {
        // Keep the saved return and retry when the app is active.
      } finally {
        returnSync.current = null;
      }
    };

    void sync();
    const timer = setInterval(sync, 5000);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sync();
    });
    return () => {
      cancelled = true;
      clearInterval(timer);
      appState.remove();
    };
  }, [activeRideId, loggedIn, profile?.id, rideDataLoading]);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <View style={{ flex: 1, backgroundColor: colors.background }}>
        {showIntro ? (
          <IntroScreen onComplete={finishIntro} />
        ) : checkingLocalRide ? (
          <Screen header={<Header title="PedalPass" />}>
            <T>Checking for an active ride…</T>
          </Screen>
        ) : offlineRide ? (
          <ActiveRideScreen
            bike={offlineRide.bike}
            startedAt={offlineRide.startedAt}
            rideLimitMinutes={offlineRide.limitMinutes}
            rideId={offlineRide.rideId}
            offline
            returnPending={pendingReturn?.rideId === offlineRide.rideId}
            onEndRide={queueReturn}
            onLockBusyChange={(busy) => { offlineLockBusy.current = busy; }}
          />
        ) : (
          <>
            {screen === 'login' && (
              <LoginScreen onNavigate={setScreen} onSignedIn={signedIn} onNeedsVerification={needsVerification} />
            )}
            {screen === 'register' && (
              <RegisterScreen onNavigate={setScreen} onSignedIn={signedIn} onNeedsVerification={needsVerification} />
            )}
            {screen === 'verify_email' && (
              <VerifyEmailScreen email={pendingEmail} onNavigate={setScreen} onVerified={emailVerified} />
            )}
            {screen === 'verify_identity' && profile && (
              <VerifyIdentityScreen profile={profile} onProfileChange={signedIn} onLogout={logOut} />
            )}

            {loggedIn && profile && (
              <SuspensionContext.Provider value={suspensionEnd}>
                {pendingReturn && (
                  <View accessibilityLiveRegion="polite" style={{ padding: 12 }}>
                    <T variant="label">Bike locked · Return pending</T>
                    <T variant="small">Your return and feedback are saved on this phone. They’ll sync when internet access is available.</T>
                  </View>
                )}
                <Modal transparent visible={showSuspensionNotice && !!suspensionEnd} animationType="fade"
                  onRequestClose={() => setShowSuspensionNotice(false)}>
                  <View style={appStyles.suspensionBackdrop} accessibilityViewIsModal>
                    <Card style={appStyles.suspensionCard}>
                      <T variant="h2">{suspensionEnd ? offenseNoticeTitle(suspensionEnd) : suspensionTitle}</T>
                      {suspensionEnd && <T><SuspensionNoticeText notice={suspensionEnd} /></T>}
                      <Button label="Continue" onPress={() => setShowSuspensionNotice(false)} />
                    </Card>
                  </View>
                </Modal>
                <AccountScreenTransition key={screen}>
                    {screen === 'home' && (
                      <HomeScreen user={profile} rides={rides} loading={rideDataLoading} onNavigate={navigate} activeBike={pendingReturn ? null : activeBike} />
                    )}
                    {screen === 'scan' && (borrowingSuspended || scanCheck !== 'allowed') && (
                      <Screen header={<Header title="Scan bike" onBack={() => navigate('home')} />}>
                        <Card>
                          <T variant="h2">{borrowingSuspended ? suspensionTitle : scanCheck === 'unavailable'
                            ? 'Borrowing access unavailable' : 'Checking borrowing access'}</T>
                          <T>{borrowingSuspended && suspensionEnd ? <SuspensionNoticeText notice={suspensionEnd} /> : scanCheck === 'unavailable'
                            ? 'Could not verify borrowing access. Check your connection and try again.'
                            : 'Please wait while PedalPass checks your account.'}</T>
                        </Card>
                      </Screen>
                    )}
                    {screen === 'scan' && !borrowingSuspended && scanCheck === 'allowed' && (
                      <ScanScreen
                        user={profile}
                        bikes={bikes}
                        hasActiveRide={!!activeBike}
                        onNavigate={navigate}
                        onStartRide={startRide}
                        onBikesChanged={refreshBikes}
                        guideActive={showGuide}
                      />
                    )}
                    {screen === 'active_ride' && (
                      <ActiveRideScreen
                        bike={activeBike}
                        startedAt={rideStartedAt}
                        rideLimitMinutes={rideLimitMinutes}
                        rideId={activeRideId}
                        onNavigate={navigate}
                        returnPending={pendingReturn?.rideId === activeRideId}
                        onEndRide={queueReturn}
                      />
                    )}
                    {screen === 'ride_history' && (
                      <RideHistoryScreen
                        user={profile}
                        rides={rides}
                        onNavigate={navigate}
                        activeBike={pendingReturn ? null : activeBike}
                        rideStartedAt={pendingReturn ? null : rideStartedAt}
                      />
                    )}
                    {screen === 'profile' && (
                      <ProfileScreen
                        user={profile}
                        rides={rides}
                        hasActiveRide={!!activeBike}
                        onNavigate={navigate}
                        onShowGuide={() => setShowGuide(true)}
                        onLogout={logOut}
                      />
                    )}
                </AccountScreenTransition>
                <BottomNavBar current={screen} onNavigate={navigate} />
                {showGuide && !borrowingSuspended && !showSuspensionNotice && scanCheck === 'allowed' && <AppGuideScreen name={profile.name} onNavigate={setScreen} onComplete={finishGuide} />}
              </SuspensionContext.Provider>
            )}
          </>
        )}
      </View>
    </SafeAreaProvider>
  );
}

const appStyles = StyleSheet.create({
  accountScreen: { flex: 1 },
  suspensionBackdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  suspensionCard: { width: '100%', maxWidth: 420, gap: 16 },
});
