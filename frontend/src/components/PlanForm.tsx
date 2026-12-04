import { memo, useState } from 'react';
import dayjs, { type Dayjs } from 'dayjs';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Link from '@mui/material/Link';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import Label from './Label';
import { DateTimePicker } from '@mui/x-date-pickers/DateTimePicker';
import PlaceField from './PlaceField';
import { fmtLb } from '../lib/format';
import { INTERVALS, type Interval, type Place, type PlanRequest } from '../types';

const TRUCK_TARE_LB = 35_000;
const MAX_DAYS_AHEAD = 14;

const EXAMPLES: { name: string; origin: Place; destination: Place }[] = [
  {
    name: 'Denver → Salt Lake City',
    origin: { label: 'Denver, CO', lat: 39.7392, lng: -104.9903 },
    destination: { label: 'Salt Lake City, UT', lat: 40.7608, lng: -111.891 },
  },
  {
    name: 'Chicago → Minneapolis',
    origin: { label: 'Chicago, IL', lat: 41.8781, lng: -87.6298 },
    destination: { label: 'Minneapolis, MN', lat: 44.9778, lng: -93.265 },
  },
  {
    name: 'Dallas → Atlanta',
    origin: { label: 'Dallas, TX', lat: 32.7767, lng: -96.797 },
    destination: { label: 'Atlanta, GA', lat: 33.749, lng: -84.388 },
  },
];

type Props = { loading: boolean; onSubmit: (req: PlanRequest) => void };

function PlanForm({ loading, onSubmit }: Props) {
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [departure, setDeparture] = useState<Dayjs | null>(() => dayjs().add(1, 'hour').startOf('hour'));
  const [cargo, setCargo] = useState('30000');
  const [interval, setInterval] = useState<Interval>(25);

  const cargoNum = Number(cargo);
  const cargoError = cargo === '' || Number.isNaN(cargoNum) || cargoNum < 0 || cargoNum > 120_000;
  const maxDeparture = dayjs().add(MAX_DAYS_AHEAD, 'day');
  const departureError = !departure || !departure.isValid() || departure.isAfter(maxDeparture);
  const sameplace = origin && destination && origin.lat === destination.lat && origin.lng === destination.lng;
  const canSubmit = !!origin && !!destination && !cargoError && !departureError && !sameplace && !loading;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !origin || !destination || !departure) return;
    onSubmit({
      origin,
      destination,
      departure: departure.toISOString(),
      cargo_lb: cargoNum,
      interval_mi: interval,
    });
  };

  return (
    <Box component="form" onSubmit={submit} noValidate>
      <Stack spacing={2}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Stack spacing={1.5} sx={{ flex: 1, minWidth: 0 }}>
            <PlaceField label="Origin" value={origin} onChange={setOrigin} disabled={loading} />
            <PlaceField label="Destination" value={destination} onChange={setDestination} disabled={loading} />
          </Stack>
          <Tooltip title="Swap origin and destination">
            <span>
              <IconButton
                aria-label="Swap origin and destination"
                disabled={loading}
                onClick={() => {
                  setOrigin(destination);
                  setDestination(origin);
                }}
              >
                <SwapVertIcon />
              </IconButton>
            </span>
          </Tooltip>
        </Stack>

        <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: -0.5 }}>
          Examples:{' '}
          {EXAMPLES.map((ex, i) => (
            <span key={ex.name}>
              {i > 0 && ' · '}
              <Link
                component="button"
                type="button"
                underline="always"
                color="inherit"
                disabled={loading}
                sx={{ fontSize: 'inherit', verticalAlign: 'baseline' }}
                onClick={() => {
                  setOrigin(ex.origin);
                  setDestination(ex.destination);
                }}
              >
                {ex.name}
              </Link>
            </span>
          ))}
        </Typography>

        <DateTimePicker
          label="Departure"
          value={departure}
          onChange={setDeparture}
          disablePast
          maxDateTime={maxDeparture}
          disabled={loading}
          slotProps={{
            textField: {
              size: 'small',
              helperText: departureError
                ? `Pick a time within the next ${MAX_DAYS_AHEAD} days (forecast range)`
                : 'Your local time',
              error: departureError,
            },
          }}
        />

        <TextField
          label="Cargo weight"
          size="small"
          type="number"
          value={cargo}
          onChange={(e) => setCargo(e.target.value)}
          disabled={loading}
          error={cargoError}
          slotProps={{
            input: { endAdornment: <InputAdornment position="end">lb</InputAdornment> },
            htmlInput: { min: 0, max: 120000, step: 1000 },
          }}
          helperText={
            cargoError
              ? 'Enter cargo weight between 0 and 120,000 lb'
              : `Cargo only: risk rules use this. Truck + trailer (~${fmtLb(TRUCK_TARE_LB)}) is added for routing, est. gross ${fmtLb(cargoNum + TRUCK_TARE_LB)}.`
          }
        />

        <Box>
          <Label sx={{ mb: 0.75 }}>Weather checkpoint every</Label>
          <ToggleButtonGroup
            exclusive
            fullWidth
            size="small"
            color="primary"
            value={interval}
            disabled={loading}
            onChange={(_, v) => v && setInterval(v)}
          >
            {INTERVALS.map((v) => (
              <ToggleButton key={v} value={v}>
                {v} mi
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Box>

        <Button type="submit" variant="contained" size="large" disabled={!canSubmit} loading={loading} sx={{ py: 1.1 }}>
          {loading ? 'Checking routes and weather…' : 'Plan trip'}
        </Button>
        {sameplace && (
          <Typography variant="caption" color="error">
            Origin and destination are the same place.
          </Typography>
        )}
      </Stack>
    </Box>
  );
}

export default memo(PlanForm);
