import React, { useEffect, useState } from 'react';
import { useTrading } from '../context/TradingContext';
import { mt5Client } from '../lib/mt5Client';
import {
  ArrowRight, Activity, BrainCircuit, ChartNoAxesCombined, ShieldCheck, LogIn,
  Workflow, Layers3, Gauge, CheckCircle2, LockKeyhole, Zap
} from 'lucide-react';

interface LandingPageProps {
  onLaunch: () => void;
  onLogin: () => void;
}

const features = [
  { icon: BrainCircuit, title: 'AI market intelligence', body: 'Bring market context, technical signals and strategy questions into one focused workspace.' },
  { icon: Workflow, title: 'Build your own strategies', body: 'Shape rule-based trading ideas, organize them and prepare them for disciplined testing.' },
  { icon: ChartNoAxesCombined, title: 'Backtest before deployment', body: 'Review historical strategy behaviour and inspect results before considering live use.' },
  { icon: Activity, title: 'Connected trading workspace', body: 'Connect supported broker terminals and monitor accounts, orders and positions centrally.' },
  { icon: ShieldCheck, title: 'Risk-first controls', body: 'Keep DEMO and REAL environments separated, with real trading locked until authorized.' },
  { icon: Gauge, title: 'One clear overview', body: 'Follow market activity, trading sessions, analytics and operational status from one dashboard.' },
];

type HotPair = {
  symbol: string;
  label: string;
  price: number;
  change: number | null;
  timestamp: string | null;
};

const hotPairList = [
  { symbol: 'EURUSD', label: 'EUR/USD', digits: 5, category: 'FOREX MAJOR' },
  { symbol: 'GBPUSD', label: 'GBP/USD', digits: 5, category: 'FOREX MAJOR' },
  { symbol: 'USDJPY', label: 'USD/JPY', digits: 3, category: 'FOREX MAJOR' },
  { symbol: 'XAUUSD', label: 'XAU/USD', digits: 2, category: 'PRECIOUS METAL' },
  { symbol: 'BTCUSD', label: 'BTC/USD', digits: 2, category: 'CRYPTO' }
];

const LiveHotPairs: React.FC = () => {
  const [pairs, setPairs] = useState<HotPair[]>([]);
  const [status, setStatus] = useState<'loading' | 'live' | 'offline'>('loading');

  useEffect(() => {
    let active = true;
    let busy = false;
    const refresh = async () => {
      if (busy) return;
      busy = true;
      try {
        const params = new URLSearchParams();
        hotPairList.forEach(pair => params.append('symbols', pair.symbol));
        const response = await fetch(`https://biquote.io/api/latest?${params.toString()}`, {
          headers: { Accept: 'application/json' },
          cache: 'no-store',
          signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error(`Market data HTTP ${response.status}`);
        const payload = await response.json();
        const data = payload?.data ?? payload?.quotes ?? payload;
        const next: HotPair[] = hotPairList.flatMap(item => {
          const raw = Array.isArray(data)
            ? data.find((entry: any) => String(entry.symbol ?? entry.name ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '') === item.symbol)
            : data?.[item.symbol];
          if (!raw || typeof raw !== 'object') return [];
          const price = Number(raw.mid ?? raw.price ?? raw.rate ?? raw.last ?? raw.bid);
          if (!Number.isFinite(price) || price <= 0) return [];
          const rawTime = raw.timestamp ?? raw.time ?? raw.updatedAt ?? raw.updated_at ?? raw.datetime;
          const parsedTime = rawTime == null ? null : (typeof rawTime === 'number' ? new Date(rawTime < 1e12 ? rawTime * 1000 : rawTime) : new Date(rawTime));
          return [{
            symbol: item.symbol,
            label: item.label,
            price,
            change: Number.isFinite(Number(raw.dayDiffPercent)) ? Number(raw.dayDiffPercent) : Number.isFinite(Number(raw.changePercent)) ? Number(raw.changePercent) : null,
            timestamp: parsedTime && !Number.isNaN(parsedTime.getTime()) ? parsedTime.toISOString() : null
          }];
        });
        if (!active) return;
        setPairs(next);
        setStatus(next.length ? 'live' : 'offline');
      } catch {
        if (active) {
          setPairs([]);
          setStatus('offline');
        }
      } finally { busy = false; }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, []);

  const price = (value: number, digits: number) => value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const ranked = pairs.filter(pair => pair.change != null).slice().sort((a, b) => (b.change ?? 0) - (a.change ?? 0));
  const winner = ranked[0] && (ranked[0].change ?? 0) > 0 ? ranked[0] : null;
  const loser = ranked[ranked.length - 1] && (ranked[ranked.length - 1].change ?? 0) < 0 ? ranked[ranked.length - 1] : null;
  return <>
    <div className="mt-7 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
      <div className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 sm:p-5">
        <div className="min-w-0 flex-1"><div className="text-[10px] font-extrabold tracking-[0.12em] text-emerald-700">TOP WINNER · 24H</div><div className="mt-2 break-words text-lg font-extrabold text-[#0B2F55] sm:text-xl">{winner?.label ?? '—'}</div><div className="mt-1 text-xs leading-5 text-slate-500">{winner ? 'Strongest positive move in this watchlist' : 'No positive move confirmed from the feed'}</div></div>
        <div className="shrink-0 text-right text-xl font-extrabold tabular-nums text-emerald-700 sm:text-2xl">{winner ? `+${winner.change!.toFixed(2)}%` : '—'}</div>
      </div>
      <div className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50/80 p-4 sm:p-5">
        <div className="min-w-0 flex-1"><div className="text-[10px] font-extrabold tracking-[0.12em] text-rose-700">TOP LOSER · 24H</div><div className="mt-2 break-words text-lg font-extrabold text-[#0B2F55] sm:text-xl">{loser?.label ?? '—'}</div><div className="mt-1 text-xs leading-5 text-slate-500">{loser ? 'Weakest negative move in this watchlist' : 'No negative move confirmed from the feed'}</div></div>
        <div className="shrink-0 text-right text-xl font-extrabold tabular-nums text-rose-700 sm:text-2xl">{loser ? `${loser.change!.toFixed(2)}%` : '—'}</div>
      </div>
    </div>
    <div className="mt-5 grid min-w-0 gap-4 lg:grid-cols-2">
      <section className="min-w-0 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-emerald-100 bg-emerald-50/70 px-4 py-3">
          <div><div className="text-xs font-extrabold tracking-[0.14em] text-emerald-800">ALL WINNERS</div><div className="mt-1 text-[11px] text-emerald-700">Ranked strongest gain to smallest · 24H</div></div>
          <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800">{pairs.filter(pair => pair.change != null && pair.change > 0).length} pairs</span>
        </div>
        <div className="divide-y divide-slate-100">
          {pairs.filter(pair => pair.change != null && pair.change > 0).slice().sort((a, b) => (b.change ?? 0) - (a.change ?? 0)).map((pair, index) => (
            <div key={pair.symbol} className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3"><span className="w-5 shrink-0 text-xs font-bold text-slate-400">{index + 1}</span><div className="min-w-0"><div className="truncate text-sm font-bold text-[#0B2F55]">{pair.label}</div><div className="text-[10px] text-slate-400">{pair.symbol}</div></div></div>
              <div className="shrink-0 text-right"><div className="text-sm font-extrabold tabular-nums text-emerald-700">+{pair.change!.toFixed(2)}%</div><div className="text-[10px] text-slate-400">24h move</div></div>
            </div>
          ))}
          {pairs.every(pair => pair.change == null || pair.change <= 0) && <div className="px-4 py-5 text-sm text-slate-500">No positive 24-hour moves are currently confirmed by the feed.</div>}
        </div>
      </section>
      <section className="min-w-0 overflow-hidden rounded-2xl border border-rose-200 bg-white shadow-sm">
        <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50/70 px-4 py-3">
          <div><div className="text-xs font-extrabold tracking-[0.14em] text-rose-800">ALL LOSERS</div><div className="mt-1 text-[11px] text-rose-700">Ranked biggest decline to smallest · 24H</div></div>
          <span className="rounded-full bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-800">{pairs.filter(pair => pair.change != null && pair.change < 0).length} pairs</span>
        </div>
        <div className="divide-y divide-slate-100">
          {pairs.filter(pair => pair.change != null && pair.change < 0).slice().sort((a, b) => (a.change ?? 0) - (b.change ?? 0)).map((pair, index) => (
            <div key={pair.symbol} className="flex min-w-0 items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3"><span className="w-5 shrink-0 text-xs font-bold text-slate-400">{index + 1}</span><div className="min-w-0"><div className="truncate text-sm font-bold text-[#0B2F55]">{pair.label}</div><div className="text-[10px] text-slate-400">{pair.symbol}</div></div></div>
              <div className="shrink-0 text-right"><div className="text-sm font-extrabold tabular-nums text-rose-700">{pair.change!.toFixed(2)}%</div><div className="text-[10px] text-slate-400">24h move</div></div>
            </div>
          ))}
          {pairs.every(pair => pair.change == null || pair.change >= 0) && <div className="px-4 py-5 text-sm text-slate-500">No negative 24-hour moves are currently confirmed by the feed.</div>}
        </div>
      </section>
    </div>
    <div className="inline-flex items-center gap-2 self-start rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-500 shadow-sm md:self-auto">
      <span className={`h-2 w-2 rounded-full ${status === 'live' ? 'bg-emerald-500 animate-pulse' : status === 'loading' ? 'bg-amber-400 animate-pulse' : 'bg-rose-500'}`} />
      {status === 'live' ? 'LIVE · PUBLIC MARKET DATA' : status === 'loading' ? 'Loading public market prices…' : 'PUBLIC PRICE FEED UNAVAILABLE'}
    </div>
    <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      {hotPairList.map(item => {
        const pair = pairs.find(p => p.symbol === item.symbol);
        const positive = (pair?.change ?? 0) > 0;
        const negative = (pair?.change ?? 0) < 0;
        return <article key={item.symbol} className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-1 hover:border-sky-200 hover:shadow-xl hover:shadow-slate-200/70">
          <div className="flex items-center justify-between"><span className="text-[10px] font-extrabold tracking-[0.16em] text-slate-400">{item.category}</span><span className="rounded-lg bg-sky-50 px-2 py-1 text-[10px] font-bold text-sky-700">{item.symbol === 'XAUUSD' ? 'METAL' : item.symbol === 'BTCUSD' ? 'DIGITAL' : 'FX'}</span></div>
          <div className="mt-4 text-xl font-extrabold tracking-tight text-[#0B2F55]">{item.label}</div>
          <div className="mt-3 text-[10px] font-bold uppercase tracking-wide text-slate-400">Indicative market price</div>
          <div className="mt-1 break-all text-lg font-extrabold tabular-nums text-[#0B2F55] sm:text-xl">{pair ? price(pair.price, item.digits) : '—'}</div>
          <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-3">
            <span className="text-[10px] text-slate-500">24h change</span>
            <span className={`text-[10px] font-extrabold ${positive ? 'text-emerald-600' : negative ? 'text-rose-600' : 'text-slate-500'}`}>{pair?.change != null ? `${pair.change > 0 ? '+' : ''}${pair.change.toFixed(2)}%` : '—'}</span>
          </div>
          <div className="mt-2 text-[10px] text-slate-400">{pair?.timestamp ? `Price time: ${new Date(pair.timestamp).toLocaleString()}` : pair ? 'Price time not supplied by provider' : 'No current quote'}</div>
        </article>;
      })}
    </div>
  </>;
};

export const LandingPage: React.FC<LandingPageProps> = ({ onLaunch, onLogin }) => {

  const { riskSettings } = useTrading();
  const [loginOpen, setLoginOpen] = useState(false);
  const [loginStage, setLoginStage] = useState<'login' | 'recover'>('login');
  const [loginPassword, setLoginPassword] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [newLoginPassword, setNewLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');
  const openLogin = () => { setLoginOpen(true); setLoginStage('login'); setLoginError(''); };
  const unlockLanding = async () => {
    setLoginBusy(true); setLoginError('');
    try {
      const response = await fetch('/api/landing-login/unlock', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: loginPassword }), cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to verify password.');
      setLoginOpen(false); setLoginPassword(''); onLogin();
    } catch (error) { setLoginError(error instanceof Error ? error.message : 'Login failed.'); }
    finally { setLoginBusy(false); }
  };
  const recoverLandingPassword = async () => {
    setLoginBusy(true); setLoginError('');
    try {
      if (newLoginPassword.length < 8) throw new Error('New password must be at least 8 characters.');
      await mt5Client.loginOwner(ownerPassword);
      const response = await fetch('/api/landing-login/owner-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + mt5Client.getToken() },
        body: JSON.stringify({ newPassword: newLoginPassword }), cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Password recovery failed.');
      setLoginStage('login'); setLoginPassword(''); setOwnerPassword(''); setNewLoginPassword('');
      setLoginError('Password updated. Sign in with your new password.');
      mt5Client.clearSession();
    } catch (error) { setLoginError(error instanceof Error ? error.message : 'Password recovery failed.'); }
    finally { setLoginBusy(false); }
  };
  return (
  <div className="min-h-screen bg-[#F7FAFE] text-[#10243D] selection:bg-sky-100">
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
      <div className="relative mx-auto flex h-[76px] max-w-7xl items-center justify-between px-5 sm:px-8">
        <a href="#top" className="flex items-center gap-3" aria-label="ALGONEX home">
          <span className="flex items-center">
            <img src="/algonex-logo-light.svg" alt="ALGONEX X Algorithmic Trading" className="h-auto w-[190px] sm:w-[220px]" />
          </span>
        </a>
        <nav className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 text-sm font-semibold text-slate-600 md:flex">
          <a href="#platform" className="transition hover:text-[#0875C9]">Platform</a>
          <a href="#capabilities" className="transition hover:text-[#0875C9]">Capabilities</a>
          <a href="#risk" className="transition hover:text-[#0875C9]">Risk controls</a>
        </nav>
        <button onClick={openLogin} className="inline-flex items-center gap-2 rounded-lg bg-[#0B2F55] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#124675]">
          <LogIn className="h-4 w-4" /> Login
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
              <img src="/algonex-logo-light.svg" alt="ALGONEX X Algorithmic Trading" className="h-auto w-[min(100%,390px)]" />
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
              <button onClick={onLogin} className="inline-flex items-center justify-center gap-3 rounded-xl border border-emerald-300 bg-emerald-50 px-7 py-4 text-base font-bold text-emerald-800 transition hover:bg-emerald-100">
                <LogIn className="h-5 w-5" /> Login to Trading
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

      <section id="market-insights" className="border-y border-slate-200 bg-gradient-to-b from-[#F1F7FD] via-white to-[#F7FAFE] py-16 sm:py-20">
        <div className="mx-auto max-w-7xl px-5 sm:px-8">
          <div className="flex min-w-0 flex-col justify-between gap-5 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white px-3 py-1.5 text-[11px] font-extrabold tracking-[0.16em] text-[#147DBB]">
                <Activity className="h-3.5 w-3.5" /> MARKET RADAR
              </div>
              <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-[#0B2F55] sm:text-4xl">Hot pairs. Clear market focus.</h2>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600 sm:text-base">A quick watchlist of widely followed markets and the themes traders monitor around them.</p>
            </div>
          </div>
          <div className="mt-8 min-w-0 w-full">
            <LiveHotPairs />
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

    {loginOpen && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#07172D]/65 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setLoginOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="landing-login-title" className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex items-start justify-between gap-4">
          <div><div className="text-xs font-extrabold tracking-[0.16em] text-sky-700">ALGONEX ACCESS</div><h2 id="landing-login-title" className="mt-2 text-2xl font-extrabold text-[#0B2F55]">{loginStage === 'login' ? 'Welcome back' : 'Recover login password'}</h2><p className="mt-2 text-sm leading-6 text-slate-500">{loginStage === 'login' ? 'Enter your landing-page password to open your saved broker list.' : 'Verify with your ALGONEX Owner password, then create a new landing-page password.'}</p></div>
          <button type="button" onClick={() => setLoginOpen(false)} aria-label="Close login" className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"><span className="text-xl leading-none">×</span></button>
        </div>
        {loginStage === 'login' ? <form onSubmit={(event) => { event.preventDefault(); void unlockLanding(); }}>
          <label className="mb-2 block text-sm font-bold text-slate-700" htmlFor="landing-login-password">Landing-page password</label>
          <input id="landing-login-password" type="password" autoComplete="current-password" value={loginPassword} onChange={event => setLoginPassword(event.target.value)} required maxLength={256} className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 outline-none transition focus:border-sky-500 focus:ring-4 focus:ring-sky-100" placeholder="Enter password" />
          {loginError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{loginError}</p>}
          <button type="submit" disabled={loginBusy || !loginPassword} className="mt-5 w-full rounded-xl bg-[#0B2F55] px-4 py-3 font-bold text-white transition hover:bg-[#124675] disabled:cursor-not-allowed disabled:opacity-50">{loginBusy ? 'Verifying…' : 'Unlock and Login'}</button>
          <button type="button" onClick={() => { setLoginStage('recover'); setLoginError(''); }} className="mt-4 w-full text-center text-sm font-semibold text-sky-700 hover:text-sky-900">Forgot password? Recover with Owner login</button>
        </form> : <form onSubmit={(event) => { event.preventDefault(); void recoverLandingPassword(); }}>
          <label className="mb-2 block text-sm font-bold text-slate-700" htmlFor="landing-owner-password">ALGONEX Owner password</label>
          <input id="landing-owner-password" type="password" autoComplete="current-password" value={ownerPassword} onChange={event => setOwnerPassword(event.target.value)} required maxLength={256} className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 outline-none transition focus:border-sky-500 focus:ring-4 focus:ring-sky-100" placeholder="Owner account password" />
          <label className="mb-2 mt-4 block text-sm font-bold text-slate-700" htmlFor="landing-new-password">New landing-page password</label>
          <input id="landing-new-password" type="password" autoComplete="new-password" value={newLoginPassword} onChange={event => setNewLoginPassword(event.target.value)} required minLength={8} maxLength={256} className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base text-slate-900 outline-none transition focus:border-sky-500 focus:ring-4 focus:ring-sky-100" placeholder="At least 8 characters" />
          {loginError && <p role="alert" className={loginError.startsWith('Password updated') ? 'mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700' : 'mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700'}>{loginError}</p>}
          <button type="submit" disabled={loginBusy || !ownerPassword || newLoginPassword.length < 8} className="mt-5 w-full rounded-xl bg-[#0B2F55] px-4 py-3 font-bold text-white transition hover:bg-[#124675] disabled:cursor-not-allowed disabled:opacity-50">{loginBusy ? 'Verifying Owner…' : 'Verify Owner and Set Password'}</button>
          <button type="button" onClick={() => { setLoginStage('login'); setLoginError(''); }} className="mt-4 w-full text-center text-sm font-semibold text-slate-600 hover:text-slate-900">Back to Login</button>
        </form>}
        <p className="mt-6 border-t border-slate-100 pt-4 text-xs leading-5 text-slate-400">Explore ALGONEX remains available without a password. Password recovery requires your existing Owner credentials.</p>
      </section>
    </div>}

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
