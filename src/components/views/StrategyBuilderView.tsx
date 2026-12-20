import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Plus, Trash2, RefreshCw, ArrowDown, CheckCircle2 } from 'lucide-react';
import { Strategy } from '../../types/trading';
import {
  Card,
  InlineBanner,
  PageHeader,
  SegmentedControl,
  btnPrimary,
  btnSecondary,
  inputBase,
  labelBase,
  selectBase,
  textareaBase,
} from '../ui';
import { cn } from '../utils/cn';

interface BuilderRule {
  indicator: string;
  condition: string;
  value: string;
}

export const StrategyBuilderView: React.FC = () => {
  const { addStrategy, setActiveTab } = useTrading();
  const [builderMode, setBuilderMode] = useState<'visual' | 'ai'>('visual');

  const [name, setName] = useState('Bollinger Band Mean Reversion');
  const [description, setDescription] = useState(
    'Enters BUY when price touches the lower Bollinger Band and RSI confirms oversold momentum.'
  );
  const [instrument, setInstrument] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [riskPercent, setRiskPercent] = useState(1.0);
  const [logicOp, setLogicOp] = useState<'AND' | 'OR'>('AND');
  const [entryRules, setEntryRules] = useState<BuilderRule[]>([
    { indicator: 'EMA 20', condition: 'crosses_above', value: 'EMA 50' },
    { indicator: 'RSI 14', condition: 'greater_than', value: '50' },
  ]);
  const [stopLossPips, setStopLossPips] = useState(25);
  const [takeProfitPips, setTakeProfitPips] = useState(50);

  const [aiPrompt, setAiPrompt] = useState(
    'Open a BUY position when the 20 EMA crosses above 50 EMA on M15, RSI is above 55, and the H1 trend is bullish.'
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<any>(null);

  const addRule = () => {
    setEntryRules((prev) => [
      ...prev,
      { indicator: 'ATR 14', condition: 'less_than', value: '15' },
    ]);
  };

  const removeRule = (index: number) => {
    setEntryRules((prev) => prev.filter((_, i) => i !== index));
  };

  const updateRule = (index: number, field: keyof BuilderRule, value: string) => {
    setEntryRules((prev) => prev.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
  };

  const handleSaveVisual = (e: React.FormEvent) => {
    e.preventDefault();
    const newStrat: Strategy = {
      id: `strat-${Date.now()}`,
      name,
      description,
      instrument,
      timeframe,
      state: 'Draft',
      rules: {
        entry: entryRules.map((r) => ({
          indicator: r.indicator,
          condition: r.condition,
          compareTo: isNaN(Number(r.value)) ? r.value : undefined,
          value: isNaN(Number(r.value)) ? undefined : Number(r.value),
        })),
        exit: [
          { indicator: 'Stop Loss', value: stopLossPips },
          { indicator: 'Take Profit', value: takeProfitPips },
        ],
        riskPercent: Math.min(2.0, Math.max(0.1, riskPercent)),
      },
      performance: {
        netProfit: 0,
        winRate: 0,
        totalTrades: 0,
        profitFactor: 0,
        maxDrawdown: 0,
      },
      createdAt: new Date().toISOString(),
    };
    addStrategy(newStrat);
    setActiveTab('my_strategies');
  };

  const handleGenerateWithAI = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/ai/generate-strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPrompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate strategy.');
      setAiResult(data);
    } catch (err: any) {
      setAiError(err.message || 'Strategy generation failed.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleAdoptAIStrategy = () => {
    if (!aiResult) return;
    const newStrat: Strategy = {
      id: `strat-${Date.now()}`,
      name: aiResult.name || 'AI Draft Strategy',
      description: aiResult.description || aiPrompt,
      instrument: aiResult.instrument || 'EURUSD',
      timeframe: aiResult.timeframe || 'M15',
      state: 'Draft',
      rules: aiResult.rules || { entry: [], exit: [], riskPercent: 1.0 },
      performance: {
        netProfit: 0,
        winRate: 0,
        totalTrades: 0,
        profitFactor: 0,
        maxDrawdown: 0,
      },
      createdAt: new Date().toISOString(),
    };
    addStrategy(newStrat);
    setActiveTab('my_strategies');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Strategy Builder"
        description="Build rule-based strategies on a clean visual canvas or convert plain-English ideas into structured conditions."
        actions={
          <SegmentedControl
            value={builderMode}
            onChange={setBuilderMode}
            options={[
              { value: 'visual', label: 'Visual Builder' },
              { value: 'ai', label: 'AI Strategy Draft' },
            ]}
          />
        }
      />

      {builderMode === 'visual' ? (
        <form onSubmit={handleSaveVisual} className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Workflow Canvas */}
          <Card padding="lg" className="lg:col-span-2 space-y-5">
            <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-[#1C293B]">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Entry Logic Flow
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Combine indicator rules using AND / OR logic
                </p>
              </div>
              <div className="flex items-center gap-2">
                <SegmentedControl<'AND' | 'OR'>
                  size="xs"
                  value={logicOp}
                  onChange={setLogicOp}
                  options={[
                    { value: 'AND', label: 'Match ALL (AND)' },
                    { value: 'OR', label: 'Match ANY (OR)' },
                  ]}
                />
              </div>
            </div>

            <div className="space-y-0">
              {entryRules.map((rule, idx) => (
                <div key={idx} className="flex flex-col">
                  <div className="rounded-xl bg-slate-50 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B] p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-4">
                      <label className={labelBase}>Indicator</label>
                      <select
                        value={rule.indicator}
                        onChange={(e) => updateRule(idx, 'indicator', e.target.value)}
                        className={selectBase}
                      >
                        <option value="EMA 20">EMA 20</option>
                        <option value="EMA 50">EMA 50</option>
                        <option value="SMA 200">SMA 200</option>
                        <option value="RSI 14">RSI 14</option>
                        <option value="MACD Signal">MACD Signal</option>
                        <option value="Bollinger Lower">Bollinger Lower</option>
                        <option value="ATR 14">ATR 14</option>
                      </select>
                    </div>
                    <div className="sm:col-span-4">
                      <label className={labelBase}>Condition</label>
                      <select
                        value={rule.condition}
                        onChange={(e) => updateRule(idx, 'condition', e.target.value)}
                        className={selectBase}
                      >
                        <option value="crosses_above">Crosses above</option>
                        <option value="crosses_below">Crosses below</option>
                        <option value="greater_than">Greater than</option>
                        <option value="less_than">Less than</option>
                        <option value="touches">Touches</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className={labelBase}>Target / Value</label>
                      <input
                        type="text"
                        value={rule.value}
                        onChange={(e) => updateRule(idx, 'value', e.target.value)}
                        className={`${inputBase} font-mono`}
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => removeRule(idx)}
                        disabled={entryRules.length <= 1}
                        aria-label="Remove condition"
                        className="h-10 w-10 rounded-lg flex items-center justify-center text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-30 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Connector */}
                  <div className="flex items-center justify-center py-2">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                      <span className="h-px w-8 bg-emerald-200 dark:bg-emerald-800" />
                      <span>{idx < entryRules.length - 1 ? logicOp : 'THEN'}</span>
                      <span className="h-px w-8 bg-emerald-200 dark:bg-emerald-800" />
                    </div>
                  </div>
                </div>
              ))}

              {/* Action block */}
              <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-900/50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-sm font-medium text-emerald-900 dark:text-emerald-200">
                  <ArrowDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Open position on <strong>{instrument}</strong> ({timeframe}) · Stop Loss{' '}
                    <span className="font-mono">{stopLossPips}</span> pips · Take Profit{' '}
                    <span className="font-mono">{takeProfitPips}</span> pips
                  </span>
                </div>
                <button type="button" onClick={addRule} className={btnSecondary}>
                  <Plus className="w-4 h-4" />
                  <span>Add Rule</span>
                </button>
              </div>
            </div>
          </Card>

          {/* Right: Parameters Panel */}
          <Card padding="lg" className="space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white pb-3 border-b border-slate-200 dark:border-[#1C293B]">
              Strategy Details
            </h2>

            <div>
              <label className={labelBase} htmlFor="strat-name">
                Strategy Name
              </label>
              <input
                id="strat-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className={inputBase}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelBase} htmlFor="strat-symbol">
                  Instrument
                </label>
                <select
                  id="strat-symbol"
                  value={instrument}
                  onChange={(e) => setInstrument(e.target.value)}
                  className={selectBase}
                >
                  <option value="EURUSD">EURUSD</option>
                  <option value="GBPUSD">GBPUSD</option>
                  <option value="XAUUSD">XAUUSD</option>
                  <option value="BTCUSD">BTCUSD</option>
                  <option value="US30">US30</option>
                </select>
              </div>
              <div>
                <label className={labelBase} htmlFor="strat-tf">
                  Timeframe
                </label>
                <select
                  id="strat-tf"
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value)}
                  className={selectBase}
                >
                  <option value="M1">M1</option>
                  <option value="M5">M5</option>
                  <option value="M15">M15</option>
                  <option value="H1">H1</option>
                  <option value="H4">H4</option>
                  <option value="D1">D1</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className={labelBase} htmlFor="strat-risk">
                  Risk %
                </label>
                <input
                  id="strat-risk"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="2.0"
                  value={riskPercent}
                  onChange={(e) => setRiskPercent(parseFloat(e.target.value) || 0.1)}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelBase} htmlFor="strat-sl">
                  SL (pips)
                </label>
                <input
                  id="strat-sl"
                  type="number"
                  min="5"
                  value={stopLossPips}
                  onChange={(e) => setStopLossPips(parseInt(e.target.value, 10) || 5)}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelBase} htmlFor="strat-tp">
                  TP (pips)
                </label>
                <input
                  id="strat-tp"
                  type="number"
                  min="5"
                  value={takeProfitPips}
                  onChange={(e) => setTakeProfitPips(parseInt(e.target.value, 10) || 5)}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className={labelBase} htmlFor="strat-desc">
                Notes / Description
              </label>
              <textarea
                id="strat-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className={textareaBase}
              />
            </div>

            <button type="submit" className={cn(btnPrimary, 'w-full h-10')}>
              Save Strategy Draft
            </button>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-center">
              Saved as Draft. Strategies require validation before DEMO or REAL execution.
            </p>
          </Card>
        </form>
      ) : (
        <div className="max-w-3xl space-y-6">
          <Card padding="lg" className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Describe your trading rules
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                AI converts natural language into structured rules for your review. Generated strategies are never auto-activated.
              </p>
            </div>

            <form onSubmit={handleGenerateWithAI} className="space-y-4">
              <textarea
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                rows={4}
                placeholder="Example: Open a BUY position when the 20 EMA crosses above 50 EMA on M15 with RSI above 55..."
                className={textareaBase}
              />
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Max 2.0% risk ceiling applies automatically.
                </span>
                <button type="submit" disabled={aiLoading} className={btnPrimary}>
                  {aiLoading && <RefreshCw className="w-4 h-4 animate-spin" />}
                  <span>{aiLoading ? 'Generating...' : 'Generate Draft'}</span>
                </button>
              </div>
            </form>
          </Card>

          {aiError && (
            <InlineBanner tone="danger" title="Generation error">
              {aiError}
            </InlineBanner>
          )}

          {aiResult && (
            <Card padding="lg" className="space-y-4">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-[#1C293B]">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {aiResult.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {aiResult.instrument} · {aiResult.timeframe} · Unapproved draft
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Ready for review
                </span>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {aiResult.description}
              </p>

              <div className="rounded-xl bg-slate-50 dark:bg-[#111A29] border border-slate-200 dark:border-[#1C293B] p-4 text-xs font-mono text-slate-700 dark:text-slate-300 leading-relaxed">
                {aiResult.explanation}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAiResult(null)}
                  className={btnSecondary}
                >
                  Discard
                </button>
                <button type="button" onClick={handleAdoptAIStrategy} className={btnPrimary}>
                  Save to My Strategies
                </button>
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
};
