import Box from '@mui/material/Box';
import Label from './Label';
import { RAMP_STOPS } from '../lib/heatField';
import { LEVELS } from '../lib/risk';
import { FONT_MONO, INK, PAPER, RULE } from '../theme';

const gradient = `linear-gradient(to right, ${RAMP_STOPS.map((c) => `rgb(${c.join(',')})`).join(', ')})`;

export default function Legend() {
  return (
    <Box sx={{ bgcolor: PAPER, border: `1px solid ${RULE}`, borderRadius: '2px', px: 1.5, py: 1, width: 330 }}>
      <Label sx={{ mb: 0.75 }}>Weather risk</Label>
      <Box sx={{ height: 8, background: gradient, border: `1px solid ${INK}` }} />
      <Box sx={{ position: 'relative', height: 14, mt: 0.5 }}>
        {LEVELS.map((l, i) => {
          const pos = (i / (LEVELS.length - 1)) * 100;
          const first = i === 0;
          const last = i === LEVELS.length - 1;
          return (
            <Box
              key={l.label}
              sx={{
                position: 'absolute',
                top: 0,
                left: `${pos}%`,
                transform: first ? 'none' : last ? 'translateX(-100%)' : 'translateX(-50%)',
                fontFamily: FONT_MONO,
                fontSize: 10,
                color: INK,
                whiteSpace: 'nowrap',
              }}
            >
              {l.label === 'No Travel' ? 'No travel' : l.label}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
