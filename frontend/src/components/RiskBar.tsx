import Box from '@mui/material/Box';
import Tooltip from '@mui/material/Tooltip';
import { LEVELS, NO_DATA_COLOR } from '../lib/risk';
import { fmtMiles } from '../lib/format';
import type { RoutePlan } from '../types';

/** Stacked bar: how many miles of the route fall in each risk level. */
export default function RiskBar({ route }: { route: RoutePlan }) {
  const parts = [
    ...LEVELS.map((l) => ({ label: l.label, color: l.color, mi: route.miles_by_level[l.label] ?? 0 })),
    { label: 'No data', color: NO_DATA_COLOR, mi: route.unknown_mi },
  ].filter((p) => p.mi > 0.05);
  const total = parts.reduce((s, p) => s + p.mi, 0) || 1;

  return (
    <Box
      role="img"
      aria-label={parts.map((p) => `${p.label} ${Math.round(p.mi)} miles`).join(', ')}
      sx={{ display: 'flex', height: 8, bgcolor: 'rgba(26,35,40,0.1)', gap: '1px' }}
    >
      {parts.map((p) => (
        <Tooltip key={p.label} title={`${p.label}: ${fmtMiles(p.mi)}`} arrow>
          <Box sx={{ width: `${(p.mi / total) * 100}%`, bgcolor: p.color, minWidth: 3 }} />
        </Tooltip>
      ))}
    </Box>
  );
}
