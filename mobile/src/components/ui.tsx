import React, { ReactNode, useEffect, useRef, useState } from 'react';
import { offenseNoticeTitle, SuspensionContext, SuspensionNotice, suspensionDetails } from '../services/suspensionService';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  KeyboardTypeOptions,
  Modal,
  Pressable,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { colors, radius, shadow } from '../theme';
import { Icon } from './Icon';

/* ---------- Layout ---------- */

function useHeaderEntrance() {
  const opacity = useRef(new Animated.Value(0.76)).current;
  const translateY = useRef(new Animated.Value(-12)).current;
  const contentOpacity = useRef(new Animated.Value(0)).current;
  const contentY = useRef(new Animated.Value(9)).current;

  useEffect(() => {
    const animation = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: 230,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(translateY, {
        toValue: 0,
        duration: 300,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.sequence([
        Animated.delay(65),
        Animated.parallel([
          Animated.timing(contentOpacity, {
            toValue: 1,
            duration: 250,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.timing(contentY, {
            toValue: 0,
            duration: 300,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ]),
      ]),
    ]);
    animation.start();
    return () => animation.stop();
  }, [contentOpacity, contentY, opacity, translateY]);

  return { opacity, translateY, contentOpacity, contentY };
}

export function Screen({
  children,
  header,
  scroll = true,
  bottomPad = 110,
}: {
  children: ReactNode;
  header?: ReactNode;
  scroll?: boolean;
  bottomPad?: number;
}) {
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {header}
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ padding: 20, paddingBottom: bottomPad, gap: 20 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Header({
  title,
  subtitle,
  onBack,
  right,
}: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  right?: ReactNode;
}) {
  const motion = useHeaderEntrance();
  return (
    <Animated.View style={[styles.header, { opacity: motion.opacity, transform: [{ translateY: motion.translateY }] }]}>
      <StatusBar style="light" />
      <Animated.View
        style={[styles.row, { gap: 10, flex: 1 }, { opacity: motion.contentOpacity, transform: [{ translateY: motion.contentY }] }]}
      >
        {onBack && (
          <Pressable onPress={onBack} style={styles.iconBtn} hitSlop={8} accessibilityLabel="Go back">
            <Icon name="arrow_back" size={22} color="#fff" />
          </Pressable>
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? <Text style={styles.headerSub}>{subtitle}</Text> : null}
        </View>
      </Animated.View>
      <Animated.View style={[styles.headerActions, { opacity: motion.contentOpacity }]}>
        <HeaderMascot />
        <NotificationButton compact />
        {right}
      </Animated.View>
    </Animated.View>
  );
}

/** Compact brand mascot used consistently across every app header. */
export function HeaderMascot({ size = 42 }: { size?: number }) {
  return (
    <Image
      source={require('../../assets/pedalpass-mascot-transparent.png')}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessibilityIgnoresInvertColors
    />
  );
}

/** The signed-in rider header shared by Home and Profile. */
export function RiderInfoHeader({
  name,
  memberType,
  avatarUrl,
  subtitle = 'Scan an available bicycle to begin your campus ride.',
}: {
  name: string;
  memberType: 'student' | 'faculty';
  avatarUrl?: string;
  subtitle?: string;
}) {
  const motion = useHeaderEntrance();
  const initials =
    name
      .split(/\s+/)
      .filter((word) => /^[A-Za-z]/.test(word) && !word.endsWith('.'))
      .slice(0, 2)
      .map((word) => word[0].toUpperCase())
      .join('') || 'P';

  return (
    <Animated.View style={[styles.riderHeader, { opacity: motion.opacity, transform: [{ translateY: motion.translateY }] }]}>
      <StatusBar style="light" />
      <Animated.View
        style={[styles.row, styles.riderHeaderTop, { opacity: motion.contentOpacity, transform: [{ translateY: motion.contentY }] }]}
      >
        <Row gap={11} style={{ flex: 1 }}>
          {avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.riderAvatar} />
          ) : (
            <View style={[styles.riderAvatar, styles.riderAvatarEmpty]}>
              <Text style={styles.riderAvatarText}>{initials}</Text>
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.riderAccount}>{memberType === 'faculty' ? 'FACULTY RIDER' : 'STUDENT RIDER'}</Text>
            <Text style={styles.riderName} numberOfLines={1}>{name}</Text>
          </View>
        </Row>
        <HeaderMascot size={48} />
        <NotificationButton />
      </Animated.View>
      <Animated.Text style={[styles.riderSubtitle, { opacity: motion.contentOpacity }]} numberOfLines={1}>{subtitle}</Animated.Text>
    </Animated.View>
  );
}

const headerNotifications = [
  {
    id: 'station',
    icon: 'pedal_bike',
    title: 'Bikes are ready',
    message: 'Bicycles are available now at Elida Covered Court.',
    time: 'Now',
    color: colors.primary,
    bg: colors.secondaryContainer,
  },
  {
    id: 'safety',
    icon: 'health_and_safety',
    title: 'Ride safely',
    message: 'Check the brakes, tires, and chain before every campus ride.',
    time: 'Today',
    color: colors.success,
    bg: colors.successContainer,
  },
  {
    id: 'account',
    icon: 'verified_user',
    title: 'PedalPass account',
    message: 'Your account and ride activity are protected by DYCI verification.',
    time: 'This week',
    color: colors.tertiary,
    bg: colors.tertiaryContainer,
  },
] as const;

/** Header bell with a built-in notification center and read/unread state. */
export function SuspensionNoticeText({ notice }: { notice: SuspensionNotice }) {
  const { reason, referral, countdown, date } = suspensionDetails(notice);
  const bold = { fontWeight: '700' as const };
  return (
    <>
      {reason && <><Text style={bold}>Reason: </Text>{reason}</>}
      {referral && <>{reason && '\n\n'}<Text style={bold}>Please report to the Office of Student Affairs (OSA).</Text></>}
      {countdown && <>{(reason || referral) && '\n\n'}<Text style={bold}>{countdown}</Text></>}
      {date && <>{'\n'}<Text style={bold}>Suspended through {date}.</Text>{'\n'}You can still finish an active return.</>}
    </>
  );
}

export function NotificationButton({ compact = false }: { compact?: boolean }) {
  const suspensionEnd = React.useContext(SuspensionContext);
  const notifications = suspensionEnd ? [{
    id: `suspension-${suspensionEnd.offense_number}-${suspensionEnd.ends_at}`,
    icon: 'info' as const,
    title: offenseNoticeTitle(suspensionEnd),
    message: <SuspensionNoticeText notice={suspensionEnd} />,
    time: suspensionEnd.ends_at ? 'Active suspension' : 'Return offense',
    color: colors.tertiary,
    bg: colors.tertiaryContainer,
  }, ...headerNotifications] : headerNotifications;
  const [open, setOpen] = useState(false);
  const [read, setRead] = useState<Set<string>>(new Set());
  const unread = notifications.filter((item) => !read.has(item.id)).length;
  const markRead = (id: string) => setRead((current) => new Set(current).add(id));

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.notificationButton, compact && styles.notificationButtonCompact]}
        accessibilityRole="button"
        accessibilityLabel={`${unread} unread notifications`}
      >
        <Icon name="notifications" size={compact ? 20 : 22} color="#fff" />
        {unread > 0 && <View style={styles.notificationDot} />}
      </Pressable>

      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={styles.notificationSafe} edges={['top', 'bottom']}>
          <View style={styles.notificationHeader}>
            <Pressable onPress={() => setOpen(false)} style={styles.notificationClose} accessibilityLabel="Close notifications">
              <Icon name="arrow_back" size={22} color="#fff" />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text style={styles.notificationTitle}>Notifications</Text>
              <Text style={styles.notificationSubtitle}>{unread ? `${unread} unread update${unread === 1 ? '' : 's'}` : 'You’re all caught up'}</Text>
            </View>
            {unread > 0 && (
              <Pressable onPress={() => setRead(new Set(notifications.map((item) => item.id)))} hitSlop={8}>
                <Text style={styles.markAllText}>Mark all read</Text>
              </Pressable>
            )}
          </View>

          <ScrollView contentContainerStyle={styles.notificationList} showsVerticalScrollIndicator={false}>
            <Text style={styles.notificationEyebrow}>RECENT UPDATES</Text>
            {notifications.map((item) => {
              const isRead = read.has(item.id);
              return (
                <Pressable key={item.id} onPress={() => markRead(item.id)} style={[styles.notificationCard, isRead && styles.notificationCardRead]}>
                  <View style={[styles.notificationIcon, { backgroundColor: item.bg }]}>
                    <Icon name={item.icon} size={21} color={item.color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <Text style={styles.notificationItemTitle}>{item.title}</Text>
                      {!isRead && <View style={styles.unreadDot} />}
                    </Row>
                    <Text style={styles.notificationMessage}>{item.message}</Text>
                    <Text style={styles.notificationTime}>{item.time}</Text>
                  </View>
                </Pressable>
              );
            })}
            <View style={styles.notificationTip}>
              <Icon name="info" size={18} color={colors.primary} />
              <Text style={styles.notificationTipText}>Tap an update to mark it as read.</Text>
            </View>
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Row({
  children,
  style,
  gap = 8,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  gap?: number;
}) {
  return <View style={[styles.row, { gap }, style]}>{children}</View>;
}

export function Divider() {
  return <View style={{ height: 1, backgroundColor: colors.surfaceContainer, marginVertical: 4 }} />;
}

/* ---------- Text ---------- */

export function T({
  children,
  style,
  variant = 'body',
  numberOfLines,
}: {
  children: ReactNode;
  style?: StyleProp<TextStyle>;
  variant?: 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'tiny' | 'label';
  numberOfLines?: number;
}) {
  return (
    <Text style={[text[variant], style]} numberOfLines={numberOfLines}>
      {children}
    </Text>
  );
}

export function SectionTitle({ children, icon, right }: { children: ReactNode; icon?: string; right?: ReactNode }) {
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Row gap={6} style={{ flex: 1 }}>
        {icon && <Icon name={icon} size={20} color={colors.primary} />}
        <T variant="h3">{children}</T>
      </Row>
      {right}
    </Row>
  );
}

/* ---------- Buttons ---------- */

type BtnVariant = 'primary' | 'accent' | 'outline' | 'ghost' | 'danger' | 'light';

export function Button({
  label,
  onPress,
  icon,
  iconRight,
  variant = 'primary',
  loading,
  disabled,
  style,
  small,
}: {
  label: string;
  onPress?: () => void;
  icon?: string;
  iconRight?: string;
  variant?: BtnVariant;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const v = btnVariants[variant];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.btn,
        small && styles.btnSmall,
        { backgroundColor: v.bg, borderColor: v.border },
        (disabled || loading) && { opacity: 0.7 },
        pressed && { transform: [{ scale: 0.98 }], opacity: 0.9 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={v.fg} size="small" />
      ) : icon ? (
        <Icon name={icon} size={small ? 16 : 20} color={v.fg} />
      ) : null}
      <Text style={[styles.btnText, small && { fontSize: 12 }, { color: v.fg }]}>{label}</Text>
      {iconRight && !loading ? <Icon name={iconRight} size={small ? 16 : 20} color={v.fg} /> : null}
    </Pressable>
  );
}

const btnVariants: Record<BtnVariant, { bg: string; fg: string; border: string }> = {
  primary: { bg: colors.primaryFill, fg: colors.onPrimary, border: colors.primaryFill },
  /** Gold call to action (Scan / Unlock) */
  accent: { bg: colors.gold, fg: colors.onGold, border: colors.gold },
  outline: { bg: colors.surfaceContainerLowest, fg: colors.onSurface, border: colors.surfaceContainerHigh },
  ghost: { bg: 'transparent', fg: colors.primary, border: 'transparent' },
  danger: { bg: colors.error, fg: '#fff', border: colors.error },
  light: { bg: '#fff', fg: colors.primaryFill, border: '#fff' },
};

export function IconButton({
  icon,
  onPress,
  bg = colors.surfaceContainerLowest,
  color = colors.onSurface,
  dot,
  label,
}: {
  icon: string;
  onPress?: () => void;
  bg?: string;
  color?: string;
  dot?: boolean;
  label?: string;
}) {
  return (
    <Pressable onPress={onPress} style={[styles.iconBtn, bg !== 'transparent' && shadow, { backgroundColor: bg }]} accessibilityLabel={label}>
      <Icon name={icon} size={22} color={color} />
      {dot && <View style={styles.dot} />}
    </Pressable>
  );
}

/* ---------- Chips / badges ---------- */

export function Badge({
  label,
  bg = colors.gold,
  fg = colors.onGold,
  icon,
}: {
  label: string;
  bg?: string;
  fg?: string;
  icon?: string;
}) {
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      {icon && <Icon name={icon} size={14} color={fg} />}
      <Text style={[styles.badgeText, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function Chip({
  label,
  selected,
  onPress,
  icon,
  activeColor = colors.primaryFill,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: string;
  activeColor?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.chip,
        selected && { backgroundColor: activeColor, borderColor: activeColor },
      ]}
    >
      {icon && <Icon name={icon} size={16} color={selected ? (activeColor === colors.gold ? colors.onGold : '#fff') : colors.onSurfaceVariant} />}
      <Text style={[styles.chipText, selected && { color: activeColor === colors.gold ? colors.onGold : '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

/* ---------- Form ---------- */

export function Field({
  label,
  value,
  onChangeText,
  icon,
  placeholder,
  secure,
  multiline,
  keyboardType,
  autoCapitalize = 'none',
  hint,
  highlight,
}: {
  label?: string;
  value: string;
  onChangeText: (v: string) => void;
  icon?: string;
  placeholder?: string;
  secure?: boolean;
  multiline?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  hint?: ReactNode;
  /** Light green background, used for values filled in by the COR scan */
  highlight?: boolean;
}) {
  const [hidden, setHidden] = useState(true);
  return (
    <View style={{ gap: 6 }}>
      {label && <T variant="label">{label}</T>}
      <View
        style={[
          styles.inputWrap,
          multiline && { alignItems: 'flex-start', borderRadius: radius.md },
          highlight && { backgroundColor: colors.successContainer, borderColor: colors.success },
        ]}
      >
        {icon && <Icon name={icon} size={20} color={colors.secondary} style={multiline ? { marginTop: 12 } : undefined} />}
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.outline}
          secureTextEntry={secure && hidden}
          multiline={multiline}
          keyboardType={keyboardType}
          autoCapitalize={autoCapitalize}
          autoCorrect={false}
          style={[styles.input, multiline && { minHeight: 90, textAlignVertical: 'top' }]}
        />
        {secure && (
          <Pressable onPress={() => setHidden(!hidden)} hitSlop={8} accessibilityLabel="Toggle password visibility">
            <Icon name={hidden ? 'visibility' : 'visibility_off'} size={20} color={colors.secondary} />
          </Pressable>
        )}
      </View>
      {hint}
    </View>
  );
}

/* ---------- Icon tile ---------- */

/** Square white tile with an icon over a short label — the quick actions row on Home. */
export function Tile({ icon, label, onPress, highlight }: { icon: string; label: string; onPress?: () => void; highlight?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.iconTile, highlight && { backgroundColor: colors.gold }, pressed && { transform: [{ scale: 0.97 }] }]}
    >
      <Icon name={icon} size={26} color={highlight ? colors.onGold : colors.onSurface} />
      <Text style={[styles.iconTileText, highlight && { color: colors.onGold }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/* ---------- Stat tile ---------- */

export function StatTile({
  label,
  value,
  sub,
  icon,
  iconColor = colors.primary,
  valueColor = colors.onSurface,
  onPress,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  icon: string;
  iconColor?: string;
  valueColor?: string;
  onPress?: () => void;
}) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[styles.card, styles.tile]}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="tiny" style={{ fontWeight: '600', color: colors.onSurfaceVariant }}>
          {label}
        </T>
        <Icon name={icon} size={18} color={iconColor} />
      </Row>
      <Text style={{ fontSize: 22, fontWeight: '800', color: valueColor, marginTop: 4 }}>{value}</Text>
      {sub ? (
        <T variant="tiny" style={{ marginTop: 2 }}>
          {sub}
        </T>
      ) : null}
    </Pressable>
  );
}

/* ---------- Modal ---------- */

export function Sheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function KeyValue({ k, v, vStyle }: { k: string; v: ReactNode; vStyle?: StyleProp<TextStyle> }) {
  return (
    <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <T variant="small" style={{ color: colors.onSurfaceVariant }}>
        {k}
      </T>
      <T variant="small" style={[{ fontWeight: '700', flexShrink: 1, textAlign: 'right' }, vStyle]}>
        {v}
      </T>
    </Row>
  );
}

/* ---------- Styles ---------- */

const text = StyleSheet.create({
  h1: { fontSize: 28, fontWeight: '800', color: colors.onSurface, letterSpacing: -0.4 },
  h2: { fontSize: 20, fontWeight: '800', color: colors.onSurface, letterSpacing: -0.2 },
  h3: { fontSize: 15, fontWeight: '700', color: colors.onSurface },
  body: { fontSize: 13, color: colors.onSurface, lineHeight: 19 },
  small: { fontSize: 12, color: colors.onSurface, lineHeight: 17 },
  tiny: { fontSize: 11, color: colors.onSurfaceVariant, lineHeight: 15 },
  label: { fontSize: 12, fontWeight: '700', color: colors.onSurface },
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: {
    minHeight: 108,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    backgroundColor: colors.primaryFill,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    gap: 8,
  },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  headerTitle: { fontSize: 20, fontWeight: '800', color: '#fff', letterSpacing: -0.2 },
  headerSub: { fontSize: 11, color: 'rgba(255,255,255,0.74)' },
  riderHeader: {
    minHeight: 108,
    overflow: 'hidden',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
    backgroundColor: colors.primaryFill,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  riderHeaderTop: { justifyContent: 'space-between', zIndex: 1 },
  riderAccount: { color: colors.gold, fontSize: 9, fontWeight: '900', letterSpacing: 0.9 },
  riderName: { color: '#fff', fontSize: 14, fontWeight: '900', marginTop: 1 },
  riderSubtitle: { color: 'rgba(255,255,255,0.72)', fontSize: 11, marginTop: 8 },
  riderAvatar: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#fff' },
  riderAvatarEmpty: { alignItems: 'center', justifyContent: 'center' },
  riderAvatarText: { color: colors.primary, fontSize: 13, fontWeight: '900' },
  row: { flexDirection: 'row', alignItems: 'center' },
  card: {
    backgroundColor: colors.surfaceContainerLowest,
    borderRadius: radius.lg,
    padding: 18,
    ...shadow,
  },
  tile: { flex: 1, minWidth: '46%', padding: 14, borderRadius: radius.lg },
  btn: {
    minHeight: 52,
    borderRadius: radius.full,
    borderWidth: 1.5,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnSmall: { minHeight: 36, paddingHorizontal: 14, borderRadius: radius.full },
  btnText: { fontSize: 14, fontWeight: '800' },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.error,
    borderWidth: 1.5,
    borderColor: colors.surface,
  },
  notificationButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.13)',
  },
  notificationButtonCompact: { width: 38, height: 38, borderRadius: 19 },
  notificationDot: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.gold,
    borderWidth: 1.5,
    borderColor: colors.primaryFill,
  },
  notificationSafe: { flex: 1, backgroundColor: colors.background },
  notificationHeader: {
    minHeight: 108,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: colors.primaryFill,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  notificationClose: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  notificationTitle: { color: '#fff', fontSize: 20, fontWeight: '900' },
  notificationSubtitle: { color: 'rgba(255,255,255,0.72)', fontSize: 11, marginTop: 2 },
  markAllText: { color: colors.primary, fontSize: 11, fontWeight: '900' },
  notificationList: { padding: 20, paddingBottom: 40, gap: 12 },
  notificationEyebrow: { color: colors.primary, fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  notificationCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceContainerLowest,
    ...shadow,
  },
  notificationCardRead: { opacity: 0.68 },
  notificationIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  notificationItemTitle: { flex: 1, color: colors.onSurface, fontSize: 14, fontWeight: '900' },
  notificationMessage: { color: colors.onSurfaceVariant, fontSize: 12, lineHeight: 17, marginTop: 4 },
  notificationTime: { color: colors.primary, fontSize: 10, fontWeight: '800', marginTop: 8 },
  unreadDot: { width: 8, height: 8, borderRadius: 4, marginTop: 4, backgroundColor: colors.gold },
  notificationTip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
    padding: 14,
    borderRadius: radius.md,
    backgroundColor: colors.secondaryContainer,
  },
  notificationTipText: { flex: 1, color: colors.onSecondaryContainer, fontSize: 12, fontWeight: '700' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
    alignSelf: 'flex-start',
  },
  badgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.surfaceContainer,
    backgroundColor: colors.surfaceContainer,
  },
  chipText: { fontSize: 12, fontWeight: '700', color: colors.onSurface },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.surfaceContainer,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceContainer,
    paddingHorizontal: 18,
  },
  input: { flex: 1, paddingVertical: 14, fontSize: 14, color: colors.onSurface },
  iconTile: {
    width: 84,
    height: 84,
    borderRadius: radius.lg,
    backgroundColor: colors.surfaceContainerLowest,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    ...shadow,
  },
  iconTileText: { fontSize: 12, fontWeight: '700', color: colors.onSurface },
  scrim: {
    flex: 1,
    backgroundColor: colors.scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  sheet: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.surfaceContainerLowest,
    borderRadius: radius.xl,
    padding: 22,
    gap: 12,
    ...shadow,
  },
});
