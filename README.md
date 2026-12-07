# Weather-Aware Truck Routing

A React + Django app that helps a truck driver pick the safest route. It compares 3 routes using the forecast weather **at the time the truck will actually be at each point**, applies the given wind/rain/snow and load rules, and recommends a route.

**Live app:** https://truck-weather-routing-8dzm.onrender.com/ · **Walkthrough:** _add your Loom link_

> The app runs on a free Render instance, so the first load after a quiet period can take up to a minute to wake up.

![Denver to Salt Lake City: three routes with drive times, tags and the weather field](docs/denver-salt-lake-city.jpg)

![Chicago to Minneapolis with weather building on the east side](docs/chicago-minneapolis.jpg)

## What it does

1. You enter origin, destination, departure time, **cargo weight** and a checkpoint interval (10 / 25 / 50 / 75 / 100 miles).
2. The backend gets up to 3 truck routes from HERE Routing.
3. It places a checkpoint every N miles on each route and works out the truck's **ETA** at each one.
4. It fetches hourly forecasts (Open-Meteo) and reads the weather **for that checkpoint at that ETA**.
5. Each checkpoint gets a risk level from the rules. Each route is scored and ranked.
6. The map shows all routes, the selected route coloured by risk, checkpoints with ETAs and conditions, and a **smooth weather-risk field along the corridor** with a **0–48 h forecast slider**.
7. **Trip preview:** the same slider (or Play) moves an estimated truck position along the selected route, so you can see where the truck will be when the weather changes.

## How the logic works

### Routes
- **HERE Routing v8**, `transportMode=truck`, `alternatives=2`, `departureTime` set, and `vehicle[grossWeight]` = cargo + ~35,000 lb typical tractor-trailer weight, so truck restrictions are respected.
- Travel time along the route uses HERE's per-span durations, so slow stretches (cities, mountain passes) get realistic ETAs instead of a constant speed.
- **If HERE returns fewer than 3 distinct routes** (common on short trips), extra routes are requested through a waypoint offset to either side of the midpoint. Near-duplicates (>90% overlap) and detours >60% slower are dropped. The UI says if fewer than 3 real options exist.

### Checkpoints and ETA weather
- Checkpoints at mile 0, N, 2N, … and the destination. A very short tail is merged into the destination.
- Each checkpoint stands for the road halfway to its neighbours, so covered miles add up exactly to the route length.
- **Wind** is an instantaneous forecast value, interpolated between the two surrounding hours.
- **Rain and snow** are "sum over the preceding hour", so a truck passing at 10:20 uses the 11:00 value (the hour that contains 10:20).
- Rain = `rain + showers` (convective rain is still rain). Snow = `snowfall`. Base units are requested and converted explicitly (mm → in, cm → in).

### Risk rules (decisions on gaps in the brief)

| Question | Decision |
|---|---|
| Boundaries overlap (e.g. 0.25 in/hr rain is in both Moderate and High) | A boundary value goes to the **higher** band. No Travel starts **strictly above** the limit as written (>1.00 in/hr rain, >3.0 in/hr snow). |
| Decimals vs. the table's whole numbers | Values are rounded to the table's precision first (wind to 1 mph, rain/snow to 0.01 in/hr, half-up), so **the number shown always matches its level**. |
| One checkpoint, several conditions | Level = the **worst** of wind, rain, snow and the load rule. |
| Load weight | **Cargo weight** (the truck's own weight isn't included; otherwise every semi would trip the 30,000 lb rule). ">30,000 lb" is strictly greater. |
| Wind speed vs gusts | Rules use **sustained wind** (10 m). Gusts are shown for context. |

Load rules: ≥55 mph → No Travel for any load · 45–54 mph with >30,000 lb → No Travel · 35–44 mph with >40,000 lb → Severe.

### Recommendation
Routes are compared in the brief's order, with one rule added in front:

0. **Any No Travel miles rank last** (the brief doesn't cover No Travel; a route with none always beats one with some). If every route has No Travel, the app shows a "Not safe to travel" warning and still ranks them by fewest No Travel miles.
1. Fewest **Severe** miles
2. Fewest **High** miles
3. Lowest **average risk** (distance-weighted, Low = 0 … No Travel = 4)
4. Shortest **travel time**

**Balancing risk and time:** differences under 5 miles (or 0.05 average risk) count as a tie and fall through to the next criterion. Without this, 1 extra Severe mile would beat a route that is hours faster. The UI also tags the **fastest** route and shows the extra time on safer ones, and every route explains why it ranked where it did.

### Weather field and slider
- The corridor is every grid cell touched by any route plus one ring of neighbours. Cell size grows on long trips so the grid stays under 90 cells.
- The server computes a risk level for **every cell for every hour** (0–48 h, extended if the trip is longer), using the same risk rules (including cargo weight) as the checkpoints, so the two always agree.
- The browser turns that coarse grid into a smooth shape: neighbouring cells are blended, the result is lightly blurred and coloured on a continuous green → yellow → orange → red → purple ramp, and the outline fades out along the routes instead of ending at the grid's straight edges. Quiet where conditions are fine, strong where they aren't.
- The field is also blended between two forecast hours, so playback drifts instead of jumping. It is drawn to a canvas in Web Mercator space so it lines up with the basemap.
- The slider only redraws that canvas: **no network calls while dragging**. Hover to see the forecast under the cursor at that hour.

### Trip preview
One timeline drives both the heatmap hour and an estimated truck marker on the selected route (using the same per-span ETAs as the checkpoints). It's an estimate, not live GPS tracking.

## Limits and trade-offs
- **Checkpoint intervals:** 10 / 25 / 50 / 75 / 100 miles (the brief asked for 10 / 25 / 50; the extra two are for long hauls).
- **Weather API limits:** Open-Meteo's free tier counts each location as a call (600/min, 5,000/hour, 10,000/day) and the limit can be shared with other apps on the same host. A typical plan uses about 100–160 locations. Very long trips switch to a coarser weather grid automatically and say so, forecasts are cached for 2 hours per location and departure hour, and rate-limited requests retry with backoff. If Open-Meteo refuses (hourly/daily limit), the app automatically switches to **MET Norway's** free forecast as a backup and says so in the plan notes. MET has no gust or snowfall fields, so gusts are left unknown and snow is estimated from air temperature (precipitation at or below 0.5 C counts as snow at 10:1). Set `WEATHER_FALLBACK=false` to disable. `OPEN_METEO_API_KEY` (a paid Open-Meteo plan) is supported for heavier use.
- **Forecast range:** departure is limited to the next 14 days. Miles beyond the forecast show as "No data" and are left out of the average.
- **Past departure** times are treated as "now", and the UI says so.
- **ETAs** don't include driver rest breaks (hours-of-service rules) or stops.
- Without `HERE_API_KEY`, routing falls back to the public OSRM demo server (car profile), for local development only.

## Running locally

```bash
# Backend
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
export HERE_API_KEY=your_key        # optional, see .env.example
python manage.py runserver          # http://localhost:8000

# Frontend (separate terminal)
cd frontend
npm install
npm run dev                          # http://localhost:5173 (proxies /api to :8000)
```

Tests: `cd backend && pytest` covers every rule boundary, load rules, ranking (including ties and No Travel), ETA/hour-bucket weather sampling, unit conversion, HERE polyline/span parsing, and the API end to end with mocked providers.

## Deploying
One Docker image builds the React app and serves it from Django (WhiteNoise), so there's one URL and no CORS setup.

- **Render:** push to GitHub → New → Blueprint → pick the repo (`render.yaml`) → set `HERE_API_KEY`.
- Any Docker host: `docker build -t truck-routing . && docker run -p 8000:8000 -e HERE_API_KEY=... truck-routing`

| Env var | Purpose |
|---|---|
| `HERE_API_KEY` | Truck routing and geocoding (required in production) |
| `OPEN_METEO_API_KEY` | Optional paid weather key (higher limits) |
| `REDIS_URL` | Optional shared cache across processes |
| `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `ALLOWED_HOSTS` | Standard Django settings |

## Project structure
```
backend/
  routing/services/
    risk.py               risk + load rules
    checkpoints.py        checkpoint sampling and ETAs
    ranking.py            route scoring and recommendation order
    weather.py            Open-Meteo client, unit conversion, ETA sampling, cache
    routing_providers.py  HERE (truck) / OSRM fallback, 3-route guarantee
    heatmap.py            corridor grid, per-hour risk
    planner.py            orchestration → API response
  routing/views.py        /api/plan/, /api/geocode/, /api/health/
  routing/tests/          pytest suite
frontend/src/
  components/MapView.tsx  MapLibre map: routes, risk segments, checkpoints, weather field, truck
  lib/heatField.ts        grid → smooth weather field (blend, blur, colour ramp, route-shaped fade)
  theme.ts                MUI theme: palette, fonts, component overrides
  components/TimelineBar.tsx  0–48 h slider + trip preview playback
  components/RouteCards.tsx   ranking, risk bars, No Travel reasons
  components/PlanForm.tsx     MUI form
```

## What I'd do next
- Add hours-of-service rest stops to the ETAs.
- Suggest the earliest departure that avoids No Travel conditions (re-run the plan for later departure times).
- Use gusts as a separate, configurable rule for high-profile empty trailers.
- Stream results (routes first, then weather) to cut perceived wait time.
