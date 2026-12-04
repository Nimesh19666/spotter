import type { LevelLabel } from '../types';

export const LEVELS: { label: LevelLabel; color: string; text: string }[] = [
  { label: 'Low', color: '#2e9d5b', text: '#fff' },
  { label: 'Moderate', color: '#f2b705', text: '#1b1b1b' },
  { label: 'High', color: '#f07b16', text: '#1b1b1b' },
  { label: 'Severe', color: '#d32f2f', text: '#fff' },
  { label: 'No Travel', color: '#5b1a8c', text: '#fff' },
];

export const NO_DATA_COLOR = '#9e9e9e';

export function levelColor(level: number | null | undefined): string {
  if (level == null || level < 0) return NO_DATA_COLOR;
  return LEVELS[level]?.color ?? NO_DATA_COLOR;
}

export function levelLabel(level: number | null | undefined): string {
  if (level == null || level < 0) return 'No data';
  return LEVELS[level]?.label ?? 'No data';
}

/** MapLibre `match` expression that colours by a numeric level. */
export function levelColorExpression(input: unknown, fallback = 'rgba(0,0,0,0)') {
  return ['match', input, 0, LEVELS[0].color, 1, LEVELS[1].color, 2, LEVELS[2].color, 3, LEVELS[3].color, 4, LEVELS[4].color, fallback];
}
