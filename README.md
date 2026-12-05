# Obsidian Capital

**Live: https://obsidian-capital.keyurib.workers.dev**

Day 6 of [100 Days](https://100days.keyurib.workers.dev): a dark, premium stock portfolio dashboard with an AI analyst built into the layout.

> Concept only: all market data, quotes and headlines are mock data. Not financial advice.

![Obsidian Capital dashboard](docs/screenshot.jpg)

## What it does

- **Portfolio at a glance:** total value with a count-up, today's and all-time P&L, and a hero area chart over 1M, 3M, 6M or 1Y, with an optional S&P 500 comparison.
- **Mono charts:** hand-built SVG area charts, sparklines, a sector donut and bars, all in one deep-space palette with one colour per role.
- **Holdings, risk and news:** 12 positions with sparklines and weights; volatility, max drawdown and beta; a market news feed.
- **Portfolio analyst:** a glowing orb in a right rail that streams answers token by token. Every answer is computed from the same data model that drives the charts, so its figures always match what's on screen. Try "Why did my portfolio drop today?", "What are my biggest risks?" or "Should I rebalance?"
- **Close and reopen:** close the analyst with X or Esc and it shrinks to a launcher in the corner, the dashboard animates to full width (GSAP Flip), and the conversation is kept when you reopen it.
- **Deterministic market:** every price series is a seeded random walk generated backwards from today's close, so every reload shows the same market and every chart ends on the quoted price.
- **Accessible:** keyboard reachable, labelled controls, and `prefers-reduced-motion` respected.

## Stack

React 19, Vite, TypeScript, Tailwind CSS 4, GSAP (with Flip) and Lucide icons. Served as static files by Cloudflare Workers.

## Run it

```bash
npm install
npm run dev       # local dev server
npm run build     # production build into dist/
npx wrangler deploy   # publish dist/ to Cloudflare Workers
```
