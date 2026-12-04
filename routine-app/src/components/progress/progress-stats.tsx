import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useHomeTokens } from '@/components/home/tokens';
import { XIcon } from '@/components/icon';
import { Text } from '@/components/text';
import { Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { t } from '@/i18n';

interface Props {
  missed: number;
  longest: number;
  /** "Missed this week" / "Missed in November" — Missed follows the selected period, unlike the all-time Best streak. */
  missedLabel: string;
}

const STAR = 'M12 2.5l2.3 6.2 6.2 2.3-6.2 2.3L12 19.5l-2.3-6.2L3.5 11l6.2-2.3z';

/**
 * Stats row (design_handoff_tickle_progress): Best streak, emphasised, and Missed, kept quiet on
 * purpose since it's the negative stat. Both tiles share one height.
 */
export function ProgressStats({ missed, longest, missedLabel }: Props) {
  const theme = useTheme();
  const styles = useMemo(makeStyles, []);
  const { dark } = useHomeTokens();
  const zero = longest === 0;

  const best = dark
    ? { bg: zero ? 'transparent' : 'rgba(240,163,46,0.16)', border: 'rgba(240,163,46,0.35)', value: '#F6C36B', label: 'rgba(246,195,107,0.8)', box: theme.surface2 }
    : { bg: zero ? '#FBF6EC' : '#FDF1DE', border: '#EBD3A6', value: '#8F5A0C', label: '#6E4508', box: '#FFFFFF' };
  const miss = dark
    ? { border: 'rgba(224,97,111,0.3)', iconBg: 'rgba(224,97,111,0.18)', icon: '#EE8A95', value: '#EE8A95', label: theme.textSecondary }
    : { border: '#F3D9DC', iconBg: '#FCE8EA', icon: '#B4323F', value: '#8C2A35', label: '#6B5560' };

  return (
    <View style={styles.row}>
      <View
        style={[styles.best, { backgroundColor: best.bg }, zero && { borderWidth: 1.5, borderStyle: 'dashed', borderColor: best.border }]}
        accessible
        accessibilityLabel={`${t('progress.stat.longest')}, ${t('progress.bestStreakDays', { count: longest })}`}>
        <View style={[styles.starBox, { backgroundColor: best.box }, !zero && !dark && styles.starShadow]}>
          <Svg width={22} height={22} viewBox="0 0 24 24">
            {zero ? (
              <Path d={STAR} fill="none" stroke="#D9A85A" strokeWidth={1.6} strokeLinejoin="round" />
            ) : (
              <Path d={STAR} fill="#E0951B" />
            )}
          </Svg>
        </View>
        <View style={styles.bestText}>
          <Text style={[styles.bestValue, { color: best.value }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {t('progress.bestStreakDays', { count: longest })}
          </Text>
          <Text style={[styles.bestLabel, { color: best.label }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            {t('progress.stat.longest')}
          </Text>
        </View>
      </View>

      <View
        style={[styles.missed, { backgroundColor: theme.surface, borderColor: miss.border }]}
        accessible
        accessibilityLabel={`${missedLabel}, ${missed}`}>
        <View style={[styles.xBox, { backgroundColor: miss.iconBg }]}>
          <XIcon size={10} color={miss.icon} strokeWidth={2.6} />
        </View>
        <View style={styles.missedText}>
          <Text style={[styles.missedValue, { color: miss.value }]} maxFontSizeMultiplier={1.3}>
            {missed}
          </Text>
          <Text style={[styles.missedLabel, { color: miss.label }]} numberOfLines={2} maxFontSizeMultiplier={1.3}>
            {missedLabel}
          </Text>
        </View>
      </View>
    </View>
  );
}

// Built per mount so sizes pick up Settings > Font Size (the navigator remounts when it changes).
const makeStyles = () =>
  StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, alignItems: 'stretch', marginHorizontal: 14, marginTop: 14 },
  best: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 11, borderRadius: 16, paddingVertical: 9, paddingHorizontal: 12 },
  starBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  starShadow: { shadowColor: '#C98112', shadowOpacity: 0.18, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
  bestText: { flex: 1, minWidth: 0 },
  bestValue: { fontSize: Typography.title, fontWeight: '700' },
  bestLabel: { fontSize: Typography.label, fontWeight: '600' },
  missed: { flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 16, borderWidth: 1, paddingLeft: 10, paddingRight: 13, paddingVertical: 8, maxWidth: '42%' },
  missedText: { flexShrink: 1 },
  xBox: { width: 22, height: 22, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  missedValue: { fontSize: Typography.heading, fontWeight: '700' },
  missedLabel: { fontSize: Typography.label, fontWeight: '600' },
});
