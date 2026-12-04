import { useEffect, useRef } from 'react';
import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Select from '@mui/material/Select';
import Slider from '@mui/material/Slider';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import PauseIcon from '@mui/icons-material/Pause';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ReplayIcon from '@mui/icons-material/Replay';
import { fmtDuration, fmtTime } from '../lib/format';
import { positionAtTime } from '../lib/geo';
import { levelColor } from '../lib/risk';
import { FONT_MONO, INK, INK_SOFT, PAPER, RULE } from '../theme';
import type { Plan, RoutePlan } from '../types';

type Props = {
  plan: Plan;
  route: RoutePlan | undefined;
  t: number; // hours after departure
  onT: (t: number) => void;
  playing: boolean;
  onPlaying: (p: boolean) => void;
  speed: number; // hours per second
  onSpeed: (s: number) => void;
  showHeatmap: boolean;
  onShowHeatmap: (v: boolean) => void;
  showTruck: boolean;
  onShowTruck: (v: boolean) => void;
};

export default function TimelineBar(p: Props) {
  const maxH = p.plan.heatmap.hours;
  const tRef = useRef(p.t);
  useEffect(() => {
    tRef.current = p.t;
  }, [p.t]);

  // Playback loop: advance time by `speed` hours per real second.
  useEffect(() => {
    if (!p.playing) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const next = tRef.current + ((now - last) / 1000) * p.speed;
      last = now;
      if (next >= maxH) {
        p.onT(maxH);
        p.onPlaying(false);
        return;
      }
      p.onT(next);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.playing, p.speed, maxH]);

  const start = new Date(p.plan.heatmap.start).getTime();
  const now = new Date(start + p.t * 3600_000);
  const hourIdx = Math.min(maxH, Math.round(p.t));

  let truckInfo: { text: string; color: string } | null = null;
  if (p.route && p.showTruck) {
    const pos = positionAtTime(p.route.geometry, p.route.times_s, p.route.miles, p.t * 3600);
    const cp = p.route.checkpoints.find((c) => pos.mile >= c.covers_from_mi && pos.mile <= c.covers_to_mi);
    truckInfo = pos.arrived
      ? { text: `${p.route.name}: arrived (${fmtDuration(p.route.duration_s)})`, color: levelColor(cp?.level) }
      : {
          text: `${p.route.name}: mile ${Math.round(pos.mile)} of ${Math.round(p.route.distance_mi)} · ${cp?.level_label ?? 'No data'}`,
          color: levelColor(cp?.level),
        };
  }

  const marks = Array.from({ length: Math.floor(maxH / 12) + 1 }, (_, i) => ({ value: i * 12, label: `${i * 12}h` }));
  const atEnd = p.t >= maxH;

  return (
    <Box sx={{ px: 2, pt: 1, pb: 0.5, bgcolor: PAPER, border: `1px solid ${RULE}`, borderTop: `3px solid ${INK}`, borderRadius: '2px' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
        <Tooltip title={atEnd ? 'Restart' : p.playing ? 'Pause' : 'Play trip preview'}>
          <IconButton
            color="primary"
            size="small"
            aria-label={atEnd ? 'Restart' : p.playing ? 'Pause' : 'Play'}
            onClick={() => {
              if (atEnd) {
                p.onT(0);
                p.onPlaying(true);
              } else p.onPlaying(!p.playing);
            }}
          >
            {atEnd ? <ReplayIcon /> : p.playing ? <PauseIcon /> : <PlayArrowIcon />}
          </IconButton>
        </Tooltip>
        <Box sx={{ minWidth: 0, flex: '1 1 260px' }}>
          <Typography sx={{ fontFamily: FONT_MONO, fontSize: 13.5, fontWeight: 600 }}>
            +{fmtDuration(p.t * 3600)} · {fmtTime(now)}
          </Typography>
          <Typography variant="caption" component="div" sx={{ color: INK_SOFT, lineHeight: 1.3, display: { xs: 'none', sm: 'block' } }}>
            {p.showHeatmap ? `Weather: forecast for hour ${hourIdx} after departure` : 'Weather layer hidden'}
            {truckInfo && (
              <>
                {' · '}
                <Box component="span" sx={{ display: 'inline-block', width: 8, height: 8, bgcolor: truckInfo.color, mr: 0.5 }} />
                Est. truck position, {truckInfo.text}
              </>
            )}
          </Typography>
        </Box>
        <Select size="small" value={p.speed} onChange={(e) => p.onSpeed(Number(e.target.value))} sx={{ fontFamily: FONT_MONO, fontSize: 12.5, '& .MuiSelect-select': { py: 0.5 } }} aria-label="Playback speed">
          <MenuItem value={1}>1 h/s</MenuItem>
          <MenuItem value={3}>3 h/s</MenuItem>
          <MenuItem value={6}>6 h/s</MenuItem>
        </Select>
        <FormControlLabel
          sx={{ mr: 0 }}
          control={<Switch size="small" checked={p.showHeatmap} onChange={(e) => p.onShowHeatmap(e.target.checked)} />}
          label={<Typography variant="caption">Weather</Typography>}
        />
        <FormControlLabel
          sx={{ mr: 0 }}
          control={<Switch size="small" checked={p.showTruck} onChange={(e) => p.onShowTruck(e.target.checked)} />}
          label={<Typography variant="caption">Truck</Typography>}
        />
      </Stack>
      <Box sx={{ px: 1 }}>
        <Slider
          size="small"
          min={0}
          max={maxH}
          step={0.25}
          marks={marks}
          value={p.t}
          onChange={(_, v) => {
            if (p.playing) p.onPlaying(false);
            p.onT(v as number);
          }}
          getAriaValueText={(v) => `${fmtDuration(v * 3600)} after departure`}
          aria-label="Hours after departure"
        />
      </Box>
    </Box>
  );
}
