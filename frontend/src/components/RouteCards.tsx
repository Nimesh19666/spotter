import { memo } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import RiskBar from './RiskBar';
import Label from './Label';
import { fmtDuration, fmtMiles, fmtShortTime } from '../lib/format';
import { LEVELS } from '../lib/risk';
import { FONT_DISPLAY, FONT_MONO, INK, INK_SOFT, PAPER_DEEP, RULE } from '../theme';
import type { Plan } from '../types';

type Props = { plan: Plan; selectedId: string; onSelect: (id: string) => void };

function Metric({ label, value, color, note }: { label: string; value: string; color?: string; note?: string }) {
  return (
    <Box sx={{ minWidth: 0, flex: 1 }}>
      <Label sx={{ fontSize: 11, mb: 0.25 }}>{label}</Label>
      <Typography sx={{ fontFamily: FONT_MONO, fontSize: 14, fontWeight: 500, color: color ?? INK, whiteSpace: 'nowrap' }}>{value}</Typography>
      {note && <Typography sx={{ fontFamily: FONT_MONO, fontSize: 11, color: INK_SOFT, whiteSpace: 'nowrap' }}>{note}</Typography>}
    </Box>
  );
}

function Tag({ children }: { children: string }) {
  return (
    <Box
      component="span"
      sx={{
        fontFamily: FONT_DISPLAY,
        fontWeight: 700,
        fontSize: 12,
        letterSpacing: '0.1em',
        textTransform: 'uppercase',
        px: 0.75,
        py: 0.15,
        borderRadius: '2px',
        color: INK,
        border: `1px solid ${INK}`,
      }}
    >
      {children}
    </Box>
  );
}

function RouteCards({ plan, selectedId, onSelect }: Props) {
  const best = plan.routes.find((r) => r.id === plan.recommendation.route_id)!;
  const blocked = plan.recommendation.all_no_travel;

  return (
    <Box>
      <Box
        sx={{
          borderLeft: `4px solid ${blocked ? '#b3261e' : '#2e7d4f'}`,
          bgcolor: blocked ? '#f6e3e0' : '#e3eadf',
          px: 1.5,
          py: 1.25,
          mb: 2,
        }}
      >
        {blocked ? (
          <>
            <Typography sx={{ fontWeight: 700 }}>Not safe to travel at this time</Typography>
            <Typography variant="body2">
              Every route crosses No Travel conditions. {best.name} is the least bad option. Consider a later departure.
            </Typography>
          </>
        ) : (
          <>
            <Label sx={{ color: '#2e7d4f', mb: 0.25 }}>Recommended</Label>
            <Typography sx={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 22, textTransform: 'uppercase', lineHeight: 1.1 }}>
              {best.name}
            </Typography>
            {plan.recommendation.reasons.map((r) => (
              <Typography key={r} variant="body2" sx={{ mt: 0.25 }}>
                {r}
              </Typography>
            ))}
          </>
        )}
      </Box>

      <Label sx={{ mb: 0.75 }}>Routes, best first</Label>
      <Box sx={{ borderTop: `1px solid ${RULE}` }}>
        {plan.routes.map((r) => {
          const selected = r.id === selectedId;
          const severe = r.miles_by_level['Severe'];
          const high = r.miles_by_level['High'];
          return (
            <ButtonBase
              key={r.id}
              onClick={() => onSelect(r.id)}
              aria-pressed={selected}
              sx={{
                display: 'block',
                width: '100%',
                textAlign: 'left',
                px: 1.5,
                py: 1.5,
                borderBottom: `1px solid ${RULE}`,
                borderLeft: `4px solid ${selected ? INK : 'transparent'}`,
                bgcolor: selected ? PAPER_DEEP : 'transparent',
                '&:hover': { bgcolor: PAPER_DEEP },
              }}
            >
              <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 1.25 }}>
                <Typography sx={{ fontFamily: FONT_DISPLAY, fontWeight: 700, fontSize: 34, lineHeight: 0.9, minWidth: 22 }}>
                  {r.rank}
                </Typography>
                <Typography variant="subtitle1" sx={{ fontSize: 20, lineHeight: 1 }}>
                  {r.name}
                </Typography>
                <Box sx={{ flex: 1 }} />
                {r.fastest && <Tag>Fastest</Tag>}
              </Stack>

              <Stack direction="row" spacing={2} sx={{ mb: 1.25 }}>
                <Metric label="Distance" value={fmtMiles(r.distance_mi)} />
                <Metric
                  label="Drive time"
                  value={fmtDuration(r.duration_s)}
                  note={r.extra_time_vs_fastest_s > 60 ? `+${fmtDuration(r.extra_time_vs_fastest_s)} vs fastest` : undefined}
                />
                <Metric label="Arrive" value={fmtShortTime(r.arrival)} />
              </Stack>

              <RiskBar route={r} />

              <Stack direction="row" spacing={2} sx={{ mt: 1.25 }}>
                <Metric label="Severe" value={fmtMiles(severe)} color={severe > 0 ? LEVELS[3].color : undefined} />
                <Metric label="High" value={fmtMiles(high)} color={high > 0 ? '#b85a00' : undefined} />
                <Metric label="Avg risk 0–4" value={r.avg_risk == null ? '–' : r.avg_risk.toFixed(2)} />
              </Stack>

              {r.no_travel.length > 0 && (
                <Box sx={{ mt: 1.25, borderLeft: `3px solid ${LEVELS[4].color}`, pl: 1, py: 0.25 }}>
                  <Typography variant="body2" sx={{ fontWeight: 700, color: LEVELS[4].color }}>
                    No Travel at {r.no_travel.length} checkpoint{r.no_travel.length > 1 ? 's' : ''}
                  </Typography>
                  {r.no_travel.slice(0, 3).map((n) => (
                    <Typography key={n.mile} sx={{ fontFamily: FONT_MONO, fontSize: 11.5, color: INK_SOFT }}>
                      Mile {Math.round(n.mile)}, {fmtShortTime(n.eta)}: {n.reasons.join('; ')}
                    </Typography>
                  ))}
                  {r.no_travel.length > 3 && (
                    <Typography sx={{ fontSize: 11.5, color: INK_SOFT }}>…and {r.no_travel.length - 3} more</Typography>
                  )}
                </Box>
              )}

              {!r.recommended && r.ranking_reasons[0] && (
                <Typography variant="caption" sx={{ display: 'block', mt: 1, color: INK_SOFT }}>
                  {r.ranking_reasons[0]}
                </Typography>
              )}
              {r.note && (
                <Typography variant="caption" sx={{ display: 'block', mt: 0.5, color: INK_SOFT }}>
                  {r.note}
                </Typography>
              )}
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}

export default memo(RouteCards);
