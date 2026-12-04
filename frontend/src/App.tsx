import { useCallback, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import PlanForm from './components/PlanForm';
import RouteCards from './components/RouteCards';
import CheckpointList from './components/CheckpointList';
import MapView, { type FocusRequest } from './components/MapView';
import TimelineBar from './components/TimelineBar';
import Legend from './components/Legend';
import { fetchPlan } from './lib/api';
import Label from './components/Label';
import { fmtLb, fmtTime } from './lib/format';
import { INK, INK_SOFT, PAPER, RULE } from './theme';
import type { Checkpoint, Plan, PlanRequest } from './types';

export default function App() {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [focus, setFocus] = useState<FocusRequest>(null);

  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(3);
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showTruck, setShowTruck] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  const submit = useCallback(async (req: PlanRequest) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    setError(null);
    setPlaying(false);
    try {
      const p = await fetchPlan(req, ctrl.signal);
      setPlan(p);
      setSelectedId(p.recommendation.route_id);
      setT(0);
      setFocus(null);
      // On phones the map sits above the form: bring it into view.
      if (window.innerWidth < 900) window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message || 'Something went wrong');
    } finally {
      if (abortRef.current === ctrl) setLoading(false);
    }
  }, []);

  const selectRoute = useCallback((id: string) => {
    setSelectedId(id);
    setFocus(null);
  }, []);
  const focusCheckpoint = useCallback((cp: Checkpoint) => setFocus({ cp, nonce: Date.now() }), []);
  const selected = plan?.routes.find((r) => r.id === selectedId);
  const hourIdx = plan ? Math.min(plan.heatmap.hours, Math.round(t)) : 0;

  const sidebar = (
    <Stack spacing={2} sx={{ p: 2 }}>
      <Box sx={{ borderBottom: `3px solid ${INK}`, pb: 1.25 }}>
        <Typography variant="h6" sx={{ fontSize: 30, lineHeight: 1 }}>
          Weather Route Planner
        </Typography>
        <Typography variant="body2" sx={{ color: INK_SOFT, mt: 0.5 }}>
          Three truck routes, judged by the forecast at the hour you'll actually be there.
        </Typography>
      </Box>

      <PlanForm loading={loading} onSubmit={submit} />
      {loading && <LinearProgress />}
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {plan && (
        <>
          <Divider sx={{ borderColor: INK, borderBottomWidth: 1 }} />
          <Box>
            <Label sx={{ mb: 0.5 }}>Trip</Label>
            <Typography sx={{ fontFamily: '"Barlow Condensed", sans-serif', fontWeight: 700, fontSize: 21, textTransform: 'uppercase', lineHeight: 1.1 }}>
              {plan.request.origin.label || 'Origin'} → {plan.request.destination.label || 'Destination'}
            </Typography>
            <Typography variant="caption" sx={{ color: INK_SOFT, display: 'block', mt: 0.5 }}>
              Departs {fmtTime(plan.request.departure)} · cargo {fmtLb(plan.request.cargo_lb)} (est. gross{' '}
              {fmtLb(plan.request.est_gross_lb)}) · checkpoints every {plan.request.interval_mi} mi
            </Typography>
          </Box>
          {plan.notes.map((n) => (
            <Alert key={n} severity="info" icon={false} sx={{ py: 0.25, fontSize: 13 }}>
              {n}
            </Alert>
          ))}
          <RouteCards plan={plan} selectedId={selectedId} onSelect={selectRoute} />
          {selected && <CheckpointList route={selected} onFocus={focusCheckpoint} />}
        </>
      )}
    </Stack>
  );

  const map = (
    <Box sx={{ position: 'relative', flex: 1 }}>
      <MapView
        plan={plan}
        selectedId={selectedId}
        onSelectRoute={selectRoute}
        hour={hourIdx}
        truckT={plan && showTruck ? t * 3600 : null}
        showHeatmap={showHeatmap}
        focus={focus}
      />
      <Box sx={{ position: 'absolute', top: 12, left: 12, display: { xs: 'none', sm: 'block' } }}>
        <Legend />
      </Box>
      {plan && (
        <Box sx={{ position: 'absolute', left: { xs: 6, sm: 12 }, right: { xs: 6, sm: 12 }, bottom: { xs: 30, sm: 28 }, maxWidth: 820, mx: 'auto' }}>
          <TimelineBar
            plan={plan}
            route={selected}
            t={t}
            onT={setT}
            playing={playing}
            onPlaying={setPlaying}
            speed={speed}
            onSpeed={setSpeed}
            showHeatmap={showHeatmap}
            onShowHeatmap={setShowHeatmap}
            showTruck={showTruck}
            onShowTruck={setShowTruck}
          />
        </Box>
      )}
      {!plan && !loading && (
        <Box sx={{ position: 'absolute', bottom: 32, left: 0, right: 0, textAlign: 'center', pointerEvents: 'none' }}>
          <Typography variant="body2" sx={{ display: 'inline-block', bgcolor: PAPER, border: `1px solid ${RULE}`, px: 2, py: 1, borderRadius: '2px' }}>
            Enter a trip to see routes, checkpoints and the weather along the way
          </Typography>
        </Box>
      )}
    </Box>
  );

  // One tree for every screen size (CSS reorders it), so resizing never remounts
  // the form or the map and nothing the user typed is lost.
  return (
    <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, height: { md: '100vh' } }}>
      <Box
        component="aside"
        sx={{
          order: { xs: 2, md: 1 },
          width: { md: 430 },
          flexShrink: 0,
          overflowY: { md: 'auto' },
          borderRight: { md: 1 },
          borderColor: { md: 'divider' },
          bgcolor: 'background.paper',
        }}
      >
        {sidebar}
      </Box>
      <Box sx={{ order: { xs: 1, md: 2 }, flex: 1, display: 'flex', minHeight: { xs: '62vh', md: 0 } }}>{map}</Box>
    </Box>
  );
}
