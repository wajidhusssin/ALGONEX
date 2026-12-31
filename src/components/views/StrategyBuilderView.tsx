import React, { useMemo, useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Plus, Trash2, RefreshCw, ArrowDown, CheckCircle2, Code2, Blocks, Braces, ShieldCheck, BookOpen, Save } from 'lucide-react';
import { Strategy, StrategyRule } from '../../types/trading';
import { Card, InlineBanner, PageHeader, SegmentedControl, btnPrimary, btnSecondary, inputBase, labelBase, selectBase, textareaBase } from '../ui';
import { cn } from '../utils/cn';

interface BuilderRule { indicator: string; condition: string; value: string; }
type BuilderMode = 'visual' | 'code' | 'ai';

const INDICATORS = ['EMA 9', 'EMA 20', 'EMA 50', 'SMA 200', 'RSI 14', 'MACD Signal', 'MACD Histogram', 'Bollinger Upper', 'Bollinger Middle', 'Bollinger Lower', 'ATR 14', 'Stochastic 14,3,3', 'ADX 14', 'VWAP', 'Previous High', 'Previous Low', 'Close', 'Open'];
const CONDITIONS = [
  { value: 'crosses_above', label: 'Crosses above' },
  { value: 'crosses_below', label: 'Crosses below' },
  { value: 'greater_than', label: 'Greater than' },
  { value: 'less_than', label: 'Less than' },
  { value: 'equals', label: 'Equals' },
  { value: 'touches', label: 'Touches' },
];

const emptyPerformance = () => ({ netProfit: 0, winRate: 0, totalTrades: 0, profitFactor: 0, maxDrawdown: 0 });

export const StrategyBuilderView: React.FC = () => {
  const { addStrategy, setActiveTab } = useTrading();
  const [mode, setMode] = useState<BuilderMode>('visual');
  const [name, setName] = useState('EMA Momentum Confirmation');
  const [description, setDescription] = useState('Trend-following setup using EMA crossover with momentum confirmation.');
  const [instrument, setInstrument] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [direction, setDirection] = useState<'BUY' | 'SELL' | 'BOTH'>('BOTH');
  const [riskPercent, setRiskPercent] = useState(1);
  const [logicOp, setLogicOp] = useState<'AND' | 'OR'>('AND');
  const [entryRules, setEntryRules] = useState<BuilderRule[]>([
    { indicator: 'EMA 20', condition: 'crosses_above', value: 'EMA 50' },
    { indicator: 'RSI 14', condition: 'greater_than', value: '50' },
  ]);
  const [exitRules, setExitRules] = useState<BuilderRule[]>([
    { indicator: 'RSI 14', condition: 'crosses_below', value: '50' },
  ]);
  const [stopLossPips, setStopLossPips] = useState(25);
  const [takeProfitPips, setTakeProfitPips] = useState(50);
  const [maxSpread, setMaxSpread] = useState(2);
  const [maxTrades, setMaxTrades] = useState(2);
  const [codeText, setCodeText] = useState('EMA 20 | crosses_above | EMA 50\nRSI 14 | greater_than | 50');
  const [codeError, setCodeError] = useState('');
  const [savedMessage, setSavedMessage] = useState('');
  const [aiPrompt, setAiPrompt] = useState('Open a BUY position when the 20 EMA crosses above 50 EMA on M15, RSI is above 55, and the H1 trend is bullish.');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<any>(null);

  const parseCode = (source: string): BuilderRule[] => {
    const rows = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!rows.length) throw new Error('Add at least one entry condition.');
    return rows.map((line, index) => {
      const parts = line.split('|').map((part) => part.trim());
      if (parts.length !== 3 || !parts.every(Boolean)) throw new Error(`Line ${index + 1}: use Indicator | condition | target/value.`);
      if (!INDICATORS.includes(parts[0])) throw new Error(`Line ${index + 1}: unsupported indicator "${parts[0]}".`);
      if (!CONDITIONS.some((condition) => condition.value === parts[1])) throw new Error(`Line ${index + 1}: unsupported condition.`);
      return { indicator: parts[0], condition: parts[1], value: parts[2] };
    });
  };

  const codePreview = useMemo(() => {
    try { return { rules: parseCode(codeText), error: '' }; }
    catch (error) { return { rules: [], error: error instanceof Error ? error.message : 'Invalid rule syntax.' }; }
  }, [codeText]);

  const toStrategyRules = (rules: BuilderRule[]): StrategyRule[] => rules.map((rule) => ({
    indicator: rule.indicator,
    condition: rule.condition,
    compareTo: Number.isFinite(Number(rule.value)) ? undefined : rule.value,
    value: Number.isFinite(Number(rule.value)) ? Number(rule.value) : undefined,
  }));

  const saveStrategy = (rules: BuilderRule[]) => {
    if (!name.trim()) { setCodeError('Enter a strategy name.'); return; }
    if (!rules.length) { setCodeError('Add at least one entry rule.'); return; }
    if (riskPercent <= 0 || riskPercent > 2) { setCodeError('Risk must be above 0 and no greater than the 2.0% platform ceiling.'); return; }
    if (stopLossPips < 1 || takeProfitPips < 1) { setCodeError('Stop loss and take profit must be at least 1 pip.'); return; }
    const strategy: Strategy = {
      id: `strat-${Date.now()}`, name: name.trim(), description,
      instrument, timeframe, state: 'Draft',
      configuration: { direction, entryLogic: logicOp, stopLossPips, takeProfitPips, maxSpreadPips: maxSpread, maxConcurrentTrades: maxTrades },
      rules: { entry: toStrategyRules(rules), exit: [...toStrategyRules(exitRules), { indicator: 'Stop Loss', value: stopLossPips }, { indicator: 'Take Profit', value: takeProfitPips }], riskPercent: Math.min(2, Math.max(0.1, riskPercent)) },
      performance: emptyPerformance(), createdAt: new Date().toISOString(),
    };
    addStrategy(strategy);
    setSavedMessage('Strategy saved to your library as a draft. It has not been activated.');
    setCodeError('');
    window.setTimeout(() => setActiveTab('my_strategies'), 700);
  };

  const updateRule = (list: BuilderRule[], setter: React.Dispatch<React.SetStateAction<BuilderRule[]>>, index: number, field: keyof BuilderRule, value: string) => setter(list.map((rule, i) => i === index ? { ...rule, [field]: value } : rule));
  const addRule = (setter: React.Dispatch<React.SetStateAction<BuilderRule[]>>) => setter((current) => [...current, { indicator: 'ATR 14', condition: 'less_than', value: '20' }]);

  const handleGenerateWithAI = async (event: React.FormEvent) => {
    event.preventDefault(); setAiLoading(true); setAiError(null);
    try {
      const response = await fetch('/api/ai/generate-strategy', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: aiPrompt }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not generate strategy.');
      setAiResult(data);
    } catch (error) { setAiError(error instanceof Error ? error.message : 'Strategy generation failed.'); }
    finally { setAiLoading(false); }
  };

  const adoptAiDraft = () => {
    if (!aiResult) return;
    const strategy: Strategy = {
      id: `strat-${Date.now()}`, name: aiResult.name || 'AI Strategy Draft', description: aiResult.description || aiPrompt,
      instrument: aiResult.instrument || instrument, timeframe: aiResult.timeframe || timeframe, state: 'Draft',
      rules: aiResult.rules || { entry: [], exit: [], riskPercent: 1 }, performance: emptyPerformance(), createdAt: new Date().toISOString(),
    };
    addStrategy(strategy); setActiveTab('my_strategies');
  };

  const renderRuleRows = (rules: BuilderRule[], setter: React.Dispatch<React.SetStateAction<BuilderRule[]>>, title: string, help: string) => (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3"><div><h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3><p className="text-xs text-slate-500 dark:text-slate-400">{help}</p></div><button type="button" onClick={() => addRule(setter)} className={btnSecondary}><Plus className="h-4 w-4"/>Add condition</button></div>
      {rules.map((rule, index) => <div key={index} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#26364b] dark:bg-[#111A29] sm:grid-cols-[1.1fr_1fr_1fr_40px] sm:items-end">
        <div><label className={labelBase}>Indicator / data</label><select value={rule.indicator} onChange={(e) => updateRule(rules, setter, index, 'indicator', e.target.value)} className={selectBase}>{INDICATORS.map((item) => <option key={item}>{item}</option>)}</select></div>
        <div><label className={labelBase}>Condition</label><select value={rule.condition} onChange={(e) => updateRule(rules, setter, index, 'condition', e.target.value)} className={selectBase}>{CONDITIONS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></div>
        <div><label className={labelBase}>Compare with / value</label><input value={rule.value} onChange={(e) => updateRule(rules, setter, index, 'value', e.target.value)} className={`${inputBase} font-mono`} placeholder="e.g. EMA 50 or 55"/></div>
        <button type="button" disabled={rules.length <= 1} onClick={() => setter(rules.filter((_, i) => i !== index))} aria-label={`Remove ${title} condition`} className="h-10 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-30 dark:hover:bg-red-950/30"><Trash2 className="mx-auto h-4 w-4"/></button>
      </div>)}
      <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400"><span className="h-px w-8 bg-emerald-300 dark:bg-emerald-800"/>{logicOp === 'AND' ? 'All conditions must match' : 'Any condition may match'}<span className="h-px flex-1 bg-emerald-300 dark:bg-emerald-800"/></div>
    </section>
  );

  return <div className="space-y-6">
    <PageHeader title="Strategy Development" description="Design, inspect and save systematic trading rules. Every new strategy is stored as an inactive draft until it is tested and explicitly deployed." actions={<SegmentedControl<BuilderMode> value={mode} onChange={setMode} options={[{ value: 'visual', label: 'Visual Builder' }, { value: 'code', label: 'Rule Editor' }, { value: 'ai', label: 'AI Draft' }]} />}/>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[{label:'Strategy state',value:'Draft only',icon:BookOpen},{label:'Risk ceiling',value:'2.0% maximum',icon:ShieldCheck},{label:'Execution',value:'Not connected',icon:Braces},{label:'Validation',value:'Required before bot use',icon:CheckCircle2}].map((item) => <Card key={item.label} padding="md"><div className="flex items-center gap-2 text-slate-500 dark:text-slate-400"><item.icon className="h-4 w-4"/><span className="text-xs">{item.label}</span></div><p className="mt-2 text-sm font-bold text-slate-900 dark:text-white">{item.value}</p></Card>)}
    </div>
    {savedMessage && <InlineBanner tone="success" title="Draft saved">{savedMessage}</InlineBanner>}
    {codeError && <InlineBanner tone="danger" title="Check strategy settings">{codeError}</InlineBanner>}

    {mode !== 'ai' ? <form onSubmit={(event) => { event.preventDefault(); if (mode === 'code') { try { saveStrategy(parseCode(codeText)); } catch (error) { setCodeError(error instanceof Error ? error.message : 'Invalid rule syntax.'); } } else saveStrategy(entryRules); }} className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(300px,0.8fr)]">
      <div className="space-y-5">
        <Card padding="lg" className="space-y-5">
          <div className="flex items-start justify-between gap-3"><div><h2 className="text-base font-bold text-slate-900 dark:text-white">{mode === 'visual' ? 'Strategy logic canvas' : 'Structured rule code'}</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{mode === 'visual' ? 'Build entry and exit logic from indicators, price data and comparisons.' : 'One rule per line. This editor accepts a restricted, validated rule format—not executable code.'}</p></div><span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">{mode === 'visual' ? 'No-code' : 'Rule DSL'}</span></div>
          {mode === 'visual' ? <>{renderRuleRows(entryRules, setEntryRules, 'Entry conditions', 'Conditions that must be satisfied before an entry signal.')}{renderRuleRows(exitRules, setExitRules, 'Exit conditions', 'Indicator conditions that can signal a strategy exit.')}</> : <div className="space-y-3"><label className={labelBase} htmlFor="strategy-rule-code">Entry rules</label><textarea id="strategy-rule-code" spellCheck={false} rows={10} value={codeText} onChange={(event) => { setCodeText(event.target.value); setCodeError(''); }} className={`${textareaBase} font-mono text-sm leading-7`} placeholder="EMA 20 | crosses_above | EMA 50"/><div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-[#26364b] dark:bg-[#111A29]"><div className="flex items-center justify-between"><span className="text-xs font-bold text-slate-700 dark:text-slate-200">Rule validation</span><span className={cn('text-xs font-semibold', codePreview.error ? 'text-red-600' : 'text-emerald-600')}>{codePreview.error ? 'Needs correction' : `${codePreview.rules.length} valid condition(s)`}</span></div><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{codePreview.error || 'Syntax valid. Rules will be saved as an inactive strategy draft.'}</p></div><p className="text-xs text-slate-500 dark:text-slate-400">Format: <code>Indicator | condition | target/value</code>. Supported conditions: crosses_above, crosses_below, greater_than, less_than, equals, touches.</p></div>}
        </Card>
        <Card padding="lg" className="space-y-4">
          <div><h2 className="text-base font-bold text-slate-900 dark:text-white">Trade and risk parameters</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">These values define the draft configuration. Broker-specific sizing is validated later by the execution layer.</p></div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div><label className={labelBase}>Trade direction</label><select value={direction} onChange={(e) => setDirection(e.target.value as 'BUY'|'SELL'|'BOTH')} className={selectBase}><option value="BOTH">Both</option><option value="BUY">Buy only</option><option value="SELL">Sell only</option></select></div>
            <div><label className={labelBase}>Risk per trade (%)</label><input type="number" min="0.1" max="2" step="0.1" value={riskPercent} onChange={(e) => setRiskPercent(Number(e.target.value))} className={inputBase}/></div>
            <div><label className={labelBase}>Stop loss (pips)</label><input type="number" min="1" value={stopLossPips} onChange={(e) => setStopLossPips(Number(e.target.value))} className={inputBase}/></div>
            <div><label className={labelBase}>Take profit (pips)</label><input type="number" min="1" value={takeProfitPips} onChange={(e) => setTakeProfitPips(Number(e.target.value))} className={inputBase}/></div>
            <div><label className={labelBase}>Maximum spread (pips)</label><input type="number" min="0" step="0.1" value={maxSpread} onChange={(e) => setMaxSpread(Number(e.target.value))} className={inputBase}/></div>
            <div><label className={labelBase}>Max concurrent trades</label><input type="number" min="1" max="20" value={maxTrades} onChange={(e) => setMaxTrades(Number(e.target.value))} className={inputBase}/></div>
            <div className="col-span-2"><label className={labelBase}>Condition combination</label><SegmentedControl<'AND'|'OR'> value={logicOp} onChange={setLogicOp} options={[{value:'AND',label:'Match all (AND)'},{value:'OR',label:'Match any (OR)'}]}/></div>
          </div>
          <div><label className={labelBase} htmlFor="strategy-description">Strategy thesis / notes</label><textarea id="strategy-description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className={textareaBase}/></div>
        </Card>
      </div>
      <div className="space-y-5">
        <Card padding="lg" className="space-y-4">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">Strategy identity</h2>
          <div><label className={labelBase} htmlFor="strategy-name">Strategy name</label><input id="strategy-name" required value={name} onChange={(e) => setName(e.target.value)} className={inputBase}/></div>
          <div><label className={labelBase} htmlFor="strategy-instrument">Instrument</label><select id="strategy-instrument" value={instrument} onChange={(e) => setInstrument(e.target.value)} className={selectBase}>{['EURUSD','GBPUSD','USDJPY','AUDUSD','XAUUSD','XAGUSD','BTCUSD','ETHUSD','US30','NAS100','GER40'].map((symbol) => <option key={symbol}>{symbol}</option>)}</select></div>
          <div><label className={labelBase} htmlFor="strategy-timeframe">Primary timeframe</label><select id="strategy-timeframe" value={timeframe} onChange={(e) => setTimeframe(e.target.value)} className={selectBase}>{['M1','M5','M15','M30','H1','H4','D1','W1'].map((tf) => <option key={tf}>{tf}</option>)}</select></div>
          <button type="submit" disabled={mode === 'code' && !!codePreview.error} className={cn(btnPrimary,'w-full')}><Save className="h-4 w-4"/>Save strategy draft</button>
          <p className="text-[11px] leading-5 text-slate-500 dark:text-slate-400">Saving does not start a bot, place an order or connect to a broker. Review and backtest the strategy before any deployment.</p>
        </Card>
        <Card padding="lg" className="space-y-3">
          <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-600"/><h3 className="text-sm font-bold text-slate-900 dark:text-white">Safety checks</h3></div>
          {[{label:'Risk is capped at 2.0%',ok:riskPercent > 0 && riskPercent <= 2},{label:'Stop loss configured',ok:stopLossPips > 0},{label:'Take profit configured',ok:takeProfitPips > 0},{label:'At least one entry rule',ok:mode === 'visual' ? entryRules.length > 0 : codePreview.rules.length > 0}].map((check) => <div key={check.label} className="flex items-center gap-2 text-xs"><CheckCircle2 className={cn('h-4 w-4',check.ok?'text-emerald-600':'text-amber-500')}/><span className="text-slate-600 dark:text-slate-300">{check.label}</span></div>)}
          <div className="rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">REAL execution remains subject to separate authorization and platform risk controls. This builder only saves drafts.</div>
        </Card>
      </div>
    </form> : <div className="max-w-4xl space-y-5">
      <Card padding="lg" className="space-y-4"><div><h2 className="text-base font-bold text-slate-900 dark:text-white">Describe your trading hypothesis</h2><p className="mt-1 text-xs text-slate-500 dark:text-slate-400">AI output is an unverified proposal. Review every rule and backtest independently before use.</p></div><form onSubmit={handleGenerateWithAI} className="space-y-3"><textarea rows={5} value={aiPrompt} onChange={(e) => setAiPrompt(e.target.value)} className={textareaBase}/><button type="submit" disabled={aiLoading} className={btnPrimary}>{aiLoading?<RefreshCw className="h-4 w-4 animate-spin"/>:<Blocks className="h-4 w-4"/>}{aiLoading?'Generating draft…':'Generate strategy proposal'}</button></form></Card>
      {aiError && <InlineBanner tone="danger" title="AI draft unavailable">{aiError}</InlineBanner>}
      {aiResult && <Card padding="lg" className="space-y-4"><div className="flex items-center gap-2 text-emerald-600"><CheckCircle2 className="h-4 w-4"/><span className="text-sm font-semibold">Proposal generated — not validated</span></div><h3 className="text-lg font-bold text-slate-900 dark:text-white">{aiResult.name || 'Strategy proposal'}</h3><p className="text-sm text-slate-600 dark:text-slate-300">{aiResult.description}</p><pre className="overflow-auto rounded-lg bg-slate-50 p-3 text-xs dark:bg-[#111A29]">{JSON.stringify(aiResult.rules || {},null,2)}</pre><div className="flex justify-end"><button type="button" onClick={adoptAiDraft} className={btnPrimary}>Save as inactive draft</button></div></Card>}
    </div>}
  </div>;
};
