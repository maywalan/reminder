import { StyleSheet } from 'react-native';
import Reanimated, { FadeIn, FadeOut } from 'react-native-reanimated';

import { Text } from '@/components/text';
import { CheckIcon, WarningIcon } from '@/components/icon';
import { Colors, Fonts, Radii, Typography } from '@/constants/theme';

/** success = green tick; error = warning sign (failed purchase, missing field); info = text only (not available yet, nothing found). */
export type ToastKind = 'success' | 'error' | 'info';

interface ToastProps {
  message: string | null;
  kind?: ToastKind;
}

/** Small floating pill — ink bg, white text, matching the design's toast spec. */
export function Toast({ message, kind = 'success' }: ToastProps) {
  if (!message) return null;
  return (
    // Fades in and out over 0.4 s (user, 2026-12-01). Reduce Motion skips the fade (Reanimated default).
    <Reanimated.View entering={FadeIn.duration(400)} exiting={FadeOut.duration(400)} style={styles.toast} pointerEvents="none">
      {kind === 'success' && <CheckIcon size={14} color="#4FC98A" strokeWidth={3} />}
      {kind === 'error' && <WarningIcon size={15} color={Colors.dark.danger} strokeWidth={2.2} />}
      <Text style={styles.text}>{message}</Text>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  toast: {
    position: 'absolute',
    bottom: 150,
    alignSelf: 'center',
    maxWidth: '82%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#10203A',
    // A two-line message gets room around it (user, 2026-12-01).
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: Radii.chip + 2,
    overflow: 'hidden',
  },
  text: { flexShrink: 1, color: '#fff', fontSize: Typography.rowValue, lineHeight: Math.round(Typography.rowValue * 1.35), fontWeight: '600', fontFamily: Fonts[600] },
});
