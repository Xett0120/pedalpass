import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Defs, Mask, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon } from '../components/Icon';
import { Button } from '../components/ui';
import { ScreenType } from '../types';
import { colors, radius, shadow } from '../theme';
import { measureGuideTarget } from '../components/GuideTarget';

type Target = { x: number; y: number; width: number; height: number; radius?: number };
type GuideStep = {
  screen: ScreenType;
  icon: string;
  eyebrow: string;
  title: string;
  body: string;
  targetId?: string;
};

const STEPS: GuideStep[] = [
  {
    screen: 'home', icon: 'waving_hand', eyebrow: 'WELCOME TO PEDALPASS', title: 'Let’s take a quick tour',
    body: 'This guide will move through the real app so you know exactly where to scan, manage a ride, and find your account.',
  },
  {
    screen: 'home', icon: 'home', eyebrow: 'HOME', title: 'Your ride always starts here',
    body: 'Home shows your current bike after scanning. If you close PedalPass during a ride, reopen it and use Open Bike Controls from this card.',
    targetId: 'home-bike',
  },
  {
    screen: 'home', icon: 'touch_app', eyebrow: 'MAIN NAVIGATION', title: 'Move around with these three buttons',
    body: 'Home is on the left, Scan is the gold button in the middle, and Profile is on the right. The guide will open each section for you now.',
    targetId: 'main-nav',
  },
  {
    screen: 'scan', icon: 'qr_code_scanner', eyebrow: 'SCAN & UNLOCK', title: 'Point the camera at the bike QR',
    body: 'The app identifies the bike, checks availability, and unlocks it when access is approved. During this tour, no QR code is actually scanned.',
    targetId: 'scanner-focus',
  },
  {
    screen: 'ride_history', icon: 'history', eyebrow: 'RIDE HISTORY', title: 'Review your completed rides',
    body: 'This page keeps your past rides and receipts. When a ride is active, it also provides a quick way back to the bike controls.',
    targetId: 'ride-history-summary',
  },
  {
    screen: 'profile', icon: 'person', eyebrow: 'PROFILE', title: 'See your completed rides',
    body: 'This summary shows how many rides you have completed. Scroll down for account details, ride history, and How to use PedalPass whenever you want to replay this tour.',
    targetId: 'profile-summary',
  },
  {
    screen: 'home', icon: 'check_circle', eyebrow: 'YOU’RE READY', title: 'Start with the gold Scan button',
    body: 'Scan to start, watch your time reminders, and always return the bike to Elida Covered Court and fully close its lock.',
    targetId: 'main-nav-scan',
  },
];

type Props = { name: string; onNavigate: (screen: ScreenType) => void; onComplete: () => void };

export function AppGuideScreen({ name, onNavigate, onComplete }: Props) {
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<Target | null>(null);
  const [cardHeight, setCardHeight] = useState(0);
  const [transitioning, setTransitioning] = useState(true);
  const layerOpacity = useRef(new Animated.Value(0)).current;
  const cardY = useRef(new Animated.Value(12)).current;
  const overlayRef = useRef<any>(null);
  const windowSize = useWindowDimensions();
  const [viewport, setViewport] = useState({ width: windowSize.width, height: windowSize.height });
  const { width, height } = viewport;
  const insets = useSafeAreaInsets();
  const step = STEPS[index];
  const last = index === STEPS.length - 1;
  const firstName = name.trim().split(/\s+/)[0] || 'Rider';

  // Every coach mark opens the real screen that it explains.
  useEffect(() => onNavigate(step.screen), [onNavigate, step.screen]);

  const revealStep = () => {
    cardY.setValue(12);
    Animated.parallel([
      Animated.timing(layerOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(cardY, {
        toValue: 0,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start(() => setTransitioning(false));
  };

  // Measure after navigation. Retrying handles screen transitions, loading skeletons, and orientation changes.
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempts = 0;
    setTransitioning(true);
    layerOpacity.stopAnimation();
    layerOpacity.setValue(0);
    cardY.stopAnimation();
    setTarget(null);
    if (!step.targetId) {
      timer = setTimeout(revealStep, 190);
      return () => {
        cancelled = true;
        if (timer) clearTimeout(timer);
      };
    }

    const findTarget = async () => {
      const [measured, overlayOrigin] = await Promise.all([
        measureGuideTarget(step.targetId!),
        new Promise<{ x: number; y: number } | null>((resolve) => {
          requestAnimationFrame(() => {
            overlayRef.current?.measureInWindow((x: number, y: number) => resolve({ x, y }));
            if (!overlayRef.current) resolve(null);
          });
        }),
      ]);
      if (cancelled) return;
      if (measured && overlayOrigin) {
        const padding = 6;
        // Both values are measured in window coordinates; subtracting the overlay origin makes
        // the spotlight exact without guessing Android status-bar or safe-area offsets.
        const x = Math.max(4, measured.x - overlayOrigin.x - padding);
        const y = Math.max(4, measured.y - overlayOrigin.y - padding);
        const adaptiveRadius = measured.radius === undefined
          ? Math.min(22, (measured.height + padding * 2) / 4)
          : measured.radius >= 999
            ? (measured.height + padding * 2) / 2
            : measured.radius + padding;
        setTarget({
          x,
          y,
          width: Math.min(width - x - 4, measured.width + padding * 2),
          height: Math.min(height - y - 4, measured.height + padding * 2),
          radius: adaptiveRadius,
        });
        timer = setTimeout(revealStep, 40);
      } else if (attempts++ < 20) {
        timer = setTimeout(findTarget, 100);
      } else {
        // Never trap the rider behind an invisible overlay if a feature failed to render.
        revealStep();
      }
    };
    timer = setTimeout(findTarget, 140);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [height, step.targetId, width]);

  const moveTo = (nextIndex: number) => {
    if (transitioning || nextIndex < 0 || nextIndex >= STEPS.length) return;
    setTransitioning(true);
    Animated.timing(layerOpacity, {
      toValue: 0,
      duration: 140,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(() => {
      setTarget(null);
      setCardHeight(0);
      setIndex(nextIndex);
    });
  };

  const closeGuide = () => {
    if (transitioning) return;
    setTransitioning(true);
    Animated.timing(layerOpacity, {
      toValue: 0,
      duration: 170,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: true,
    }).start(onComplete);
  };

  const minimumTop = insets.top + 12;
  const maximumTop = Math.max(minimumTop, height - insets.bottom - cardHeight - 12);
  let cardTop = Math.max(minimumTop, (height - cardHeight) / 2);
  if (target && cardHeight > 0) {
    const gap = 14;
    const below = target.y + target.height + gap;
    const above = target.y - cardHeight - gap;
    cardTop = below + cardHeight <= height - insets.bottom - 12 ? below : above >= minimumTop ? above : maximumTop;
  }
  cardTop = Math.min(maximumTop, Math.max(minimumTop, cardTop));

  return (
      <View
        ref={overlayRef}
        collapsable={false}
        style={styles.overlay}
        accessibilityViewIsModal
        onLayout={(event) => {
          const { width: nextWidth, height: nextHeight } = event.nativeEvent.layout;
          if (nextWidth !== width || nextHeight !== height) setViewport({ width: nextWidth, height: nextHeight });
        }}
      >
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: layerOpacity }]}>
        <Spotlight target={target} width={width} height={height} />
        </Animated.View>

        <Animated.View
          onLayout={(event) => setCardHeight(event.nativeEvent.layout.height)}
          style={[styles.coachCard, { top: cardTop, opacity: layerOpacity, transform: [{ translateY: cardY }] }]}
        >
          <View style={styles.cardTopRow}>
            <View style={styles.stepIcon}><Icon name={step.icon} size={24} color={colors.primary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>{index === 0 ? `HI, ${firstName.toUpperCase()}` : step.eyebrow}</Text>
              <Text style={styles.counter}>{index + 1} of {STEPS.length}</Text>
            </View>
            {!last && <Pressable disabled={transitioning} onPress={closeGuide} hitSlop={10} accessibilityRole="button" accessibilityLabel="Skip guide"><Text style={styles.skip}>Skip</Text></Pressable>}
          </View>
          <Text style={styles.title}>{step.title}</Text>
          <Text style={styles.body}>{step.body}</Text>
          <View style={styles.progress}>{STEPS.map((_, dot) => <View key={dot} style={[styles.dot, dot === index && styles.dotActive]} />)}</View>
          <View style={styles.actions}>
            {index > 0 && <Button label="Back" small variant="outline" disabled={transitioning} onPress={() => moveTo(index - 1)} />}
            <View style={{ flex: 1 }}>
              <Button
                label={last ? 'Start Using PedalPass' : 'Next'}
                iconRight={last ? 'check' : 'arrow_forward'}
                small
                disabled={transitioning}
                onPress={() => (last ? closeGuide() : moveTo(index + 1))}
              />
            </View>
          </View>
        </Animated.View>
      </View>
  );
}

/** SVG masking keeps the transparent opening rounded to exactly match the gold focus ring. */
function Spotlight({ target, width, height }: { target: Target | null; width: number; height: number }) {
  if (!target) return <View style={[StyleSheet.absoluteFill, styles.scrim]} />;
  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Mask id="guide-spotlight-mask">
          <Rect x={0} y={0} width={width} height={height} fill="#fff" />
          <Rect
            x={target.x}
            y={target.y}
            width={target.width}
            height={target.height}
            rx={target.radius ?? 18}
            ry={target.radius ?? 18}
            fill="#000"
          />
        </Mask>
      </Defs>
      <Rect x={0} y={0} width={width} height={height} fill="rgba(7, 14, 38, 0.76)" mask="url(#guide-spotlight-mask)" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  overlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 1000, elevation: 1000 },
  scrim: { backgroundColor: 'rgba(7, 14, 38, 0.76)' },
  coachCard: { position: 'absolute', left: 18, right: 18, padding: 15, borderRadius: radius.lg, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.outlineVariant, ...shadow, elevation: 20 },
  cardTopRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondaryContainer },
  eyebrow: { color: colors.primary, fontSize: 9, fontWeight: '900', letterSpacing: 0.9 },
  counter: { color: colors.onSurfaceVariant, fontSize: 10, fontWeight: '700', marginTop: 2 },
  skip: { color: colors.primary, fontSize: 12, fontWeight: '800', padding: 5 },
  title: { color: colors.onSurface, fontSize: 18, lineHeight: 22, fontWeight: '900', letterSpacing: -0.4, marginTop: 11 },
  body: { color: colors.onSurfaceVariant, fontSize: 12, lineHeight: 17, marginTop: 6 },
  progress: { flexDirection: 'row', gap: 5, marginTop: 12 },
  dot: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.surfaceContainerHigh },
  dotActive: { backgroundColor: colors.primary },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 12 },
});
