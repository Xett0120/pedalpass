import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { BicycleItem, RideRecord, ScreenType, UserProfile } from '../types';
import { colors, radius, shadow } from '../theme';
import { Icon } from '../components/Icon';
import { Button, Card, Divider, KeyValue, RiderInfoHeader, Row, Screen, Sheet, T } from '../components/ui';
import { GuideTarget } from '../components/GuideTarget';

type Props = {
  user: UserProfile;
  rides: RideRecord[];
  loading: boolean;
  onNavigate: (screen: ScreenType) => void;
  activeBike: BicycleItem | null;
};

// The only PedalPass station (see supabase/migrations/006_covered_court_station.sql)
const STATION = 'Elida Covered Court';

export function HomeScreen({ user, rides, loading, onNavigate, activeBike }: Props) {
  const [receipt, setReceipt] = useState<RideRecord | null>(null);

  return (
    <Screen
      header={<RiderInfoHeader name={user.name} memberType={user.memberType} avatarUrl={user.avatarUrl} />}
    >
      {loading ? (
        <GuideTarget id="home-bike" radius={radius.lg}><HomeSkeleton /></GuideTarget>
      ) : (
        <>
      {/* Station availability, shown as information rather than a map link. */}
      <View style={styles.stationCard}>
        <View style={styles.stationIcon}>
          <Icon name="location_on" size={23} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.stationEyebrow}>BIKE STATION</Text>
          <Text style={styles.stationName}>{STATION}</Text>
        </View>
        <View style={styles.stationPill}>
          <Icon name="location_on" size={13} color={colors.primary} />
          <Text style={styles.stationPillText}>Home station</Text>
        </View>
      </View>

      <View style={{ marginTop: 4 }}>
        <Text style={styles.sectionEyebrow}>{activeBike ? 'RIDE IN PROGRESS' : 'READY TO RIDE'}</Text>
        <Text style={styles.sectionTitle}>{activeBike ? 'Your current bike' : 'Scan a bike to get started'}</Text>
      </View>

      {activeBike ? (
        <CurrentBikeCard bike={activeBike} onOpen={() => onNavigate('active_ride')} />
      ) : (
          <Card style={styles.emptyBikeCard}>
            <GuideTarget id="home-bike" style={styles.emptyBikeGuideTarget} radius={radius.md}>
            <View style={styles.emptyBikeIcon}>
              <Icon name="qr_code_scanner" size={34} color={colors.primary} />
            </View>
            <T variant="h3">No bike currently in use</T>
            <T variant="small" style={styles.emptyBikeCopy}>
              Scan the QR code on a PedalPass bike at {STATION}. Your current bike will appear here until the ride is ended.
            </T>
            </GuideTarget>
            <Button label="Scan Bicycle QR" icon="qr_code_scanner" onPress={() => onNavigate('scan')} />
          </Card>
      )}

      {/* Recent rides */}
      <Card style={styles.recentCard}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T variant="h3">Recent rides</T>
          <Pressable onPress={() => onNavigate('ride_history')} hitSlop={8}>
            <T variant="small" style={{ color: colors.primary, fontWeight: '800' }}>
              View all
            </T>
          </Pressable>
        </Row>
        {rides.length === 0 && (
          <T variant="small" style={{ color: colors.onSurfaceVariant }}>
            No rides yet — scan a bike at Elida Covered Court to start.
          </T>
        )}
        {rides.slice(0, 2).map((r) => (
          <Pressable key={r.id} onPress={() => setReceipt(r)} style={styles.rideRow}>
            <View style={styles.bikeTag}>
              <T variant="tiny" style={{ fontWeight: '800', color: colors.onGold }}>
                {r.bikeId}
              </T>
            </View>
            <View style={{ flex: 1 }}>
              <T variant="small" style={{ fontWeight: '700' }} numberOfLines={1}>
                {r.from} ➔ {r.to}
              </T>
              <T variant="tiny">
                {r.dateLabel} • {r.durationMin} min{r.durationMin === 1 ? '' : 's'}
              </T>
            </View>
            <Icon name="chevron_right" size={20} color={colors.outline} />
          </Pressable>
        ))}
      </Card>

      <Sheet visible={!!receipt} onClose={() => setReceipt(null)}>
        <Row gap={8}>
          <Icon name="receipt" size={22} color={colors.primary} />
          <T variant="h3">PedalPass Ride Receipt</T>
        </Row>
        <Divider />
        {receipt && (
          <View style={{ gap: 8 }}>
            <KeyValue k="Session ID" v={receipt.id.slice(0, 8).toUpperCase()} />
            <KeyValue k="Bicycle" v={receipt.bikeId} vStyle={{ color: colors.primary }} />
            <KeyValue k="Rider" v={user.name} />
            <KeyValue k="Date" v={receipt.dateLabel} />
            <KeyValue k="From" v={receipt.from} />
            <KeyValue k="To" v={receipt.to} />
            <KeyValue k="Duration" v={`${receipt.durationMin} min • ${receipt.distanceKm} km`} />
          </View>
        )}
        <Button label="Close" onPress={() => setReceipt(null)} />
      </Sheet>
        </>
      )}
    </Screen>
  );
}

function HomeSkeleton() {
  const pulse = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.9,
          duration: 650,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0.45,
          duration: 650,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  return (
    <Animated.View style={[styles.skeletonWrap, { opacity: pulse }]} accessibilityLabel="Loading bike availability">
      <View style={styles.skeletonStation}>
        <View style={styles.skeletonIcon} />
        <View style={styles.skeletonCopy}>
          <View style={[styles.skeletonLine, { width: '34%' }]} />
          <View style={[styles.skeletonLine, styles.skeletonLineStrong, { width: '68%' }]} />
        </View>
        <View style={styles.skeletonPill} />
      </View>

      <View style={styles.skeletonHeading}>
        <View style={[styles.skeletonLine, { width: '28%' }]} />
        <View style={[styles.skeletonLine, styles.skeletonLineStrong, { width: '56%' }]} />
      </View>

      <View style={styles.skeletonBikeCard}>
        <View style={styles.skeletonBikeTop}>
          <View style={styles.skeletonIcon} />
          <View style={[styles.skeletonLine, styles.skeletonLineStrong, { width: '30%' }]} />
        </View>
        <View style={styles.skeletonBikeImage} />
        <View style={[styles.skeletonLine, { width: '48%' }]} />
      </View>

    </Animated.View>
  );
}

/** The one bicycle attached to the rider's active, server-persisted ride. */
function CurrentBikeCard({ bike, onOpen }: { bike: BicycleItem; onOpen: () => void }) {
  return (
    <Card style={styles.currentBikeCard}>
      <GuideTarget id="home-bike" radius={radius.md}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row gap={10}>
          <View style={styles.bikeAvatar}>
            <Icon name="pedal_bike" size={20} color={colors.primary} />
          </View>
          <View>
            <T variant="h3">{bike.id}</T>
            <T variant="tiny">Current bicycle</T>
          </View>
        </Row>
        <View style={styles.activePill}>
          <View style={styles.activeDot} />
          <T variant="tiny" style={styles.activePillText}>ACTIVE</T>
        </View>
      </Row>
      </GuideTarget>
      <View style={styles.hero}>
        {bike.imageUrl ? (
          <Image source={{ uri: bike.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="contain" />
        ) : (
          <Icon name="pedal_bike" size={110} color={colors.primary} />
        )}
      </View>
      <View style={styles.currentBikeDetails}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T variant="small" style={{ fontWeight: '800', flex: 1 }} numberOfLines={1}>{bike.model}</T>
        </Row>
        <Row gap={4}>
          <Icon name="location_on" size={14} color={colors.onSurfaceVariant} />
          <T variant="tiny">Return to {bike.station}</T>
        </Row>
      </View>
      <Button label="Open Bike Controls" icon="pedal_bike" variant="accent" onPress={onOpen} />
    </Card>
  );
}

const styles = StyleSheet.create({
  stationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: -18,
    marginHorizontal: 2,
    padding: 18,
    borderRadius: radius.lg,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    ...shadow,
  },
  stationIcon: { width: 44, height: 44, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primaryFill },
  stationEyebrow: { color: colors.onSurfaceVariant, fontSize: 9, fontWeight: '900', letterSpacing: 0.9 },
  stationName: { color: colors.onSurface, fontSize: 14, fontWeight: '900', marginTop: 2 },
  stationPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 6, borderRadius: radius.full, backgroundColor: colors.secondaryContainer },
  stationPillText: { color: colors.primary, fontSize: 10, fontWeight: '900' },
  sectionEyebrow: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 0.9 },
  sectionTitle: { color: colors.onSurface, fontSize: 17, fontWeight: '900', letterSpacing: -0.3, marginTop: 2 },
  bikeAvatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.secondaryContainer, alignItems: 'center', justifyContent: 'center' },
  activePill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: radius.full, backgroundColor: colors.successContainer },
  activeDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.success },
  activePillText: { color: colors.success, fontWeight: '900', letterSpacing: 0.5 },
  hero: {
    height: 150,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceContainerLow,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  currentBikeCard: { gap: 16, borderWidth: 1, borderColor: colors.primary, overflow: 'hidden' },
  currentBikeDetails: { gap: 5 },
  emptyBikeCard: { alignItems: 'center', gap: 10, paddingVertical: 24, borderWidth: 1, borderColor: colors.outlineVariant },
  emptyBikeGuideTarget: { alignItems: 'center', gap: 10 },
  emptyBikeIcon: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondaryContainer },
  emptyBikeCopy: { color: colors.onSurfaceVariant, textAlign: 'center', marginBottom: 4 },
  recentCard: { gap: 16, borderWidth: 1, borderColor: colors.outlineVariant },
  skeletonWrap: { gap: 20 },
  skeletonStation: {
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: -18,
    padding: 18,
    borderRadius: radius.lg,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: colors.outlineVariant,
  },
  skeletonIcon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.surfaceContainerHigh },
  skeletonCopy: { flex: 1, gap: 8 },
  skeletonLine: { height: 9, borderRadius: radius.full, backgroundColor: colors.surfaceContainerHigh },
  skeletonLineStrong: { height: 13 },
  skeletonPill: { width: 62, height: 28, borderRadius: radius.full, backgroundColor: colors.surfaceContainerHigh },
  skeletonHeading: { gap: 8, marginTop: 4 },
  skeletonBikeCard: { gap: 16, padding: 18, borderRadius: radius.lg, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.outlineVariant },
  skeletonBikeTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  skeletonBikeImage: { height: 150, borderRadius: radius.md, backgroundColor: colors.surfaceContainerHigh },
  rideRow: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.md, backgroundColor: colors.surfaceContainerLow },
  bikeTag: { width: 56, height: 36, borderRadius: radius.sm, backgroundColor: colors.gold, alignItems: 'center', justifyContent: 'center' },
});
