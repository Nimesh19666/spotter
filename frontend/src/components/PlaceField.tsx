import { useEffect, useState } from 'react';
import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import CircularProgress from '@mui/material/CircularProgress';
import { searchPlaces } from '../lib/api';
import type { Place } from '../types';

type Props = {
  label: string;
  value: Place | null;
  onChange: (p: Place | null) => void;
  disabled?: boolean;
};

export default function PlaceField({ label, value, onChange, disabled }: Props) {
  const [input, setInput] = useState('');
  const [options, setOptions] = useState<Place[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = input.trim();
    if (q.length < 2 || (value && q === value.label)) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      searchPlaces(q, ctrl.signal)
        .then((r) => {
          setOptions(r);
          setError(null);
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError') setError(e.message);
        })
        .finally(() => setLoading(false));
    }, 300);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [input, value]);

  return (
    <Autocomplete
      disabled={disabled}
      value={value}
      onChange={(_, v) => onChange(v)}
      inputValue={input}
      onInputChange={(_, v) => setInput(v)}
      options={value && !options.some((o) => o.label === value.label) ? [value, ...options] : options}
      filterOptions={(x) => x}
      getOptionLabel={(o) => o.label}
      isOptionEqualToValue={(a, b) => a.lat === b.lat && a.lng === b.lng}
      getOptionKey={(o) => `${o.label}|${o.lat}|${o.lng}`}
      loading={loading}
      noOptionsText={input.trim().length < 2 ? 'Type a city or address' : 'No places found'}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          size="small"
          error={!!error}
          helperText={error ?? undefined}
          slotProps={{
            ...params.slotProps,
            input: {
              ...params.slotProps.input,
              endAdornment: (
                <>
                  {loading ? <CircularProgress color="inherit" size={16} /> : null}
                  {params.slotProps.input.endAdornment}
                </>
              ),
            },
          }}
        />
      )}
    />
  );
}
