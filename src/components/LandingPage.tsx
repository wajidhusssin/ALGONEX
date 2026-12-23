import React from 'react';
import { useTrading } from '../context/TradingContext';
import { LiveNewsMarquee } from './LiveNewsMarquee';
import {
  ArrowRight, Activity, BrainCircuit, ChartNoAxesCombined, ShieldCheck,
  Workflow, Layers3, Gauge, CheckCircle2, LockKeyhole, Zap
} from 'lucide-react';

interface LandingPageProps {
  onLaunch: () => void;
}

const features = [
  { icon: BrainCircuit, title: 'AI market intelligence', body: 'Bring market context, technical signals and strategy questions into one focused workspace.' },
  { icon: Workflow, title: 'Build your own strategies', body: 'Shape rule-based trading ideas, organize them and prepare them for disciplined testing.' },
  { icon: ChartNoAxesCombined, title: 'Backtest before deployment', body: 'Review historical strategy behaviour and inspect results before considering live use.' },
  { icon: Activity, title: 'Connected trading workspace', body: 'Connect supported broker terminals and monitor accounts, orders and positions centrally.' },
  { icon: ShieldCheck, title: 'Risk-first controls', body: 'Keep DEMO and REAL environments separated, with real trading locked until authorized.' },
  { icon: Gauge, title: 'One clear overview', body: 'Follow market activity, trading sessions, analytics and operational status from one dashboard.' },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onLaunch }) => {
  const { riskSettings } = useTrading();
  return (
  <div className="min-h-screen bg-[#F7FAFE] text-[#10243D] selection:bg-sky-100">
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
      <div className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-5 sm:px-8">
        <a href="#top" className="flex items-center gap-3" aria-label="ALGONEX home">
          <span className="flex items-center">
            <img src="/algonex-logo-dark.svg" alt="ALGONEX X Algorithmic Trading" className="h-auto w-[190px] sm:w-[220px]" />
          </span>
        </a>
        <nav className="hidden items-center gap-8 text-sm font-semibold text-slate-600 md:flex">
          <a href="#platform" className="transition hover:text-[#0875C9]">Platform</a>
          <a href="#capabilities" className="transition hover:text-[#0875C9]">Capabilities</a>
          <a href="#risk" className="transition hover:text-[#0875C9]">Risk controls</a>
        </nav>
        <button onClick={onLaunch} className="inline-flex items-center gap-2 rounded-xl bg-[#0B2F55] px-4 py-2.5 text-sm font-bold text-white shadow-md shadow-blue-950/15 transition hover:-translate-y-0.5 hover:bg-[#124675]">
          Launch platform <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </header>

    <main id="top">
      <section className="relative overflow-hidden">
        <div className="pointer-events-none absolute -right-40 -top-24 h-[560px] w-[560px] rounded-full bg-sky-100/70 blur-3xl" />
        <div className="pointer-events-none absolute -left-40 bottom-0 h-[360px] w-[360px] rounded-full bg-emerald-100/60 blur-3xl" />
        <div className="relative mx-auto grid max-w-7xl items-center gap-14 px-5 pb-20 pt-16 sm:px-8 sm:pt-24 lg:grid-cols-[1.02fr_.98fr] lg:gap-10 lg:pb-28">
          <div className="max-w-2xl">
            <div className="mb-8 inline-flex max-w-full items-center">
              <img src="/algonex-logo-dark.svg" alt="ALGONEX X Algorithmic Trading" className="h-auto w-[min(100%,390px)]" />
            </div>
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white/80 px-3.5 py-2 text-xs font-bold tracking-wide text-[#17649A] shadow-sm">
              <span className="h-2 w-2 rounded-full bg-emerald-500" /> AI-ASSISTED ALGORITHMIC TRADING WORKSPACE
            </div>
            <h1 className="text-5xl font-extrabold leading-[1.08] tracking-[-0.045em] text-[#0B2F55] sm:text-6xl lg:text-[68px]">
              Trade with a plan.
              <span className="mt-2 block text-[#1684C8]">Operate with clarity.</span>
            </h1>
            <p className="mt-7 max-w-xl text-lg leading-8 text-slate-600">
              ALGONEX brings strategy building, market intelligence, broker connectivity and risk controls together in one professional trading platform.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <button onClick={onLaunch} className="inline-flex items-center justify-center gap-3 rounded-xl bg-[#0B2F55] px-7 py-4 text-base font-bold text-white shadow-xl shadow-blue-950/15 transition hover:-translate-y-1 hover:bg-[#124675]">
                Explore ALGONEX X <ArrowRight className="h-5 w-5" />
              </button>
              <a href="#capabilities" className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-7 py-4 text-base font-bold text-[#173B5D] transition hover:border-sky-300 hover:bg-sky-50">
                Discover capabilities
              </a>
            </div>
            <div className="mt-9 flex flex-wrap gap-x-6 gap-y-3 text-sm font-semibold text-slate-500">
              <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> DEMO-first workflow</span>
              <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Risk-aware design</span>
              <span className="inline-flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> Desktop and mobile</span>
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-[590px]" id="platform">
            <div className="absolute -inset-5 rounded-[34px] bg-gradient-to-br from-sky-200/60 via-white to-emerald-100/70 blur-xl" />
            <div className="relative overflow-hidden rounded-[26px] border border-slate-200 bg-white shadow-[0_28px_90px_-35px_rgba(11,47,85,0.35)]">
              <div className="flex items-center justify-between border-b border-slate-100 bg-[#FBFDFF] px-5 py-4">
                <div>
                  <div className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">ALGONEX workspace</div>
                  <div className="mt-1 text-sm font-extrabold text-[#0B2F55]">Market overview</div>
                </div>
                <div className="flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-[11px] font-bold text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> DEMO MODE</div>
              </div>
              <div className="grid grid-cols-3 gap-3 p-4 sm:p-5">
                <div className="rounded-xl bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Environment</div><div className="mt-2 text-sm font-extrabold text-[#0B2F55]">DEMO</div><div className="mt-1 text-[10px] text-slate-500">Practice workspace</div></div>
                <div className="rounded-xl bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Risk ceiling</div><div className="mt-2 text-sm font-extrabold text-[#0B2F55]">{Number(riskSettings.maxCombinedRisk).toFixed(2)}%</div><div className="mt-1 text-[10px] leading-4 text-slate-500">Account-level limit · per-trade setting {Number(riskSettings.maxRiskPerTrade).toFixed(2)}%</div></div>
                <div className="rounded-xl bg-slate-50 p-3"><div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Real trading</div><div className="mt-2 flex items-center gap-1.5 text-sm font-extrabold text-rose-600"><LockKeyhole className="h-3.5 w-3.5" /> Locked</div><div className="mt-1 text-[10px] text-slate-500">Owner authorization</div></div>
              </div>
              <div className="px-5 pb-5">
                <div className="flex items-center justify-between"><div className="text-sm font-extrabold text-[#173B5D]">Market activity</div><div className="text-[10px] font-semibold text-slate-400">ILLUSTRATIVE PREVIEW</div></div>
                <div className="mt-4 flex h-48 items-end gap-2 rounded-xl border border-slate-100 bg-gradient-to-b from-sky-50/70 to-white px-4 pb-4 pt-7">
                  {[34,45,40,56,48,63,55,72,66,80,71,91,78,88,96,84,104,94,118,108,126,116,137,128,148,140,158,150].map((height, i) => <div key={i} className="flex-1 rounded-t-sm bg-gradient-to-t from-[#1684C8] to-[#68C4ED]" style={{height: height + 'px', opacity: 0.62 + (i % 4) * 0.1}} />)}
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="flex items-center gap-3 rounded-xl border border-slate-100 p-3"><div className="rounded-lg bg-blue-50 p-2 text-[#1684C8]"><BrainCircuit className="h-4 w-4" /></div><div><div className="text-xs font-bold text-[#173B5D]">AI insights</div><div className="text-[10px] text-slate-500">Context and analysis</div></div></div>
                  <div className="flex items-center gap-3 rounded-xl border border-slate-100 p-3"><div className="rounded-lg bg-emerald-50 p-2 text-emerald-600"><ShieldCheck className="h-4 w-4" /></div><div><div className="text-xs font-bold text-[#173B5D]">Risk controls</div><div className="text-[10px] text-slate-500">Protection first</div></div></div>
                </div>
              </div>
            </div>
            <div className="absolute -bottom-5 -left-3 hidden items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-xl sm:flex">
              <div className="rounded-xl bg-emerald-50 p-2 text-emerald-600"><Zap className="h-5 w-5" /></div>
              <div><div className="text-xs font-extrabold text-[#173B5D]">One connected workspace</div><div className="text-[10px] text-slate-500">Plan · Test · Monitor</div></div>
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Live market news" className="border-y border-slate-200 bg-[#0B2F55] py-8 sm:py-10">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <LiveNewsMarquee />
        </div>
      </section>

      <section id="market-insights" className="border-y border-slate-200 bg-gradient-to-b from-[#F1F7FD] via-white to-[#F7FAFE] py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1.5 text-[11px] font-extrabold tracking-[0.16em] text-[#147DBB]">
                <Activity className="h-3.5 w-3.5" /> MARKET RADAR
              </div>
              <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[#0B2F55] sm:text-4xl">Hot pairs. Clear market focus.</h2>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600 sm:text-base">A quick watchlist of widely followed markets and the themes traders monitor around them.</p>
            </div>
            <div className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-500 shadow-sm md:self-auto">
              <span className="h-2 w-2 rounded-full bg-amber-400" /> Watchlist overview · Not live signals
            </div>
          </div>

          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <article className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:border-sky-200 hover:shadow-xl hover:shadow-slate-200/70">
              <div className="absolute right-0 top-0 h-24 w-24 rounded-full bg-sky-100/70 blur-2xl transition group-hover:bg-sky-200/80" />
              <div className="relative flex items-center justify-between"><span className="text-[10px] font-extrabold tracking-[0.16em] text-slate-400">FOREX MAJOR</span><span className="rounded-lg bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-700">FX</span></div>
              <div className="relative mt-5 text-2xl font-extrabold tracking-tight text-[#0B2F55]">EUR/USD</div>
              <div className="relative mt-2 text-xs font-bold text-[#147DBB]">Central-bank outlook</div>
              <p className="relative mt-2 text-xs leading-5 text-slate-500">Monitor ECB and Federal Reserve expectations, inflation data and rate guidance.</p>
            </article>
            <article className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:border-sky-200 hover:shadow-xl hover:shadow-slate-200/70">
              <div className="absolute right-0 top-0 h-24 w-24 rounded-full bg-indigo-100/70 blur-2xl transition group-hover:bg-indigo-200/80" />
              <div className="relative flex items-center justify-between"><span className="text-[10px] font-extrabold tracking-[0.16em] text-slate-400">FOREX MAJOR</span><span className="rounded-lg bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-700">FX</span></div>
              <div className="relative mt-5 text-2xl font-extrabold tracking-tight text-[#0B2F55]">GBP/USD</div>
              <div className="relative mt-2 text-xs font-bold text-indigo-700">UK data & volatility</div>
              <p className="relative mt-2 text-xs leading-5 text-slate-500">Keep an eye on UK releases, Bank of England signals and liquidity shifts.</p>
            </article>
            <article className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:border-sky-200 hover:shadow-xl hover:shadow-slate-200/70">
              <div className="absolute right-0 top-0 h-24 w-24 rounded-full bg-violet-100/70 blur-2xl transition group-hover:bg-violet-200/80" />
              <div className="relative flex items-center justify-between"><span className="text-[10px] font-extrabold tracking-[0.16em] text-slate-400">FOREX MAJOR</span><span className="rounded-lg bg-violet-50 px-2 py-1 text-[10px] font-bold text-violet-700">FX</span></div>
              <div className="relative mt-5 text-2xl font-extrabold tracking-tight text-[#0B2F55]">USD/JPY</div>
              <div className="relative mt-2 text-xs font-bold text-violet-700">Rates & intervention</div>
              <p className="relative mt-2 text-xs leading-5 text-slate-500">Watch US–Japan yield differences, Bank of Japan policy and currency commentary.</p>
            </article>
            <article className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:border-amber-200 hover:shadow-xl hover:shadow-slate-200/70">
              <div className="absolute right-0 top-0 h-24 w-24 rounded-full bg-amber-100/80 blur-2xl transition group-hover:bg-amber-200/80" />
              <div className="relative flex items-center justify-between"><span className="text-[10px] font-extrabold tracking-[0.16em] text-slate-400">PRECIOUS METAL</span><span className="rounded-lg bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-700">METAL</span></div>
              <div className="relative mt-5 text-2xl font-extrabold tracking-tight text-[#0B2F55]">XAU/USD</div>
              <div className="relative mt-2 text-xs font-bold text-amber-700">Gold & safe-haven demand</div>
              <p className="relative mt-2 text-xs leading-5 text-slate-500">Track real yields, the US dollar, central-bank demand and risk sentiment.</p>
            </article>
            <article className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:border-emerald-200 hover:shadow-xl hover:shadow-slate-200/70">
              <div className="absolute right-0 top-0 h-24 w-24 rounded-full bg-emerald-100/70 blur-2xl transition group-hover:bg-emerald-200/80" />
              <div className="relative flex items-center justify-between"><span className="text-[10px] font-extrabold tracking-[0.16em] text-slate-400">CRYPTO</span><span className="rounded-lg bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700">DIGITAL</span></div>
              <div className="relative mt-5 text-2xl font-extrabold tracking-tight text-[#0B2F55]">BTC/USD</div>
              <div className="relative mt-2 text-xs font-bold text-emerald-700">Momentum & flows</div>
              <p className="relative mt-2 text-xs leading-5 text-slate-500">Follow liquidity, institutional flows, macro risk appetite and volatility.</p>
            </article>
          </div>

          <div className="mt-5 flex flex-col gap-3 rounded-2xl border border-[#D8E8F5] bg-white/90 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 rounded-lg bg-[#EAF5FC] p-2 text-[#147DBB]"><ChartNoAxesCombined className="h-4 w-4" /></div>
              <div><div className="text-sm font-bold text-[#173B5D]">Want broker-verified prices and technical signals?</div><p className="mt-1 text-xs leading-5 text-slate-500">Launch ALGONEX and connect your trading terminal. Live quotes and analysis are shown only when verified market data is available.</p></div>
            </div>
            <button onClick={onLaunch} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0B2F55] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#124675]">Open market workspace <ArrowRight className="h-4 w-4" /></button>
          </div>
        </div>
      </section>

      <section id="capabilities" className="border-y border-slate-200 bg-white py-20 sm:py-24">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="mx-auto max-w-2xl text-center">
            <div className="text-xs font-extrabold tracking-[0.2em] text-[#1684C8]">BUILT FOR DISCIPLINED TRADERS</div>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[#0B2F55] sm:text-4xl">Everything you need to work your trading process</h2>
            <p className="mt-4 text-base leading-7 text-slate-600">From shaping an idea to monitoring a connected account, keep your workflow organized and transparent.</p>
          </div>
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map(({icon: Icon, title, body}) => <article key={title} className="group rounded-2xl border border-slate-200 bg-[#FCFDFF] p-6 transition duration-200 hover:-translate-y-1 hover:border-sky-200 hover:shadow-xl hover:shadow-slate-200/60">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#EAF5FC] text-[#147DBB] transition group-hover:bg-[#0B2F55] group-hover:text-white"><Icon className="h-6 w-6" /></div>
              <h3 className="mt-5 text-lg font-extrabold text-[#123758]">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{body}</p>
            </article>)}
          </div>
        </div>
      </section>

      <section id="risk" className="bg-[#0B2F55] py-20 text-white sm:py-24">
        <div className="mx-auto grid max-w-7xl items-center gap-10 px-5 sm:px-8 lg:grid-cols-[1fr_auto]">
          <div className="max-w-3xl">
            <div className="text-xs font-extrabold tracking-[0.2em] text-sky-300">CONTROL BEFORE EXECUTION</div>
            <h2 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">A risk-first foundation for every trading workflow.</h2>
            <p className="mt-5 max-w-2xl leading-7 text-blue-100/80">ALGONEX is designed to keep practice and live environments distinct. REAL trading remains locked by default and requires explicit owner authorization. Emergency-stop and account risk controls remain central to the platform.</p>
            <div className="mt-7 flex flex-wrap gap-3 text-sm font-semibold text-blue-50">
              <span className="rounded-full border border-white/20 bg-white/10 px-4 py-2">DEMO / REAL separation</span>
              <span className="rounded-full border border-white/20 bg-white/10 px-4 py-2">2.00% open-risk ceiling</span>
              <span className="rounded-full border border-white/20 bg-white/10 px-4 py-2">Global Emergency Stop</span>
            </div>
          </div>
          <div className="flex h-36 w-36 items-center justify-center rounded-[30px] border border-white/15 bg-white/10 shadow-2xl shadow-black/10">
            <ShieldCheck className="h-20 w-20 text-emerald-300" strokeWidth={1.4} />
          </div>
        </div>
      </section>

      <section className="bg-[#F7FAFE] py-20 text-center sm:py-24">
        <div className="mx-auto max-w-3xl px-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E5F3FC] text-[#1684C8]"><Layers3 className="h-7 w-7" /></div>
          <h2 className="mt-6 text-3xl font-extrabold tracking-tight text-[#0B2F55] sm:text-4xl">Bring your trading workflow together.</h2>
          <p className="mx-auto mt-4 max-w-xl leading-7 text-slate-600">Explore the ALGONEX workspace and build a more structured approach to market analysis and strategy management.</p>
          <button onClick={onLaunch} className="mt-8 inline-flex items-center gap-3 rounded-xl bg-[#0B2F55] px-8 py-4 font-bold text-white shadow-lg shadow-blue-950/15 transition hover:-translate-y-1 hover:bg-[#124675]">Launch ALGONEX <ArrowRight className="h-5 w-5" /></button>
          <p className="mt-5 text-xs text-slate-400">Trading involves risk. AI insights are informational and do not guarantee outcomes.</p>
        </div>
      </section>
    </main>

    <footer className="border-t border-slate-200 bg-white py-7">
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-3 px-5 text-xs text-slate-500 sm:flex-row sm:px-8">
        <div className="font-extrabold tracking-[0.16em] text-[#0B2F55]">ALGONEX</div>
        <div>© {new Date().getFullYear()} ALGONEX. All rights reserved.</div>
        <div className="font-extrabold text-[#0B2F55]">Developed by Wajid Hussain</div>
      </div>
    </footer>
  </div>
  );
};
