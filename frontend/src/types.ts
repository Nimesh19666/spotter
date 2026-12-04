export type Place = { label: string; lat: number; lng: number };

export type LevelLabel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel';

export type Checkpoint = {
  index: number;
  mile: number;
  lat: number;
  lng: number;
  eta: string;
  elapsed_s: number;
  level: number | null;
  level_label: string;
  wind_mph: number | null;
  gust_mph: number | null;
  rain_in: number | null;
  snow_in: number | null;
  reasons: string[];
  covers_from_mi: number;
  covers_to_mi: number;
};

export type RoutePlan = {
  id: string;
  name: string;
  provider: string;
  note: string;
  distance_mi: number;
  duration_s: number;
  arrival: string;
  geometry: [number, number][]; // [lng, lat]
  times_s: number[];
  miles: number[];
  checkpoints: Checkpoint[];
  miles_by_level: Record<LevelLabel, number>;
  unknown_mi: number;
  avg_risk: number | null;
  no_travel: { mile: number; eta: string; reasons: string[] }[];
  rank: number;
  recommended: boolean;
  fastest: boolean;
  extra_time_vs_fastest_s: number;
  ranking_reasons: string[];
};

export type Heatmap = {
  start: string;
  hours: number;
  cell_deg: number;
  cells: [number, number][]; // SW corner [lng, lat]
  levels: number[][]; // [cell][hour], -1 = no data
  wind_mph: (number | null)[][];
  rain_in: (number | null)[][];
  snow_in: (number | null)[][];
};

export type Plan = {
  request: {
    origin: Place;
    destination: Place;
    departure: string;
    departure_adjusted: boolean;
    cargo_lb: number;
    truck_tare_lb: number;
    est_gross_lb: number;
    interval_mi: number;
  };
  recommendation: { route_id: string; all_no_travel: boolean; reasons: string[] };
  routes: RoutePlan[];
  heatmap: Heatmap;
  notes: string[];
  generated_at: string;
};

export const INTERVALS = [10, 25, 50, 75, 100] as const;
export type Interval = (typeof INTERVALS)[number];

export type PlanRequest = {
  origin: Place;
  destination: Place;
  departure: string;
  cargo_lb: number;
  interval_mi: Interval;
};
