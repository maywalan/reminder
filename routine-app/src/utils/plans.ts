import type { Group, Plan } from '@/store/types';

export function colorForPlan(plan: Plan, groups: Group[], fallback: string): string {
  if (plan.color) return plan.color;
  const group = groups.find((g) => g.id === plan.groupId);
  return group?.color ?? fallback;
}

/**
 * A plan name short enough for the save toast: up to ~24 characters, cut at a word where one is
 * close, then "…". A long name made the toast run to three crowded lines (user, 2026-12-01).
 */
export function toastName(name: string, max = 24) {
  const chars = Array.from(name);
  if (chars.length <= max) return name;
  const cut = chars.slice(0, max).join('');
  const space = cut.lastIndexOf(' ');
  return `${(space >= max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
