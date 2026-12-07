import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { FeatureCollection } from 'geojson';
import type { CanvasSource, GeoJSONSource, MapLayerMouseEvent, MapMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import Box from '@mui/material/Box';
import { boundsOf, positionAtTime, sliceByMiles } from '../lib/geo';
import { createHeatField, type HeatField } from '../lib/heatField';
import { levelColor, levelColorExpression, levelLabel } from '../lib/risk';
import { fmtDuration, fmtNum, fmtTime } from '../lib/format';
import { INK, PAPER } from '../theme';
import type { Checkpoint, Plan, RoutePlan } from '../types';

// maplibre v6 loads its worker next to its own module by default; after Vite
// bundling that file is not there, so point it at the copied worker explicitly.
maplibregl.setWorkerUrl(workerUrl);

const STYLE_URL =
  (import.meta.env.VITE_MAP_STYLE as string | undefined) ?? 'https://tiles.openfreemap.org/styles/positron';

// Used if the basemap can't load, so routes and the weather field still render.
const FALLBACK_STYLE = {
  version: 8 as const,
  sources: {},
  layers: [{ id: 'bg', type: 'background' as const, paint: { 'background-color': '#e9e6dd' } }],
};
const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] };

export type FocusRequest = { cp: Checkpoint; nonce: number } | null;

type Props = {
  plan: Plan | null;
  selectedId: string;
  onSelectRoute: (id: string) => void;
  hour: number; // fractional hours after departure (drives the weather field)
  truckT: number | null; // seconds after departure, null hides the truck
  showHeatmap: boolean;
  focus: FocusRequest;
};

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function checkpointPopupHtml(cp: Checkpoint, routeName: string) {
  const color = levelColor(cp.level);
  const reasons =
    cp.level && cp.level > 0 ? cp.reasons.map((r) => `<div class="pp-reason">${escapeHtml(r)}</div>`).join('') : '';
  return `
    <div class="pp">
      <div class="pp-kicker">${escapeHtml(routeName)} · mile ${Math.round(cp.mile)}</div>
      <div class="pp-head"><span class="pp-dot" style="background:${color}"></span><b>${escapeHtml(cp.level_label)}</b></div>
      <div class="pp-muted">ETA ${escapeHtml(fmtTime(cp.eta))}</div>
      <table class="pp-table">
        <tr><td>Wind</td><td class="num">${fmtNum(cp.wind_mph, 0, ' mph')}</td><td class="pp-muted num">gust ${fmtNum(cp.gust_mph, 0)}</td></tr>
        <tr><td>Rain</td><td class="num">${fmtNum(cp.rain_in, 2, ' in/hr')}</td><td></td></tr>
        <tr><td>Snow</td><td class="num">${fmtNum(cp.snow_in, 2, ' in/hr')}</td><td></td></tr>
      </table>
      ${reasons}
    </div>`;
}

function truckElement() {
  const el = document.createElement('div');
  el.className = 'truck-marker';
  el.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 2 L19 20 L12 16 L5 20 Z" fill="#fff"/></svg>`;
  el.setAttribute('aria-label', 'Truck position preview');
  return el;
}

function endpointElement(text: string) {
  const el = document.createElement('div');
  el.className = 'endpoint-marker';
  el.textContent = text;
  return el;
}

/** Point on a route (between 25% and 75% of its length) that is farthest from the other routes, so bubbles don't stack. */
function labelSpot(route: RoutePlan, others: RoutePlan[], center: number): [number, number] {
  const g = route.geometry;
  const lo = Math.floor(g.length * (center - 0.1));
  const hi = Math.max(lo + 1, Math.floor(g.length * (center + 0.1)));
  const step = Math.max(1, Math.floor((hi - lo) / 24));
  let best = g[Math.floor(g.length / 2)];
  let bestD = -1;
  for (let i = lo; i < hi; i += step) {
    let d = Infinity;
    for (const o of others) {
      const og = o.geometry;
      const s = Math.max(1, Math.floor(og.length / 400));
      for (let j = 0; j < og.length; j += s) {
        const dx = (g[i][0] - og[j][0]) * Math.cos((g[i][1] * Math.PI) / 180);
        const dy = g[i][1] - og[j][1];
        d = Math.min(d, dx * dx + dy * dy);
      }
    }
    if (d > bestD) {
      bestD = d;
      best = g[i];
    }
  }
  return best;
}

function routeTag(r: RoutePlan): { text: string; kind: string } {
  if (r.recommended) return { text: r.no_travel.length ? 'Least bad' : 'Best', kind: 'best' };
  if (r.no_travel.length) return { text: 'No travel', kind: 'bad' };
  if (r.fastest) return { text: 'Fastest', kind: 'fast' };
  return { text: `+${fmtDuration(r.extra_time_vs_fastest_s)} slower`, kind: 'slow' };
}

function routeLabelElement(r: RoutePlan, selected: boolean, onClick: () => void) {
  const tag = routeTag(r);
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `route-label${selected ? ' is-selected' : ''}`;
  el.innerHTML = `<b>${fmtDuration(r.duration_s)}</b><span class="rl-tag rl-${tag.kind}">${escapeHtml(tag.text)}</span>`;
  el.setAttribute('aria-label', `${r.name}: ${fmtDuration(r.duration_s)}, ${tag.text}`);
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick();
  });
  return el;
}

/** Canvas sources only re-read their canvas while "playing"; run one frame, then stop. */
function repaintCanvas(map: maplibregl.Map, id: string) {
  const src = map.getSource(id) as CanvasSource | undefined;
  if (!src) return;
  src.play();
  map.triggerRepaint();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (map.getSource(id) === src) src.pause();
    }),
  );
}

export default function MapView({ plan, selectedId, onSelectRoute, hour, truckT, showHeatmap, focus }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const truckRef = useRef<maplibregl.Marker | null>(null);
  const endpointsRef = useRef<maplibregl.Marker[]>([]);
  const labelsRef = useRef<maplibregl.Marker[]>([]);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const hoverPopupRef = useRef<maplibregl.Popup | null>(null);
  const heatRef = useRef<HeatField | null>(null);
  // Latest props for map event handlers, which are registered once.
  const stateRef = useRef({ plan, hour, selectedId, onSelectRoute });
  useEffect(() => {
    stateRef.current = { plan, hour, selectedId, onSelectRoute };
  }, [plan, hour, selectedId, onSelectRoute]);
  const [ready, setReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const selected: RoutePlan | undefined = plan?.routes.find((r) => r.id === selectedId);

  // ---------------------------------------------------------------- init once
  useEffect(() => {
    const map = new maplibregl.Map({
      container: containerRef.current!,
      style: STYLE_URL,
      center: [-98.5, 39.5],
      zoom: 3.4,
      attributionControl: { compact: true },
      fadeDuration: 0,
    });
    mapRef.current = map;
    if (import.meta.env.DEV) (window as unknown as { __map: unknown }).__map = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

    let fellBack = false;
    const fallback = () => {
      if (fellBack || map.loaded()) return;
      fellBack = true;
      setMapError('Basemap unavailable: showing routes on a plain background');
      map.setStyle(FALLBACK_STYLE);
    };
    map.on('error', () => {
      if (!map.isStyleLoaded()) fallback();
    });
    const styleTimer = window.setTimeout(fallback, 8000);

    map.on('load', () => {
      window.clearTimeout(styleTimer);
      map.addSource('routes', {
        type: 'geojson',
        data: EMPTY,
        attribution:
          'Routing: HERE · Weather: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo.com</a> / <a href="https://api.met.no/" target="_blank" rel="noopener">MET Norway</a> (CC BY 4.0)',
      });
      map.addSource('segments', { type: 'geojson', data: EMPTY });
      map.addSource('checkpoints', { type: 'geojson', data: EMPTY });

      map.addLayer({
        id: 'routes-alt',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'selected'], false],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#5d6b75', 'line-width': 3.5, 'line-opacity': 0.85, 'line-dasharray': [2, 1.5] },
      });
      map.addLayer({
        id: 'routes-alt-hit',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'selected'], false],
        paint: { 'line-color': '#000', 'line-width': 16, 'line-opacity': 0 },
      });
      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'selected'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': INK, 'line-width': 9 },
      });
      map.addLayer({
        id: 'segments',
        type: 'line',
        source: 'segments',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': levelColorExpression(['get', 'level'], '#9e9e9e') as never, 'line-width': 5 },
      });
      map.addLayer({
        id: 'checkpoints',
        type: 'circle',
        source: 'checkpoints',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 3.5, 8, 6, 12, 8],
          'circle-color': levelColorExpression(['get', 'level'], '#9e9e9e') as never,
          'circle-stroke-color': PAPER,
          'circle-stroke-width': 1.5,
        },
      });

      map.on('click', 'routes-alt-hit', (e: MapLayerMouseEvent) => {
        const id = e.features?.[0]?.properties?.id;
        if (id) stateRef.current.onSelectRoute(String(id));
      });
      map.on('click', 'checkpoints', (e: MapLayerMouseEvent) => {
        const f = e.features?.[0];
        const { plan: p, selectedId: sid } = stateRef.current;
        const route = p?.routes.find((r) => r.id === sid);
        const cp = route?.checkpoints[Number(f?.properties?.index)];
        if (!cp || !route) return;
        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ maxWidth: '300px', offset: 8 })
          .setLngLat([cp.lng, cp.lat])
          .setHTML(checkpointPopupHtml(cp, route.name))
          .addTo(map);
      });
      for (const layer of ['routes-alt-hit', 'checkpoints']) {
        map.on('mouseenter', layer, () => (map.getCanvas().style.cursor = 'pointer'));
        map.on('mouseleave', layer, () => (map.getCanvas().style.cursor = ''));
      }

      // Weather hover: forecast for the cell under the cursor at the timeline's hour.
      hoverPopupRef.current = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'hover-pp', offset: 12 });
      map.on('mousemove', (e: MapMouseEvent) => {
        const hp = hoverPopupRef.current!;
        const { plan: p, hour: h } = stateRef.current;
        const field = heatRef.current;
        const onTop = map.queryRenderedFeatures(e.point, { layers: ['checkpoints', 'routes-alt-hit'] });
        const heatVisible = map.getLayer('heat') && map.getLayoutProperty('heat', 'visibility') !== 'none';
        const cell = !p || !field || onTop.length || !heatVisible ? -1 : field.cellAt(e.lngLat.lng, e.lngLat.lat);
        if (!p || cell < 0) {
          hp.remove();
          return;
        }
        const hi = Math.min(p.heatmap.hours, Math.round(h));
        const hm = p.heatmap;
        const level = hm.levels[cell]?.[hi];
        if (level == null || level < 0) {
          hp.remove();
          return;
        }
        const time = new Date(new Date(hm.start).getTime() + hi * 3600_000);
        hp.setLngLat(e.lngLat)
          .setHTML(
            `<div class="pp"><div class="pp-head"><span class="pp-dot" style="background:${levelColor(level)}"></span><b>${levelLabel(level)}</b></div>
             <div class="pp-muted">${escapeHtml(fmtTime(time))}</div>
             <div class="num">Wind ${fmtNum(hm.wind_mph[cell][hi], 0, ' mph')} · Rain ${fmtNum(hm.rain_in[cell][hi], 2, '″/h')} · Snow ${fmtNum(hm.snow_in[cell][hi], 2, '″/h')}</div></div>`,
          )
          .addTo(map);
      });
      map.on('mouseout', () => hoverPopupRef.current?.remove());

      setReady(true);
    });

    const ro = new ResizeObserver(() => map.resize());
    ro.observe(containerRef.current!);
    return () => {
      window.clearTimeout(styleTimer);
      ro.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // ---------------------------------------------------------------- new plan: weather field, endpoints, framing
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    popupRef.current?.remove();
    if (map.getLayer('heat')) map.removeLayer('heat');
    if (map.getSource('heat')) map.removeSource('heat');
    heatRef.current = null;
    endpointsRef.current.forEach((m) => m.remove());
    endpointsRef.current = [];
    if (!plan) return;

    const field = createHeatField(plan.heatmap, plan.routes.map((r) => r.geometry));
    heatRef.current = field;
    field.draw(stateRef.current.hour);
    map.addSource('heat', {
      type: 'canvas',
      canvas: field.canvas,
      coordinates: field.coordinates,
      animate: true,
    });
    map.addLayer(
      { id: 'heat', type: 'raster', source: 'heat', paint: { 'raster-opacity': 1, 'raster-fade-duration': 0 } },
      'routes-alt',
    );
    repaintCanvas(map, 'heat');

    const { origin, destination } = plan.request;
    endpointsRef.current = [
      new maplibregl.Marker({ element: endpointElement('A') }).setLngLat([origin.lng, origin.lat]).addTo(map),
      new maplibregl.Marker({ element: endpointElement('B') }).setLngLat([destination.lng, destination.lat]).addTo(map),
    ];
    const [sw, ne] = boundsOf(plan.routes.map((r) => r.geometry));
    map.fitBounds([sw, ne], { padding: { top: 60, bottom: 150, left: 50, right: 60 }, duration: 700, maxZoom: 10 });
  }, [ready, plan]);

  // ---------------------------------------------------------------- selection
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const routes: FeatureCollection = {
      type: 'FeatureCollection',
      features: (plan?.routes ?? []).map((r) => ({
        type: 'Feature',
        properties: { id: r.id, selected: r.id === selectedId },
        geometry: { type: 'LineString', coordinates: r.geometry },
      })),
    };
    const segments: FeatureCollection = {
      type: 'FeatureCollection',
      features: selected
        ? selected.checkpoints.map((cp) => ({
            type: 'Feature',
            properties: { level: cp.level ?? -1 },
            geometry: {
              type: 'LineString',
              coordinates: sliceByMiles(selected.geometry, selected.miles, cp.covers_from_mi, cp.covers_to_mi),
            },
          }))
        : [],
    };
    const checkpoints: FeatureCollection = {
      type: 'FeatureCollection',
      features: selected
        ? selected.checkpoints.map((cp) => ({
            type: 'Feature',
            properties: { index: cp.index, level: cp.level ?? -1 },
            geometry: { type: 'Point', coordinates: [cp.lng, cp.lat] },
          }))
        : [],
    };
    labelsRef.current.forEach((m) => m.remove());
    labelsRef.current = (plan?.routes ?? []).map((r, i) => {
      const spot = labelSpot(r, plan!.routes.filter((o) => o.id !== r.id), [0.5, 0.3, 0.7][i % 3]);
      return new maplibregl.Marker({
        element: routeLabelElement(r, r.id === selectedId, () => stateRef.current.onSelectRoute(r.id)),
        anchor: 'bottom',
        offset: [0, -6],
      })
        .setLngLat(spot)
        .addTo(map);
    });
    (map.getSource('routes') as GeoJSONSource).setData(routes);
    (map.getSource('segments') as GeoJSONSource).setData(segments);
    (map.getSource('checkpoints') as GeoJSONSource).setData(checkpoints);
  }, [ready, plan, selectedId, selected]);

  // ---------------------------------------------------------------- weather field follows the timeline (no network)
  useEffect(() => {
    const map = mapRef.current;
    const field = heatRef.current;
    if (!ready || !map || !field) return;
    field.draw(hour);
    repaintCanvas(map, 'heat');
  }, [ready, plan, hour]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !map.getLayer('heat')) return;
    map.setLayoutProperty('heat', 'visibility', showHeatmap ? 'visible' : 'none');
  }, [ready, plan, showHeatmap]);

  // ---------------------------------------------------------------- truck preview
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    if (truckT == null || !selected) {
      truckRef.current?.remove();
      truckRef.current = null;
      return;
    }
    const pos = positionAtTime(selected.geometry, selected.times_s, selected.miles, truckT);
    const cp = selected.checkpoints.find((c) => pos.mile >= c.covers_from_mi && pos.mile <= c.covers_to_mi);
    if (!truckRef.current) {
      truckRef.current = new maplibregl.Marker({ element: truckElement(), rotationAlignment: 'map' }).setLngLat(pos.point).addTo(map);
    }
    truckRef.current.setLngLat(pos.point).setRotation(pos.bearing);
    truckRef.current.getElement().style.setProperty('--truck-color', levelColor(cp?.level));
  }, [ready, selected, truckT]);

  // ---------------------------------------------------------------- focus a checkpoint from the list
  useEffect(() => {
    const map = mapRef.current;
    const route = stateRef.current.plan?.routes.find((r) => r.id === stateRef.current.selectedId);
    if (!ready || !map || !focus || !route) return;
    const { cp } = focus;
    map.flyTo({ center: [cp.lng, cp.lat], zoom: Math.max(map.getZoom(), 8), duration: 600 });
    popupRef.current?.remove();
    popupRef.current = new maplibregl.Popup({ maxWidth: '300px', offset: 8 })
      .setLngLat([cp.lng, cp.lat])
      .setHTML(checkpointPopupHtml(cp, route.name))
      .addTo(map);
  }, [ready, focus]);

  return (
    <Box sx={{ position: 'absolute', inset: 0 }}>
      <Box ref={containerRef} sx={{ position: 'absolute', inset: 0 }} />
      {mapError && (
        <Box
          sx={{
            position: 'absolute',
            top: 12,
            right: 56,
            bgcolor: INK,
            color: PAPER,
            px: 1.5,
            py: 0.5,
            borderRadius: '2px',
            fontSize: 12,
          }}
        >
          {mapError}
        </Box>
      )}
    </Box>
  );
}
