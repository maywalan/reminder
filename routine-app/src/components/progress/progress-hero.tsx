import { LinearGradient } from 'expo-linear-gradient';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { BouncyPressable } from '@/components/bouncy-pressable';
import { useHomeTokens } from '@/components/home/tokens';
import { PlusIcon } from '@/components/icon';
import { StreakTickle } from '@/components/progress/streak-tickle';
import { Text } from '@/components/text';
import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { t } from '@/i18n';
import { streakMood, type StreakMood } from '@/utils/progress';

interface Props {
  eyebrow: string;
  completed: number;
  total: number;
  completionRate: number;
  /** The previous period's rate, or null when it had no plans. */
  prevRate: number | null;
  /** "last week" / "in October" / "in 2025". */
  than: string;
  isWeek: boolean;
  streak: number;
  longest: number;
  /** The period in view is the current one (vs browsing back). */
  isCurrent: boolean;
  /** Today has at least one plan — decides whether the Sleepy line asks you to finish one or to plan one. */
  todayHasPlans: boolean;
  onAddPlan: () => void;
}

const SOLID: Record<StreakMood, string> = { sleepy: '#F0A32E', awake: '#1B76E8', cheerful: '#1FA971', beaming: '#7B61FF' };
const LIGHT: Record<StreakMood, { tint: string; text: string; border: string }> = {
  sleepy: { tint: '#FDF1DE', text: '#8F5A0C', border: '#F6DDB3' },
  awake: { tint: '#EAF2FE', text: '#1560C8', border: '#CFE0FA' },
  cheerful: { tint: '#E3F5EC', text: '#157A52', border: '#BFE6D2' },
  beaming: { tint: '#F1EDFF', text: '#5B3FD6', border: '#D9D0FF' },
};
const DARK_TEXT: Record<StreakMood, string> = { sleepy: '#F6C36B', awake: '#7FB4FC', cheerful: '#6FDBA6', beaming: '#B9A8FF' };

function alpha(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Mood colours; dark mode follows theme.ts's accentSoft pattern (tint 18%, border 35%). */
export function useMoodColors(mood: StreakMood, dark: boolean) {
  if (!dark) return LIGHT[mood];
  return { tint: alpha(SOLID[mood], 0.18), text: DARK_TEXT[mood], border: alpha(SOLID[mood], 0.35) };
}

function streakBody(streak: number, longest: number, mood: StreakMood, todayHasPlans: boolean) {
  if (mood === 'sleepy') return todayHasPlans ? t('streak.body.sleepy') : t('streak.body.sleepyPlan');
  if (mood === 'awake') return t('streak.body.awake', { count: 3 - streak });
  if (mood === 'cheerful') return t('streak.body.cheerful', { count: 5 - streak });
  return streak >= longest ? t('streak.body.beamingRecord') : t('streak.body.beaming', { longest });
}

/** Progress hero (design_handoff_tickle_progress): completion % and the streak in one card, with Tickle's mood following the streak. */
export function ProgressHero({ eyebrow, completed, total, completionRate, prevRate, than, isWeek, streak, longest, isCurrent, todayHasPlans, onAddPlan }: Props) {
  const theme = useTheme();
  const styles = useMemo(makeStyles, []);
  const { dark, azureTint } = useHomeTokens();
  const mood = streakMood(streak);
  const mc = useMoodColors(mood, dark);
  const beaming = mood === 'beaming';
  // Nothing planned in this period: no "0%" or "Down from…" — an empty week isn't a failed one (critique 2026-12-05).
  const empty = total === 0;
  // Sleepy with nothing planned today: the band becomes the way to fix that.
  const canAdd = mood === 'sleepy' && !todayHasPlans;
  const body = streakBody(streak, longest, mood, todayHasPlans);

  const compare = empty
    ? null
    : prevRate === null
      ? isWeek
        ? t('progress.firstWeek')
        : null
      : completionRate > prevRate
        ? t('progress.upFrom', { pct: prevRate, than })
        : completionRate < prevRate
          ? t('progress.downFrom', { pct: prevRate, than })
          : t('progress.sameAs', { than });

  const title = streak > 0 ? t('streak.growing', { count: streak }) : longest > 0 ? t('streak.paused') : t('streak.none');

  const boxColors: [string, string, ...string[]] =
    beaming && !dark ? ['#FFFFFF', 'rgba(241,237,255,1)', '#FBEAF4'] : [dark ? theme.surface : '#FFFFFF', mc.tint];
  const bandColors: [string, string, ...string[]] =
    beaming && !dark ? ['#F1EDFF', '#F7EEFF', '#FCEBF3'] : [mc.tint, mc.tint];

  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.cardBorder }]}>
      <View style={styles.top}>
        <View
          style={[styles.tickleBox, { borderColor: mc.border }]}
          accessible
          accessibilityRole="image"
          accessibilityLabel={t('progress.a11y.tickle', { mood: t(`streak.mood.${mood}`) })}>
          <LinearGradient
            colors={boxColors}
            locations={beaming && !dark ? [0, 0.55, 1] : undefined}
            start={beaming && !dark ? { x: 0.33, y: 0 } : { x: 0.5, y: 0 }}
            end={beaming && !dark ? { x: 0.67, y: 1 } : { x: 0.5, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <StreakTickle mood={mood} size={66} />
        </View>

        <View style={styles.right}>
          <Text style={[styles.eyebrow, { color: theme.accentStrong }]} numberOfLines={1}>
            {eyebrow}
          </Text>
          <Text style={[styles.pct, { color: theme.text }]} maxFontSizeMultiplier={1.2}>
            {empty ? '–' : completionRate}
            {!empty && <Text style={styles.pctUnit}>%</Text>}
          </Text>
          <Text
            style={[styles.count, { color: dark ? theme.text : '#28364C', opacity: dark ? 0.85 : 1 }]}
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}>
            {empty ? t(isCurrent ? 'progress.nothingPlanned' : 'progress.nothingWasPlanned') : t('progress.doneOfPlans', { completed, total })}
          </Text>
          {!empty && (
          <View style={[styles.track, { backgroundColor: azureTint }]}>
            {completionRate > 0 && (
              <LinearGradient
                colors={dark ? [theme.accentStrong, theme.accent] : [theme.accent, theme.accentStrong]}
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={[styles.fill, { width: `${Math.min(100, completionRate)}%` }]}
              />
            )}
          </View>
          )}
          {compare && (
            <Text style={[styles.compare, { color: theme.textSecondary }]} numberOfLines={2} maxFontSizeMultiplier={1.3}>
              {compare}
            </Text>
          )}
        </View>
      </View>

      <BouncyPressable
        pressedScale={0.97}
        disabled={!canAdd}
        onPress={onAddPlan}
        style={[styles.band, { borderColor: mc.border }, beaming && !dark && styles.bandGlow]}
        accessible
        accessibilityRole={canAdd ? 'button' : undefined}
        accessibilityLabel={`${title}, ${t(`streak.mood.${mood}`)}. ${body}${canAdd ? ` ${t('streak.addPlan')}` : ''}`}>
        <LinearGradient
          colors={bandColors}
          locations={beaming && !dark ? [0, 0.55, 1] : undefined}
          start={{ x: 0, y: 0.2 }}
          end={{ x: 1, y: 0.8 }}
          style={[StyleSheet.absoluteFill, { borderRadius: 15 }]}
        />
        <View style={[styles.numTile, { backgroundColor: theme.surface }]}>
          <Text style={[styles.num, { color: mc.text }]} maxFontSizeMultiplier={1.2}>
            {streak}
          </Text>
        </View>
        <View style={styles.bandText}>
          <View style={styles.titleRow}>
            <Text style={[styles.bandTitle, { color: theme.text }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
              {title}
            </Text>
            {beaming ? (
              <LinearGradient colors={['#6A4CF0', '#A455D6']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.tag}>
                <Text style={[styles.tagText, { color: '#FFFFFF' }]} maxFontSizeMultiplier={1.2}>
                  {t('streak.mood.beaming')}
                </Text>
              </LinearGradient>
            ) : (
              <View style={[styles.tag, { backgroundColor: theme.surface }]}>
                <Text style={[styles.tagText, { color: mc.text }]} maxFontSizeMultiplier={1.2}>
                  {t(`streak.mood.${mood}`)}
                </Text>
              </View>
            )}
          </View>
          <Text style={[styles.bandBody, { color: dark ? theme.textSecondary : '#3C4B63' }]} numberOfLines={2} maxFontSizeMultiplier={1.3}>
            {body}
          </Text>
          {canAdd && (
            <View style={styles.addRow}>
              <PlusIcon size={12} color={theme.accentStrong} strokeWidth={2.6} />
              <Text style={[styles.addText, { color: theme.accentStrong }]} maxFontSizeMultiplier={1.3}>
                {t('streak.addPlan')}
              </Text>
            </View>
          )}
        </View>
      </BouncyPressable>
    </View>
  );
}

// Built per mount so sizes pick up Settings > Font Size (the navigator remounts when it changes).
const makeStyles = () =>
  StyleSheet.create({
  card: {
    marginHorizontal: 14,
    marginTop: 14,
    borderRadius: 24,
    borderWidth: 1,
    padding: 14,
    gap: 12,
    shadowColor: '#10203A',
    shadowOpacity: 0.06,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  top: { flexDirection: 'row', gap: 14, alignItems: 'stretch' },
  tickleBox: {
    width: 104,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingTop: 22,
    paddingBottom: 10,
  },
  right: { flex: 1, minWidth: 0, justifyContent: 'center', gap: 5 },
  eyebrow: { fontSize: Typography.label, fontWeight: '700', letterSpacing: 0.8 },
  pct: { fontSize: Typography.hero, fontWeight: '700', letterSpacing: -0.8, lineHeight: Typography.hero * 1.12 },
  pctUnit: { fontSize: Typography.sheetTitle, fontWeight: '700', letterSpacing: 0 },
  count: { fontSize: Typography.body, fontWeight: '600' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  compare: { fontSize: Typography.label, fontWeight: '500' },
  band: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 16, borderWidth: 1, paddingVertical: 11, paddingHorizontal: 12 },
  bandGlow: { shadowColor: '#7B61FF', shadowOpacity: 0.14, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  numTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  num: { fontSize: Typography.title, fontWeight: '700' },
  bandText: { flex: 1, minWidth: 0, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  bandTitle: { flexShrink: 1, fontSize: Typography.rowLabel, fontWeight: '700' },
  tag: { paddingVertical: 2, paddingHorizontal: 8, borderRadius: 8 },
  tagText: { fontSize: Typography.label, fontWeight: '600' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  addText: { fontSize: Typography.label, fontWeight: '700' },
  bandBody: { fontSize: Typography.label, fontWeight: '500' },
});
