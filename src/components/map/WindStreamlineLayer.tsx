import { useEffect, useRef } from 'react';
import { useMap } from 'react-leaflet';
import type { MapGridPoint } from '../../../shared/types';
import { interpolateWindIdw } from '@/lib/mapInterpolation';

interface Particle {
  lat: number;
  lon: number;
  age: number;
  maxAge: number;
}

const PARTICLE_COUNT = 135;

export function WindStreamlineLayer({
  points,
  bounds,
  active,
}: {
  points: MapGridPoint[];
  bounds: [[number, number], [number, number]];
  active: boolean;
}) {
  const map = useMap();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);

  // Keep latest field in a ref so viewport updates don't tear down or restart the animation loop
  const fieldRef = useRef<{
    validWind: Array<
      MapGridPoint & { windSpeedKmh: number; windDirectionDeg: number }
    >;
    bounds: [[number, number], [number, number]];
  }>({ validWind: [], bounds });

  useEffect(() => {
    fieldRef.current = {
      validWind: points.filter(
        (
          p
        ): p is MapGridPoint & {
          windSpeedKmh: number;
          windDirectionDeg: number;
        } =>
          p.windSpeedKmh !== null &&
          p.windDirectionDeg !== null &&
          Number.isFinite(p.windSpeedKmh) &&
          Number.isFinite(p.windDirectionDeg)
      ),
      bounds,
    };
  }, [points, bounds]);

  useEffect(() => {
    if (!active) return;

    const container = map.getContainer();
    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '410';
    container.appendChild(canvas);
    canvasRef.current = canvas;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.remove();
      return;
    }

    function spawnParticle(): Particle {
      const b = map.getBounds();
      const south = Math.max(-85, b.getSouth());
      const north = Math.min(85, b.getNorth());
      const west = b.getWest();
      const east = b.getEast();
      return {
        lat: south + Math.random() * Math.max(0.01, north - south),
        lon: west + Math.random() * Math.max(0.01, east - west),
        age: Math.floor(Math.random() * 40),
        maxAge: 55 + Math.floor(Math.random() * 45),
      };
    }

    const particles: Particle[] = Array.from({ length: PARTICLE_COUNT }, spawnParticle);

    function syncSize() {
      const size = map.getSize();
      canvas.width = size.x;
      canvas.height = size.y;
      ctx!.clearRect(0, 0, canvas.width, canvas.height);
    }

    syncSize();

    function onViewReset() {
      syncSize();
      for (let i = 0; i < particles.length; i++) {
        particles[i] = spawnParticle();
      }
    }

    map.on('moveend', onViewReset);
    map.on('zoomend', onViewReset);
    map.on('resize', onViewReset);

    let lastTime = performance.now();

    function tick(now: number) {
      if (!ctx) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const { validWind } = fieldRef.current;

      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0, 0, 0, 0.1)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = 'source-over';

      if (validWind.length === 0) {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }

      const viewBounds = map.getBounds();
      const vSouth = viewBounds.getSouth();
      const vNorth = viewBounds.getNorth();
      const vWest = viewBounds.getWest();
      const vEast = viewBounds.getEast();
      // Scale particle step proportionally to current viewport span so streamlines look smooth at every zoom
      const latSpan = Math.max(0.05, vNorth - vSouth);
      const stepScale = latSpan * 0.0042 * dt;

      ctx.lineWidth = 1.5;
      ctx.lineCap = 'round';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.age += 1;

        if (
          p.age > p.maxAge ||
          p.lat < vSouth ||
          p.lat > vNorth ||
          p.lon < vWest ||
          p.lon > vEast
        ) {
          particles[i] = spawnParticle();
          continue;
        }

        const vec = interpolateWindIdw(p.lat, p.lon, validWind);
        if (!vec || vec.speedKmh < 0.2) {
          particles[i] = spawnParticle();
          continue;
        }

        const prevPt = map.latLngToContainerPoint([p.lat, p.lon]);
        const nextLat = p.lat + vec.vy * stepScale;
        const nextLon =
          p.lon + (vec.vx * stepScale) / Math.max(0.2, Math.cos((p.lat * Math.PI) / 180));
        const nextPt = map.latLngToContainerPoint([nextLat, nextLon]);

        p.lat = nextLat;
        p.lon = nextLon;

        const alpha = Math.min(0.75, 0.25 + vec.speedKmh / 40);
        ctx.strokeStyle = `rgba(45, 212, 191, ${alpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.moveTo(prevPt.x, prevPt.y);
        ctx.lineTo(nextPt.x, nextPt.y);
        ctx.stroke();
      }

      rafRef.current = requestAnimationFrame(tick);
    }

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      map.off('moveend', onViewReset);
      map.off('zoomend', onViewReset);
      map.off('resize', onViewReset);
      canvas.remove();
      canvasRef.current = null;
    };
  }, [active, map]);

  return null;
}
