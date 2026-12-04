import type { Place, Plan, PlanRequest } from '../types';

const BASE = (import.meta.env.VITE_API_BASE as string | undefined) ?? '';

async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json();
    if (typeof body.detail === 'string') return body.detail;
    const first = Object.entries(body)[0];
    if (first) {
      const [field, msg] = first;
      const text = Array.isArray(msg) ? msg.join(' ') : typeof msg === 'object' ? JSON.stringify(msg) : String(msg);
      return field === 'non_field_errors' ? text : `${field.replace('_', ' ')}: ${text}`;
    }
  } catch {
    /* fall through */
  }
  return `Request failed (${res.status})`;
}

export async function fetchPlan(req: PlanRequest, signal?: AbortSignal): Promise<Plan> {
  const res = await fetch(`${BASE}/api/plan/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
    signal,
  });
  if (!res.ok) throw new Error(await errorMessage(res));
  return res.json();
}

export async function searchPlaces(q: string, signal?: AbortSignal): Promise<Place[]> {
  const res = await fetch(`${BASE}/api/geocode/?q=${encodeURIComponent(q)}`, { signal });
  if (!res.ok) throw new Error(await errorMessage(res));
  return (await res.json()).results;
}
