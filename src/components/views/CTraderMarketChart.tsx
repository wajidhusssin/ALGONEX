import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CandlestickChart, Crosshair, Wifi, WifiOff } from 'lucide-react';
import { mt5Client } from '../../lib/mt5Client';

type Props = { role: 'TRADER' | 'OWNER' };
type Environment = 'DEMO' | 'REAL';
type Account = { accountId: string; login: string | null; brokerName: string | null; environment: Environment };
type LiveQuote = { bid: number | null; ask: number | null; timestamp: number | null; receivedAt: string };
type Snapshot = { digits: number; candles: unknown[]; quote: { bid: number | null; ask: number | null; timestamp: number | null }; receivedAt: string };

const timeframes = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1'];
const periodLabels: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1D', W1: '1W' };
type MarketCategory = 'All' | 'Forex' | 'Crypto' | 'Metals' | 'Indices' | 'Energies' | 'Shares' | 'Other';
const marketCategories: MarketCategory[] = ['All', 'Forex', 'Crypto', 'Metals', 'Indices', 'Energies', 'Shares', 'Other'];
function classifySymbol(name: string): Exclude<MarketCategory, 'All'> {
  const s = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/(BTC|XBT|ETH|LTC|XRP|SOL|ADA|DOGE|DOT|AVAX|LINK|BCH|BNB|TRX|TON|SHIB)/.test(s)) return 'Crypto';
  if (/(XAU|GOLD|XAG|SILVER|XPT|PLATINUM|XPD|PALLADIUM)/.test(s)) return 'Metals';
  if (/(US30|DJ30|NAS100|USTEC|US100|SPX500|US500|GER40|DE40|DAX|UK100|FTSE|JP225|JPN225|HK50|AUS200|EU50|STOXX)/.test(s)) return 'Indices';
  if (/(WTI|BRENT|UKOIL|USOIL|NGAS|NATGAS|OIL|GAS)/.test(s)) return 'Energies';
  // cTrader commonly formats FX symbols as "EUR/USD"; classify the normalized
  // name so separators and broker suffixes do not cause valid pairs to fall through.
  if (/^[A-Z]{6}[A-Z0-9]*$/.test(s) && !/^(BTC|ETH|LTC|XRP|ADA|SOL|DOGE|DOT|AVAX|LINK|BCH|BNB|TRX|TON|SHIB)/.test(s)) return 'Forex';
  if (/^[A-Z]{1,6}[A-Z0-9]*$/.test(s) && !/(USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD)$/.test(s)) return 'Shares';
  return 'Other';
}

export const CTraderMarketChart: React.FC<Props> = ({ role }) => {
  const [environment, setEnvironment] = useState<Environment>('DEMO');
  const [symbol, setSymbol] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [symbols, setSymbols] = useState<string[]>([]);
  const [symbolSearch, setSymbolSearch] = useState('');
  const [marketCategory, setMarketCategory] = useState<MarketCategory>('All');
  const [accountId, setAccountId] = useState('');
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState('');
  const [liveQuote, setLiveQuote] = useState<LiveQuote | null>(null);
  const [lastPipMove, setLastPipMove] = useState(0);
  const [tickCount, setTickCount] = useState(0);
  const previousBid = useRef<number | null>(null);
  const widgetId = useMemo(() => `ctrader-market-chart-${Math.random().toString(36).slice(2)}`, []);

  const request = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    let token = await mt5Client.ensureSession(role);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(path, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      const sessionExpired = response.status === 401;
      const sessionIpChanged = response.status === 403 && data.code === 'SESSION_IP_CHANGED';
      if ((sessionExpired || sessionIpChanged) && attempt === 0) {
        mt5Client.clearSession();
        token = await mt5Client.ensureSession(role);
        continue;
      }
      if (!response.ok) throw new Error(data.error || `Request failed (HTTP ${response.status})${data.code ? ` · ${data.code}` : ''}`);
      return data;
    }
    throw new Error('Workspace session could not be renewed. Please sign in again.');
  }, [role]);

  useEffect(() => {
    let active = true;
    void request('/api/ctrader/oauth/accounts/discover', 'POST').then((result) => {
      if (!active) return;
      const discovered = Array.isArray(result.accounts) ? result.accounts as Account[] : [];
      setAccounts(discovered);
      const preferred = discovered.find((account) => account.environment === 'DEMO') || discovered[0];
      if (preferred) { setEnvironment(preferred.environment); setAccountId(preferred.accountId); }
      else setError('No authorized cTrader DEMO or REAL account was found. Connect cTrader and discover accounts above.');
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load cTrader DEMO accounts.'); });
    return () => { active = false; };
  }, [request]);

  useEffect(() => {
    const available = accounts.filter((account) => account.environment === environment);
    if (!available.length) {
      setAccountId('');
      setSnapshot(null);
      setError(`No authorized ${environment} account is available. Discover or authorize an account for this environment first.`);
      return;
    }
    if (!available.some((account) => account.accountId === accountId)) setAccountId(available[0].accountId);
  }, [accounts, environment, accountId]);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    setSnapshot(null);
    setSymbols([]);
    void request('/api/ctrader/market/symbols', 'POST', { accountId, environment }).then((result) => {
      if (!active) return;
      const names = Array.isArray(result.symbols) ? result.symbols.map((item: { name?: string }) => String(item.name || '')).filter(Boolean) : [];
      setSymbols(names);
      setSymbol((current) => names.includes(current) ? current : (names[0] || current));
      if (!names.length) setError(`The selected ${environment} account returned no symbols.`);
      else setError('');
    }).catch((err) => { if (active) setError(err instanceof Error ? err.message : 'Could not load broker symbols.'); });
    return () => { active = false; };
  }, [accountId, environment, request]);

  const loadMarketData = useCallback(async () => {
    if (!accountId) return;
    try {
      const result = await request('/api/ctrader/market/snapshot', 'POST', { accountId, environment, symbol, timeframe });
      setSnapshot(result as Snapshot);
      setLastUpdated(new Date(result.receivedAt || Date.now()).toLocaleTimeString());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Market data request failed.');
    }
  }, [accountId, environment, symbol, timeframe, request]);

  useEffect(() => {
    if (!accountId) return;
    void loadMarketData();
    return undefined;
  }, [accountId, symbol, timeframe, loadMarketData]);


  useEffect(() => {
    if (!accountId || !symbol) return;
    const controller = new AbortController();
    previousBid.current = null;
    setLiveQuote(null);
    setLastPipMove(0);
    setTickCount(0);
    let active = true;
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    void (async () => {
      try {
        const token = await mt5Client.ensureSession(role);
        const params = new URLSearchParams({ accountId, environment, symbol });
        const response = await fetch(`/api/ctrader/market/stream?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
          cache: 'no-store',
          signal: controller.signal
        });
        if (!response.ok || !response.body) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || `Live cTrader feed unavailable (HTTP ${response.status}).`);
        }
        reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() || '';
          for (const block of blocks) {
            const line = block.split('\n').find((part) => part.startsWith('data:'));
            if (!line) continue;
            try {
              const data = JSON.parse(line.slice(5).trim());
              if (block.includes('event: error')) { setError(data.message || 'Live cTrader stream error.'); continue; }
              if (typeof data.bid !== 'number' && typeof data.ask !== 'number') continue;
              const next: LiveQuote = { bid: typeof data.bid === 'number' ? data.bid : null, ask: typeof data.ask === 'number' ? data.ask : null, timestamp: data.timestamp ?? null, receivedAt: data.receivedAt || new Date().toISOString() };
              if (next.bid != null && previousBid.current != null) {
                const digits = snapshot?.digits ?? 5;
                const pip = classifySymbol(symbol) === 'Forex' ? Math.pow(10, -(digits >= 5 ? 4 : digits >= 3 ? 2 : digits)) : Math.pow(10, -digits);
                setLastPipMove((next.bid - previousBid.current) / pip);
              }
              if (next.bid != null) previousBid.current = next.bid;
              setLiveQuote(next);
              setTickCount((count) => count + 1);
              setLastUpdated(new Date(next.receivedAt).toLocaleTimeString());
              setError('');
            } catch { /* Ignore malformed event frames. */ }
          }
        }
      } catch (err) {
        if (active && !controller.signal.aborted) setError(err instanceof Error ? err.message : 'Live cTrader price stream disconnected.');
      }
    })();
    return () => { active = false; controller.abort(); void reader?.cancel(); };
  }, [accountId, environment, symbol, role, snapshot?.digits]);

  useEffect(() => {
    const root = document.getElementById(widgetId);
    if (!root) return;
    let cancelled = false;
    root.innerHTML = '';
    root.style.width = '100%';
    root.style.height = '620px';
    root.style.position = 'relative';
    root.style.display = 'block';

    const script = document.querySelector<HTMLScriptElement>('script[data-ctrader-market-widget="true"]') || document.createElement('script');
    const waitForApi = () => new Promise<void>((resolve, reject) => {
      const startedAt = Date.now();
      const check = () => {
        if (cancelled) { window.clearInterval(timer); return; }
        const api = window as any;
        if (typeof api.putInitScript === 'function' && typeof api.runPlugin === 'function') {
          window.clearInterval(timer);
          resolve();
        } else if (Date.now() - startedAt > 12000) {
          window.clearInterval(timer);
          reject(new Error('cTrader widget script loaded, but its chart functions did not become available.'));
        }
      };
      const timer = window.setInterval(check, 100);
      check();
    });
    const loadScript = () => new Promise<void>((resolve, reject) => {
      if ((window as any).putInitScript && (window as any).runPlugin) { resolve(); return; }
      const onLoad = () => {
        script.dataset.ctraderMarketWidgetLoaded = 'true';
        resolve();
      };
      const onError = () => reject(new Error('The official cTrader Market Chart script could not be downloaded. Check browser network restrictions and try again.'));
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });
      if (!script.isConnected) {
        script.src = 'https://ct.spotware.com/widget.js';
        script.async = true;
        script.dataset.ctraderMarketWidget = 'true';
        document.head.appendChild(script);
      } else if (script.dataset.ctraderMarketWidgetLoaded === 'true' || script.readyState === 'complete') {
        script.removeEventListener('load', onLoad);
        script.removeEventListener('error', onError);
        resolve();
      }
    });

    void (async () => {
      try {
        await loadScript();
        await waitForApi();
        if (cancelled) return;
        const api = window as any;
        api.putInitScript('runPlugin');
        const route = `/market-chart/?s=${encodeURIComponent(symbol)}&period=${encodeURIComponent(timeframe)}&charttype=candlestick&palettename=dark&lang=en&w=1200&h=620`;
        api.runPlugin(widgetId, { route });
        root.dataset.ctraderWidgetState = 'initialized';
        setError((current) => current.startsWith('cTrader widget') || current.startsWith('The official cTrader Market Chart') ? '' : current);
      } catch (err) {
        if (!cancelled) {
          root.dataset.ctraderWidgetState = 'error';
          setError(err instanceof Error ? err.message : 'cTrader Market Chart initialization failed.');
        }
      }
    })();

    return () => {
      cancelled = true;
      root.innerHTML = '';
      delete root.dataset.ctraderWidgetState;
    };
  }, [widgetId, symbol, timeframe]);

  const selectedAccount = accounts.find((account) => account.accountId === accountId && account.environment === environment);
  const filteredSymbols = useMemo(() => symbols.filter((name) => {
    const matchesCategory = marketCategory === 'All' || classifySymbol(name) === marketCategory;
    return matchesCategory && name.toLowerCase().includes(symbolSearch.trim().toLowerCase());
  }), [symbols, marketCategory, symbolSearch]);
  const categoryCounts = useMemo(() => marketCategories.reduce((counts, category) => {
    counts[category] = category === 'All' ? symbols.length : symbols.filter((name) => classifySymbol(name) === category).length;
    return counts;
  }, {} as Record<MarketCategory, number>), [symbols]);

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-[#26364B] dark:bg-[#111C2D] space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"><CandlestickChart className="h-5 w-5" /></span>
          <div><h2 className="text-base font-bold text-slate-900 dark:text-white">cTrader Market Chart</h2><p className="text-xs text-slate-500">Official cTrader Market Chart · live account quote stream</p></div>
        </div>
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${snapshot ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'}`}>
          {liveQuote ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}{liveQuote ? `${environment} LIVE TICK FEED` : snapshot ? `${environment} SNAPSHOT ONLY` : 'WAITING FOR FEED'}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Environment
          <select value={environment} onChange={(event) => { setEnvironment(event.target.value as Environment); setSnapshot(null); }} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            <option value="DEMO">DEMO</option><option value="REAL">REAL · read-only</option>
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">{environment} account
          <select value={accountId} onChange={(event) => setAccountId(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {accounts.filter((account) => account.environment === environment).map((account) => <option key={account.accountId} value={account.accountId}>{account.brokerName || 'cTrader'} · {account.login || account.accountId}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Find instrument
          <input value={symbolSearch} onChange={(event) => setSymbolSearch(event.target.value)} placeholder="Search all broker symbols…" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
          <span className="mt-1 block text-[10px] font-normal text-slate-500">{symbols.length.toLocaleString()} instruments returned by this cTrader account</span>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Market category
          <select value={marketCategory} onChange={(event) => setMarketCategory(event.target.value as MarketCategory)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {marketCategories.map((category) => <option key={category} value={category}>{category} ({categoryCounts[category] ?? 0})</option>)}
          </select>
          <select aria-label="Broker instrument" value={symbol} onChange={(event) => setSymbol(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {filteredSymbols.map((item) => <option key={item} value={item}>{item}</option>)}
            {!filteredSymbols.length && <option value={symbol}>{symbols.length ? 'No matching instruments' : 'Waiting for broker symbols'}</option>}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">Timeframe
          <select value={timeframe} onChange={(event) => setTimeframe(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            {timeframes.map((item) => <option key={item} value={item}>{periodLabels[item]}</option>)}
          </select>
        </label>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#26364B] bg-[#080F1A] text-slate-200 shadow-2xl shadow-slate-950/10">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#26364B] bg-[#0D1725] px-4 py-3">
          <div className="text-sm font-bold tracking-wide text-white">{symbol} <span className="ml-1 font-normal text-slate-500">{timeframe} · {environment}</span></div>
          <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
            <span>BID <b className="ml-1 font-mono text-emerald-400">{liveQuote?.bid ?? snapshot?.quote.bid ?? '—'}</b></span>
            <span>ASK <b className="ml-1 font-mono text-rose-400">{liveQuote?.ask ?? snapshot?.quote.ask ?? '—'}</b></span>
            <span>SPREAD <b className="ml-1 font-mono text-white">{(liveQuote?.bid ?? snapshot?.quote.bid) != null && (liveQuote?.ask ?? snapshot?.quote.ask) != null ? (((liveQuote?.ask ?? snapshot?.quote.ask)! - (liveQuote?.bid ?? snapshot?.quote.bid)!).toFixed(snapshot?.digits ?? 5)) : '—'}</b></span>
            <span>LAST MOVE <b className={`ml-1 font-mono ${lastPipMove >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{tickCount > 1 ? `${lastPipMove >= 0 ? '+' : ''}${lastPipMove.toFixed(1)} ${classifySymbol(symbol) === 'Forex' ? 'pips' : 'points'}` : '—'}</b></span>
            <span>LIVE TICKS <b className="ml-1 font-mono text-white">{tickCount}</b></span>
            <span><Crosshair className="mr-1 inline h-3 w-3" />{snapshot?.candles.length ?? 0} bars</span>
          </div>
        </div>
        <div id={widgetId} className="block h-[620px] min-h-[520px] w-full bg-[#080F1A]" style={{ width: "100%", height: "620px" }} aria-label="Official embedded cTrader Market Chart" />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#26364B] bg-[#0D1725] px-4 py-3 text-[10px] text-slate-400">
          <span>Official cTrader Market Chart · {selectedAccount?.brokerName || `cTrader ${environment}`} account quotes</span>
          <span>{lastUpdated ? `Live broker update ${lastUpdated} · ${tickCount} ticks received` : 'Waiting for the first live broker tick'}</span>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">{error}</div>}
      <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/20 dark:text-sky-200">
        <p><b>Data integrity:</b> Chart is the official cTrader Market Chart widget. Bid/ask and pip movement are received separately from your authorized cTrader {environment} account through the Open API spot-event stream. No synthetic prices are generated.</p>
        <p className="mt-1">The quote stream is live while connected; if the market is closed, cTrader may send only an initial quote. Chart/widget availability and the broker quote stream are separate. No order, position or account setting can be changed here. REAL account data remains read-only.</p>
      </div>
    </section>
  );
};
