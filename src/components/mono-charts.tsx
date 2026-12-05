/**
 * Mono charts — single-ink minimalist data visualizers.
 *
 * Built in the spirit of Amicro's mono-charts (https://amicro.vercel.app/mono-charts)
 * and dither-charts: one accent ink per chart, rounded spline geometry, generous
 * negative space, and dithered dot-matrix fills instead of solid gradients.
 * Reimplemented from scratch for this project.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const INK_AXIS = 'rgba(148,163,184,0.10)';

/* ---------------- geometry helpers ---------------- */

type Pt = [number, number];

/** Catmull-Rom control points for segment i → i+1. */
function segment(p0: Pt, p1: Pt, p2: Pt, p3: Pt, tension = 0.16): [Pt, Pt] {
  return [
    [p1[0] + (p2[0] - p0[0]) * tension, p1[1] + (p2[1] - p0[1]) * tension],
    [p2[0] - (p3[0] - p1[0]) * tension, p2[1] - (p3[1] - p1[1]) * tension],
  ];
}

/** Trace a smooth rounded spline on a 2-D context. Points must be x-sorted. */
function traceSpline(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  if (pts.length === 0) return;
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const [c1, c2] = segment(p0, p1, p2, p3);
    ctx.bezierCurveTo(c1[0], c1[1], c2[0], c2[1], p2[0], p2[1]);
  }
}

/** y of the polyline through pts at x (used for the dither fill + hover). */
function yAt(pts: Pt[], x: number): number | null {
  if (pts.length === 0) return null;
  if (x <= pts[0][0]) return pts[0][1];
  const last = pts[pts.length - 1];
  if (x >= last[0]) return last[1];
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i][0]) {
      const a = pts[i - 1];
      const b = pts[i];
      const t = (x - a[0]) / Math.max(1e-9, b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return null;
}

function hexToRgba(hex: string, alpha: number) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Stable pseudo-random for the dither pattern (no flicker on redraw). */
function hash01(a: number, b: number) {
  const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/* ---------------- canvas hook ---------------- */

function useChartCanvas(
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    const canvas = ref.current;
    const parent = canvas?.parentElement;
    if (!canvas || !parent) return;

    let raf = 0;
    const render = () => {
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      if (w === 0 || h === 0) return false;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      drawRef.current(ctx, w, h);
      return true;
    };

    const ro = new ResizeObserver(() => {
      raf = requestAnimationFrame(render);
    });
    ro.observe(parent);
    raf = requestAnimationFrame(render);
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, []);

  return ref;
}

/* =====================================================
 * MonoArea — the hero portfolio chart
 * ===================================================== */

export interface MonoAreaProps {
  series: number[];
  baseline?: number[]; // optional comparison series, re-based at start
  ink: string;
  height?: number;
  onHover?: (index: number | null) => void;
  showEndDot?: boolean;
}

export function MonoArea({
  series,
  baseline,
  ink,
  height = 240,
  onHover,
  showEndDot = true,
}: MonoAreaProps) {
  const PADT = 14;
  const PADB = 22;
  const PADX = 8;
  const [hover, setHover] = useState<number | null>(null);

  // Normalise the comparison series to the portfolio's first value.
  const baseSeries = useMemo(() => {
    if (!baseline || baseline.length !== series.length) return null;
    const k = series[0] / baseline[0];
    return baseline.map((v) => v * k);
  }, [baseline, series]);

  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, w: number, h: number) => {
      const n = series.length;
      if (n < 2 || w < 10) return;

      const lo = Math.min(...series, ...(baseSeries ?? []));
      const hi = Math.max(...series, ...(baseSeries ?? []));
      const span = hi - lo || 1;
      const dLo = lo - span * 0.08;
      const dHi = hi + span * 0.12;
      const chartH = h - PADT - PADB;
      const chartW = w - PADX * 2;
      const toXY = (i: number, v: number): Pt => [
        PADX + (i / (n - 1)) * chartW,
        PADT + (1 - (v - dLo) / (dHi - dLo)) * chartH,
      ];

      const pts = series.map((v, i) => toXY(i, v));
      const floorY = PADT + chartH;
      const y0 = toXY(0, dLo)[1];

      // horizontal axis grid
      ctx.strokeStyle = INK_AXIS;
      ctx.lineWidth = 1;
      for (let g = 0; g <= 3; g++) {
        const y = PADT + (g / 3) * chartH;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(y) + 0.5);
        ctx.lineTo(w, Math.round(y) + 0.5);
        ctx.stroke();
      }

      // — dithered dot-matrix fill under the curve —
      const cell = Math.max(5, Math.round(w / 90)) * 2;
      ctx.save();
      for (let gx = 0; gx < w; gx += cell) {
        const cx = gx + (cell / 2) * 1.0;
        const curveY = yAt(pts, cx);
        if (curveY === null) continue;
        for (let gy = Math.max(PADT, curveY + cell * 0.6); gy < floorY - 2; gy += cell) {
          const cy = gy;
          const depth = (cy - curveY) / Math.max(1, floorY - curveY);
          const density = 0.78 * (1 - depth * 0.8);
          if (hash01(cx / cell, cy / cell) < density) {
            ctx.fillStyle = hexToRgba(ink, 0.42);
            ctx.fillRect(cx - 0.9, cy - 0.9, 1.8, 1.8);
          }
        }
      }
      ctx.restore();

      // — comparison baseline (dotted, mono-dim) —
      if (baseSeries) {
        const basePts = baseSeries.map((v, i) => toXY(i, v));
        ctx.save();
        ctx.setLineDash([2, 5]);
        ctx.strokeStyle = 'rgba(203,213,225,0.30)';
        ctx.lineWidth = 1.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        traceSpline(ctx, basePts);
        ctx.stroke();
        ctx.restore();
      }

      // — the single-ink spline —
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2;
      ctx.beginPath();
      traceSpline(ctx, pts);
      ctx.stroke();
      ctx.restore();

      // — start-of-range baseline marker —
      ctx.strokeStyle = 'rgba(255,255,255,0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PADX, y0 - 0.5);
      ctx.lineTo(w - PADX, y0 - 0.5);
      ctx.stroke();

      // — hover crosshair —
      if (hover !== null && hover >= 0 && hover < n) {
        const [hx] = pts[hover];
        const curveY2 = yAt(pts, hx) ?? pts[hover][1];
        ctx.strokeStyle = hexToRgba(ink, 0.55);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx, PADT);
        ctx.lineTo(hx, floorY);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(hx, curveY2 ?? 0, 4, 0, Math.PI * 2);
        ctx.fillStyle = ink;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#0b1220';
        ctx.stroke();
      }

      // — live end dot —
      if (showEndDot) {
        const [ex, ey] = pts[n - 1];
        ctx.beginPath();
        ctx.arc(ex, ey, 8, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(ink, 0.16);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ex, ey, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = ink;
        ctx.fill();
      }
    },
    [series, baseSeries, ink, hover, showEndDot],
  );

  const canvasRef = useChartCanvas(draw);
  const n = series.length;

  const handleMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onHover) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const t = (e.clientX - rect.left) / rect.width;
    const idx = Math.round(t * (n - 1));
    const clamped = Math.max(0, Math.min(n - 1, idx));
    setHover(clamped);
    onHover(clamped);
  };

  const handleLeave = () => {
    setHover(null);
    onHover?.(null);
  };

  return (
    <div
      className="relative w-full touch-none select-none"
      style={{ height }}
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}

/* =====================================================
 * MonoDonut — sector allocation
 * ===================================================== */

export interface DonutSlice {
  label: string;
  value: number;
  color: string;
}

export function MonoDonut({
  slices,
  size = 190,
  centerContent,
  activeIndex,
  onHover,
}: {
  slices: DonutSlice[];
  size?: number;
  centerContent?: React.ReactNode;
  activeIndex?: number | null;
  onHover?: (i: number | null) => void;
}) {
  const total = slices.reduce((a, s) => a + s.value, 0) || 1;
  const STROKE = 16;
  const GAP = 0.028; // radians fraction of 2π
  const r = (size - STROKE) / 2 - 6;
  const C = 2 * Math.PI * r;

  const segment = (i: number) => {
    const start = slices.slice(0, i).reduce((a, s) => a + (s.value / total), 0);
    const frac = slices[i].value / total;
    return { start, frac };
  };

  return (
    <div
      className="relative"
      style={{ width: size, height: size }}
      onPointerLeave={() => onHover?.(null)}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(148,163,184,0.08)"
          strokeWidth={STROKE}
        />
        {slices.map((s, i) => {
          const { start, frac } = segment(i);
          const len = Math.max(0, frac * C * (1 - GAP) - STROKE);
          const isActive = activeIndex === i;
          const dimmed = activeIndex != null && !isActive;
          return (
            <circle
              key={s.label}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth={isActive ? STROKE + 3 : STROKE}
              strokeLinecap="round"
              strokeDasharray={`${len} ${C}`}
              strokeDashoffset={-start * C * (1 - GAP)}
              opacity={dimmed ? 0.28 : 1}
              className="transition-all duration-300"
              style={{ filter: isActive ? `drop-shadow(0 0 6px ${hexToRgba(s.color, 0.5)})` : undefined }}
              onPointerEnter={() => onHover?.(i)}
            />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        {centerContent}
      </div>
    </div>
  );
}

/* =====================================================
 * MonoBars — performance-by-holding
 * ===================================================== */

export function MonoBars({
  items,
  height = 220,
  onSelect,
  activeTicker,
}: {
  items: Array<{ ticker: string; label: string; pct: number; value: number; color: string }>;
  height?: number;
  onSelect?: (ticker: string) => void;
  activeTicker?: string | null;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const maxAbs = Math.max(...items.map((i) => Math.abs(i.pct)), 0.01);
  return (
    <div className="flex w-full items-end justify-between gap-1" style={{ height }}>
      {items.map((it, i) => {
        const up = it.pct >= 0;
        const hFrac = Math.abs(it.pct) / maxAbs;
        const barH = Math.max(4, hFrac * (height - 40));
        const isActive = activeTicker === it.ticker || hover === i;
        return (
          <div
            key={it.ticker}
            className="group relative flex h-full flex-col items-center justify-end gap-2"
            style={{ flexBasis: `${100 / items.length}%` }}
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
            onClick={() => onSelect?.(it.ticker)}
          >
            {isActive && (
              <div className="absolute -top-1 z-10 whitespace-nowrap rounded-md border border-ink-500/40 bg-ink-840/95 px-2 py-1 text-[10px] font-medium tabular-nums text-ink-100 backdrop-blur">
                {it.label}
              </div>
            )}
            <div
              className="w-full max-w-6 rounded-full transition-all duration-300"
              style={{
                height: barH,
                background: up ? it.color : it.color,
                opacity: isActive ? 1 : 0.7,
                boxShadow: isActive ? `0 0 12px ${hexToRgba(it.color, 0.45)}` : undefined,
              }}
            />
            <span
              className={`text-[9.5px] font-mono tracking-tight transition-colors ${
                isActive ? 'text-ink-100' : 'text-ink-500'
              }`}
            >
              {it.ticker}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* =====================================================
 * Sparkline — tiny mono line for table rows
 * ===================================================== */

export function Sparkline({
  data,
  ink,
  width = 88,
  height = 26,
  strokeWidth = 1.5,
}: {
  data: number[];
  ink: string;
  width?: number;
  height?: number;
  strokeWidth?: number;
}) {
  const lo = Math.min(...data);
  const hi = Math.max(...data);
  const span = hi - lo || 1;
  const pts = data.map((v, i) => {
    const x = (i / (data.length - 1)) * (width - 3) + 1.5;
    const y = (1 - (v - lo) / span) * (height - 4) + 2;
    return [x, y] as Pt;
  });

  // svg path via the same catmull-rom math
  let d = `M ${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const [c1, c2] = segment(p0, p1, p2, p3);
    d += ` C ${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }

  return (
    <svg width={width} height={height} className="overflow-visible">
      <path
        d={d}
        fill="none"
        stroke={ink}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={1.6} fill={ink} />
    </svg>
  );
}

/* =====================================================
 * MonoHeat — risk matrix cells
 * ===================================================== */

export function RiskCell({
  pct,
  ink,
  label,
  value,
}: {
  pct: number;
  ink: string;
  label: string;
  value: string;
}) {
  const w = Math.max(3, Math.min(100, Math.abs(pct) * 100));
  return (
    <div className="flex flex-col gap-2">
      <div className="h-2 w-full overflow-hidden rounded-full bg-white/5">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${w}%`, background: ink }}
        />
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[10px] uppercase tracking-wider text-faint">{label}</span>
        <span className="text-[11px] font-medium tabular-nums text-dim">{value}</span>
      </div>
    </div>
  );
}