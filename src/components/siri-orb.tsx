/**
 * Siri Orb — animated Siri-style orb built from layered conic gradients.
 *
 * Following the SmoothUI Siri Orb component contract
 * (https://smoothui.dev/docs/components/siri-orb): six conic gradients share a
 * CSS `--angle` property that rotates continuously; the AI state decides how
 * strongly the orb responds (rotation speed, saturation, glow scale), and an
 * `amplitude` signal 0–1 modulates its breathing scale. An `rAF` loop drives
 * `useSimulatedAmplitude`-style speech envelopes without re-rendering React.
 *
 * Reimplemented from scratch for this project under its state contract.
 */
import { useEffect, useRef } from 'react';
import type { OrbState } from './orb-state';

const STATE_CONFIG: Record<OrbState, { speed: number; saturate: number; glow: number; desaturate: boolean }> = {
  idle:      { speed: 14,  saturate: 0.78, glow: 0.32, desaturate: false },
  listening: { speed: 6,   saturate: 1.05, glow: 0.58, desaturate: false },
  thinking:  { speed: 3.1, saturate: 1.05, glow: 0.52, desaturate: false },
  streaming: { speed: 7.5, saturate: 0.92, glow: 0.46, desaturate: false },
  done:      { speed: 14,  saturate: 1.0,  glow: 0.36, desaturate: false },
  error:     { speed: 14,  saturate: 0.5,  glow: 0.16, desaturate: true },
};

export function SiriOrb({
  size = 88,
  state = 'idle',
  amplitude,
  className,
  colors = { c1: '#38bdf8', c2: '#818cf8', c3: '#34d399' },
}: {
  size?: number;
  state?: OrbState;
  /** 0–1 reactive signal. Omit to use the state-driven speech envelope. */
  amplitude?: number;
  className?: string;
  colors?: { c1: string; c2: string; c3: string };
}) {
  const shellRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const ampRef = useRef(0.2);
  if (typeof amplitude === 'number') ampRef.current = amplitude;

  useEffect(() => {
    const el = shellRef.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.style.transform = 'scale(1)';
      el.style.setProperty('--orb-speed2', '0s');
      return;
    }
    let raf = 0;
    const loop = () => {
      const st = stateRef.current;
      let target: number;
      if (typeof amplitude === 'number') {
        target = amplitude;
      } else if (st === 'idle') {
        target = 0.16 + 0.05 * Math.sin(performance.now() / 900);
      } else if (st === 'error') {
        target = 0;
      } else if (st === 'streaming') {
        // breathing pulse
        const t = performance.now() / 1000;
        target = 0.30 + 0.16 * Math.sin(t * 2.2);
      } else {
        // thinking/listening: speech-like envelope ~ breathing cadence
        const t = performance.now() / 1000;
        target = Math.max(
          0.06,
          Math.min(
            0.85,
            0.34 + 0.22 * Math.sin(t * 4.4) + 0.16 * Math.sin(t * 4.4 * 1.618) + 0.08 * Math.sin(t * 8.9),
          ),
        );
      }
      // ease towards target so transitions feel physical, not stepped
      ampRef.current += (target - ampRef.current) * 0.12;
      const st2 = STATE_CONFIG[st];
      const scale = 1 + ampRef.current * 0.1 * (st === 'idle' ? 0.5 : 1);
      el.style.transform = `scale(${scale.toFixed(4)})`;
      el.style.filter = st2.desaturate
        ? `saturate(0.45) contrast(0.9)`
        : `saturate(${st2.saturate})`;
      el.style.setProperty('--orb-glow2', String(st2.glow));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [amplitude, state]);

  const cfg = STATE_CONFIG[state];

  return (
    <div
      className={`orb ${className ?? ''}`}
      data-state={state}
      role="img"
      aria-label={`AI assistant — ${state}`}
      style={{
        width: size,
        height: size,
        ['--orb-size' as string]: `${size}px`,
        ['--orb-speed' as string]: `${cfg.speed}s`,
        ['--orb-c1' as string]: colors.c1,
        ['--orb-c2' as string]: colors.c2,
        ['--orb-c3' as string]: colors.c3,
      } as React.CSSProperties}
    >
      <div ref={shellRef} className="orb-shell" data-state={state}>
        <div className="orb-core" />
        <div className="orb-gloss" />
      </div>
    </div>
  );
}

export type { OrbState };