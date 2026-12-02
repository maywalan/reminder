import * as Haptics from 'expo-haptics';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text, TextInput } from '@/components/text';
import { BottomSheet } from '@/components/bottom-sheet';
import { PhotoViewer } from '@/components/photo-viewer';
import { CameraIcon, CheckIcon, ChevronRightIcon, LockIcon, PlanIcon, PlusIcon, XIcon } from '@/components/icon';
import { AlarmSoundSheet } from '@/components/alarm-sound-sheet';
import { ALARM_SOUND_LABEL, DEFAULT_ALARM_SOUND, type AlarmSoundId } from '@/constants/alarm-sounds';
import { FreeIconsNote, IconGrid, IconPickerSheet } from '@/components/icon-picker';
import { Tickle } from '@/components/tickle';
import { KeyboardDoneBar } from '@/components/keyboard-done-bar';
import { Toast } from '@/components/toast';
import { DefaultTaskColor, Fonts, Radii, scaledFont, SwatchColorNames, SwatchColors, Typography } from '@/constants/theme';
import { findPastPlans } from '@/utils/countdown';
import { LIVE_LEAD_DEFAULT_MIN, LIVE_LEAD_OPTIONS } from '@/utils/home-feed';
import { countActivePlans, FREE_ACTIVE_PLAN_LIMIT, isPremium } from '@/utils/premium';
import { usePlaceSearch } from '@/hooks/use-place-search';
import { useEffectiveScheme, useTheme } from '@/hooks/use-theme';
import { useToast } from '@/hooks/use-toast';
import { uid, usePlannerStore } from '@/store/use-planner-store';
import { lang, t } from '@/i18n';
import { fmtDate, fmtTime, uses12hTime, weekdayLetterList, weekdayLong } from '@/i18n/format';
import type { StringKey } from '@/i18n/strings';
import { addDaysISO, daysBetween, fromISO, pad, toISO } from '@/utils/dates';
import { toastName } from '@/utils/plans';
import {
  type CustomRepeatConfig,
  customRepeatLabel,
  defaultRepeatUntil,
  generateRepeatOccurrences,
  REPEAT_OPTIONS,
  type RepeatType,
} from '@/utils/repeat';
import type { Plan } from '@/store/types';
import { confirmPlanDelete, confirmPlanSave, seriesEndDate } from '@/utils/repeat-scope';
import { autoIconFor, DEFAULT_PLAN_ICON, iconUsage, planIconDef, recentIcons, suggestIcons, type PlanIconId } from '@/utils/plan-icons';
import { COMMON_TIME_ZONES, deviceTimeZone, listTimeZones, timeZoneCityLabel, timeZoneOffsetLabel } from '@/utils/timezone';

const MAX_PHOTOS = 3;

// Azure leads this screen's own color picker (matches the app's accent + `DefaultTaskColor`) —
// other screens reusing `SwatchColors` (Edit Profile, Today's filter chips) keep the base order.
const COLOR_PICKER_ORDER = [SwatchColors[7], ...SwatchColors.slice(0, 7)];

const ALERT_OPTIONS: { value: string; labelKey: StringKey }[] = [
  { value: 'none', labelKey: 'plan.none' },
  { value: '0', labelKey: 'alert.atTime' },
  { value: '5', labelKey: 'alert.min5' },
  { value: '15', labelKey: 'alert.min15' },
  { value: '30', labelKey: 'alert.min30' },
  { value: '60', labelKey: 'alert.hr1' },
  { value: '120', labelKey: 'alert.hr2' },
  { value: '1440', labelKey: 'alert.day1' },
  { value: '2880', labelKey: 'alert.day2' },
  { value: '10080', labelKey: 'alert.week1' },
];

const LIVE_LEAD_LABELS: Record<(typeof LIVE_LEAD_OPTIONS)[number], StringKey> = {
  15: 'alert.min15',
  30: 'alert.min30',
  60: 'alert.hr1',
  120: 'alert.hr2',
  180: 'alert.hr3',
  360: 'alert.hr6',
};

function liveLeadLabel(minutes: number) {
  return t(LIVE_LEAD_LABELS[minutes as keyof typeof LIVE_LEAD_LABELS] ?? 'alert.hr1');
}

function alertLabel(value: string) {
  return t(ALERT_OPTIONS.find((o) => o.value === value)?.labelKey ?? 'plan.none');
}

/** Row order (Alert / Second Alert / Third Alert) always matches ascending alert value — the
 * smallest unit ("5 minutes before") sits above larger ones ("1 hour before", "1 week before") —
 * regardless of which order the user picked them in. */
function sortAlertsByEarliness(values: string[]) {
  return [...values].sort((a, b) => Number(a) - Number(b));
}

/**
 * A new plan's start: the next whole hour when it's for today (or no day was picked), so a plan
 * added late in the day isn't saved already missed (critique, 2026-10-29; it used to be 9:00 every
 * time). It may roll over to tomorrow. Another day keeps 9:00.
 */
function defaultStart(dateISO: string | undefined) {
  const now = new Date();
  if (dateISO && dateISO !== toISO(now)) return combineDateAndTime(dateISO, '09:00');
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0, 0, 0);
}

/** One hour after `start`, kept on the same day (a 23:00 start ends at 23:59). */
function defaultEnd(start: Date) {
  const end = new Date(start.getTime() + 3_600_000);
  return end.getDate() === start.getDate() ? end : new Date(start.getFullYear(), start.getMonth(), start.getDate(), 23, 59);
}

/** Shared by New Plan's text fields: the bar above the keyboard with a Done that hides it. */
const KEYBOARD_BAR = 'add-plan-keyboard';

function combineDateAndTime(dateISO: string, time: string) {
  const d = fromISO(dateISO);
  const [h, m] = time.split(':').map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

/** New plan's Icon card (design_handoff_tickle_home_timeline, screen 2): the selected icon, its label, "All icons ›", and six suggestions from the title. */
function IconCard({
  icon,
  color,
  groupName,
  suggested,
  onPick,
  onAllIcons,
  premium,
  onLocked,
}: {
  icon: PlanIconId | null;
  color: string;
  groupName?: string;
  suggested: { keyword: string | null; ids: PlanIconId[] };
  onPick: (id: PlanIconId) => void;
  onAllIcons: () => void;
  premium: boolean;
  onLocked: () => void;
}) {
  const theme = useTheme();
  const f = (size: number, weight: 500 | 600 | 700) => ({ fontSize: scaledFont(size), fontWeight: String(weight) as '500', fontFamily: Fonts[weight] });
  const def = planIconDef(icon);
  const colorKey = SwatchColorNames[color];
  const colorName = colorKey ? (lang() === 'en' ? t(colorKey).toLowerCase() : t(colorKey)) : color;
  const label = !def
    ? t('plan.iconNone')
    : groupName
      ? t('plan.iconGroupColour', { icon: t(def.labelKey), group: groupName })
      : t('plan.iconNoGroup', { icon: t(def.labelKey), color: colorName });
  const ink45 = useEffectiveScheme() === 'dark' ? 'rgba(242,245,250,0.45)' : 'rgba(16,32,58,0.45)';

  return (
    <View style={[styles.iconCard, { backgroundColor: theme.surface, borderColor: theme.cardBorder }]}>
      <View style={styles.iconTop}>
        <Pressable onPress={onAllIcons} accessibilityLabel={t('plan.allIcons')}>
          <View pointerEvents="none" style={[styles.iconSelRing, { borderColor: color }]} />
          <View style={[styles.iconSel, { backgroundColor: `${color}1F` }]}>
            {def ? <PlanIcon id={def.id} size={26} color={color} /> : <PlusIcon size={20} color={color} strokeWidth={2.2} />}
          </View>
        </Pressable>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[f(16, 600), { color: theme.text }]}>{t('plan.icon')}</Text>
          <Text numberOfLines={1} style={[f(13, 500), { color: theme.textSecondary }]}>
            {label}
          </Text>
        </View>
        <Pressable onPress={onAllIcons} hitSlop={10} style={styles.allIcons}>
          <Text style={[f(14.5, 600), { color: theme.accentStrong }]}>{t('plan.allIcons')}</Text>
          <ChevronRightIcon size={14} color={theme.accentStrong} strokeWidth={2.2} />
        </Pressable>
      </View>
      <Text style={[f(12, 600), { letterSpacing: 0.8, color: ink45 }]}>
        {suggested.keyword ? t('plan.iconSuggestedFor', { word: lang() === 'en' ? suggested.keyword.toUpperCase() : suggested.keyword }) : t('plan.iconSuggested')}
      </Text>
      <IconGrid ids={suggested.ids} selected={icon} color={color} onPick={onPick} premium={premium} onLocked={onLocked} />
      {!premium && <FreeIconsNote />}
    </View>
  );
}

/** A date shown in the app's own format, styled like iOS's compact picker button. */
/** The range rows' date: always with the year, like iOS Calendar ("Nov 24, 2026" / "24 พ.ย. 2569"). */
function rangeDateLabel(d: Date) {
  return fmtDate(d, { year: true });
}

function DateChip({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  const dark = useEffectiveScheme() === 'dark';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      // iOS's tertiary system fill, so it matches the native time button beside it.
      style={({ pressed }) => [styles.dateChip, { backgroundColor: dark ? 'rgba(118,118,128,0.24)' : 'rgba(118,118,128,0.12)', opacity: pressed ? 0.6 : 1 }]}>
      {/* The app font at row-value size, like "Bangkok" and "5 minutes before" (user, 2026-11-24). */}
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: theme.text, fontSize: Typography.heading, fontWeight: '500' }}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function AddPlanScreen() {
  const theme = useTheme();
  const scheme = useEffectiveScheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id, date: prefillDate } = useLocalSearchParams<{ id?: string; date?: string }>();

  const plans = usePlannerStore((s) => s.plans);
  const addPlan = usePlannerStore((s) => s.addPlan);
  const addPlans = usePlannerStore((s) => s.addPlans);
  const updatePlan = usePlannerStore((s) => s.updatePlan);
  const deletePlan = usePlannerStore((s) => s.deletePlan);
  const deletePlanSeries = usePlannerStore((s) => s.deletePlanSeries);
  const updatePlanSeries = usePlannerStore((s) => s.updatePlanSeries);
  const duplicatePlan = usePlannerStore((s) => s.duplicatePlan);
  const setPendingSaveToast = usePlannerStore((s) => s.setPendingSaveToast);
  const groups = usePlannerStore((s) => s.groups);
  const pendingGroupPick = usePlannerStore((s) => s.pendingGroupPick);
  const setPendingGroupPick = usePlannerStore((s) => s.setPendingGroupPick);
  const premium = usePlannerStore((s) => isPremium(s.mockSubscriptionState));

  const editing = useMemo(() => plans.find((p) => p.id === id), [plans, id]);
  // Free tier caps active plans; a new plan past the cap (or a duplicate that would push past it)
  // goes to the paywall instead. The form stays mounted underneath, so nothing typed is lost.
  const activePlanCount = useMemo(() => countActivePlans(plans), [plans]);
  const atPlanLimit = !premium && !editing && activePlanCount >= FREE_ACTIVE_PLAN_LIMIT;

  // Title suggestions: every distinct past-plan name (any plan whose date has already passed,
  // completed or not), ranked most-frequent first. Only surfaced once the user starts typing and
  // their input partially matches a past title — this is a typeahead, not a list shown up front.
  // Each entry also carries the time/color/alerts of its most-recent occurrence (findPastPlans
  // returns most-recent-first, so the first match seen per title wins that role) so picking a
  // suggestion can prefill those fields too, not just the name.
  const hiddenTitles = usePlannerStore((s) => s.hiddenTitleSuggestions);
  const hideTitleSuggestion = usePlannerStore((s) => s.hideTitleSuggestion);
  const pastTitleFrequency = useMemo(() => {
    const counts = new Map<string, { label: string; count: number; time: string; color: string; alerts: string[] }>();
    for (const p of findPastPlans(plans, Infinity)) {
      const key = p.name.trim().toLowerCase();
      if (!key) continue;
      const existing = counts.get(key);
      if (existing) existing.count += 1;
      else counts.set(key, { label: p.name.trim(), count: 1, time: p.time, color: p.color, alerts: p.alerts });
    }
    return [...counts.values()].sort((a, b) => b.count - a.count);
  }, [plans]);

  const [name, setName] = useState(editing?.name ?? '');
  const [titleFocused, setTitleFocused] = useState(false);
  const titleSuggestions = useMemo(() => {
    const query = name.trim().toLowerCase();
    if (!query) return [];
    return pastTitleFrequency
      .filter((t) => {
        const label = t.label.toLowerCase();
        return label !== query && label.includes(query) && !hiddenTitles.includes(label);
      })
      .slice(0, 6);
  }, [pastTitleFrequency, name, hiddenTitles]);
  const [dateTime, setDateTime] = useState(() => (editing ? combineDateAndTime(editing.date, editing.time) : defaultStart(prefillDate)));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [allDay, setAllDay] = useState(editing?.allDay ?? false);
  const [timeMode, setTimeMode] = useState<'specific' | 'range'>(editing?.endTime ? 'range' : 'specific');
  const [endDateTime, setEndDateTime] = useState(() =>
    editing ? combineDateAndTime(editing.endDate ?? editing.date, editing.endTime ?? editing.time) : defaultEnd(defaultStart(prefillDate))
  );
  const [showEndTimePicker, setShowEndTimePicker] = useState(false);
  const [color, setColor] = useState(editing?.color ?? DefaultTaskColor);
  const [groupId, setGroupId] = useState<string | null>(editing?.groupId ?? null);
  const group = groups.find((g) => g.id === groupId);
  const [live, setLive] = useState(editing?.live ?? false);
  // Picked icon; unset means the title's suggestion is used (and shown as selected).
  const [icon, setIcon] = useState<string | undefined>(editing?.icon);
  const [iconSheetOpen, setIconSheetOpen] = useState(false);
  // On Free only Run/People/Work are picked from the title (user, 2026-11-23).
  const autoIcon = autoIconFor(name, premium);
  // Nothing picked and nothing in the title: Tickle (user, 2026-12-02).
  const shownIcon = planIconDef(icon)?.id ?? autoIcon ?? DEFAULT_PLAN_ICON;
  // Counts from saved plans only (this plan excluded). A pick counts once the plan is saved — counting it
  // live reordered the Suggested/RECENT rows under the user's finger, so a tapped chip seemed to jump
  // away and couldn't be chosen (bug, 2026-10-19).
  const usage = useMemo(() => iconUsage(plans.filter((p) => p.id !== editing?.id)), [plans, editing?.id]);
  const suggested = useMemo(() => suggestIcons(name, usage, icon, 6, premium), [name, usage, icon, premium]);
  // Sorted earliest-first (see sortAlertsByEarliness) so row position always matches how far
  // ahead of the plan each alert fires, regardless of the order they were picked in. A brand-new
  // plan (and any plan saved before it had alerts) defaults to a single 5-minutes-before alert.
  const [alerts, setAlerts] = useState<string[]>(() =>
    sortAlertsByEarliness(editing?.alerts?.length ? editing.alerts : ['5'])
  );
  const [alertSlot, setAlertSlot] = useState<1 | 2 | 3 | null>(null);
  const [liveLead, setLiveLead] = useState<number>(editing?.liveLeadMinutes ?? LIVE_LEAD_DEFAULT_MIN);
  const [liveLeadOpen, setLiveLeadOpen] = useState(false);
  const [alarm, setAlarm] = useState(editing?.alarm ?? false);
  const [alarmSound, setAlarmSound] = useState<AlarmSoundId>(editing?.alarmSound ?? DEFAULT_ALARM_SOUND);
  const [alarmSoundOpen, setAlarmSoundOpen] = useState(false);
  const [repeatType, setRepeatType] = useState<RepeatType>('none');
  const [repeatOpen, setRepeatOpen] = useState(false);
  const [repeatUntil, setRepeatUntil] = useState<Date | null>(null);
  const [showRepeatUntilPicker, setShowRepeatUntilPicker] = useState(false);
  const [customRepeatOpen, setCustomRepeatOpen] = useState(false);
  const [customRepeat, setCustomRepeat] = useState<CustomRepeatConfig>({ interval: 1, unit: 'week', weekdays: [] });
  const [timezone, setTimezone] = useState(editing?.timezone ?? deviceTimeZone());
  const [timeZoneOpen, setTimeZoneOpen] = useState(false);
  const [timeZoneQuery, setTimeZoneQuery] = useState('');
  const [notes, setNotes] = useState(editing?.notes ?? '');
  const [location, setLocation] = useState(editing?.location ?? '');
  const [locationFocused, setLocationFocused] = useState(false);
  const [photoUris, setPhotoUris] = useState<string[]>(editing?.photoUris ?? []);
  const [error, setError] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  // iOS date rows show the app's own date label and open the picker in a sheet: the compact picker
  // printed the phone calendar's "10/29/2569 BE" in English (critique, 2026-10-29).
  const [dateSheet, setDateSheet] = useState<'date' | 'endDate' | 'repeatUntil' | null>(null);
  // Times work the same way (2026-11-11): the native compact time button reserved width for AM/PM and
  // centred "00:00" inside it, so it never lined up under its label. Own chip + spinner sheet instead.
  const [timeSheet, setTimeSheet] = useState<'single' | 'start' | 'end' | null>(null);

  const { suggestions: placeSuggestions, loading: placesLoading } = usePlaceSearch(location);
  const filteredTimeZones = useMemo(() => {
    const q = timeZoneQuery.trim().toLowerCase();
    if (!q) return COMMON_TIME_ZONES;
    return listTimeZones().filter((tz) => tz.toLowerCase().includes(q.replace(/\s+/g, '_')) || timeZoneCityLabel(tz).toLowerCase().includes(q));
  }, [timeZoneQuery]);
  const { toastMessage, toastKind, showToast } = useToast();

  // Back from Create Group (pushed on top of this form, so every field here is still as the user
  // left it): take the group it picked or created, and adopt its color.
  useFocusEffect(
    useCallback(() => {
      if (!pendingGroupPick) return;
      const picked = usePlannerStore.getState().groups.find((g) => g.id === pendingGroupPick);
      if (picked) {
        setGroupId(picked.id);
        setColor(picked.color);
      }
      setPendingGroupPick(null);
    }, [pendingGroupPick, setPendingGroupPick])
  );

  const openCreateGroup = () => router.push({ pathname: '/create-group', params: { from: 'plan' } });

  // The year only when it isn't this one, so the chip stays on one line in the half-width column.
  const dateLabel = fmtDate(dateTime, { weekday: 'short', year: dateTime.getFullYear() !== new Date().getFullYear() });
  // The time picker follows the phone's 12/24-hour setting like the rest of the app (en-US forced 12h).
  const pickerLocale = lang() === 'th' ? 'th-TH' : uses12hTime() ? 'en-US' : 'en-GB';
  const timeLabel = fmtTime(`${pad(dateTime.getHours())}:${pad(dateTime.getMinutes())}`);
  const endTimeLabel = fmtTime(`${pad(endDateTime.getHours())}:${pad(endDateTime.getMinutes())}`);

  function onChangeDate(event: { type: string }, selected?: Date) {
    if (Platform.OS === 'android') setShowDatePicker(false);
    if (!selected || event.type === 'dismissed') return;
    // A range keeps its length: moving the start day moves the end day with it (2026-11-24).
    const shift = daysBetween(toISO(dateTime), toISO(selected));
    setDateTime((prev) => {
      const next = new Date(prev);
      next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
      return next;
    });
    if (shift)
      setEndDateTime((prev) => {
        const next = new Date(prev);
        next.setDate(next.getDate() + shift);
        return next;
      });
  }

  function onChangeEndDate(event: { type: string }, selected?: Date) {
    if (!selected || event.type === 'dismissed') return;
    setEndDateTime((prev) => {
      const next = new Date(prev);
      next.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
      return next;
    });
  }

  function onChangeTime(event: { type: string }, selected?: Date) {
    if (Platform.OS === 'android') setShowTimePicker(false);
    if (!selected || event.type === 'dismissed') return;
    setDateTime((prev) => {
      const next = new Date(prev);
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
      return next;
    });
  }

  function onChangeEndTime(event: { type: string }, selected?: Date) {
    if (Platform.OS === 'android') setShowEndTimePicker(false);
    if (!selected || event.type === 'dismissed') return;
    setEndDateTime((prev) => {
      const next = new Date(prev);
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
      return next;
    });
  }

  function onChangeRepeatUntil(event: { type: string }, selected?: Date) {
    if (Platform.OS === 'android') setShowRepeatUntilPicker(false);
    if (!selected || event.type === 'dismissed') return;
    setRepeatUntil(selected);
  }

  function handleSave() {
    if (!name.trim()) {
      setError(true);
      showToast(t('plan.nameRequired'), 'error');
      return;
    }
    if (atPlanLimit) {
      router.push('/paywall');
      return;
    }
    const date = toISO(dateTime);
    const time = `${pad(dateTime.getHours())}:${pad(dateTime.getMinutes())}`;
    const isRange = !allDay && timeMode === 'range';
    const endTime = isRange ? `${pad(endDateTime.getHours())}:${pad(endDateTime.getMinutes())}` : undefined;
    // A range may end on a later day; same-day ranges leave endDate unset (2026-11-24).
    const endDate = isRange && toISO(endDateTime) > date ? toISO(endDateTime) : undefined;
    if (isRange && endDateTime.getTime() <= dateTime.getTime()) {
      showToast(t('plan.endBeforeStart'), 'error');
      return;
    }
    const common = {
      name: name.trim(),
      color,
      groupId,
      live,
      liveLeadMinutes: liveLead,
      // All-day plans have no moment to ring at, so the alarm only sticks to timed plans.
      alarm: alarm && !allDay ? true : undefined,
      alarmSound: alarm && !allDay ? alarmSound : undefined,
      alerts,
      icon,
      notes: notes.trim() || undefined,
      location: location.trim() || undefined,
      photoUris,
      endTime,
      endDate,
      allDay,
      timezone,
    };
    if (editing) {
      // A repeating plan asks whether the edit covers just this occurrence or every later one too.
      confirmPlanSave(
        plans,
        editing,
        () => {
          updatePlan(editing.id, { ...common, date, time });
          router.back();
        },
        () => {
          updatePlanSeries(editing.id, { ...common, date, time });
          router.back();
        }
      );
      return;
    } else if (repeatType !== 'none' && repeatUntil) {
      const occurrences = generateRepeatOccurrences(
        date,
        time,
        repeatType,
        toISO(repeatUntil),
        repeatType === 'custom' ? customRepeat : undefined
      );
      const repeatId = uid();
      // Each occurrence ends the same number of days after it starts.
      const span = endDate ? daysBetween(date, endDate) : 0;
      addPlans(occurrences.map((o) => ({ ...common, date: o.date, time: o.time, endDate: span ? addDaysISO(o.date, span) : undefined, repeatType, repeatId })));
    } else {
      addPlan({ ...common, date, time, repeatType: 'none' });
    }
    // Today's screen only lists today's plans, so a plan saved for another day won't visibly
    // appear there — without this, saving one looks like it silently failed. Today picks this
    // up on focus and surfaces it as a toast (see index.tsx).
    if (!editing && date !== toISO(new Date())) {
      setPendingSaveToast(t('plan.savedFor', { name: toastName(name.trim()), date: fmtDate(dateTime) }));
    }
    router.back();
  }

  // Confirms like swipe-to-delete; a repeating plan offers this occurrence only or all future ones.
  function handleDelete() {
    if (!editing) return;
    confirmPlanDelete(
      plans,
      editing,
      () => {
        deletePlan(editing.id);
        router.back();
      },
      () => {
        deletePlanSeries(editing.id);
        router.back();
      }
    );
  }

  /** "Repeats every day until 27 Nov. …" for an occurrence of a repeating series. */
  function repeatSummary(plan: Plan) {
    const date = fmtDate(fromISO(seriesEndDate(plans, plan)));
    const opt = plan.repeatType && plan.repeatType !== 'custom' ? REPEAT_OPTIONS.find((o) => o.value === plan.repeatType) : undefined;
    if (!opt || opt.value === 'none') return t('plan.repeatsUntil', { date });
    const rule = t(opt.labelKey);
    return t('plan.repeatsRuleUntil', { rule: lang() === 'th' ? rule : rule.charAt(0).toLowerCase() + rule.slice(1), date });
  }

  function handleDuplicate() {
    if (!editing) return;
    const copy = { ...editing, id: 'duplicate', completed: false, repeatId: undefined };
    if (!premium && countActivePlans([...plans, copy]) > FREE_ACTIVE_PLAN_LIMIT) {
      router.push('/paywall');
      return;
    }
    duplicatePlan(editing.id);
    router.back();
  }

  async function handlePickPhoto() {
    // No photo-library permission request: the system picker (PHPicker) runs out of process and
    // only hands back what the user picks, so it needs none — and asking first meant a user who'd
    // once tapped "Don't Allow" could never open it again.
    const remaining = MAX_PHOTOS - photoUris.length;
    if (remaining <= 0) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      allowsMultipleSelection: true,
      selectionLimit: remaining,
      // Full screen, not a sheet: this screen is itself a sheet, and the picker stacked as a second
      // sheet on top of it didn't take taps on its Add button (iOS 18).
      presentationStyle: ImagePicker.UIImagePickerPresentationStyle.FULL_SCREEN,
    });
    if (!result.canceled) {
      setPhotoUris((prev) => [...prev, ...result.assets.map((a) => a.uri)].slice(0, MAX_PHOTOS));
    }
  }

  function removePhoto(uri: string) {
    setPhotoUris((prev) => prev.filter((p) => p !== uri));
  }

  function selectAlert(value: string) {
    if (alertSlot === null) return;
    const rowIndex = alertSlot - 1;
    setAlerts((prev) => {
      const next = [...prev];
      if (rowIndex < next.length) {
        // Editing a row that already has a value.
        if (value === 'none') next.splice(rowIndex, 1);
        else next[rowIndex] = value;
      } else if (value !== 'none') {
        // The row being edited is the next open slot -- add a new alert.
        next.push(value);
      }
      return sortAlertsByEarliness(next);
    });
    setAlertSlot(null);
  }

  function removeAlert(rowIndex: number) {
    setAlerts((prev) => prev.filter((_, i) => i !== rowIndex));
  }

  /** An alert row in the time card; the next empty slot shows as "None" so another alert can be added. */
  function alertRow(rowIndex: number) {
    if (rowIndex > alerts.length) return null;
    const value = alerts[rowIndex] as string | undefined;
    const label = t(rowIndex === 0 ? 'plan.alert1' : rowIndex === 1 ? 'plan.alert2' : 'plan.alert3');
    return (
      <Pressable
        key={rowIndex}
        onPress={() => setAlertSlot((rowIndex + 1) as 1 | 2 | 3)}
        style={[styles.fieldRow, styles.fieldBorder, { borderColor: theme.divider }]}>
        <Text style={[styles.rowTitle, { color: theme.text }]}>{label}</Text>
        <Text style={[styles.rowValue, { color: value ? theme.textSecondary : theme.textTertiary }]}>{value ? alertLabel(value) : t('plan.none')}</Text>
        {rowIndex > 0 && value && (
          <Pressable onPress={() => removeAlert(rowIndex)} hitSlop={8} style={styles.removeAlertBtn}>
            <XIcon size={14} color={theme.textTertiary} strokeWidth={2.2} />
          </Pressable>
        )}
        <ChevronRightIcon size={16} color={theme.textTertiary} strokeWidth={2} />
      </Pressable>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.bg, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }]}>
      <View style={styles.head}>
        <View style={styles.headSide}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <Text style={{ color: theme.textSecondary, fontSize: Typography.heading, fontWeight: '600' }}>{t('common.cancel')}</Text>
          </Pressable>
        </View>
        <Text style={{ color: theme.text, fontSize: Typography.title, fontWeight: '800' }}>{editing ? t('plan.edit') : t('plan.new')}</Text>
        <View style={[styles.headSide, styles.headSideEnd]}>
          <Pressable onPress={handleSave} hitSlop={8}>
            <Text style={{ color: theme.accent, fontSize: Typography.heading, fontWeight: '700' }}>{t('common.save')}</Text>
          </Pressable>
        </View>
      </View>

      {/* "handled": tapping a suggestion (or its ×) works first time instead of only closing the keyboard. */}
      {/* Before the form: Title auto-focuses on open, and iOS only attaches a bar that already exists. */}
      <KeyboardDoneBar id={KEYBOARD_BAR} />
      <ScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider }]}>
          <View style={styles.field}>
            <TextInput
              value={name}
              onChangeText={(text) => {
                setName(text);
                setError(false);
                // The keyboard stays up after picking a suggestion, so typing again brings the list back.
                setTitleFocused(true);
              }}
              onFocus={() => setTitleFocused(true)}
              onBlur={() => setTimeout(() => setTitleFocused(false), 150)}
              placeholder={t('plan.title')}
              autoFocus={!editing}
              returnKeyType="done"
              inputAccessoryViewID={KEYBOARD_BAR}
              placeholderTextColor={theme.textTertiary}
              style={[styles.input, { color: theme.text, borderColor: error ? theme.danger : 'transparent' }]}
            />
          </View>
          {titleFocused &&
            titleSuggestions.map((s) => (
              <Pressable
                key={s.label.toLowerCase()}
                onPress={() => {
                  setName(s.label);
                  setError(false);
                  setColor(s.color);
                  if (s.alerts.length) setAlerts(sortAlertsByEarliness(s.alerts));
                  setDateTime((d) => combineDateAndTime(toISO(d), s.time));
                  setTitleFocused(false);
                }}
                style={[styles.sheetRow, styles.fieldBorder, { borderColor: theme.divider, backgroundColor: theme.surface2 }]}>
                <Text style={[styles.sheetRowLabel, { color: theme.text, flex: 1 }]} numberOfLines={1}>
                  {s.label}
                </Text>
                {/* Remove a past title from these suggestions (tester feedback, 2026-11-14). Plans keep their names. */}
                <Pressable
                  onPress={() => {
                    Haptics.selectionAsync().catch(() => {});
                    hideTitleSuggestion(s.label);
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={t('plan.removeSuggestion', { title: s.label })}
                  style={({ pressed }) => [styles.suggestionRemove, { backgroundColor: theme.divider, opacity: pressed ? 0.5 : 1 }]}>
                  <XIcon size={10} color={theme.textSecondary} strokeWidth={2.6} />
                </Pressable>
              </Pressable>
            ))}
          <View style={[styles.field, styles.fieldBorder, { borderColor: theme.divider }]}>
            <TextInput
              value={location}
              onChangeText={setLocation}
              onFocus={() => setLocationFocused(true)}
              onBlur={() => setTimeout(() => setLocationFocused(false), 150)}
              placeholder={t('plan.location')}
              returnKeyType="done"
              inputAccessoryViewID={KEYBOARD_BAR}
              placeholderTextColor={theme.textTertiary}
              style={[styles.input, { color: theme.text, borderColor: 'transparent' }]}
            />
          </View>
          {locationFocused && placesLoading && (
            <View style={[styles.field, styles.fieldBorder, { borderColor: theme.divider, alignItems: 'center' }]}>
              <ActivityIndicator size="small" color={theme.textTertiary} />
            </View>
          )}
          {locationFocused &&
            !placesLoading &&
            placeSuggestions.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => {
                  setLocation(s.secondaryText ? `${s.primaryText}, ${s.secondaryText}` : s.primaryText);
                  setLocationFocused(false);
                }}
                style={[styles.sheetRow, styles.fieldBorder, { borderColor: theme.divider, backgroundColor: theme.surface2 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sheetRowLabel, { color: theme.text }]} numberOfLines={1}>
                    {s.primaryText}
                  </Text>
                  {!!s.secondaryText && (
                    <Text style={{ color: theme.textTertiary, fontSize: Typography.body, marginTop: 1 }} numberOfLines={1}>
                      {s.secondaryText}
                    </Text>
                  )}
                </View>
              </Pressable>
            ))}
        </View>

        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider }]}>
          <Pressable onPress={openCreateGroup} style={styles.fieldRow}>
            <Text style={{ color: theme.text, fontSize: Typography.heading, fontWeight: '600' }}>{t('plan.group')}</Text>
            {group ? (
              <>
                <View style={styles.groupValue}>
                  <View style={[styles.groupDot, { backgroundColor: group.color }]} />
                  <Text style={{ color: theme.text, fontSize: Typography.heading, fontWeight: '600', flexShrink: 1 }} numberOfLines={1}>
                    {group.name}
                  </Text>
                </View>
                <Pressable onPress={() => setGroupId(null)} hitSlop={8} style={styles.removeAlertBtn}>
                  <XIcon size={14} color={theme.textTertiary} strokeWidth={2.2} />
                </Pressable>
              </>
            ) : (
              <>
                <Text style={{ flex: 1, textAlign: 'right', color: theme.textTertiary, fontSize: Typography.heading }}>{t('plan.noGroup')}</Text>
                <View style={[styles.createGroupBtn, { backgroundColor: theme.accentSoft }]}>
                  <PlusIcon size={12} color={theme.accentStrong} strokeWidth={2.6} />
                  <Text style={{ color: theme.accentStrong, fontSize: Typography.body, fontWeight: '700' }}>{t('plan.createGroup')}</Text>
                </View>
              </>
            )}
          </Pressable>
        </View>

        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider }]}>
          {/* One choice for the kind of time (critique, 2026-10-29: a Specific/Range segment plus a separate All Day switch). */}
          <View style={styles.field}>
            <View style={styles.segmentRow} accessibilityRole="radiogroup">
              {(
                [
                  { key: 'specific', label: t('plan.specificTime') },
                  { key: 'range', label: t('plan.timeRange') },
                  { key: 'allDay', label: t('plan.allDay') },
                ] as const
              ).map((o) => {
                const on = (allDay ? 'allDay' : timeMode) === o.key;
                return (
                  <Pressable
                    key={o.key}
                    onPress={() => {
                      setAllDay(o.key === 'allDay');
                      if (o.key !== 'allDay') setTimeMode(o.key);
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    style={[styles.segment, { backgroundColor: on ? theme.accentFill : theme.surface2, borderColor: theme.divider }]}>
                    <Text numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: on ? theme.onAccent : theme.text, fontSize: Typography.body, fontWeight: '700' }}>
                      {o.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {allDay ? (
            <View style={[styles.field, styles.fieldBorder, { borderColor: theme.divider }]}>
              <Text style={[styles.label, { color: theme.textTertiary }]}>{t('plan.date')}</Text>
              {Platform.OS === 'ios' ? (
                <DateChip label={dateLabel} onPress={() => setDateSheet('date')} />
              ) : (
                <Pressable onPress={() => setShowDatePicker(true)}>
                  <Text style={[styles.input, { color: theme.text, borderColor: 'transparent' }]}>{dateLabel}</Text>
                </Pressable>
              )}
            </View>
          ) : timeMode === 'specific' ? (
            <View style={[styles.timeRangeRow, styles.fieldBorder, { borderColor: theme.divider }]}>
              <View style={styles.timeRangeCol}>
                <Text style={[styles.label, { color: theme.textTertiary }]}>{t('plan.date')}</Text>
                {Platform.OS === 'ios' ? (
                  <DateChip label={dateLabel} onPress={() => setDateSheet('date')} />
                ) : (
                  <Pressable onPress={() => setShowDatePicker(true)}>
                    <Text style={[styles.input, { color: theme.text, borderColor: 'transparent' }]}>{dateLabel}</Text>
                  </Pressable>
                )}
              </View>
              <View style={[styles.timeRangeCol, styles.timeRangeColBorder, { borderColor: theme.divider }]}>
                <Text style={[styles.label, { color: theme.textTertiary }]}>{t('plan.time')}</Text>
                {Platform.OS === 'ios' ? (
                  <DateChip label={timeLabel} onPress={() => setTimeSheet('single')} />
                ) : (
                  <Pressable onPress={() => setShowTimePicker(true)}>
                    <Text style={[styles.input, { color: theme.text, borderColor: 'transparent' }]}>{timeLabel}</Text>
                  </Pressable>
                )}
              </View>
            </View>
          ) : (
            <>
              {/* Starts / Ends rows like iOS Calendar: label left, date + time chips right (user mock-up, 2026-11-24). */}
              {(
                [
                  { key: 'start', label: t('plan.starts'), date: rangeDateLabel(dateTime), time: timeLabel, onDate: () => setDateSheet('date'), onTime: () => setTimeSheet('start'), androidTime: () => setShowTimePicker(true) },
                  { key: 'end', label: t('plan.ends'), date: rangeDateLabel(endDateTime), time: endTimeLabel, onDate: () => setDateSheet('endDate'), onTime: () => setTimeSheet('end'), androidTime: () => setShowEndTimePicker(true) },
                ] as const
              ).map((r) => (
                <View key={r.key} style={[styles.fieldRow, styles.fieldBorder, { borderColor: theme.divider, paddingVertical: 9 }]}>
                  <Text style={[styles.label, { color: theme.textTertiary, flex: 1, marginBottom: 0 }]}>{r.label}</Text>
                  <DateChip label={r.date} onPress={r.onDate} />
                  <View style={[styles.chipDivider, { backgroundColor: theme.divider }]} />
                  {Platform.OS === 'ios' ? <DateChip label={r.time} onPress={r.onTime} /> : <DateChip label={r.time} onPress={r.androidTime} />}
                </View>
              ))}
            </>
          )}

          <Pressable onPress={() => setTimeZoneOpen(true)} style={[styles.fieldRow, styles.fieldBorder, { borderColor: theme.divider }]}>
            <Text style={[styles.rowTitle, { color: theme.text }]}>{t('plan.timeZone')}</Text>
            <Text style={[styles.rowValue, { color: theme.textSecondary }]} numberOfLines={1}>
              {timeZoneCityLabel(timezone)}
            </Text>
            <ChevronRightIcon size={16} color={theme.textTertiary} strokeWidth={2} />
          </Pressable>

          {!editing && (
            <>
              {/* Inline like the Alert and Time Zone rows (critique, 2026-10-29: Repeat was stacked). */}
              <Pressable onPress={() => setRepeatOpen(true)} style={[styles.fieldRow, styles.fieldBorder, { borderColor: theme.divider }]}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>{t('plan.repeat')}</Text>
                <Text style={[styles.rowValue, { color: repeatType === 'none' ? theme.textTertiary : theme.textSecondary }]} numberOfLines={1}>
                  {repeatType === 'custom' ? customRepeatLabel(customRepeat) : t(REPEAT_OPTIONS.find((o) => o.value === repeatType)?.labelKey ?? 'repeat.none')}
                </Text>
                <ChevronRightIcon size={16} color={theme.textTertiary} strokeWidth={2} />
              </Pressable>
              {repeatType !== 'none' && (
                <View style={[styles.fieldRow, styles.fieldBorder, { borderColor: theme.divider }]}>
                  <Text style={[styles.rowTitle, { color: theme.text }]}>{t('plan.repeatUntil')}</Text>
                  <DateChip
                    label={fmtDate(repeatUntil ?? dateTime, { year: true })}
                    onPress={() => (Platform.OS === 'ios' ? setDateSheet('repeatUntil') : setShowRepeatUntilPicker(true))}
                  />
                </View>
              )}
            </>
          )}

          {[0, 1, 2].map((i) => alertRow(i))}

          {!allDay && (
            <View style={[styles.fieldRow, styles.fieldBorder, { borderColor: theme.divider }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>{t('plan.alarm')}</Text>
                <Text style={{ color: theme.textTertiary, fontSize: Typography.caption, marginTop: 2 }}>
                  {t(timeMode === 'range' ? 'plan.alarmSubRange' : 'plan.alarmSub')}
                </Text>
              </View>
              <Switch value={alarm} onValueChange={setAlarm} trackColor={{ true: theme.success }} accessibilityLabel={t('plan.alarm')} />
            </View>
          )}
          {!allDay && alarm && (
            <Pressable
              onPress={() => setAlarmSoundOpen(true)}
              style={[styles.fieldRow, styles.fieldBorder, { borderColor: theme.divider }]}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>{t('plan.alarmSound')}</Text>
              <Text style={[styles.rowValue, { color: theme.textSecondary }]}>{t(ALARM_SOUND_LABEL[alarmSound])}</Text>
              <ChevronRightIcon size={16} color={theme.textTertiary} strokeWidth={2} />
            </Pressable>
          )}
        </View>

        <IconCard
          icon={shownIcon}
          color={color}
          groupName={group?.name}
          suggested={suggested}
          onPick={(id) => setIcon(id)}
          onAllIcons={() => setIconSheetOpen(true)}
          premium={premium}
          onLocked={() => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
            router.push('/paywall');
          }}
        />

        {editing && (
          <Text style={[styles.footnote, { color: theme.textTertiary }]}>
            {editing.repeatId ? repeatSummary(editing) : t('plan.repeatEditNote')}
          </Text>
        )}

        {Platform.OS === 'android' && showDatePicker && (
          <DateTimePicker value={dateTime} mode="date" display="default" onChange={onChangeDate} />
        )}
        {Platform.OS === 'android' && showTimePicker && (
          <DateTimePicker value={dateTime} mode="time" display="default" is24Hour={!uses12hTime()} onChange={onChangeTime} />
        )}
        {Platform.OS === 'android' && showEndTimePicker && (
          <DateTimePicker value={endDateTime} mode="time" display="default" is24Hour={!uses12hTime()} onChange={onChangeEndTime} />
        )}
        {Platform.OS === 'android' && showRepeatUntilPicker && (
          <DateTimePicker
            value={repeatUntil ?? dateTime}
            mode="date"
            display="default"
            minimumDate={dateTime}
            onChange={onChangeRepeatUntil}
          />
        )}

        <View style={[styles.group, styles.liveActivityGroup, { backgroundColor: theme.surface, borderColor: theme.accentBorder, shadowColor: theme.accent }]}>
          <View style={[styles.fieldRow, styles.liveActivityRow]}>
            <Tickle size={46} mood="live" bubbleMotion="hop" animated />
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.text, fontSize: Typography.heading, fontWeight: '600' }}>{t('plan.liveActivity')}</Text>
              <Text style={{ color: theme.textSecondary, fontSize: Typography.body, marginTop: 2 }}>
                {t('plan.liveActivitySub')}
              </Text>
            </View>
            <Switch value={live} onValueChange={setLive} trackColor={{ true: theme.success }} />
          </View>
          {live && (
            <>
              <Pressable
                onPress={() => setLiveLeadOpen(true)}
                style={[styles.fieldRow, styles.fieldBorder, { borderColor: theme.divider }]}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>{t('plan.liveLead')}</Text>
                <Text style={[styles.rowValue, { color: theme.textSecondary }]}>{liveLeadLabel(liveLead)}</Text>
                <ChevronRightIcon size={16} color={theme.textTertiary} strokeWidth={2} />
              </Pressable>
              <Text style={{ color: theme.textTertiary, fontSize: Typography.caption, paddingHorizontal: 14, paddingBottom: 12 }}>
                {t('plan.liveActivityNote')}
              </Text>
            </>
          )}
        </View>

        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider }]}>
          <Text style={[styles.label, { color: theme.textTertiary, paddingHorizontal: 14, paddingTop: 12 }]}>{t('plan.colors')}</Text>
          <View style={styles.swatchRow}>
            {COLOR_PICKER_ORDER.map((c) => (
              <Pressable
                key={c}
                onPress={() => setColor(c)}
                accessibilityRole="radio"
                accessibilityLabel={t(SwatchColorNames[c] ?? 'color.other')}
                accessibilityState={{ selected: c === color }}
                style={[styles.swatch, { backgroundColor: c, borderColor: c === color ? theme.text : 'transparent' }]}>
                {c === color && <CheckIcon size={14} color="#fff" strokeWidth={3} />}
              </Pressable>
            ))}
          </View>
        </View>

        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider }]}>
          <View style={styles.labelRow}>
            <Text style={[styles.label, { color: theme.textTertiary, marginBottom: 0 }]}>{t('plan.photos')}</Text>
            {photoUris.length > 0 && (
              <Text style={{ color: theme.textTertiary, fontSize: Typography.body }}>
                {t('common.of', { n: photoUris.length, total: MAX_PHOTOS })}
              </Text>
            )}
          </View>
          <View style={styles.photoRow}>
            {photoUris.map((uri) => (
              <View key={uri} style={styles.photoThumbWrap}>
                <Pressable onPress={() => setPreviewIndex(photoUris.indexOf(uri))} accessibilityLabel={t('plan.previewPhoto')}>
                  <Image source={{ uri }} style={styles.photoThumb} />
                </Pressable>
                <Pressable onPress={() => removePhoto(uri)} style={styles.photoRemoveDot}>
                  <Text style={{ color: '#fff', fontSize: 13, fontWeight: '800', lineHeight: 16 }}>×</Text>
                </Pressable>
              </View>
            ))}
            {photoUris.length < MAX_PHOTOS && (
              <Pressable onPress={handlePickPhoto} style={[styles.photoPicker, { borderColor: theme.dividerStrong }]}>
                <CameraIcon size={18} color={theme.textTertiary} strokeWidth={1.8} />
                <Text style={{ color: theme.textSecondary, fontSize: Typography.label, fontWeight: '600', marginTop: 4 }}>{t('plan.addPhoto')}</Text>
              </Pressable>
            )}
          </View>
        </View>

        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider }]}>
          <View style={styles.field}>
            <Text style={[styles.label, { color: theme.textTertiary }]}>{t('plan.details')}</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder={t('plan.notesPlaceholder')}
              inputAccessoryViewID={KEYBOARD_BAR}
              placeholderTextColor={theme.textTertiary}
              multiline
              style={[styles.input, styles.notesInput, { color: theme.text, borderColor: 'transparent' }]}
            />
          </View>
        </View>

        {/* The bottom Save plan button is gone (top Save only), so the limit card says why Save opens the paywall. */}
        {atPlanLimit && (
          <Pressable
            onPress={() => router.push('/paywall')}
            style={[styles.limitRow, { backgroundColor: theme.surface, borderColor: theme.divider }]}>
            <View style={[styles.limitIcon, { backgroundColor: theme.accentSoft }]}>
              <LockIcon size={17} color={theme.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: theme.text, fontSize: Typography.heading, fontWeight: '700' }}>
                {t('plan.limitTitle', { limit: FREE_ACTIVE_PLAN_LIMIT })}
              </Text>
              <Text style={{ color: theme.textSecondary, fontSize: Typography.body, fontWeight: '500', marginTop: 2 }}>
                {t('plan.limitSub')}
              </Text>
            </View>
            <ChevronRightIcon size={14} color={theme.textTertiary} strokeWidth={2.4} />
          </Pressable>
        )}


        {editing ? (
          <>
            <Pressable onPress={handleDuplicate} style={[styles.deleteBtn, { backgroundColor: theme.surface, borderColor: theme.divider, borderWidth: 1, marginBottom: 10, marginTop: 4 }]}>
              <Text style={{ color: theme.accent, fontSize: Typography.heading, fontWeight: '700' }}>{t('plan.duplicate')}</Text>
            </Pressable>
          </>
        ) : null}

        {editing && (
          <Pressable onPress={handleDelete} style={[styles.deleteBtn, { backgroundColor: theme.dangerSoft }]}>
            <Text style={{ color: theme.danger, fontSize: Typography.heading, fontWeight: '700' }}>{t('plan.delete')}</Text>
          </Pressable>
        )}
      </ScrollView>

      <Toast message={toastMessage} kind={toastKind} />

      <BottomSheet
        visible={dateSheet !== null}
        onClose={() => setDateSheet(null)}
        title={t(dateSheet === 'repeatUntil' ? 'plan.repeatUntil' : dateSheet === 'endDate' ? 'plan.endDateTitle' : 'plan.dateTitle')}>
        {dateSheet !== null && (
          <View style={styles.dateSheetBody}>
            <DateTimePicker
              value={dateSheet === 'repeatUntil' ? (repeatUntil ?? dateTime) : dateSheet === 'endDate' ? endDateTime : dateTime}
              mode="date"
              display="inline"
              locale={pickerLocale}
              // The end can be the start day itself, or any later day.
              minimumDate={dateSheet === 'repeatUntil' || dateSheet === 'endDate' ? new Date(dateTime.getFullYear(), dateTime.getMonth(), dateTime.getDate()) : undefined}
              themeVariant={scheme}
              accentColor={theme.accent}
              onChange={(e, d) => {
                if (dateSheet === 'repeatUntil') onChangeRepeatUntil(e, d);
                else if (dateSheet === 'endDate') onChangeEndDate(e, d);
                else onChangeDate(e, d);
                setDateSheet(null);
              }}
            />
          </View>
        )}
      </BottomSheet>

      <BottomSheet
        visible={timeSheet !== null}
        onClose={() => setTimeSheet(null)}
        title={t(timeSheet === 'start' ? 'plan.startTimeTitle' : timeSheet === 'end' ? 'plan.endTimeTitle' : 'plan.timeTitle')}
        right={
          <Pressable onPress={() => setTimeSheet(null)} hitSlop={8}>
            <Text style={{ color: theme.accentStrong, fontSize: Typography.heading, fontWeight: '700' }}>{t('common.done')}</Text>
          </Pressable>
        }>
        {timeSheet !== null && (
          <View style={styles.dateSheetBody}>
            <DateTimePicker
              value={timeSheet === 'end' ? endDateTime : dateTime}
              mode="time"
              display="spinner"
              locale={pickerLocale}
              themeVariant={scheme}
              textColor={theme.text}
              onChange={timeSheet === 'end' ? onChangeEndTime : onChangeTime}
            />
          </View>
        )}
      </BottomSheet>

      <PhotoViewer uris={photoUris} index={previewIndex} onClose={() => setPreviewIndex(null)} />

      <IconPickerSheet
        visible={iconSheetOpen}
        onClose={() => setIconSheetOpen(false)}
        selected={shownIcon}
        color={color}
        colors={COLOR_PICKER_ORDER}
        onColor={setColor}
        recent={recentIcons(usage)}
        onPick={(id) => setIcon(id)}
        premium={premium}
        onLocked={() => {
          // The sheet is its own Modal: close it first so the paywall can present on top.
          setIconSheetOpen(false);
          setTimeout(() => router.push('/paywall'), 260);
        }}
      />

      <AlarmSoundSheet visible={alarmSoundOpen} value={alarmSound} onChange={setAlarmSound} onClose={() => setAlarmSoundOpen(false)} />

      <BottomSheet visible={liveLeadOpen} onClose={() => setLiveLeadOpen(false)} title={t('plan.liveLead')}>
        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider, marginTop: 10, marginBottom: 20 }]}>
          {LIVE_LEAD_OPTIONS.map((minutes, i) => (
            <Pressable
              key={minutes}
              onPress={() => {
                setLiveLead(minutes);
                setLiveLeadOpen(false);
              }}
              style={[styles.sheetRow, i > 0 && styles.fieldBorder, { borderColor: theme.divider }]}>
              <Text style={[styles.sheetRowLabel, { color: theme.text }]}>{liveLeadLabel(minutes)}</Text>
              {liveLead === minutes && <CheckIcon size={16} color={theme.accent} strokeWidth={3} />}
            </Pressable>
          ))}
        </View>
      </BottomSheet>

      <BottomSheet
        visible={alertSlot !== null}
        onClose={() => setAlertSlot(null)}
        title={t(alertSlot === 3 ? 'plan.alert3' : alertSlot === 2 ? 'plan.alert2' : 'plan.alert1')}>
        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider, marginTop: 10, marginBottom: 20 }]}>
          {ALERT_OPTIONS.map((opt, i) => (
            <Pressable
              key={opt.value}
              onPress={() => selectAlert(opt.value)}
              style={[styles.sheetRow, i > 0 && styles.fieldBorder, { borderColor: theme.divider }]}>
              <Text style={[styles.sheetRowLabel, { color: theme.text }]}>{t(opt.labelKey)}</Text>
              {(alertSlot !== null ? (alerts[alertSlot - 1] ?? 'none') : undefined) === opt.value && (
                <CheckIcon size={16} color={theme.accent} strokeWidth={3} />
              )}
            </Pressable>
          ))}
        </View>
      </BottomSheet>

      <BottomSheet visible={repeatOpen} onClose={() => setRepeatOpen(false)} title={t('plan.repeatTitle')}>
        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider, marginTop: 10, marginBottom: 20 }]}>
          {REPEAT_OPTIONS.map((opt, i) => (
            <Pressable
              key={opt.value}
              onPress={() => {
                setRepeatType(opt.value);
                if (opt.value === 'custom') {
                  setRepeatUntil(defaultRepeatUntil(dateTime, 'custom', customRepeat));
                  setRepeatOpen(false);
                  // Wait for the Repeat sheet's own close animation (bottom-sheet.tsx's 200ms
                  // timing) to finish before presenting the Custom Repeat sheet — two RN <Modal>s
                  // both mid-transition on iOS at once deadlocks the main thread.
                  setTimeout(() => setCustomRepeatOpen(true), 250);
                  return;
                }
                if (opt.value !== 'none') setRepeatUntil(defaultRepeatUntil(dateTime, opt.value));
                setRepeatOpen(false);
              }}
              style={[styles.sheetRow, i > 0 && styles.fieldBorder, { borderColor: theme.divider }]}>
              <Text style={[styles.sheetRowLabel, { color: theme.text }]}>{t(opt.labelKey)}</Text>
              {repeatType === opt.value && <CheckIcon size={16} color={theme.accent} strokeWidth={3} />}
            </Pressable>
          ))}
        </View>
      </BottomSheet>

      <BottomSheet
        visible={customRepeatOpen}
        onClose={() => setCustomRepeatOpen(false)}
        title={t('repeat.customTitle')}
        right={
          <Pressable
            onPress={() => {
              setRepeatUntil(defaultRepeatUntil(dateTime, 'custom', customRepeat));
              setCustomRepeatOpen(false);
            }}
            hitSlop={8}>
            <Text style={{ color: theme.accent, fontSize: Typography.heading, fontWeight: '700' }}>{t('common.done')}</Text>
          </Pressable>
        }>
        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider, marginTop: 10 }]}>
          <View style={styles.field}>
            <Text style={[styles.label, { color: theme.textTertiary }]}>{t('repeat.every')}</Text>
            <View style={styles.intervalRow}>
              <Pressable
                onPress={() => setCustomRepeat((c) => ({ ...c, interval: Math.max(1, c.interval - 1) }))}
                style={[styles.stepBtn, { borderColor: theme.divider }]}>
                <Text style={{ color: theme.text, fontSize: Typography.heading, fontWeight: '700' }}>−</Text>
              </Pressable>
              <Text style={[styles.intervalValue, { color: theme.text }]}>{customRepeat.interval}</Text>
              <Pressable
                onPress={() => setCustomRepeat((c) => ({ ...c, interval: Math.min(30, c.interval + 1) }))}
                style={[styles.stepBtn, { borderColor: theme.divider }]}>
                <Text style={{ color: theme.text, fontSize: Typography.heading, fontWeight: '700' }}>+</Text>
              </Pressable>
            </View>
          </View>
        </View>

        <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider, marginTop: 10 }]}>
          {(['day', 'week', 'month'] as const).map((unit, i) => (
            <Pressable
              key={unit}
              onPress={() => setCustomRepeat((c) => ({ ...c, unit }))}
              style={[styles.sheetRow, i > 0 && styles.fieldBorder, { borderColor: theme.divider }]}>
              <Text style={[styles.sheetRowLabel, { color: theme.text }]}>{t(`repeat.unit.${unit}`, { count: customRepeat.interval })}</Text>
              {customRepeat.unit === unit && <CheckIcon size={16} color={theme.accent} strokeWidth={3} />}
            </Pressable>
          ))}
        </View>

        {customRepeat.unit === 'week' && (
          <>
            <Text style={[styles.sectionLabel, { color: theme.textTertiary, paddingHorizontal: 4 }]}>{t('repeat.onTheseDays')}</Text>
            <View style={styles.weekdayRow}>
              {weekdayLetterList().map((label, wd) => {
                const active = customRepeat.weekdays.includes(wd);
                return (
                  <Pressable
                    key={wd}
                    onPress={() =>
                      setCustomRepeat((c) => ({
                        ...c,
                        weekdays: c.weekdays.includes(wd) ? c.weekdays.filter((d) => d !== wd) : [...c.weekdays, wd],
                      }))
                    }
                    style={[styles.weekdayChip, { borderColor: active ? theme.accent : theme.divider, backgroundColor: active ? theme.accentSoft : 'transparent' }]}>
                    <Text style={{ color: active ? theme.accent : theme.textSecondary, fontSize: Typography.body, fontWeight: '700' }}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={[styles.footnote, { color: theme.textTertiary }]}>{t('repeat.noneSelected', { day: weekdayLong(dateTime.getDay()).replace(/^วัน/, '') })}</Text>
          </>
        )}
      </BottomSheet>

      <BottomSheet
        visible={timeZoneOpen}
        onClose={() => {
          setTimeZoneOpen(false);
          setTimeZoneQuery('');
        }}
        title={t('plan.timeZone')}
        right={
          <Pressable
            onPress={() => {
              setTimeZoneOpen(false);
              setTimeZoneQuery('');
            }}
            hitSlop={8}>
            <Text style={{ color: theme.accent, fontSize: Typography.heading, fontWeight: '700' }}>{t('common.done')}</Text>
          </Pressable>
        }>
        <View style={[styles.field, { paddingHorizontal: 0 }]}>
          <TextInput
            value={timeZoneQuery}
            onChangeText={setTimeZoneQuery}
            placeholder={t('tz.search')}
            placeholderTextColor={theme.textTertiary}
            style={[styles.input, styles.searchInput, { color: theme.text, borderColor: theme.divider, backgroundColor: theme.surface2 }]}
          />
        </View>
        <ScrollView style={styles.timeZoneList} showsVerticalScrollIndicator={false}>
          <View style={[styles.group, { backgroundColor: theme.surface, borderColor: theme.divider, marginBottom: 20 }]}>
            {filteredTimeZones.map((tz, i) => (
              <Pressable
                key={tz}
                onPress={() => {
                  setTimezone(tz);
                  setTimeZoneOpen(false);
                  setTimeZoneQuery('');
                }}
                style={[styles.sheetRow, i > 0 && styles.fieldBorder, { borderColor: theme.divider }]}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.sheetRowLabel, { color: theme.text }]}>{timeZoneCityLabel(tz)}</Text>
                  <Text style={{ color: theme.textTertiary, fontSize: Typography.body, marginTop: 1 }}>{tz}</Text>
                </View>
                <Text style={{ color: theme.textTertiary, fontSize: Typography.body, marginRight: 8 }}>{timeZoneOffsetLabel(tz)}</Text>
                {timezone === tz && <CheckIcon size={16} color={theme.accent} strokeWidth={3} />}
              </Pressable>
            ))}
            {filteredTimeZones.length === 0 && (
              <Text style={[styles.footnote, { color: theme.textTertiary, marginBottom: 0 }]}>{t('tz.none')}</Text>
            )}
          </View>
        </ScrollView>
      </BottomSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: 20 },
  head: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, marginBottom: 20 },
  headSide: { flex: 1 },
  headSideEnd: { alignItems: 'flex-end' },
  group: { borderRadius: Radii.card, borderWidth: 1, overflow: 'hidden', marginBottom: 14 },
  field: { paddingHorizontal: 14, paddingVertical: 12 },
  fieldBorder: { borderTopWidth: 1 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 13, gap: 12 },
  removeAlertBtn: { padding: 2 },
  groupValue: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  groupDot: { width: 10, height: 10, borderRadius: 5 },
  createGroupBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 6, paddingHorizontal: 11, borderRadius: 14 },
  label: { fontSize: Typography.label, fontWeight: '700', letterSpacing: 0.4, marginBottom: 4, textAlign: 'left' },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingTop: 12,
  },
  input: { fontSize: Typography.heading, fontWeight: '600', borderWidth: 1, borderRadius: 8, paddingVertical: 2, textAlign: 'left' },
  pickerRow: { flexDirection: 'row', alignItems: 'center' },
  pickerValue: { flex: 1 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 13, paddingHorizontal: 14 },
  sheetRowLabel: { fontSize: Typography.heading, fontWeight: '600' },
  suggestionRemove: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', marginLeft: 10 },
  footnote: { fontSize: Typography.body, lineHeight: 17, paddingHorizontal: 4, marginBottom: 14 },
  sectionLabel: { fontSize: Typography.label, fontWeight: '700', letterSpacing: 0.5, marginBottom: 8, marginTop: 4 },
  intervalRow: { flexDirection: 'row', alignItems: 'center', gap: 18, marginTop: 6 },
  stepBtn: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  intervalValue: { fontSize: Typography.title, fontWeight: '800', minWidth: 24, textAlign: 'center' },
  weekdayRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 4, marginBottom: 8 },
  weekdayChip: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  searchInput: { borderWidth: 1, borderRadius: Radii.sm, paddingHorizontal: 12, paddingVertical: 9, marginTop: 6, marginBottom: 10 },
  timeZoneList: { maxHeight: 380 },
  swatchRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: 14 },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  deleteBtn: { padding: 14, borderRadius: Radii.md, alignItems: 'center' },
  notesInput: { minHeight: 70, textAlignVertical: 'top' },
  segmentRow: { flexDirection: 'row', gap: 8 },
  segment: { flex: 1, paddingVertical: 9, paddingHorizontal: 4, borderRadius: Radii.button, borderWidth: 1, alignItems: 'center' },
  rowTitle: { flex: 1, fontSize: Typography.heading, fontWeight: '600' },
  rowValue: { fontSize: Typography.heading, fontWeight: '500', flexShrink: 1, textAlign: 'right' },
  chipDivider: { width: 1, alignSelf: 'stretch', marginVertical: -9 },
  dateChip: { alignSelf: 'flex-start', minHeight: 34, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 8 },
  dateSheetBody: { alignItems: 'center', paddingBottom: 12 },
  timeRangeRow: { flexDirection: 'row' },
  timeRangeCol: { flex: 1, paddingHorizontal: 14, paddingVertical: 12 },
  timeRangeColBorder: { borderLeftWidth: 1 },
  photoRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: 14 },
  photoThumbWrap: { width: 74, height: 74 },
  photoThumb: { width: 74, height: 74, borderRadius: Radii.chip },
  photoRemoveDot: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E0616F',
  },
  photoPicker: {
    width: 74,
    height: 74,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderRadius: Radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCard: { borderRadius: 22, borderWidth: 1, paddingTop: 14, paddingHorizontal: 16, paddingBottom: 16, gap: 14, marginBottom: 14 },
  iconTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  // The handoff's ring is box-shadow 0 0 0 2 #fff, 0 0 0 4 colour: a 2pt colour line 2pt outside the tile.
  iconSelRing: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4, borderRadius: 19, borderWidth: 2 },
  iconSel: { width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  allIcons: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  liveActivityGroup: {
    shadowColor: '#1B76E8',
    shadowOpacity: 0.07,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  liveActivityRow: {
    paddingVertical: 18,
    paddingHorizontal: 16,
    gap: 14,
  },
  limitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    marginBottom: 12,
    borderRadius: Radii.card,
    borderWidth: 1,
  },
  limitIcon: { width: 34, height: 34, borderRadius: Radii.iconTile, alignItems: 'center', justifyContent: 'center' },
  saveBtn: {
    height: 48,
    borderRadius: Radii.button,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1B76E8',
    shadowColor: '#1B76E8',
    shadowOpacity: 0.28,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
});
