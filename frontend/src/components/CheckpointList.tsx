import { memo, useState } from 'react';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import Label from './Label';
import { fmtNum, fmtShortTime } from '../lib/format';
import { levelColor } from '../lib/risk';
import { FONT_MONO, INK_SOFT, RULE } from '../theme';
import type { Checkpoint, RoutePlan } from '../types';

type Props = { route: RoutePlan; onFocus: (cp: Checkpoint) => void };

function CheckpointList({ route, onFocus }: Props) {
  const [riskyOnly, setRiskyOnly] = useState(false);
  const items = riskyOnly ? route.checkpoints.filter((c) => c.level == null || c.level >= 2) : route.checkpoints;

  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
        <Label>
          {route.name} checkpoints · {route.checkpoints.length}
        </Label>
        <FormControlLabel
          sx={{ mr: 0 }}
          control={<Switch size="small" checked={riskyOnly} onChange={(e) => setRiskyOnly(e.target.checked)} />}
          label={<Typography variant="caption">High risk and above</Typography>}
        />
      </Stack>
      {items.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
          No High, Severe or No Travel checkpoints on this route.
        </Typography>
      ) : (
        <List dense disablePadding sx={{ maxHeight: 380, overflow: 'auto', borderTop: `1px solid ${RULE}` }}>
          {items.map((c) => (
            <ListItemButton key={c.index} onClick={() => onFocus(c)} sx={{ alignItems: 'flex-start', gap: 1.25, borderBottom: `1px solid ${RULE}`, px: 0.5 }}>
              <Box sx={{ width: 4, alignSelf: 'stretch', bgcolor: levelColor(c.level), flexShrink: 0 }} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography sx={{ fontFamily: FONT_MONO, fontSize: 13, fontWeight: 500 }}>
                    Mile {Math.round(c.mile)} · {fmtShortTime(c.eta)}
                  </Typography>
                  <Typography sx={{ fontSize: 13, fontWeight: 700, color: levelColor(c.level) }}>{c.level_label}</Typography>
                </Stack>
                <Typography sx={{ fontFamily: FONT_MONO, fontSize: 11.5, color: INK_SOFT }}>
                  Wind {fmtNum(c.wind_mph, 0, ' mph')} (gust {fmtNum(c.gust_mph, 0)}) · Rain {fmtNum(c.rain_in, 2, '″/h')} · Snow {fmtNum(c.snow_in, 2, '″/h')}
                </Typography>
                {c.reasons.length > 0 && c.level != null && c.level > 0 && (
                  <Typography variant="caption" component="div">
                    {c.reasons.join('; ')}
                  </Typography>
                )}
              </Box>
            </ListItemButton>
          ))}
        </List>
      )}
    </Box>
  );
}

export default memo(CheckpointList);
