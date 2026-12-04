import { useId } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

import type { StreakMood } from '@/utils/progress';
import { useBlink, useBob, useBreathe, useDrift, useFloat, useSink, useSquash } from '@/utils/motion';

/**
 * Tickle on the Progress hero (design_handoff_tickle_progress). Mood follows the current streak:
 * sleepy (0) → awake (1–2) → cheerful (3–4) → beaming (5+). Drawn in the master glyph's space,
 * cropped to viewBox `150 100 750 800`, so `size` is the rendered height.
 *
 * Bespoke rather than the shared `Tickle`: its idle/live/due/off moods don't cover dash eyes, eye
 * shine, the tongue, happy-arc eyes or blush (same reason the old streak card's Tickle was bespoke).
 */

const VIEWBOX = '150 100 750 800';
const BODY = 'M169,598 A319,319 0 0 1 488,279 L531,279 A319,319 0 0 1 850,598 A292,292 0 0 1 558,890 L461,890 A292,292 0 0 1 169,598 Z';
const EYES = [398.5, 619.5];
// Eye centre as a fraction of the glyph's height, so the blink squashes around the eyes.
const EYE_ORIGIN_Y = `${((555.5 - 100) / 800) * 100}%`;

const BUBBLE: Record<StreakMood, [string, string]> = {
  sleepy: ['#F8C46A', '#EC9A1A'],
  awake: ['#4E9BF0', '#1668D8'],
  cheerful: ['#5BD6A0', '#169E68'],
  beaming: ['#C3B4FF', '#6A4CF0'],
};
const MOUTH: Record<StreakMood, number> = { sleepy: 0, awake: 1, cheerful: 1.4, beaming: 1.5 };

export function StreakTickle({ mood, size = 66 }: { mood: StreakMood; size?: number }) {
  const uid = useId().replace(/:/g, '');
  const reduce = useReducedMotion();
  const on = !reduce;

  // One body motion + one bubble motion at a time (brand guide).
  const sink = useSink(on && mood === 'sleepy');
  const breathe = useBreathe(on && mood === 'awake');
  const bob = useBob(on && mood === 'cheerful');
  const squash = useSquash(on && mood === 'beaming');
  const bodyStyle = mood === 'sleepy' ? sink : mood === 'awake' ? breathe : mood === 'cheerful' ? bob : squash;

  const drift = useDrift(on && mood === 'sleepy');
  const float = useFloat(on && mood !== 'sleepy');
  const bubbleStyle = mood === 'sleepy' ? drift : float;

  const roundEyes = mood === 'awake' || mood === 'cheerful';
  const blink = useBlink(on && roundEyes);

  const width = (size * 750) / 800;
  const ink = `url(#ink${uid})`;
  const m = MOUTH[mood];
  const w = 58 * m;
  const ry = 58 + 16 * (m - 1);

  return (
    <View style={{ width, alignItems: 'center' }}>
      <View style={{ width, height: size }}>
        <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: 'bottom' }, bodyStyle]}>
          <Svg width={width} height={size} viewBox={VIEWBOX}>
            <Defs>
              <LinearGradient id={`body${uid}`} x1="0" y1="0" x2="0.7" y2="1">
                <Stop offset="0" stopColor="#DCEBFC" />
                <Stop offset="1" stopColor="#9DC6F6" />
              </LinearGradient>
              <LinearGradient id={`ink${uid}`} x1="0" y1="0" x2="0.7" y2="1">
                <Stop offset="0" stopColor="#28436E" />
                <Stop offset="1" stopColor="#0B1526" />
              </LinearGradient>
            </Defs>
            <Path d={BODY} fill={`url(#body${uid})`} />
            {mood === 'beaming' && (
              <G>
                <Ellipse cx={318} cy={668} rx={54} ry={30} fill="#FF8FAE" fillOpacity={0.45} />
                <Ellipse cx={700} cy={668} rx={54} ry={30} fill="#FF8FAE" fillOpacity={0.45} />
              </G>
            )}
            {mood === 'sleepy' &&
              EYES.map((cx) => <Rect key={cx} x={cx - 52} y={548} width={104} height={24} rx={12} fill={ink} />)}
            {mood === 'beaming' &&
              EYES.map((cx) => (
                <Path
                  key={cx}
                  d={`M${cx - 50},578 Q${cx},492 ${cx + 50},578`}
                  fill="none"
                  stroke={ink}
                  strokeWidth={30}
                  strokeLinecap="round"
                />
              ))}
            {m > 0 && size >= 40 && (
              <Path
                d={`M${512 - w},686 L${512 + w},686 L${512 + w},692 A${w},${ry} 0 0 1 ${512 - w},692 Z`}
                fill={ink}
                fillOpacity={0.72}
              />
            )}
            {mood === 'cheerful' && size >= 40 && (
              <Ellipse cx={512} cy={692 + 0.62 * ry} rx={0.42 * w} ry={0.27 * ry} fill="#FF7E9D" />
            )}
          </Svg>
          {roundEyes && (
            <Animated.View style={[StyleSheet.absoluteFill, { transformOrigin: `50% ${EYE_ORIGIN_Y}` }, blink]}>
              <Svg width={width} height={size} viewBox={VIEWBOX}>
                <Defs>
                  <LinearGradient id={`eye${uid}`} x1="0" y1="0" x2="0.7" y2="1">
                    <Stop offset="0" stopColor="#28436E" />
                    <Stop offset="1" stopColor="#0B1526" />
                  </LinearGradient>
                </Defs>
                {EYES.map((cx) => (
                  <G key={cx}>
                    <Circle cx={cx} cy={555.5} r={55.5} fill={`url(#eye${uid})`} />
                    {mood === 'cheerful' && (
                      <>
                        <Circle cx={cx + 17} cy={536} r={17} fill="#FFFFFF" />
                        <Circle cx={cx - 18} cy={576} r={8} fill="#FFFFFF" fillOpacity={0.85} />
                      </>
                    )}
                  </G>
                ))}
              </Svg>
            </Animated.View>
          )}
        </Animated.View>

        {/* The bubble stays detached at the top-right and moves on its own. */}
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, bubbleStyle]}>
          {mood === 'beaming' && (
            // Violet glow as a native shadow, so it isn't clipped at the glyph's edge.
            <View
              style={{
                position: 'absolute',
                left: ((802.5 - 81.5 - 150) / 750) * width,
                top: ((186.5 - 81.5 - 100) / 800) * size,
                width: (163 / 800) * size,
                height: (163 / 800) * size,
                borderRadius: size,
                backgroundColor: '#7B61FF',
                shadowColor: '#7B61FF',
                shadowOpacity: 0.8,
                shadowRadius: size * 0.08,
                shadowOffset: { width: 0, height: 0 },
              }}
            />
          )}
          <Svg width={width} height={size} viewBox={VIEWBOX}>
            <Defs>
              <LinearGradient id={`dot${uid}`} x1="0" y1="0" x2="0.7" y2="1">
                <Stop offset="0" stopColor={BUBBLE[mood][0]} />
                <Stop offset="1" stopColor={BUBBLE[mood][1]} />
              </LinearGradient>
            </Defs>
            <Circle cx={802.5} cy={186.5} r={81.5} fill={`url(#dot${uid})`} />
          </Svg>
        </Animated.View>
      </View>

      {/* Floor shadow, 1pt under the body. */}
      <Svg width={58} height={7} style={{ marginTop: 1 }}>
        <Defs>
          <RadialGradient id={`floor${uid}`} cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor="rgb(20,101,214)" stopOpacity={0.24} />
            <Stop offset="1" stopColor="rgb(20,101,214)" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={29} cy={3.5} rx={29} ry={3.5} fill={`url(#floor${uid})`} />
      </Svg>
    </View>
  );
}
