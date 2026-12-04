import { useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import { BouncyPressable } from '@/components/bouncy-pressable';
import { CheckIcon } from '@/components/icon';
import { Text } from '@/components/text';
import { useHomeTokens } from '@/components/home/tokens';
import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Plan } from '@/store/types';
import { fromISO, toISO } from '@/utils/dates';
import { t } from '@/i18n';
import { fmtDate, monthLong, weekdayLetterList, weekdayLong, weekdayShort } from '@/i18n/format';
import { datesInRange, heatmapCells, historyForDate, weekEndISO, yearMonthCells, type Period } from '@/utils/progress';

interface Props {
  period: Period;
  startISO: string;
  endISO: string;
  todayISO: string;
  plans: Plan[];
  /** A day ring was tapped: open that day in Calendar. */
  onOpenDay: (iso: string) => void;
  /** A month ring (Year view) was tapped: show that month. */
  onOpenMonth: (year: number, month: number) => void;
}

/** Labels drawn inside a ring sit on the 12pt floor but don't grow with the font-size setting — the ring is a fixed graphic. */
const IN_RING = 12;

function alpha(hex: string, a: number) {
  if (!hex.startsWith('#') || hex.length !== 7) return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function usePalette() {
  const theme = useTheme();
  const { dark } = useHomeTokens();
  return {
    theme,
    // Rings and the hero bar follow the user's accent theme (critique 2026-12-04), like the Live Activity line.
    ring: (dark ? [theme.accentStrong, theme.accent] : [theme.accent, theme.accentStrong]) as [string, string],
    strip: dark ? theme.surface2 : '#F7FAFF',
    track: dark ? 'rgba(255,255,255,0.1)' : '#E6EDF7',
    trackToday: theme.accentSoft,
    dashed: dark ? 'rgba(255,255,255,0.18)' : '#D3DDEB',
    done: theme.accentStrong,
    past: dark ? theme.textSecondary : '#4B5A70',
    // Past days with no plans vs days still to come: two greys, so "nothing planned" ≠ "not yet".
    empty: dark ? theme.textTertiary : '#8A94A6',
    future: dark ? theme.textFaint : '#B9C1CE',
    dow: dark ? theme.textSecondary : '#5A6A80',
    outline: alpha(theme.accent, 0.55),
  };
}

/** A round-capped progress ring starting at 12 o'clock, accent gradient on a soft track. */
function Ring({ size, stroke, pct, track, colors, dashed }: { size: number; stroke: number; pct: number; track: string; colors: [string, string]; dashed?: string }) {
  const uid = useId().replace(/:/g, '');
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, pct));
  return (
    <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
      <Defs>
        <LinearGradient id={`rg${uid}`} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={colors[0]} />
          <Stop offset="1" stopColor={colors[1]} />
        </LinearGradient>
      </Defs>
      {dashed ? (
        <Circle cx={size / 2} cy={size / 2} r={size / 2 - 1} stroke={dashed} strokeWidth={2} strokeDasharray="5 4" fill="none" />
      ) : (
        <>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
          {p > 0 && (
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={`url(#rg${uid})`}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={p >= 1 ? undefined : `${c * p} ${c}`}
              fill="none"
              rotation={-90}
              origin={`${size / 2}, ${size / 2}`}
            />
          )}
        </>
      )}
    </Svg>
  );
}

/** "{n} of …" with n bolded — splits the localised string at the first occurrence of n. */
function CountLine({ text, n, color, strong, style }: { text: string; n: number; color: string; strong: string; style: object }) {
  const s = String(n);
  const i = text.indexOf(s);
  const before = i < 0 ? text : text.slice(0, i);
  const after = i < 0 ? '' : text.slice(i + s.length);
  return (
    <Text style={[style, { color }]} maxFontSizeMultiplier={1.3}>
      {before}
      {i >= 0 && <Text style={{ color: strong, fontWeight: '700' }}>{n}</Text>}
      {after}
    </Text>
  );
}

function dayA11y(name: string, isToday: boolean, isFuture: boolean, completed: number, total: number) {
  const day = isToday ? `${name}, ${t('progress.a11y.today')}` : name;
  if (isFuture) return t('progress.a11y.dayUpcoming', { day });
  if (total === 0) return t('progress.a11y.dayNoPlans', { day });
  if (completed === total) return t('progress.a11y.dayAllDone', { day, total });
  return t('progress.a11y.dayDone', { day, done: completed, total });
}

/** Daily completion (design_handoff_tickle_progress): per-day rings for Week, a ring calendar for Month, month rings for Year. */
export function ProgressChart({ period, startISO, todayISO, plans, onOpenDay, onOpenMonth }: Props) {
  const pal = usePalette();
  const styles = useMemo(makeStyles, []);
  const { theme } = pal;
  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.cardBorder }];

  if (period === 'week') {
    const days = datesInRange(startISO, weekEndISO(startISO)).map((iso) => ({ iso, ...historyForDate(iso, todayISO, plans) }));
    const elapsed = days.filter((d) => d.iso <= todayISO);
    const full = elapsed.filter((d) => d.total > 0 && d.completed === d.total).length;
    const toGo = days.length - elapsed.length;

    return (
      <View style={card}>
        <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">
          {t('progress.daily')}
        </Text>
        <View style={[styles.strip, styles.weekStrip, { backgroundColor: pal.strip }]}>
          {days.map((d) => {
            const isToday = d.iso === todayISO;
            const isFuture = d.iso > todayISO;
            const allDone = d.total > 0 && d.completed === d.total;
            const wd = fromISO(d.iso).getDay();
            return (
              <BouncyPressable
                key={d.iso}
                pressedScale={0.9}
                onPress={() => onOpenDay(d.iso)}
                style={styles.weekCol}
                accessibilityRole="button"
                accessibilityHint={t('progress.a11y.openDay')}
                accessibilityLabel={dayA11y(weekdayLong(wd), isToday, isFuture, d.completed, d.total)}>
                <View style={styles.ring40}>
                  {isFuture ? (
                    <Ring size={40} stroke={5} pct={0} track="" colors={pal.ring} dashed={pal.dashed} />
                  ) : d.total === 0 ? (
                    <Text style={[styles.ringNum, { color: pal.empty }]}>–</Text>
                  ) : (
                    <>
                      <Ring size={40} stroke={5} pct={d.completed / d.total} track={isToday ? pal.trackToday : pal.track} colors={pal.ring} />
                      {allDone ? (
                        <CheckIcon size={15} color={pal.done} strokeWidth={3} />
                      ) : (
                        <Text style={[styles.ringNum, { color: pal.past }]} maxFontSizeMultiplier={1} numberOfLines={1} adjustsFontSizeToFit>
                          {d.completed}/{d.total}
                        </Text>
                      )}
                    </>
                  )}
                </View>
                <Text
                  style={[styles.dayLabel, { color: isToday ? theme.accentStrong : isFuture ? pal.empty : pal.past }, isToday && styles.today]}
                  maxFontSizeMultiplier={1.2}
                  numberOfLines={1}
                  adjustsFontSizeToFit>
                  {weekdayShort(wd)}
                </Text>
              </BouncyPressable>
            );
          })}
        </View>
        <View style={styles.footer}>
          {/* A week still to come has no days to count yet: "0 of 0 days" says nothing. */}
          {elapsed.length > 0 && <CountLine
            text={t('progress.daysFull', { count: full, total: elapsed.length })}
            n={full}
            color={theme.textSecondary}
            strong={theme.text}
            style={styles.meta}
          />}
          {elapsed.length === 0 && <View />}
          {toGo > 0 && (
            <Text style={[styles.meta, { color: theme.textSecondary }]} maxFontSizeMultiplier={1.3}>
              {t('progress.daysToGo', { count: toGo })}
            </Text>
          )}
        </View>
      </View>
    );
  }

  if (period === 'month') {
    const s = fromISO(startISO);
    const monthEnd = toISO(new Date(s.getFullYear(), s.getMonth() + 1, 0));
    const { startOffset, cells } = heatmapCells(startISO, monthEnd, todayISO, plans);
    const past = cells.filter((c) => !c.isFuture);
    const full = past.filter((c) => c.total > 0 && c.completed === c.total).length;

    return (
      <View style={card}>
        <View style={styles.headerRow}>
          <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">
            {t('progress.daily')}
          </Text>
          <CountLine
            text={t('progress.daysFull', { count: full, total: past.length })}
            n={full}
            color={theme.textSecondary}
            strong={theme.text}
            style={styles.meta}
          />
        </View>
        <View style={[styles.strip, styles.monthStrip, { backgroundColor: pal.strip }]}>
          <View style={styles.dowRow} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            {weekdayLetterList().map((l, i) => (
              <Text key={i} style={[styles.dow, { color: pal.dow }]} maxFontSizeMultiplier={1.2}>
                {l}
              </Text>
            ))}
          </View>
          <View style={styles.grid}>
            {Array.from({ length: startOffset }).map((_, i) => (
              <View key={`pad-${i}`} style={styles.gridCell} />
            ))}
            {cells.map((c) => {
              const has = !c.isFuture && c.total > 0;
              const allDone = has && c.completed === c.total;
              const isToday = c.iso === todayISO;
              const date = fromISO(c.iso);
              const color = isToday ? theme.accentStrong : c.isFuture ? pal.future : !has ? pal.empty : allDone ? pal.done : pal.past;
              return (
                <BouncyPressable
                  key={c.iso}
                  pressedScale={0.85}
                  onPress={() => onOpenDay(c.iso)}
                  style={styles.gridCell}
                  accessibilityRole="button"
                  accessibilityHint={t('progress.a11y.openDay')}
                  accessibilityLabel={dayA11y(fmtDate(date, { weekday: 'long' }), isToday, c.isFuture, c.completed, c.total)}>
                  <View style={styles.ring28}>
                    {has && <Ring size={28} stroke={3.5} pct={c.completed / c.total} track={isToday ? pal.trackToday : pal.track} colors={pal.ring} />}
                    <Text style={[styles.dateNum, { color }]} maxFontSizeMultiplier={1}>
                      {date.getDate()}
                    </Text>
                  </View>
                </BouncyPressable>
              );
            })}
          </View>
        </View>
      </View>
    );
  }

  const today = fromISO(todayISO);
  const year = fromISO(startISO).getFullYear();
  const cells = yearMonthCells(year, todayISO, plans);
  const currentIdx = year === today.getFullYear() ? today.getMonth() : -1;
  const pastMonths = cells.filter((c, i) => !c.isFuture && i !== currentIdx);
  const above = pastMonths.filter((c) => c.total > 0 && c.completed / c.total >= 0.7).length;

  return (
    <View style={card}>
      <View style={styles.headerRow}>
        <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">
          {t('progress.monthly')}
        </Text>
        <CountLine
          text={t('progress.monthsAbove', { count: above, total: pastMonths.length })}
          n={above}
          color={theme.textSecondary}
          strong={theme.text}
          style={styles.meta}
        />
      </View>
      <View style={[styles.strip, styles.yearStrip, { backgroundColor: pal.strip }]}>
        {cells.map((c, i) => {
          const isCurrent = i === currentIdx;
          const pct = c.total > 0 ? Math.round((c.completed / c.total) * 100) : 0;
          const name = monthLong(i);
          const label = c.isFuture
            ? t('progress.a11y.dayUpcoming', { day: name })
            : c.total === 0
              ? t('progress.a11y.dayNoPlans', { day: name })
              : t('progress.a11y.monthPct', { month: name, pct });
          return (
            <BouncyPressable
              key={c.label}
              pressedScale={0.9}
              disabled={c.isFuture}
              onPress={() => onOpenMonth(year, i)}
              style={styles.yearCell}
              accessibilityRole={c.isFuture ? undefined : 'button'}
              accessibilityHint={c.isFuture ? undefined : t('progress.a11y.openMonth')}
              accessibilityLabel={label}>
              <View style={styles.ring40}>
                {c.isFuture ? (
                  <Ring size={40} stroke={5} pct={0} track="" colors={pal.ring} dashed={pal.dashed} />
                ) : (
                  <>
                    <Ring size={40} stroke={5} pct={pct / 100} track={isCurrent ? pal.trackToday : pal.track} colors={pal.ring} />
                    <Text
                      style={[styles.ringNum, { color: c.total > 0 ? theme.text : pal.empty }]}
                      maxFontSizeMultiplier={1}
                      numberOfLines={1}
                      adjustsFontSizeToFit>
                      {c.total > 0 ? `${pct}%` : '–'}
                    </Text>
                  </>
                )}
              </View>
              <View style={[styles.monthLabelWrap, isCurrent && { borderColor: pal.outline, borderStyle: 'dashed' }]}>
                <Text
                  style={[styles.monthLabel, { color: isCurrent ? theme.accentStrong : c.isFuture ? pal.empty : pal.past }, isCurrent && styles.today]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  maxFontSizeMultiplier={1.2}>
                  {c.label}
                </Text>
              </View>
            </BouncyPressable>
          );
        })}
      </View>
    </View>
  );
}

// Built per mount (not at import) so sizes pick up Settings > Font Size; the navigator remounts when it changes.
const makeStyles = () =>
  StyleSheet.create({
    card: { borderRadius: 22, borderWidth: 1, marginHorizontal: 14, marginTop: 14, paddingVertical: 16, paddingHorizontal: 14, gap: 14 },
    headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8, rowGap: 2 },
    title: { fontSize: Typography.heading, fontWeight: '700' },
    meta: { fontSize: Typography.label, fontWeight: '600' },
    strip: { borderRadius: 16 },
    weekStrip: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 14, paddingHorizontal: 6, paddingBottom: 12 },
    weekCol: { width: 40, alignItems: 'center', gap: 7 },
    ring40: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    ringNum: { fontSize: IN_RING, fontWeight: '700', paddingHorizontal: 5 },
    dayLabel: { fontSize: Typography.label, fontWeight: '600' },
    footer: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
    monthStrip: { paddingTop: 12, paddingHorizontal: 6, paddingBottom: 10 },
    dowRow: { flexDirection: 'row', marginBottom: 8 },
    dow: { width: '14.28%', textAlign: 'center', fontSize: Typography.label, fontWeight: '700' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8 },
    // 14.28% not 100/7: exact sevenths can round past the row width and wrap the 7th day.
    gridCell: { width: '14.28%', alignItems: 'center', paddingVertical: 1 },
    ring28: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
    dateNum: { fontSize: IN_RING, fontWeight: '700' },
    yearStrip: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, paddingVertical: 11, paddingHorizontal: 6 },
    yearCell: { width: '16.66%', alignItems: 'center', gap: 5 },
    today: { fontWeight: '700' },
    monthLabelWrap: { borderRadius: 6, paddingHorizontal: 6, borderWidth: 1.5, borderColor: 'transparent' },
    monthLabel: { fontSize: Typography.label, fontWeight: '600' },
  });
