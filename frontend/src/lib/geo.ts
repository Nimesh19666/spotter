type LngLat = [number, number];

/** Index i such that arr[i] <= x < arr[i+1] (clamped). arr must be ascending. */
function bracket(arr: number[], x: number): number {
  let lo = 0;
  let hi = arr.length - 1;
  if (x <= arr[0]) return 0;
  if (x >= arr[hi]) return Math.max(0, hi - 1);
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= x) lo = mid;
    else hi = mid;
  }
  return lo;
}

function lerp(a: LngLat, b: LngLat, f: number): LngLat {
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** Position, mile and heading along a route at `t` seconds after departure. */
export function positionAtTime(
  geometry: LngLat[],
  times: number[],
  miles: number[],
  t: number,
): { point: LngLat; mile: number; bearing: number; arrived: boolean } {
  const last = geometry.length - 1;
  if (t >= times[last]) {
    return { point: geometry[last], mile: miles[last], bearing: bearingOf(geometry[last - 1] ?? geometry[last], geometry[last]), arrived: true };
  }
  const i = bracket(times, Math.max(0, t));
  const span = times[i + 1] - times[i];
  const f = span > 0 ? (t - times[i]) / span : 0;
  return {
    point: lerp(geometry[i], geometry[i + 1], f),
    mile: miles[i] + (miles[i + 1] - miles[i]) * f,
    bearing: bearingOf(geometry[i], geometry[i + 1]),
    arrived: false,
  };
}

/** Sub-line between two mile markers, with interpolated ends. */
export function sliceByMiles(geometry: LngLat[], miles: number[], from: number, to: number): LngLat[] {
  const at = (m: number): LngLat => {
    const i = bracket(miles, m);
    const span = miles[i + 1] - miles[i];
    const f = span > 0 ? Math.min(1, Math.max(0, (m - miles[i]) / span)) : 0;
    return lerp(geometry[i], geometry[i + 1] ?? geometry[i], f);
  };
  const out: LngLat[] = [at(from)];
  for (let i = 0; i < miles.length; i++) {
    if (miles[i] > from && miles[i] < to) out.push(geometry[i]);
  }
  out.push(at(to));
  return out;
}

function bearingOf(a: LngLat, b: LngLat): number {
  const toRad = Math.PI / 180;
  const y = Math.sin((b[0] - a[0]) * toRad) * Math.cos(b[1] * toRad);
  const x =
    Math.cos(a[1] * toRad) * Math.sin(b[1] * toRad) -
    Math.sin(a[1] * toRad) * Math.cos(b[1] * toRad) * Math.cos((b[0] - a[0]) * toRad);
  return (Math.atan2(y, x) / toRad + 360) % 360;
}

export function boundsOf(lines: LngLat[][]): [LngLat, LngLat] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const line of lines)
    for (const [x, y] of line) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  return [[minX, minY], [maxX, maxY]];
}
