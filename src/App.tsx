/**
 * OBSIDIAN CAPITAL — AI Portfolio Intelligence
 *
 * A dark, premium stock portfolio dashboard. The AI analyst (Siri Orb) is a
 * first-class citizen of the layout: it sits in a right rail beside the hero
 * chart with its bottom edge aligned to the Holdings / Risk row (shared
 * boundary), streams answers from the same data model that drives the charts
 * and surfaces suggested questions inline. It closes with an X (or Esc) into
 * a small bottom-right launcher and reopens with the thread intact — the
 * dashboard expands to full width while it is closed.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';
import { Flip } from 'gsap/Flip';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Landmark,
  Layers,
  MoveUpRight,
  Newspaper,
  PieChart,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  portfolio,
  fmtUsd,
  fmtPct,
  fmtPrice,
  type RangeKey,
} from './data/portfolio';
import { MonoArea, MonoDonut, MonoBars, Sparkline, type DonutSlice } from './components/mono-charts';
import { SiriOrb } from './components/siri-orb';
import type { OrbState } from './components/orb-state';
import { assistantReply, tokenize, SUGGESTED_QUESTIONS } from './components/assistant';

gsap.registerPlugin(useGSAP, Flip);

/** Render **bold** markdown spans inside assistant replies. */
function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
          <strong key={i} className="font-semibold text-ink-100">
            {part.slice(2, -2)}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

/* ================================================================
 * palette — one ink per semantic role, all deep-space neutrals
 * ================================================================ */

const INK = {
  mint: '#34d399',
  mintDim: '#0f5c46',
  sky: '#38bdf8',
  violet: '#818cf8',
  amber: '#fbbf24',
  rose: '#fb7185',
  slate: '#94a3b8',
} as const;

const SECTOR_COLORS: Array<[string, string]> = [
  ['Semiconductors', INK.mint],
  ['Consumer Tech', INK.sky],
  ['Software', INK.violet],
  ['E-Commerce', INK.amber],
  ['Auto & EV', INK.rose],
  ['Internet', '#22d3ee'],
  ['Social', '#e879f9'],
  ['Financials', '#a5b4fc'],
  ['Healthcare', '#4ade80'],
  ['Energy', '#fcd34d'],
  ['Payments', '#7dd3fc'],
];

const sectorColor = (sector: string) =>
  SECTOR_COLORS.find(([s]) => s === sector)?.[1] ?? INK.slate;

/* ================================================================
 * shared atoms
 * ================================================================ */

function Chip({
  active,
  children,
  onClick,
}: {
  active?: boolean;
  children: React.ReactNode;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-[11px] font-medium tracking-wide transition-all duration-200 ${
        active
          ? 'border-mint-300/40 bg-mint-400/15 text-mint-200'
          : 'border-white/10 bg-white/[0.03] text-ink-300 hover:border-white/20 hover:text-ink-100'
      }`}
    >
      {children}
    </button>
  );
}

function Panel({
  title,
  icon,
  children,
  className,
  actions,
}: {
  title: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  actions?: React.ReactNode;
}) {
  return (
    <section className={`surface-card p-5 ${className ?? ''}`}>
      <header className="mb-4 flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.14em] text-dim">
          {icon}
          {title}
        </h2>
        {actions}
      </header>
      {children}
    </section>
  );
}

/** Big number that counts up on mount — premium feel. */
function AnimatedCounter({
  value,
  format,
  className,
}: {
  value: number;
  format: (v: number) => string;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  // Keep the latest formatter without restarting the count-up on every render.
  const formatRef = useRef(format);
  formatRef.current = format;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fmt = (v: number) => formatRef.current(v);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = fmt(value);
      return;
    }
    const start = performance.now();
    const dur = 1100;
    let raf = 0;
    const tick = (now: number) => {
      // rAF timestamps can precede `start`; clamp so progress never goes negative.
      const t = Math.min(1, Math.max(0, (now - start) / dur));
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = fmt(value * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span ref={ref} className={className} />;
}

/* ================================================================
 * AI analyst panel — orb + stream + suggestions
 * ================================================================ */

interface Message {
  role: 'user' | 'assistant';
  text: string;
  chips?: string[];
  streaming?: boolean;
}

function AiPanel({
  state,
  messages,
  onAsk,
  onReset,
  onClose,
}: {
  state: OrbState;
  messages: Message[];
  onAsk: (q: string) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<string[]>([]);

  // Esc closes the chat window.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const submit = (q: string) => {
    const t = q.trim();
    if (!t) return;
    setHistory((h) => [...h.slice(-3), t]);
    setQuestion('');
    onAsk(t);
  };

  return (
    <section
      role="dialog"
      aria-label="AI portfolio analyst chat"
      className="surface-card flex h-full min-h-[420px] flex-col overflow-hidden p-0"
    >
      {/* orb header — original rail look; X overlays the card's top-right */}
      <div className="relative flex flex-col items-center gap-2 overflow-hidden rounded-t-[1.25rem] border-b border-white/5 px-6 pb-5 pt-6">
        <div
          className="pointer-events-none absolute inset-0 opacity-60"
          style={{
            background:
              'radial-gradient(58% 90% at 50% -10%, rgba(56,189,248,0.16) 0%, rgba(52,211,153,0.10) 42%, transparent 75%)',
          }}
        />
        <button
          type="button"
          onClick={onClose}
          title="Close chat (Esc)"
          aria-label="Close chat"
          className="absolute top-3 right-3 z-10 rounded-full p-1.5 text-ink-400 transition-colors hover:bg-white/[0.06] hover:text-ink-100 focus:outline-none"
        >
          <X size={16} strokeWidth={2} />
        </button>
        <div className="relative">
          <SiriOrb size={84} state={state} />
        </div>
        <div className="relative mt-1 flex items-center gap-1.5">
          <span
            className={`h-1.5 w-1.5 rounded-full transition-all ${
              state === 'error' ? 'bg-rose-400' : state === 'idle' ? 'bg-mint-300/70' : 'bg-mint-300'
            }`}
            style={{
              boxShadow: state === 'error' ? undefined : '0 0 8px rgba(52,211,153,0.8)',
            }}
          />
          <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-faint">
            {state === 'idle' ? 'Analyst online' : state}
          </span>
        </div>
      </div>

      {/* transcript */}
      <div ref={scroller} className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 md:px-6 md:py-5">
        {messages.map((m, i) => (
          <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.role === 'assistant' ? (
              <div className="max-w-[92%]">
                <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-mint-300/80">
                  <Sparkles size={11} />
                  {m.streaming ? 'Analyzing portfolio' : 'Portfolio Analyst'}
                </div>
                <p
                  className={`whitespace-pre-line rounded-2xl rounded-tl-md border border-white/[0.07] bg-white/[0.035] px-4 py-3 text-[13.5px] leading-relaxed text-ink-200 ${
                    m.streaming ? 'after:ml-1 after:inline-block after:h-3 after:w-[2px] after:animate-pulse after:bg-mint-300/80 after:align-middle' : ''
                  }`}
                >
                  <RichText text={m.text} />
                </p>
                {m.chips && !m.streaming && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.chips.map((c) => (
                      <Chip key={c} onClick={() => submit(c)}>{c}</Chip>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="max-w-[85%] rounded-2xl rounded-tr-md border border-mint-300/20 bg-mint-400/10 px-4 py-3 text-[13.5px] leading-relaxed text-mint-100">
                {m.text}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* suggested questions — only while transcript short */}
      {messages.length <= 2 && (
        <div className="shrink-0 px-4 pb-3 md:px-6">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-faint">Try asking</p>
          <div className="flex flex-wrap gap-1.5">
            {SUGGESTED_QUESTIONS.slice(0, 4).map((q) => (
              <Chip key={q} onClick={() => submit(q)}>{q}</Chip>
            ))}
          </div>
        </div>
      )}

      {/* composer */}
      <div className="shrink-0 border-t border-white/5 p-3 md:p-4">
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/30 py-1.5 pl-4 pr-1.5 backdrop-blur focus-within:border-mint-300/40">
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit(question);
            }}
            placeholder="Ask about positions, risk, taxes…"
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink-100 placeholder:text-ink-500 focus:outline-none"
          />
          {history.length > 0 && (
            <button
              type="button"
              onClick={onReset}
              title="Reset conversation"
              className="rounded-full p-1.5 text-ink-500 transition-colors hover:text-ink-200"
            >
              <ShieldAlert size={15} />
            </button>
          )}
          <button
            type="button"
            onClick={() => submit(question)}
            disabled={!question.trim()}
            className="rounded-full bg-mint-300 p-2 text-ink-950 transition-all hover:bg-mint-200 disabled:opacity-30"
          >
            <MoveUpRight size={15} />
          </button>
        </div>
        <p className="mt-2.5 text-center text-[10px] text-faint">
          Mock data · simulated analyst · not investment advice
        </p>
      </div>
    </section>
  );
}

/* ================================================================
 * the dashboard
 * ================================================================ */

type Ranges = { key: RangeKey; label: string }[];
const RANGE_TABS: Ranges = [
  { key: '1M', label: '1M' },
  { key: '3M', label: '3M' },
  { key: '6M', label: '6M' },
  { key: '1Y', label: '1Y' },
];

export default function App() {
  const pf = portfolio;

  const [range, setRange] = useState<RangeKey>('3M');
  const [compare, setCompare] = useState(false);
  const [aiMessages, setAiMessages] = useState<Message[]>([]);
  const [orbState, setOrbState] = useState<OrbState>('idle');
  const [chatOpen, setChatOpen] = useState(true);
  const [activeSector, setActiveSector] = useState<number | null>(null);
  const [activeTicker, setActiveTicker] = useState<string | null>(null);

  const layoutRoot = useRef<HTMLDivElement>(null);
  const flipState = useRef<Flip.FlipState | null>(null);

  // FLIP transition: snapshot the persistent panels before the rail mounts/unmounts,
  // then tween them from the snapshot onto their new grid tracks after the DOM commit.
  const toggleChat = (open: boolean) => {
    const root = layoutRoot.current;
    if (root && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // stop the launcher's idle loop before it unmounts / before measuring
      const pill = root.querySelector<HTMLButtonElement>('button[aria-label="Open AI portfolio analyst chat"]');
      if (pill) gsap.killTweensOf(pill);
      const panels = root.querySelectorAll('section.surface-card:not([role="dialog"])');
      gsap.killTweensOf(panels);
      gsap.set(panels, { clearProps: 'x,y,scaleX,scaleY,transformOrigin' });
      flipState.current = Flip.getState(panels);
    }
    setChatOpen(open);
  };

  useGSAP(
    (_context, contextSafeArg) => {
      // @gsap/react's callback types mark contextSafe optional though it is always provided
      const contextSafe = contextSafeArg as <T extends Function>(func: T) => T;
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const state = flipState.current;
      flipState.current = null;

      if (state) {
        Flip.from(state, { duration: reduced ? 0 : 0.45, ease: 'power2.inOut' });

        // fresh rail on open: fade/slide it in on top of the layout flip
        if (chatOpen && !reduced) {
          const rail = layoutRoot.current?.querySelector('aside');
          if (rail) {
            gsap.from(rail, { opacity: 0, x: 24, duration: 0.35, ease: 'power2.out', delay: 0.08 });
          }
        }
      }

      if (!chatOpen) {
        // launcher pill: springy entrance, then perpetual float + breathing glow.
        // GSAP owns scale too — hover/press feedback are contextSafe tweens instead
        // of CSS classes (GSAP's inline transform/scale would beat them in the cascade).
        // Also runs on the very first mount (no flip state yet), where a bare
        // `if (!state) return` would skip it.
        const pill = layoutRoot.current?.querySelector<HTMLButtonElement>(
          'button[aria-label="Open AI portfolio analyst chat"]',
        );
        if (pill && !reduced) {
          const shadowBase = '0 16px 44px -16px rgba(0, 0, 0, 0.8)';
          gsap.set(pill, { scale: 1 });
          const startIdle = () => {
            gsap.to(pill, { y: -6, duration: 1.5, ease: 'sine.inOut', repeat: -1, yoyo: true });
            gsap.fromTo(
              pill,
              { boxShadow: `${shadowBase}, 0 0 14px rgba(52, 211, 153, 0.15)` },
              {
                boxShadow: `${shadowBase}, 0 0 30px rgba(52, 211, 153, 0.4)`,
                duration: 1.5,
                ease: 'sine.inOut',
                repeat: -1,
                yoyo: true,
              },
            );
          };
          gsap.from(pill, {
            opacity: 0,
            y: 20,
            scale: 0.8,
            duration: 0.5,
            ease: 'back.out(1.9)',
            delay: 0.15,
            onComplete: contextSafe(startIdle),
          });

          const pop = contextSafe((over: boolean) => {
            gsap.to(pill, { scale: over ? 1.04 : 1, duration: 0.2, ease: 'power2.out', overwrite: 'auto' });
          });
          const down = contextSafe(() => gsap.to(pill, { scale: 0.95, duration: 0.12, overwrite: 'auto' }));
          const up = contextSafe(() => gsap.to(pill, { scale: 1, duration: 0.2, overwrite: 'auto' }));
          const onEnter = () => pop(true);
          const onLeave = () => pop(false);
          pill.addEventListener('pointerenter', onEnter);
          pill.addEventListener('pointerleave', onLeave);
          pill.addEventListener('pointerdown', down);
          pill.addEventListener('pointerup', up);

          return () => {
            pill.removeEventListener('pointerenter', onEnter);
            pill.removeEventListener('pointerleave', onLeave);
            pill.removeEventListener('pointerdown', down);
            pill.removeEventListener('pointerup', up);
          };
        }
      }
      return;
    },
    { dependencies: [chatOpen], revertOnUpdate: true, scope: layoutRoot },
  );

  const active = pf.ranges[range];

  // slice the full daily series to the chosen range
  const series = useMemo(() => {
    const days = range === '1M' ? 31 : range === '3M' ? 92 : range === '6M' ? 183 : 253;
    return pf.series.slice(-days);
  }, [pf.series, range]);

  const baseline = useMemo(() => pf.benchmark.slice(-series.length), [pf.benchmark, series.length]);

  const donutSlices: DonutSlice[] = useMemo(
    () => pf.sectors.map((s) => ({ label: s.sector, value: s.value, color: sectorColor(s.sector) })),
    [pf.sectors],
  );

  const barItems = useMemo(
    () =>
      [...pf.holdings]
        .sort((a, b) => b.plPct - a.plPct)
        .map((h) => ({
          ticker: h.ticker,
          label: `${h.ticker}  ${fmtPct(h.plPct)}`,
          pct: h.plPct,
          value: h.pl,
          color: h.plPct >= 0 ? INK.mint : INK.rose,
        })),
    [pf.holdings],
  );

  /* ---------- AI plumbing ---------- */

  const streamReply = (question: string) => {
    const rep = assistantReply(question);
    setAiMessages((prev) => [...prev, { role: 'user', text: question }, { role: 'assistant', text: '', chips: rep.chips, streaming: true }]);
    setOrbState('thinking');

    const tokens = tokenize(rep.text);
    const thinkingMs = 420 + question.length * 6;
    const perToken = Math.max(14, 780 / tokens.length);

    window.setTimeout(() => {
      setOrbState('streaming');
      let i = 0;
      const step = () => {
        // advance a few tokens per frame for realistic cadence
        i += 2;
        const text = tokens.slice(0, i).join('');
        const done = i >= tokens.length;
        setAiMessages((prev) => {
          const next = [...prev];
          const last = next[next.length - 1];
          if (last && last.role === 'assistant') {
            next[next.length - 1] = { ...last, text, streaming: !done };
          }
          return next;
        });
        if (!done) {
          window.setTimeout(step, perToken * 2);
        } else {
          setOrbState('done');
          window.setTimeout(() => setOrbState('idle'), 1400);
        }
      };
      step();
    }, thinkingMs);
  };

  const handleAsk = (q: string) => {
    if (q === '__greet__') {
      const rep = assistantReply('hello');
      setAiMessages([{ role: 'assistant', text: '', chips: rep.chips, streaming: true }]);
      setOrbState('thinking');
      window.setTimeout(() => {
        setOrbState('streaming');
        const tokens2 = tokenize(rep.text);
        let i = 0;
        const step = () => {
          i += 2;
          setAiMessages([{ role: 'assistant', text: tokens2.slice(0, i).join(''), chips: rep.chips, streaming: i < tokens2.length }]);
          if (i < tokens2.length) window.setTimeout(step, 18);
          else {
            setOrbState('done');
            window.setTimeout(() => setOrbState('idle'), 1400);
          }
        };
        step();
      }, 500);
      return;
    }
    streamReply(q);
  };

  const resetConversation = () => {
    setAiMessages([]);
    setOrbState('idle');
    window.setTimeout(() => handleAsk('__greet__'), 60);
  };

  // Greet once on first open (not on every reopen — history survives close).
  const greeted = useRef(false);
  useEffect(() => {
    if (greeted.current || aiMessages.length > 0) return;
    greeted.current = true;
    handleAsk('__greet__');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- greet is a mount-only bootstrap
  }, []);

  /* ---------- top strip metrics ---------- */

  const up = pf.dayPL >= 0;

  return (
    <div ref={layoutRoot} className="mx-auto max-w-[1440px] px-4 pb-16 pt-6 md:px-8">
      {/* ===== header ===== */}
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-mint-300/25 bg-mint-400/10">
            <Landmark size={19} className="text-mint-300" />
          </div>
          <div>
            <h1 className="text-[15px] font-semibold tracking-tight text-ink-100">Obsidian Capital</h1>
            <p className="text-[11px] text-faint">AI Portfolio Intelligence · Brokerage 8842</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[11px] text-dim sm:flex">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-mint-300" style={{ boxShadow: '0 0 8px rgba(52,211,153,0.9)' }} />
            Market open · NASDAQ
          </span>
          <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-gradient-to-br from-mint-400/30 to-violet-500/20 text-[11px] font-semibold text-ink-100">
            AK
          </div>
        </div>
      </header>

      {/* ===== hero row: value + chart + analyst rail ===== */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* value + chart — full width while the analyst is closed */}
        <div className={`flex flex-col gap-5 ${chatOpen ? 'lg:col-span-8' : 'lg:col-span-12'}`}>
          <section className="surface-card relative overflow-hidden p-6">
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(70% 120% at 12% -20%, rgba(52,211,153,0.14) 0%, transparent 60%)`,
                opacity: compare ? 0 : 1,
              }}
            />
            <div className="relative flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="mb-1 text-[11px] font-medium uppercase tracking-[0.18em] text-faint">
                  Total portfolio value
                </p>
                <p className="font-mono text-[34px] font-semibold leading-none tracking-tight text-ink-100">
                  <AnimatedCounter value={pf.totalValue} format={(v) => fmtUsd(v)} />
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium tabular-nums ${
                      up ? 'bg-mint-400/12 text-mint-200' : 'bg-rose-400/12 text-rose-300'
                    }`}
                  >
                    {up ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                    {fmtUsd(Math.abs(pf.dayPL))} ({fmtPct(pf.dayPLPct)}) today
                  </span>
                  <span className="text-[12px] text-dim">
                    all-time <span className={`font-medium ${pf.totalPL >= 0 ? 'text-mint-300' : 'text-rose-300'}`}>{fmtUsd(pf.totalPL, true)}</span> ({fmtPct(pf.totalPLPct)})
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex rounded-full border border-white/10 bg-black/25 p-0.5">
                  {RANGE_TABS.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setRange(t.key)}
                      className={`rounded-full px-3.5 py-1.5 text-[11.5px] font-medium transition-all ${
                        range === t.key ? 'bg-mint-400/20 text-mint-100 shadow-[0_0_14px_rgba(52,211,153,0.25)]' : 'text-ink-400 hover:text-ink-200'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="relative mt-5 flex items-center justify-between text-[11px] text-faint">
              <span>{range} change</span>
              <span className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setCompare((c) => !c)}
                  className={`rounded-full border px-2.5 py-1 transition-colors ${
                    compare ? 'border-mint-300/40 bg-mint-400/10 text-mint-200' : 'border-white/10 text-ink-400 hover:text-ink-200'
                  }`}
                >
                  {compare ? 'S&P 500 overlay on' : 'Compare S&P 500'}
                </button>
              </span>
            </div>

            <MonoArea
              series={series}
              baseline={compare ? baseline : undefined}
              ink={INK.mint}
              height={252}
            />

            <div className="relative mt-1 flex items-center justify-between px-1 text-[10.5px] tabular-nums text-faint">
              {active.points.map((p) => (
                <span key={p.label}>{p.label}</span>
              ))}
            </div>

            <div className="relative mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.062]">
              {[
                {
                  label: 'Portfolio return',
                  value: fmtPct(active.plPct),
                  sub: `${fmtUsd(active.pl, true)} over ${range}`,
                  accent: active.plPct >= 0 ? 'text-mint-300' : 'text-rose-300',
                },
                {
                  label: 'Current streak',
                  value: '6 up days',
                  sub: `best month +${(8.2).toFixed(1)}%`,
                  accent: 'text-ink-100',
                },
                {
                  label: 'Cash position',
                  value: fmtUsd(pf.cash),
                  sub: `${((pf.cash / pf.totalValue) * 100).toFixed(1)}% of account`,
                  accent: 'text-ink-100',
                },
              ].map((m) => (
                <div key={m.label} className="bg-ink-900/60 p-4" style={{ backgroundColor: 'rgb(10 14 24 / 0.72)' }}>
                  <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-faint">{m.label}</p>
                  <p className={`mt-1.5 text-[15px] font-semibold tabular-nums ${m.accent}`}>{m.value}</p>
                  <p className="mt-0.5 text-[11px] tabular-nums text-dim">{m.sub}</p>
                </div>
              ))}
            </div>
          </section>

          {/* ===== holdings + risk row — natural height (no stretch); bottoms align via grid ===== */}
          <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
            <section className="surface-card p-0 xl:col-span-8">
              <header className="flex items-center justify-between px-5 pb-3 pt-5">
                <h2 className="flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.14em] text-dim">
                  <Layers size={14} />
                  Holdings
                </h2>
                <span className="text-[11px] tabular-nums text-faint">{pf.holdings.length} positions · sorted by value</span>
              </header>
              <div className="max-h-[300px] overflow-auto overscroll-contain">
                <table className="w-full min-w-[640px] text-left">
                  <thead>
                    <tr className="border-y border-white/[0.055] text-[10px] uppercase tracking-[0.14em] text-faint">
                      <th className="py-2.5 pl-5 font-medium">Asset</th>
                      <th className="py-2.5 font-medium">Price</th>
                      <th className="py-2.5 font-medium">Day</th>
                      <th className="py-2.5 font-medium">Total</th>
                      <th className="py-2.5 font-medium">Weight</th>
                      <th className="py-2.5 pr-5 text-right font-medium">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pf.holdings.map((h) => {
                      const isUp = h.dayChangePct >= 0;
                      const isActive = activeTicker === h.ticker;
                      return (
                        <tr
                          key={h.ticker}
                          onPointerEnter={() => setActiveTicker(h.ticker)}
                          onPointerLeave={() => setActiveTicker(null)}
                          className={`group cursor-default border-b border-white/[0.035] transition-colors ${
                            isActive ? 'bg-white/[0.045]' : 'hover:bg-white/[0.03]'
                          }`}
                        >
                          <td className="py-3 pl-5">
                            <div className="flex items-center gap-3">
                              <div
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-[10px] font-bold"
                                style={{
                                  borderColor: `${sectorColor(h.sector)}30`,
                                  background: `${sectorColor(h.sector)}14`,
                                  color: sectorColor(h.sector),
                                }}
                              >
                                {h.ticker.slice(0, 2)}
                              </div>
                              <div>
                                <div className="text-[13px] font-medium text-ink-100">
                                  {h.ticker}
                                </div>
                                <div className="text-[10.5px] text-faint">{h.name}</div>
                              </div>
                              <div className="ml-2 hidden lg:block">
                                <Sparkline data={h.history.slice(-60)} ink={h.plPct >= 0 ? INK.mint : INK.rose} />
                              </div>
                            </div>
                          </td>
                          <td className="py-3 text-[12.5px] tabular-nums text-ink-200">{fmtPrice(h.price)}</td>
                          <td className="py-3">
                            <span
                              className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                                isUp ? 'bg-mint-400/10 text-mint-200' : 'bg-rose-400/10 text-rose-300'
                              }`}
                            >
                              {isUp ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />}
                              {fmtPct(h.dayChangePct)}
                            </span>
                          </td>
                          <td className={`py-3 text-[12.5px] tabular-nums font-medium ${h.plPct >= 0 ? 'text-mint-300' : 'text-rose-300'}`}>
                            {fmtPct(h.plPct)}
                          </td>
                          <td className="py-3">
                            <div className="flex items-center gap-2">
                              <div className="h-1 w-14 overflow-hidden rounded-full bg-white/[0.07]">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.min(100, h.weight * 100)}%`,
                                    background: sectorColor(h.sector),
                                    opacity: isActive ? 1 : 0.6,
                                  }}
                                />
                              </div>
                              <span className="text-[11px] tabular-nums text-dim">{(h.weight * 100).toFixed(1)}%</span>
                            </div>
                          </td>
                          <td className="py-3 pr-5 text-right text-[12.5px] tabular-nums text-ink-100">
                            {fmtUsd(h.value)}
                            <div className={`text-[10.5px] tabular-nums ${h.pl >= 0 ? 'text-mint-400/70' : 'text-rose-400/70'}`}>
                              {fmtUsd(h.pl, true)}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* risk panel */}
            <Panel title="Risk posture" icon={<ShieldAlert size={14} />} className="xl:col-span-4">
              <div className="space-y-4">
                <div className="rounded-xl border border-white/[0.06] bg-black/25 p-4">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-faint">Realized vol</span>
                    <span className="font-mono text-[15px] font-semibold text-ink-100">{pf.volatilityPct.toFixed(1)}%</span>
                  </div>
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/[0.06]">
                    <div className="h-full rounded-full bg-gradient-to-r from-mint-400 to-amber-glow" style={{ width: '62%' }} />
                  </div>
                  <p className="mt-2 text-[10.5px] text-dim">annualized, computed from daily returns</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-white/[0.06] bg-black/25 p-3.5">
                    <p className="text-[10px] uppercase tracking-[0.14em] text-faint">Max drawdown</p>
                    <p className="mt-1 font-mono text-[17px] font-semibold text-rose-300">{pf.maxDrawdownPct.toFixed(1)}%</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.06] bg-black/25 p-3.5">
                    <p className="text-[10px] uppercase tracking-[0.14em] text-faint">Portfolio beta</p>
                    <p className="mt-1 font-mono text-[17px] font-semibold text-ink-100">{pf.beta.toFixed(2)}</p>
                  </div>
                </div>

                {/* concentration: top-5 bar */}
                <div>
                  <div className="mb-2 flex items-baseline justify-between">
                    <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-faint">Top-5 concentration</span>
                    <span className="text-[11px] font-medium tabular-nums text-amber-300">
                      {((pf.holdings.slice(0, 5).reduce((a, h) => a + h.weight, 0)) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex h-3 w-full gap-0.5 overflow-hidden rounded-full">
                    {pf.holdings
                      .slice()
                      .sort((a, b) => b.value - a.value)
                      .slice(0, 5)
                      .map((h) => (
                        <div
                          key={h.ticker}
                          className="h-full transition-opacity"
                          style={{
                            width: `${(h.value / pf.holdings.slice(0, 5).reduce((a, x) => a + x.value, 0)) * 100}%`,
                            background: sectorColor(h.sector),
                            opacity: activeTicker === h.ticker ? 1 : 0.55,
                          }}
                          title={`${h.ticker} — ${fmtUsd(h.value)}`}
                        />
                      ))}
                  </div>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-dim">
                    NVDA alone is {((pf.holdings.find((h) => h.ticker === 'NVDA')!.value / pf.invested) * 100).toFixed(1)}% of invested capital.
                    {pf.beta > 1.2 ? ' Beta above 1: amplified market moves.' : ''}
                  </p>
                </div>
              </div>
            </Panel>
          </div>
        </div>

        {/* ===== AI analyst (right rail) — bottom edge aligned with Holdings / Risk; FLIP-animated on open/close ===== */}
        {chatOpen && (
          // Fixed-height rail: the absolute wrapper fills this grid area, whose height
          // comes from the left stack alone — the growing transcript no longer feeds
          // the grid row (which used to shove Allocation/P&L downward); it scrolls
          // inside instead. Below lg the rail stacks in flow, so it gets a
          // viewport-capped height there.
          <aside className="relative h-[85svh] min-w-0 lg:col-span-4 lg:h-auto">
            <div className="absolute inset-0">
              <AiPanel
                state={orbState}
                messages={aiMessages}
                onAsk={handleAsk}
                onReset={resetConversation}
                onClose={() => toggleChat(false)}
              />
            </div>
          </aside>
        )}
      </div>

      {/* ===== allocation + P&L row — full dashboard width below the boundary, 50 / 50 ===== */}
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
        <Panel
          title="Allocation"
          icon={<PieChart size={14} />}
          actions={
            <span className="text-[11px] tabular-nums text-faint">
              {pf.sectors.length} sectors
            </span>
          }
        >
          <div className="flex flex-col items-center gap-5">
                <MonoDonut
                  slices={donutSlices}
                  size={168}
                  activeIndex={activeSector}
                  onHover={setActiveSector}
                  centerContent={
                    activeSector != null ? (
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.16em] text-faint">
                          {donutSlices[activeSector].label}
                        </p>
                        <p className="mt-0.5 font-mono text-[16px] font-semibold text-ink-100">
                          {((donutSlices[activeSector].value / pf.invested) * 100).toFixed(1)}%
                        </p>
                      </div>
                    ) : (
                      <div>
                        <p className="text-[10px] uppercase tracking-[0.16em] text-faint">Invested</p>
                        <p className="mt-0.5 font-mono text-[16px] font-semibold text-ink-100">{fmtUsd(pf.invested)}</p>
                      </div>
                    )
                  }
                />
                <div className="grid w-full grid-cols-2 gap-x-6">
                  {[0, 1].map((col) => (
                    <ul key={col} className="space-y-1.5">
                      {donutSlices
                        .filter((_, i) => i % 2 === col)
                        .map((s) => {
                          const i = donutSlices.indexOf(s);
                          return (
                            <li
                              key={s.label}
                              onPointerEnter={() => setActiveSector(i)}
                              onPointerLeave={() => setActiveSector(null)}
                              className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-[12px] transition-colors ${
                                activeSector === i ? 'bg-white/[0.05]' : ''
                              }`}
                            >
                              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color, boxShadow: activeSector === i ? `0 0 8px ${s.color}` : undefined }} />
                              <span className="flex-1 truncate text-dim">{s.label}</span>
                              <span className="font-mono text-[11.5px] tabular-nums text-ink-200">
                                {((s.value / pf.invested) * 100).toFixed(1)}%
                              </span>
                            </li>
                          );
                        })}
                    </ul>
                  ))}
                </div>
          </div>
        </Panel>

        <Panel
          title="Total P&L by position"
          icon={<TrendingUp size={14} />}
          actions={
            <button
              type="button"
              onClick={() => setCompare((c) => !c)}
              className="flex items-center gap-1 text-[11px] text-ink-400 transition-colors hover:text-ink-200"
            >
              since purchase
              <ChevronRight size={12} />
            </button>
          }
        >
          <div className="flex h-full flex-col gap-3 pt-1">
            <MonoBars
              items={barItems}
              height={365}
              activeTicker={activeTicker}
              onSelect={(t) => setActiveTicker((cur) => (cur === t ? null : t))}
            />
            <p className="text-[10.5px] text-dim">
              Green = unrealized gain, rose = unrealized loss. Tap a bar to pin it in the holdings table.
            </p>
          </div>
        </Panel>
      </div>

      {/* ===== market tape — full 100% dashboard width ===== */}
      <div className="mt-5">
        <Panel
          title="Market tape"
          icon={<Newspaper size={14} />}
        >
          <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">
            {pf.news.slice(0, 6).map((n) => (
              <article key={n.headline} className="group flex gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-white/[0.035]">
                <div
                  className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${
                    n.tone === 'up' ? 'bg-mint-300' : n.tone === 'down' ? 'bg-rose-400' : 'bg-ink-400'
                  }`}
                />
                <div className="min-w-0">
                  <p className="text-[12.5px] leading-snug text-ink-200 group-hover:text-ink-100">{n.headline}</p>
                  <p className="mt-1 text-[10px] tabular-nums text-faint">
                    {n.source} · {n.time} ET · {n.ticker}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </Panel>
      </div>

      {/* minimized launcher — only while the analyst is closed */}
      {!chatOpen && (
        <div className="fixed bottom-5 right-5 z-50">
          <button
            type="button"
            onClick={() => toggleChat(true)}
            aria-label="Open AI portfolio analyst chat"
            className="flex h-14 items-center gap-3 rounded-full border border-white/10 bg-[#0b111c]/90 pr-5 pl-2 shadow-[0_16px_44px_-16px_rgb(0_0_0/0.8)] backdrop-blur-xl"
          >
            <SiriOrb size={44} state={orbState} />
            <span className="text-[12.5px] font-medium text-ink-100">Ask analyst</span>
          </button>
        </div>
      )}
    </div>
  );
}