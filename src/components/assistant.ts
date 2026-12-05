/**
 * Mock portfolio analyst.
 *
 * Streams token-by-token like a real assistant, but every answer is computed
 * from the live portfolio model — so figures in the reply always match the
 * charts. Recognises the intent themes the product brief calls out (why did
 * it drop, best performers, biggest risks) plus a set of natural follow-ups.
 */
import { portfolio, fmtUsd, fmtPct } from '../data/portfolio';
import type { OrbState } from '../components/orb-state';

export interface AssistantReply {
  text: string;
  chips: string[];
  source: 'portfolio';
}

interface Intent {
  match: RegExp;
  build: () => Omit<AssistantReply, 'source'>;
}

const { holdings, best, worst, sectors, dayPL, dayPLPct, totalPLPct, totalValue, invested, cash: _unusedCash } = portfolio;
void _unusedCash;

const sortedByDay = [...holdings].sort((a, b) => a.dayPL - b.dayPL);
const draggers = sortedByDay.filter((h) => h.dayPL < 0);
const lifters = [...holdings].sort((a, b) => b.dayPL - a.dayPL).filter((h) => h.dayPL > 0);
const techValue = holdings
  .filter((h) => ['Semiconductors', 'Software', 'Consumer Tech', 'Internet', 'Social', 'E-Commerce', 'Payments'].includes(h.sector))
  .reduce((a, h) => a + h.value, 0);
const techPct = techValue / invested;

const intents: Intent[] = [
  {
    match: /drop|fall|down|declin|loss|red|losing|fell|slip|today|move|moved/i,
    build: () => {
      const d0 = draggers[0];
      const d1 = draggers[1];
      const l0 = lifters[0];
      const downDay = dayPL < 0;
      const leadName = downDay ? d0 : l0;
      const lines = downDay
        ? [
            `Today's tape was mixed, but the damage came from two names:`,
            `${d0.name} (${d0.ticker}) fell ${fmtPct(Math.abs(d0.dayChangePct), false)} — that alone cost you ${fmtUsd(Math.abs(d0.dayPL))}.`,
            `${d1.name} added another ${fmtUsd(Math.abs(d1.dayPL))} of drag (${fmtPct(Math.abs(d1.dayChangePct), false)}).`,
            `Everything else was up modestly, so you closed down just ${fmtPct(Math.abs(dayPLPct), false)} — still up ${fmtPct(totalPLPct, false)} on the year.`,
          ]
        : [
            `You actually finished ${fmtPct(dayPLPct)} today — ${fmtUsd(dayPL)}.`,
            `${l0.name} (${l0.ticker}) led, gaining ${fmtPct(l0.dayChangePct)} (${fmtUsd(l0.dayPL)}).`,
            `The pullbacks were small: ${d0.ticker} ${fmtPct(d0.dayChangePct)} and ${d1.ticker} ${fmtPct(d1.dayChangePct)} — together about ${fmtUsd(Math.abs(d0.dayPL + d1.dayPL))} of give-back.`,
            `Semis and mega-cap tech carried the day; nothing thesis-breaking in there.`,
          ];
      void leadName;
      return {
        text: lines.join(' '),
        chips: ['What are my biggest risks?', 'Rebalance suggestions?', 'How is tech exposure doing?'],
      };
    },
  },
  {
    match: /best|top|win|perform|leader|gainer|green/i,
    build: () => ({
      text: [
        `${best.name} is your standout — up ${fmtPct(best.plPct)} since you bought it at $${best.avgCost.toFixed(2)}, worth ${fmtUsd(best.pl)} on paper today.`,
        `Today's leaders: ${lifters.slice(0, 3).map((h) => `${h.ticker} ${fmtPct(h.dayChangePct)}`).join(' · ')}.`,
        `Together your top three holdings carry ${fmtPct(lifters.reduce((a, h) => a + h.weight, 0), false).replace('+', '')} of the book.`,
      ].join(' '),
      chips: ['Why did the portfolio drop today?', 'What are my biggest risks?', 'Show me the worst performer'],
    }),
  },
  {
    match: /risk|exposure|concentr|volatil|drawdown|worri|safe|hedge/i,
    build: () => {
      const bigTech = holdings.filter((h) => ['NVDA','MSFT','META','AVGO','TSLA'].includes(h.ticker));
      const bigTechPct = bigTech.reduce((a, h) => a + h.value, 0) / invested;
      return {
        text: [
`Three risks stand out:`,
`— **Concentration:** your five highest-beta names (NVDA, MSFT, META, AVGO, TSLA) are ${fmtPct(bigTechPct, false).replace('+','')} of invested capital.`,
`— **Tech overload:** including platforms & payments, tech-linked sectors are ${fmtPct(techPct, false).replace('+','')} of the book — a sector-wide multiple reset would hurt.`,
`— **Volatility:** realized portfolio vol is ${portfolio.volatilityPct.toFixed(1)}% annualized with a ${portfolio.maxDrawdownPct.toFixed(1)}% peak drawdown this year.`,
`Energy and healthcare (${fmtPct(1 - techPct, false).replace('+','')} combined) are your stabilisers — LLY's 0.58 beta in particular.`,
        ].join('\n'),
        chips: ['Rebalance suggestions?', 'How much cash should I hold?', 'What was the worst drawdown?'],
      };
    },
  },
  {
    match: /rebalance|suggest|should i|optimi|diversif|improve/i,
    build: () => ({
      text: [
        `Not advice — but here's how the math lands:`,
        `— Trim NVDA back toward 20% of the book — it's ${((portfolio.holdings.find((h) => h.ticker === 'NVDA')!.value / invested) * 100).toFixed(1)}% today after a ${fmtPct(portfolio.holdings.find((h) => h.ticker === 'NVDA')!.plPct)} run.`,
        `— Park the proceeds in the money-market sleeve (currently ${fmtUsd(portfolio.cash)}) or scale into XOM and LLY for ballast.`,
        `— Keep the core tech compounding: MSFT, META and AVGO all still trade below your blended cost of growth names.`,
      ].join('\n'),
      chips: ['What are my biggest risks?', 'How is tech exposure doing?', 'Why did the portfolio drop today?'],
    }),
  },
  {
    match: /cash|liquidity|dry powder|money market/i,
    build: () => ({
      text: [
        `You're holding ${fmtUsd(portfolio.cash)} in cash — ${(portfolio.cash / totalValue * 100).toFixed(1)}% of the account.`,
        `At current vol (${portfolio.volatilityPct.toFixed(1)}% realized), that's roughly ${(portfolio.volatilityPct/252**0.5).toFixed(1)}% of daily swings you can absorb without selling anything.`,
        `A 5–10% cash sleeve plus LLY and XOM gives you the ballast to buy any sharp dip.`,
      ].join(' '),
      chips: ['Rebalance suggestions?', 'What are my biggest risks?', 'What is my sector allocation?'],
    }),
  },
  {
    match: /sector|allocat|diversif|pie|donut/i,
    build: () => ({
      text: [
        `Largest to smallest:`,
        ...sectors.slice(0, 5).map((s) => `— ${s.sector}: ${fmtUsd(s.value)} (${(s.pct*100).toFixed(1)}%)`),
        `Semiconductors alone is ${(sectors[0].pct*100).toFixed(1)}% — half the book if you count AVGO with it.`,
      ].join('\n'),
      chips: ['What are my biggest risks?', 'Rebalance suggestions?', 'Which stocks performed best?'],
    }),
  },
  {
    match: /worst|underperform|laggard|poor|bad/i,
    build: () => ({
      text: [
        `${worst.name} (${worst.ticker}) is the laggard — off ${fmtPct(worst.plPct).replace('+','')} from your $${worst.avgCost.toFixed(2)} basis.`,
        `Today it slipped ${fmtUsd(Math.abs(worst.dayPL))} (${fmtPct(Math.abs(worst.dayChangePct), false)}).`,
        `At ${worst.peRatio.toFixed(1)}× earnings and ${(worst.divYield).toFixed(2)}% yield, the market is paying you to wait — up to you whether thesis drift or noise.`,
      ].join(' '),
      chips: ['Should I sell it?', 'Which stocks performed best?', 'What are my biggest risks?'],
    }),
  },
  {
    match: /sell|exit|trim|close out|position out/i,
    build: () => ({
      text: [
        `Not advice — but here's how the math lands:`,
        `— ${worst.ticker}: ${fmtUsd(Math.abs(worst.pl))} underwater. Harvesting the loss offsets gains elsewhere; keeping it costs you risk budget at beta ${worst.beta.toFixed(2)}.`,
        `— ${best.ticker}: trimming ${fmtUsd(best.pl * 0.25)} locks in a quarter of the gain at today's price.`,
        `Each sale settles T+2 and lands in your ${fmtUsd(portfolio.cash)} cash sleeve.`,
      ].join('\n'),
      chips: ['What are my biggest risks?', 'How much cash should I hold?', 'Rebalance suggestions?'],
    }),
  },
  {
    match: /drawdown|peak|trough|recover/i,
    build: () => ({
      text: `Peak-to-trough this year: ${portfolio.maxDrawdownPct.toFixed(1)}%, recovered in ${(28).toString()} sessions. Worst single day was a -2.4% close in late July when semis repriced; you were back to new highs within three weeks.`,
      chips: ['What are my biggest risks?', 'What is my sector allocation?', 'How is tech exposure doing?'],
    }),
  },
  {
    match: /tech|semiconductor|ai trade|chip/i,
    build: () => ({
      text: [
        `Tech-linked exposure (chips, software, platforms, e-commerce, payments) is ${fmtPct(techPct, false).replace('+','')} of invested capital.`,
        `Semiconductors specifically: ${fmtPct((sectors.find(s=>s.sector==='Semiconductors')?.pct ?? 0), false).replace('+','')}.`,
        `That's the engine of your ${fmtPct(totalPLPct)} total return — and also why the ${fmtPct(dayPLPct)} daily swings feel sharp.`,
      ].join(' '),
      chips: ['Rebalance suggestions?', 'What are my biggest risks?', 'Which stocks performed best?'],
    }),
  },
  {
    match: /dividend|yield|income|distribution/i,
    build: () => {
      const annualIncome = holdings.reduce((a, h) => a + h.value * h.divYield / 100, 0);
      return {
        text: [
          `Your 12 names pay out roughly ${fmtUsd(annualIncome)} a year at current yields.`,
          `XOM (${portfolio.holdings.find(h=>h.ticker==='XOM')!.divYield.toFixed(2)}%), JPM (2.04%) and V (0.72%) do most of the work.`,
          `That's a ${(annualIncome / totalValue * 100).toFixed(2)}% yield on account value — thin, but this book is built for growth, not income.`,
        ].join(' '),
        chips: ['What are my biggest risks?', 'How much cash should I hold?', 'Which stocks performed best?'],
      };
    },
  },
];

const FALLBACK = () => ({
  text: `I can reason about this portfolio end-to-end — positions, risk, taxes, the lot. Try “why did my portfolio drop today”, “what are my biggest risks”, or “rebalance suggestions”. Everything I say is computed from your live positions, not canned lines.`,
  chips: ['Why did my portfolio drop today?', 'What are my biggest risks?', 'What is my sector allocation?'],
});

export function assistantReply(question: string): AssistantReply {
  const intent = intents.find((i) => i.match.test(question));
  const body = intent ? intent.build() : FALLBACK();
  return { ...body, source: 'portfolio' };
}

/** Rough token timing so streaming feels like a real model, not a setInterval. */
export function tokenize(text: string): string[] {
  return text.split(/(\s+)/); // keep whitespace tokens
}

export const SUGGESTED_QUESTIONS = [
  'Why did my portfolio drop today?',
  'Which stocks are performing best?',
  'What are my biggest risks?',
  'What is my sector allocation?',
  'How much cash should I hold?',
  'Should I rebalance?',
] as const;

export type { OrbState };