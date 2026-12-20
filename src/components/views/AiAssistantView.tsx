import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { Send, RefreshCw, CheckCircle2 } from 'lucide-react';
import { Card, InlineBanner, PageHeader, btnPrimary, btnSecondary, textareaBase } from '../ui';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  recommendations?: string[];
}

export const AiAssistantView: React.FC = () => {
  const { tradeHistory } = useTrading();
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([
    {
      id: 'intro',
      role: 'assistant',
      text: 'Ready to review your trade history and strategy performance. Run an audit or ask a question about drawdown, sessions, or risk rules.',
    },
  ]);

  const handleAnalyzePerformance = async () => {
    setLoading(true);
    setError(null);
    setMessages((prev) => [
      ...prev,
      { id: `u-${Date.now()}`, role: 'user', text: 'Run a full performance audit on my trade history.' },
    ]);
    try {
      const res = await fetch('/api/ai/analyze-performance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trades: tradeHistory,
          metrics: { totalTrades: tradeHistory.length },
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Analysis failed.');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.analysis,
          recommendations: data.recommendations,
        },
      ]);
    } catch (err: any) {
      setError(err.message || 'Could not complete performance audit.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendPrompt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || loading) return;
    const text = prompt.trim();
    setPrompt('');
    setLoading(true);
    setError(null);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text }]);
    try {
      const res = await fetch('/api/ai/generate-strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Request failed.');
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: `${data.name} (${data.instrument} · ${data.timeframe})\n${data.explanation}`,
        },
      ]);
    } catch (err: any) {
      setError(err.message || 'Unable to process request.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="AI Assistant"
        description="Analyze trading history and draft structured strategy ideas. AI recommendations never modify active strategies automatically."
        actions={
          <button
            type="button"
            onClick={handleAnalyzePerformance}
            disabled={loading}
            className={btnSecondary}
          >
            {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            <span>Run Performance Audit</span>
          </button>
        }
      />

      {error && (
        <InlineBanner tone="danger" title="Request failed">
          {error}
        </InlineBanner>
      )}

      <Card padding="none" className="overflow-hidden flex flex-col">
        {/* Clean minimal conversation feed */}
        <div className="divide-y divide-slate-100 dark:divide-[#1C293B] max-h-[520px] overflow-y-auto">
          {messages.map((m) => (
            <div
              key={m.id}
              className={
                m.role === 'user'
                  ? 'px-6 py-4 bg-slate-50 dark:bg-[#111A29]'
                  : 'px-6 py-5 bg-white dark:bg-[#151F30]'
              }
            >
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1.5">
                {m.role === 'user' ? 'You' : 'CABNEXA Assistant'}
              </div>
              <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-line max-w-3xl">
                {m.text}
              </p>
              {m.recommendations && m.recommendations.length > 0 && (
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-[#1C293B] space-y-2">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Recommendations
                  </div>
                  {m.recommendations.map((rec, i) => (
                    <div
                      key={i}
                      className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span>{rec}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Prompt Composer */}
        <form
          onSubmit={handleSendPrompt}
          className="p-4 bg-slate-50 dark:bg-[#111A29] border-t border-slate-200 dark:border-[#1C293B] flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
        >
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={2}
            placeholder="Describe a strategy idea or rule to structure..."
            className={textareaBase}
          />
          <button type="submit" disabled={loading || !prompt.trim()} className={`${btnPrimary} h-10`}>
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </form>
      </Card>
    </div>
  );
};
