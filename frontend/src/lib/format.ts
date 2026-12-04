const timeFmt = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});
const shortTimeFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

export const fmtTime = (iso: string | Date) => timeFmt.format(typeof iso === 'string' ? new Date(iso) : iso);
export const fmtShortTime = (iso: string | Date) =>
  shortTimeFmt.format(typeof iso === 'string' ? new Date(iso) : iso);

export function fmtDuration(seconds: number): string {
  const m = Math.round(Math.abs(seconds) / 60);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return h ? `${h}h ${String(mm).padStart(2, '0')}m` : `${mm}m`;
}

export const fmtMiles = (mi: number) => `${mi.toLocaleString(undefined, { maximumFractionDigits: 0 })} mi`;
export const fmtLb = (lb: number) => `${lb.toLocaleString(undefined, { maximumFractionDigits: 0 })} lb`;

export function fmtNum(v: number | null | undefined, digits = 0, unit = ''): string {
  if (v == null) return '–';
  return `${v.toFixed(digits)}${unit}`;
}
