import React, { useEffect, useMemo, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractDocxText } from '../../utils/docxText';
import { isValidYouTubeVideoUrl } from '../../utils/youtubeSourceUrl';
import { parseSubtitleText } from '../../utils/subtitleText';
import { youtubeTimestampUrl } from '../../utils/youtubeTimestamp';
import { buildStrategySourceEvidence } from '../../utils/strategySourceEvidence';
import { parseStrategyRiskPercent } from '../../utils/strategyRiskPercent';
import { useTrading } from '../../context/TradingContext';
import { BookOpen, Youtube, FileUp, ShieldCheck, AlertTriangle, Save, Trash2, Loader2, Link2, FileText } from 'lucide-react';
import { Strategy, StrategyCondition, StrategyConditionKind } from '../../types/trading';
import { buildSourceSignalIndicator } from '../../utils/strategySourcePineScript';
import { mt5Client } from '../../lib/mt5Client';
import { Card, InlineBanner, PageHeader, btnPrimary, btnSecondary, inputBase, labelBase, selectBase, textareaBase } from '../ui';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type SourceKind = 'youtube' | 'document' | 'transcript' | 'custom';

const youtubeEvidenceUrl = youtubeTimestampUrl;

type ExtractedStrategy = {
  name?: string;
  summary?: string;
  instrument?: string | null;
  timeframe?: string | null;
  entryRules?: string[];
  exitRules?: string[];
  stopLoss?: string | null;
  takeProfit?: string | null;
  positionSizing?: string | null;
  riskControls?: string[];
  managementRules?: string[];
  ambiguities?: string[];
  missingInformation?: string[];
  evidence?: Array<{ rule: string; quote: string; locator: string }>;
  suggestedEntryConditions?: StrategyCondition[];
  suggestedExitConditions?: StrategyCondition[];
  structuredRuleAmbiguities?: Array<{ rule: string; locator: string; reason: string }>;
  riskSettingSuggestions?: Array<{ field: string; value: number; target: 'strategy' | 'bot'; sourceEvidenceRef: string; locator: string; quote: string }>;
  pineScriptMode?: 'SIGNAL_INDICATOR' | 'PLACEHOLDER';
  pineScriptUnsupportedConditions?: string[];
  pineScript?: string;
};

export const StrategyBuilderView: React.FC = () => {
  const { addStrategy, setActiveTab, userRole } = useTrading();
  const [sourceKind, setSourceKind] = useState<SourceKind>('youtube');
  const [strategyName, setStrategyName] = useState('');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [sourceTitle, setSourceTitle] = useState('');
  const [sourceText, setSourceText] = useState('');
  const [fileName, setFileName] = useState('');
  const [instrument, setInstrument] = useState('');
  const [timeframe, setTimeframe] = useState('');
  const [riskPercent, setRiskPercent] = useState('1');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<ExtractedStrategy | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [unverifiedEvidenceAcknowledged, setUnverifiedEvidenceAcknowledged] = useState(false);
  const [structuredEntryKind, setStructuredEntryKind] = useState<StrategyConditionKind>('CLOSE_ABOVE_PREVIOUS_HIGH');
  const [structuredExitKind, setStructuredExitKind] = useState<StrategyConditionKind>('CLOSE_BELOW_PREVIOUS_LOW');
  const [structuredSide, setStructuredSide] = useState<'LONG' | 'SHORT' | 'ANY'>('LONG');
  const [swingStrength, setSwingStrength] = useState(2);
  const [fastPeriod, setFastPeriod] = useState(9);
  const [slowPeriod, setSlowPeriod] = useState(21);
  const [indicatorPeriod, setIndicatorPeriod] = useState(14);
  const [threshold, setThreshold] = useState(50);
  const [signalPeriod, setSignalPeriod] = useState(9);
  const [structuredProvenance, setStructuredProvenance] = useState<'MANUAL' | 'SOURCE'>('MANUAL');
  const [structuredEvidenceRef, setStructuredEvidenceRef] = useState('');
  const [structuredEntry, setStructuredEntry] = useState<StrategyCondition[]>([]);
  const [structuredExit, setStructuredExit] = useState<StrategyCondition[]>([]);
  const [entryMatchMode, setEntryMatchMode] = useState<'ALL' | 'ANY'>('ALL');
  const [exitMatchMode, setExitMatchMode] = useState<'ALL' | 'ANY'>('ALL');
  const [readiness, setReadiness] = useState<{ status: string; missingRequirements: string[]; unsupportedRules: string[]; eligibleForBacktest: boolean; executionEnabled: boolean; note: string } | null>(null);
  const [readinessLoading, setReadinessLoading] = useState(false);
  const currentPineScript = buildSourceSignalIndicator(structuredEntry, structuredExit);

  useEffect(() => {
    setReadiness(null);
  }, [draft, instrument, timeframe, riskPercent, structuredEntry, structuredExit, entryMatchMode, exitMatchMode]);

  const resetSourceDraft = () => {
    setDraft(null);
    setReviewed(false);
    setUnverifiedEvidenceAcknowledged(false);
    setStructuredEntry([]);
    setStructuredExit([]);
    setStructuredEvidenceRef('');
    setReadiness(null);
    setError('');
  };

  const sourceReady = useMemo(() => sourceKind === 'youtube'
    ? isValidYouTubeVideoUrl(youtubeUrl)
    : sourceKind === 'custom' ? sourceText.trim().length >= 30 : sourceText.trim().length >= 80, [sourceKind, youtubeUrl, sourceText]);

  const readFile = async (file?: File) => {
    if (!file) return;
    setError('');
    setSourceText('');
    setFileName('');
    if (file.size > 8 * 1024 * 1024) { setError('File is larger than 8 MB. Please use a smaller document.'); return; }
    const ext = file.name.toLowerCase().split('.').pop();
    try {
      let extractedText = '';
      if (['txt', 'md', 'csv'].includes(ext || '')) {
        extractedText = await file.text();
      } else if (ext === 'vtt' || ext === 'srt') {
        extractedText = parseSubtitleText(await file.text());
      } else if (ext === 'docx') {
        extractedText = await extractDocxText(file);
      } else if (ext === 'pdf') {
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
        if (pdf.numPages > 200) {
          await pdf.destroy();
          setError('This PDF has more than 200 pages. Split it into smaller sections before extraction.');
          return;
        }
        const pageBlocks: string[] = [];
        try {
          for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
            const page = await pdf.getPage(pageNumber);
            const textContent = await page.getTextContent();
            const rows = new Map<number, Array<{ x: number; text: string }>>();
            for (const item of textContent.items as Array<{ str?: string; transform?: number[] }>) {
              const value = typeof item.str === 'string' ? item.str.trim() : '';
              if (!value || !item.transform || item.transform.length < 6) continue;
              const y = Math.round(item.transform[5]);
              const row = rows.get(y) || [];
              row.push({ x: item.transform[4], text: value });
              rows.set(y, row);
            }
            const pageLines = [...rows.entries()]
              .sort((a, b) => b[0] - a[0])
              .map(([, row]) => row.sort((a, b) => a.x - b.x).map(part => part.text).join(' ').trim())
              .filter(Boolean);
            pageBlocks.push('Page ' + pageNumber + '\n' + pageLines.join('\n'));
          }
        } finally {
          await pdf.destroy();
        }
        extractedText = pageBlocks.join('\n');
        if (!extractedText.replace(/Page \d+/g, '').trim()) {
          setError('No selectable text was found in this PDF. Scanned-image OCR is not supported; use a text-based PDF or paste its text.');
          return;
        }
      } else {
        setError('Supported uploads: TXT, Markdown, CSV, VTT, SRT, text-based PDF and DOCX. Scanned-image PDF OCR is not supported yet.');
        return;
      }
      if (extractedText.length > 50000) {
        setError('This document contains more than 50,000 extracted characters. Split it into smaller sections so no source text is silently omitted.');
        return;
      }
      setFileName(file.name);
      setSourceTitle(file.name);
      setSourceText(extractedText);
    } catch (fileError) {
      setError(fileError instanceof Error ? 'Could not read this file: ' + fileError.message : 'Could not read this file. Please try another text-based document.');
    }
  };

  const extract = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!sourceReady) { setError(sourceKind === 'custom' ? 'Describe your strategy in at least 30 characters.' : sourceKind === 'youtube' ? 'Enter a valid YouTube video URL. ALGONEX will fetch public captions when available; otherwise paste the transcript.' : 'Add the original source text or transcript before extraction.'); return; }
    let validatedRiskPercent: number;
    try { validatedRiskPercent = parseStrategyRiskPercent(riskPercent); } catch (riskError) { setError(riskError instanceof Error ? riskError.message : 'Enter a valid risk ceiling.'); return; }
    setLoading(true);
    try {
      const token = await mt5Client.ensureSession(userRole);
      const response = await fetch('/api/ai/extract-source-strategy', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceKind,
          sourceTitle: sourceTitle || (sourceKind === 'youtube' ? youtubeUrl : sourceKind === 'custom' ? 'Owner-described strategy' : fileName || 'Provided source'),
          sourceUrl: sourceKind === 'youtube' ? youtubeUrl : '',
          sourceText,
          instrument: instrument || null,
          timeframe: timeframe || null,
          riskPercent: validatedRiskPercent
        })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Source analysis failed.');
      buildStrategySourceEvidence(data.strategy?.evidence);
      if (data.source?.transcriptFetched && typeof data.source.transcriptText === 'string') {
        setSourceText(data.source.transcriptText);
        if (data.source.title) setSourceTitle(data.source.title);
      }
      setDraft(data.strategy);
      setReviewed(false);
      setUnverifiedEvidenceAcknowledged(false);
      setStructuredEntry([]);
      setStructuredExit([]);
      setStructuredEvidenceRef('');
      setReadiness(null);
    } catch (e: any) {
      setError(e?.message || 'Could not analyse the source.');
    } finally {
      setLoading(false);
    }
  };

  const checkReadiness = async () => {
    if (!draft) return;
    let validatedRiskPercent: number;
    try { validatedRiskPercent = parseStrategyRiskPercent(riskPercent); } catch (riskError) { setError(riskError instanceof Error ? riskError.message : 'Enter a valid risk ceiling.'); setReadiness(null); return; }
    setReadinessLoading(true);
    setError('');
    try {
      const description = [
        draft.summary || 'Strategy extracted from owner-provided source.',
        'SOURCE: ' + (sourceTitle || (sourceKind === 'youtube' ? youtubeUrl : fileName || 'Provided source')),
        'EVIDENCE: ' + (draft.evidence || []).map((e) => e.locator + ' — ' + e.rule + ' — "' + e.quote + '"').join(' | '),
        'ENTRY RULES: ' + (draft.entryRules || []).join('; '),
        'EXIT RULES: ' + (draft.exitRules || []).join('; '),
        'STOP LOSS: ' + (draft.stopLoss || 'Not specified by source'),
        'TAKE PROFIT: ' + (draft.takeProfit || 'Not specified by source'),
        'POSITION SIZING: ' + (draft.positionSizing || 'Not specified by source'),
        'RISK CONTROLS: ' + (draft.riskControls || []).join('; ')
      ].join('\n');
      const strategy: Strategy = {
        id: 'readiness-check-' + Date.now(),
        name: strategyName.trim() || draft.name || 'Source-derived strategy',
        description,
        instrument: instrument || draft.instrument || 'Not specified',
        timeframe: timeframe || draft.timeframe || 'Not specified',
        state: 'Draft',
        rules: { entry: (draft.entryRules || []).map((rule) => ({ indicator: rule })), exit: (draft.exitRules || []).map((rule) => ({ indicator: rule })), riskPercent: validatedRiskPercent },
        executionSpec: { version: 1, status: 'INCOMPLETE', entryConditions: structuredEntry, exitConditions: structuredExit, entryMatchMode, exitMatchMode },
        sourceKind,
      sourceUrl: sourceKind === 'youtube' ? youtubeUrl : undefined,
      sourceTitle: sourceTitle || (sourceKind === 'youtube' ? youtubeUrl : fileName || 'Provided source'),
      sourceEvidence: buildStrategySourceEvidence(draft.evidence),
        performance: { netProfit: 0, winRate: 0, totalTrades: 0, profitFactor: 0, maxDrawdown: 0 },
        createdAt: new Date().toISOString()
      };
      const role = userRole === 'owner' ? 'OWNER' : 'TRADER';
      const token = await mt5Client.ensureSession(role);
      const response = await fetch('/api/strategies/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ strategy })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Strategy readiness check failed.');
      setReadiness(data.readiness);
    } catch (e: any) {
      setError(e?.message || 'Strategy readiness could not be checked.');
      setReadiness(null);
    } finally {
      setReadinessLoading(false);
    }
  };

  const evidenceForRule = (rule: string) =>
    (draft?.evidence || []).filter((item) => item.rule.trim() === rule.trim());

  const evidenceForSourceRef = (sourceEvidenceRef?: string) => {
    if (!sourceEvidenceRef) return undefined;
    const index = Number(sourceEvidenceRef.replace('source-evidence-', '')) - 1;
    return Number.isInteger(index) && index >= 0 ? draft?.evidence?.[index] : undefined;
  };
  const suggestedEntryConditions = (draft?.suggestedEntryConditions || []).filter((condition) => {
    const evidence = evidenceForSourceRef(condition.sourceEvidenceRef);
    return Boolean(evidence && (draft?.entryRules || []).some(rule => rule.trim() === evidence.rule.trim()));
  });
  const currentRiskSourceLines = [
    ...(draft?.riskControls || []),
    ...(draft?.managementRules || []),
    draft?.stopLoss || '',
    draft?.takeProfit || '',
    draft?.positionSizing || ''
  ];
  const riskSettingSuggestions = (draft?.riskSettingSuggestions || []).filter(item => {
    const evidence = evidenceForSourceRef(item.sourceEvidenceRef);
    return Boolean(evidence && currentRiskSourceLines.some(rule => rule.trim() === evidence.rule.trim()));
  });
  const riskPercentSuggestion = riskSettingSuggestions.find(item => item.field === 'riskPercent');
  const riskSettingLabel = (field:string) => ({
    riskPercent:'Strategy risk ceiling',
    manualStopLossPips:'Manual stop loss',
    manualTakeProfitPips:'Manual take profit',
    autoRiskRewardRatio:'Automatic take-profit R multiple',
    dailyLossLimitPercent:'Daily loss limit',
    maxDrawdownPercent:'Maximum drawdown limit',
    maxOpenPositions:'Maximum open positions'
  } as Record<string,string>)[field] || field;
  const riskSettingValue = (item:{field:string;value:number}) => {
    if(item.field.endsWith('Pips')) return item.value+' pips';
    if(item.field==='autoRiskRewardRatio') return item.value+'R';
    if(item.field==='maxOpenPositions') return String(item.value)+' positions';
    return item.value+'%';
  };
  const suggestedExitConditions = (draft?.suggestedExitConditions || []).filter((condition) => {
    const evidence = evidenceForSourceRef(condition.sourceEvidenceRef);
    return Boolean(evidence && (draft?.exitRules || []).some(rule => rule.trim() === evidence.rule.trim()));
  });
  const addSourceSuggestions = () => {
    const merge = (current: StrategyCondition[], suggestions: StrategyCondition[]) => {
      const existing = new Set(current.map(item => item.sourceEvidenceRef + '|' + item.kind));
      return [...current, ...suggestions.filter(item => !existing.has(item.sourceEvidenceRef + '|' + item.kind))];
    };
    setStructuredEntry(current => merge(current, suggestedEntryConditions));
    setStructuredExit(current => merge(current, suggestedExitConditions));
  };

  const ruleEvidenceGroups = draft ? [
    { label: 'Entry', rules: draft.entryRules || [] },
    { label: 'Exit', rules: draft.exitRules || [] },
    { label: 'Risk control', rules: draft.riskControls || [] },
    { label: 'Trade management', rules: draft.managementRules || [] },
    { label: 'Stop loss', rules: draft.stopLoss ? [draft.stopLoss] : [] },
    { label: 'Take profit', rules: draft.takeProfit ? [draft.takeProfit] : [] },
    { label: 'Position sizing', rules: draft.positionSizing ? [draft.positionSizing] : [] }
  ].filter((group) => group.rules.length > 0) : [];

  const unverifiedRuleCount = ruleEvidenceGroups.reduce(
    (count, group) => count + group.rules.filter((rule) => evidenceForRule(rule).length === 0).length,
    0
  );

  const saveDraft = async () => {
    if (!draft || !reviewed) return;
    let validatedRiskPercent: number;
    try { validatedRiskPercent = parseStrategyRiskPercent(riskPercent); } catch (riskError) { setError(riskError instanceof Error ? riskError.message : 'Enter a valid risk ceiling.'); return; }
    if (unverifiedRuleCount > 0 && !unverifiedEvidenceAcknowledged) {
      setError('Acknowledge the unverified rules before saving this draft.');
      return;
    }
    const sourceDescription = [
      draft.summary || 'Strategy extracted from owner-provided source.',
      'SOURCE: ' + (sourceTitle || (sourceKind === 'youtube' ? youtubeUrl : fileName || 'Provided source')),
      'EVIDENCE: ' + (draft.evidence || []).map((e) => e.locator + ' — ' + e.rule + ' — "' + e.quote + '"').join(' | '),
      'ENTRY RULES: ' + (draft.entryRules || []).join('; '),
      'EXIT RULES: ' + (draft.exitRules || []).join('; '),
      'STOP LOSS: ' + (draft.stopLoss || 'Not specified by source'),
      'TAKE PROFIT: ' + (draft.takeProfit || 'Not specified by source'),
      'POSITION SIZING: ' + (draft.positionSizing || 'Not specified by source'),
      'RISK CONTROLS: ' + (draft.riskControls || []).join('; '),
      'AMBIGUITIES: ' + (draft.ambiguities || []).join('; '),
      'RISK SETTING SUGGESTIONS: ' + (draft.riskSettingSuggestions || []).map(item => item.field + '=' + item.value + ' (' + item.locator + ')').join('; '),
      'SOURCE SUGGESTION AMBIGUITIES: ' + (draft.structuredRuleAmbiguities || []).map(item => item.locator + ' — ' + item.rule + ' — ' + item.reason).join('; '),
      'MISSING INFORMATION: ' + (draft.missingInformation || []).join('; '),
      'PINE SCRIPT MODE: ' + currentPineScript.mode,
      'PINE SCRIPT UNSUPPORTED CONDITIONS: ' + currentPineScript.unsupportedConditions.join('; '),
      'PINE SCRIPT v6:\n' + currentPineScript.script
    ].join('\n');
    const newStrategy: Strategy = {
      id: 'source-strategy-' + Date.now(),
      name: strategyName.trim() || draft.name || 'Source-derived strategy',
      description: sourceDescription,
      instrument: instrument || draft.instrument || 'Not specified',
      timeframe: timeframe || draft.timeframe || 'Not specified',
      state: 'Draft',
      sourceKind,
      sourceUrl: sourceKind === 'youtube' ? youtubeUrl : undefined,
      sourceTitle: sourceTitle || (sourceKind === 'youtube' ? youtubeUrl : fileName || 'Provided source'),
      rules: { entry: (draft.entryRules || []).map((rule) => ({ indicator: rule })), exit: (draft.exitRules || []).map((rule) => ({ indicator: rule })), riskPercent: validatedRiskPercent },
      executionSpec: { version: 1, status: 'INCOMPLETE', entryConditions: structuredEntry, exitConditions: structuredExit, entryMatchMode, exitMatchMode },
      sourceEvidence: buildStrategySourceEvidence(draft.evidence),
      performance: { netProfit: 0, winRate: 0, totalTrades: 0, profitFactor: 0, maxDrawdown: 0 },
      createdAt: new Date().toISOString()
    };
    try {
      await addStrategy(newStrategy);
      setActiveTab('my_strategies');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Strategy could not be saved. Please try again.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Source-Based Strategy Development" description="Build from books, documents, video lessons, or describe your own trading idea in plain English. ALGONEX structures only the rules you provide." />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        <button type="button" onClick={() => { setSourceKind('youtube'); resetSourceDraft(); }} className={`rounded-xl border p-4 text-left transition ${sourceKind === 'youtube' ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-[#263449]'}`}>
          <Youtube className="w-5 h-5 mb-2 text-red-500" /><div className="font-semibold text-sm">YouTube lesson</div><p className="text-xs text-slate-500 mt-1">Video URL plus transcript/captions</p>
        </button>
        <button type="button" onClick={() => { setSourceKind('document'); resetSourceDraft(); }} className={`rounded-xl border p-4 text-left transition ${sourceKind === 'document' ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-[#263449]'}`}>
          <BookOpen className="w-5 h-5 mb-2 text-blue-500" /><div className="font-semibold text-sm">Book / document</div><p className="text-xs text-slate-500 mt-1">Upload readable text or paste an excerpt</p>
        </button>
        <button type="button" onClick={() => { setSourceKind('transcript'); resetSourceDraft(); }} className={`rounded-xl border p-4 text-left transition ${sourceKind === 'transcript' ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-[#263449]'}`}>
          <FileText className="w-5 h-5 mb-2 text-violet-500" /><div className="font-semibold text-sm">Pasted script</div><p className="text-xs text-slate-500 mt-1">Paste notes, transcript or lesson text</p>
        </button>
        <button type="button" onClick={() => { setSourceKind('custom'); resetSourceDraft(); setSourceTitle('My own strategy description'); setYoutubeUrl(''); setFileName(''); }} className={`rounded-xl border p-4 text-left transition ${sourceKind === 'custom' ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-500/10' : 'border-slate-200 dark:border-[#263449]'}`}>
          <FileText className="w-5 h-5 mb-2 text-emerald-500" /><div className="font-semibold text-sm">Describe my own strategy</div><p className="text-xs text-slate-500 mt-1">Explain your trading idea in plain English</p>
        </button>
      </div>

      <form onSubmit={extract} className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <Card padding="lg" className="xl:col-span-2 space-y-4">
          <div className="flex items-center gap-2"><FileUp className="w-5 h-5 text-emerald-600" /><h2 className="font-semibold">Original source material</h2></div>
          {sourceKind === 'youtube' && <div className="space-y-3"><div><label className={labelBase}>YouTube video URL</label><div className="relative"><Link2 className="absolute left-3 top-3.5 w-4 h-4 text-slate-400" /><input className={inputBase + ' pl-9'} value={youtubeUrl} onChange={e => setYoutubeUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=..." /></div></div><div><label className={labelBase}>Import subtitle file (VTT / SRT)</label><input type="file" accept=".vtt,.srt,text/vtt,application/x-subrip" onChange={e => readFile(e.target.files?.[0])} className="block w-full text-sm text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:text-sm file:font-semibold dark:file:bg-slate-800" />{fileName && <p className="text-xs text-emerald-600 mt-2">Loaded transcript: {fileName}</p>}<p className="text-xs text-slate-500 mt-2">Upload a VTT/SRT subtitle file, or paste the transcript in the text area below. Timestamps are retained and linked to this video.</p><details className="rounded-lg border border-slate-200 dark:border-[#263449] p-3 text-sm"><summary className="cursor-pointer font-semibold">How do I get the YouTube transcript?</summary><ol className="list-decimal pl-5 mt-2 space-y-2 text-xs text-slate-600 dark:text-slate-300"><li>Open the video on YouTube in your browser.</li><li>Expand the video description and choose <b>Show transcript</b>, if the creator has made a transcript available.</li><li>Copy the transcript and paste it into the <b>Transcript / captions</b> box below. Keep timestamps when available.</li><li>For a video you own, you can also use YouTube Studio → Subtitles to download available caption files, then upload the VTT/SRT file here.</li></ol><p className="text-xs text-slate-500 mt-2">Some videos do not expose public captions. If automatic retrieval fails, paste the transcript or upload a VTT/SRT file.</p></details></div><p className="text-xs text-amber-600">ALGONEX will try to retrieve public captions automatically without a paid provider. If captions are unavailable, paste the transcript or upload a VTT/SRT file; missing text is never invented.</p></div>}
          {sourceKind === 'document' && <div><label className={labelBase}>Upload source file (TXT / MD / CSV / VTT / SRT / PDF / DOCX)</label><input type="file" accept=".txt,.md,.csv,.vtt,.srt,.pdf,.docx,text/plain,text/markdown,text/csv,text/vtt,application/x-subrip,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={e => readFile(e.target.files?.[0])} className="block w-full text-sm text-slate-500 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-4 file:py-2 file:text-sm file:font-semibold dark:file:bg-slate-800" />{fileName && <p className="text-xs text-emerald-600 mt-2">Loaded: {fileName}</p>}<p className="text-xs text-amber-600 mt-2">PDF page numbers, DOCX paragraph numbers, and VTT/SRT timestamps are retained in evidence references. Scanned-image PDF OCR is not supported.</p></div>}
          <div><label className={labelBase}>{sourceKind === 'youtube' ? 'Transcript / captions (include timestamps if available)' : sourceKind === 'document' ? 'Document text / relevant pages' : sourceKind === 'custom' ? 'Describe your trading strategy in your own words' : 'Trading lesson script / notes'}</label><textarea value={sourceText} onChange={e => setSourceText(e.target.value)} rows={14} className={textareaBase} placeholder={sourceKind === 'custom' ? "Example: Buy EURUSD on M15 when the 20 EMA crosses above the 50 EMA after candle close. Stop loss 25 pips, take profit 50 pips. Exit if the 20 EMA crosses back below the 50 EMA." : "Paste the source material here. Keep timestamps or page/section headings so extracted rules can be traced back to the original."} /></div>
          <div><label className={labelBase}>Source title</label><input className={inputBase} value={sourceTitle} onChange={e => setSourceTitle(e.target.value)} placeholder="Book title, chapter or video title" /></div>
          {error && <InlineBanner tone="danger" title="Cannot continue">{error}</InlineBanner>}
          <button type="submit" disabled={!sourceReady || loading} className={btnPrimary + ' w-full justify-center'}>{loading ? <><Loader2 className="w-4 h-4 animate-spin" /> Reading source and extracting rules…</> : 'Analyse source and build strategy draft'}</button>
        </Card>
        <Card padding="lg" className="space-y-4 h-fit">
          <h2 className="font-semibold">Strategy configuration</h2>
          <div><label className={labelBase}>Strategy name (optional)</label><input className={inputBase} value={strategyName} onChange={e => setStrategyName(e.target.value)} placeholder="Name your strategy" /></div>
          <div><label className={labelBase}>Instrument (only if known)</label><input className={inputBase} value={instrument} onChange={e => setInstrument(e.target.value)} placeholder="Leave blank if source does not specify" /></div>
          <div><label className={labelBase}>Timeframe (only if known)</label><select className={selectBase} value={timeframe} onChange={e => setTimeframe(e.target.value)}><option value="">Not specified / let source decide</option>{['M1','M5','M15','M30','H1','H4','D1','W1'].map(v => <option key={v}>{v}</option>)}</select></div>
          <div><label className={labelBase}>Risk ceiling for later validation (%)</label><input type="number" min="0.1" max="2" step="0.1" className={inputBase} value={riskPercent} onChange={e => setRiskPercent(e.target.value)} /></div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200"><ShieldCheck className="inline w-4 h-4 mr-1" />Extraction creates a draft only. It cannot start a bot, place orders or unlock REAL trading.</div>
        </Card>
      </form>

      {draft && <Card padding="lg" className="space-y-5">
        <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold">{draft.name || 'Extracted strategy draft'}</h2><p className="text-xs text-slate-500 mt-1">Source-grounded draft · Not approved · Not backtested</p></div><span className="text-xs rounded-full bg-amber-100 px-3 py-1 text-amber-800">Review required</span></div>
        {draft.summary && <p className="text-sm text-slate-600 dark:text-slate-300">{draft.summary}</p>}
        <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div><h3 className="font-semibold text-sm">Rule-by-rule source verification</h3><p className="text-xs text-slate-500 mt-1">Each extracted rule is matched to its original quotation and page or timestamp. A missing match is shown explicitly; no source support is assumed.</p></div>
          {ruleEvidenceGroups.length ? <div className="space-y-3">
            {ruleEvidenceGroups.flatMap((group) => group.rules.map((rule, index) => {
              const matches = evidenceForRule(rule);
              return <article key={group.label + '-' + index} className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                <div className="flex flex-wrap items-center gap-2"><span className="text-[10px] uppercase tracking-wide rounded bg-slate-100 dark:bg-slate-800 px-2 py-1">{group.label}</span><p className="text-sm font-medium">{rule}</p></div>
                {matches.length ? matches.map((item, evidenceIndex) => <div key={item.locator + '-' + evidenceIndex} className="text-xs space-y-1">
                  <p className="font-semibold text-emerald-700 dark:text-emerald-400">{sourceKind === 'youtube' && youtubeEvidenceUrl(youtubeUrl, item.locator) ? <a href={youtubeEvidenceUrl(youtubeUrl, item.locator)!} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{item.locator} · Open video at this timestamp ↗</a> : item.locator}</p>
                  <blockquote className="border-l-2 border-emerald-500 pl-3 text-slate-600 dark:text-slate-300">“{item.quote}”</blockquote>
                </div>) : <p className="text-xs text-amber-600">No exact source-evidence match for this edited rule. Treat it as unverified until manually traced to the original material.</p>}
              </article>;
            }))}
          </div> : <p className="text-sm text-amber-600">No extracted rules are available for evidence mapping.</p>}
        </section>
        <section className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden"><div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-700"><div><h3 className="font-semibold text-sm">{currentPineScript.mode === 'SIGNAL_INDICATOR' ? 'TradingView Pine Script v6 signal indicator' : 'TradingView Pine Script v6 status'}</h3><p className="text-xs text-slate-500 mt-1">{currentPineScript.mode === 'SIGNAL_INDICATOR' ? 'Live preview from the current structured conditions: each entry/exit condition is plotted separately on confirmed candles. It does not combine conditions or submit orders.' : 'Add supported source suggestions or manual structured conditions to generate a non-executing signal indicator. No entry, exit or order commands are generated.'}</p></div><button type="button" className={btnSecondary} onClick={() => navigator.clipboard.writeText(currentPineScript.script)} disabled={!currentPineScript.script}><Save className="w-4 h-4" /> {currentPineScript.mode === 'SIGNAL_INDICATOR' ? 'Copy signal indicator' : 'Copy placeholder'}</button></div>{(currentPineScript.unsupportedConditions).length > 0 && <div className="px-4 py-2 text-xs text-amber-700 dark:text-amber-300">{currentPineScript.unsupportedConditions.join(' ')}</div>}<pre className="max-h-[480px] overflow-auto bg-slate-950 text-emerald-300 p-4 text-xs leading-5 whitespace-pre">{currentPineScript.script}</pre></section>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
            <h3 className="font-semibold text-sm">Entry rules — edit and review</h3>
            <p className="text-xs text-slate-500">One rule per line. These are source lines grouped by keywords; correct their classification here.</p>
            <textarea className={textareaBase} rows={5} value={(draft.entryRules || []).join('\n')} onChange={e=>setDraft({...draft,entryRules:e.target.value.split('\n').map(x=>x.trim()).filter(Boolean)})} />
          </section>
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
            <h3 className="font-semibold text-sm">Exit rules — edit and review</h3>
            <textarea className={textareaBase} rows={5} value={(draft.exitRules || []).join('\n')} onChange={e=>setDraft({...draft,exitRules:e.target.value.split('\n').map(x=>x.trim()).filter(Boolean)})} />
            <label className={labelBase}>Stop-loss rule</label><textarea className={textareaBase} rows={2} value={draft.stopLoss || ''} placeholder="Not specified — leave blank if absent" onChange={e=>setDraft({...draft,stopLoss:e.target.value || null})} />
            <label className={labelBase}>Take-profit rule</label><textarea className={textareaBase} rows={2} value={draft.takeProfit || ''} placeholder="Not specified — leave blank if absent" onChange={e=>setDraft({...draft,takeProfit:e.target.value || null})} />
          </section>
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
            <h3 className="font-semibold text-sm">Risk controls — edit and review</h3>
            <textarea className={textareaBase} rows={4} value={(draft.riskControls || []).join('\n')} onChange={e=>setDraft({...draft,riskControls:e.target.value.split('\n').map(x=>x.trim()).filter(Boolean)})} />
            <label className={labelBase}>Position sizing</label><textarea className={textareaBase} rows={2} value={draft.positionSizing || ''} placeholder="Not specified — leave blank if absent" onChange={e=>setDraft({...draft,positionSizing:e.target.value || null})} />
          </section>
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-2">
            <h3 className="font-semibold text-sm">Trade management — edit and review</h3>
            <textarea className={textareaBase} rows={4} value={(draft.managementRules || []).join('\n')} onChange={e=>setDraft({...draft,managementRules:e.target.value.split('\n').map(x=>x.trim()).filter(Boolean)})} />
            <h3 className="font-semibold text-sm pt-2">Evidence references (original, read-only)</h3>
            {(draft.evidence || []).length ? <ul className="space-y-2 text-xs">{draft.evidence!.map((e,i)=><li key={i}><b>{'source-evidence-' + (i + 1)} · {sourceKind === 'youtube' && youtubeEvidenceUrl(youtubeUrl, e.locator) ? <a href={youtubeEvidenceUrl(youtubeUrl, e.locator)!} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{e.locator} · Open video ↗</a> : e.locator}</b> — {e.rule}<blockquote className="border-l-2 border-emerald-500 pl-2 mt-1 text-slate-500">“{e.quote}”</blockquote></li>)}</ul> : <p className="text-sm text-amber-600">No traceable evidence returned. Do not approve until evidence is checked.</p>}
          </section>
        </div>
        {((draft.ambiguities || []).length > 0 || (draft.missingInformation || []).length > 0) && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:bg-amber-950/20 dark:text-amber-100"><h3 className="font-semibold text-sm mb-2"><AlertTriangle className="inline w-4 h-4 mr-1" />Ambiguities and missing rules</h3><ul className="list-disc pl-5 text-sm space-y-1">{[...(draft.ambiguities || []).map(x=>'Ambiguous: '+x), ...(draft.missingInformation || []).map(x=>'Missing: '+x)].map((x,i)=><li key={i}>{x}</li>)}</ul></div>}
        <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div><h3 className="font-semibold text-sm">Source-matched structured rule suggestions</h3><p className="text-xs text-slate-500 mt-1">Only exact supported wording is mapped to structured conditions. Each suggestion keeps its original evidence ID and locator. Review first, then choose whether to add it to the builder; nothing is auto-approved.</p></div>
          {(suggestedEntryConditions.length + suggestedExitConditions.length) > 0 ? <>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2"><b className="text-xs">Suggested entries ({suggestedEntryConditions.length})</b>{suggestedEntryConditions.map(item=>{const evidence=evidenceForSourceRef(item.sourceEvidenceRef);return <div key={item.id} className="rounded-lg bg-slate-50 dark:bg-slate-800 p-3 text-xs"><b>{item.kind.replaceAll('_',' ')} · {item.side}</b><div className="text-slate-500 mt-1">{item.fastPeriod ? 'Fast/slow '+item.fastPeriod+'/'+item.slowPeriod : ''}{item.signalPeriod ? ' · Signal '+item.signalPeriod : ''}{item.indicatorPeriod ? 'Period '+item.indicatorPeriod+' · ' : ''}{item.threshold !== undefined ? 'Threshold '+item.threshold : ''}{item.swingStrength ? 'Swing '+item.swingStrength : ''}</div><div className="text-emerald-700 dark:text-emerald-400 mt-1">{item.sourceEvidenceRef} · {evidence?.locator}</div><p className="text-slate-500 mt-1">“{evidence?.quote}”</p></div>;})}</div>
              <div className="space-y-2"><b className="text-xs">Suggested exits ({suggestedExitConditions.length})</b>{suggestedExitConditions.map(item=>{const evidence=evidenceForSourceRef(item.sourceEvidenceRef);return <div key={item.id} className="rounded-lg bg-slate-50 dark:bg-slate-800 p-3 text-xs"><b>{item.kind.replaceAll('_',' ')} · {item.side}</b><div className="text-slate-500 mt-1">{item.fastPeriod ? 'Fast/slow '+item.fastPeriod+'/'+item.slowPeriod : ''}{item.signalPeriod ? ' · Signal '+item.signalPeriod : ''}{item.indicatorPeriod ? 'Period '+item.indicatorPeriod+' · ' : ''}{item.threshold !== undefined ? 'Threshold '+item.threshold : ''}{item.swingStrength ? 'Swing '+item.swingStrength : ''}</div><div className="text-emerald-700 dark:text-emerald-400 mt-1">{item.sourceEvidenceRef} · {evidence?.locator}</div><p className="text-slate-500 mt-1">“{evidence?.quote}”</p></div>;})}</div>
            </div>
            <button type="button" className={btnSecondary} onClick={addSourceSuggestions}>Add supported suggestions to structured builder</button>
          </> : <p className="text-xs text-slate-500">No exact, supported structured patterns were found in the current entry/exit lines. Unsupported or ambiguous lines remain available for manual review below.</p>}
          {riskSettingSuggestions.length > 0 && <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
            <b className="text-xs">Risk-setting suggestions from the source</b>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">{riskSettingSuggestions.map(item=><div key={item.sourceEvidenceRef+'-'+item.field} className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2 text-xs"><b>{riskSettingLabel(item.field)}: {riskSettingValue(item)}</b><div className="text-slate-500 mt-1">{item.target==='strategy'?'Strategy configuration':'Bot System setting'} · {item.sourceEvidenceRef} · {item.locator}</div><p className="text-slate-500 mt-1">“{item.quote}”</p>{item.field==='maxOpenPositions' && item.value>1 && <p className="text-amber-700 dark:text-amber-300 mt-1">Current offline backtest supports one open position per strategy; this setting will not pass backtest readiness yet.</p>}</div>)}</div>
            {riskPercentSuggestion && <button type="button" className={btnSecondary} onClick={()=>setRiskPercent(String(riskPercentSuggestion.value))}>Apply source risk ceiling ({riskPercentSuggestion.value}%)</button>}
            <p className="text-[11px] text-slate-500">Only the strategy risk ceiling can be applied here. Stop loss, take profit, daily loss, drawdown and position limits remain suggestions to enter in Bot System after saving; no bot settings are changed automatically.</p>
          </div>}
          {(draft.structuredRuleAmbiguities || []).length > 0 && <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 p-3 space-y-2"><b className="text-xs text-amber-700 dark:text-amber-300">Needs manual interpretation</b>{draft.structuredRuleAmbiguities!.map((item,index)=><div key={item.locator+'-'+index} className="text-xs"><p className="font-medium">{item.locator} · {item.rule}</p><p className="text-amber-700 dark:text-amber-300">{item.reason}</p></div>)}</div>}
        </section>
        <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div><h3 className="font-semibold text-sm">Structured rule composer (draft only)</h3><p className="text-xs text-slate-500 mt-1">Add explicit candle, market-structure and indicator conditions. These are stored as unapproved, incomplete rules; they do not generate signals or place orders. Backtesting and bot execution remain disabled.</p><p className="text-xs text-amber-600 mt-1">Supported by the deterministic rule evaluator (not active trading): previous-candle high/low breakouts, bullish/bearish engulfing, and completed three-candle FVG formation. FVG retests/mitigation are not inferred; BOS/CHoCH require confirmed swing strength (2–8 candles); EMA crossovers use close-based, SMA-seeded EMA values with explicit fast/slow periods; RSI uses Wilder smoothing with an explicit period and threshold; MACD crossovers use explicit fast, slow and signal periods.</p></div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div><label className={labelBase}>How must entry conditions combine?</label><select className={selectBase} value={entryMatchMode} onChange={e=>setEntryMatchMode(e.target.value as 'ALL' | 'ANY')}><option value="ALL">ALL conditions must match</option><option value="ANY">ANY condition may match</option></select></div>
            <div><label className={labelBase}>How must exit conditions combine?</label><select className={selectBase} value={exitMatchMode} onChange={e=>setExitMatchMode(e.target.value as 'ALL' | 'ANY')}><option value="ALL">ALL conditions must match</option><option value="ANY">ANY condition may match</option></select></div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            {(['BOS_UP','BOS_DOWN','CHOCH_UP','CHOCH_DOWN'].includes(structuredEntryKind) || ['BOS_UP','BOS_DOWN','CHOCH_UP','CHOCH_DOWN'].includes(structuredExitKind)) && <div><label className={labelBase}>Confirmed swing strength</label><select className={selectBase} value={swingStrength} onChange={e=>setSwingStrength(Number(e.target.value))}>{[2,3,4,5,6,7,8].map(value=><option key={value} value={value}>{value} candles</option>)}</select></div>}
            {(['EMA_CROSS_ABOVE','EMA_CROSS_BELOW','MACD_CROSS_ABOVE','MACD_CROSS_BELOW'].includes(structuredEntryKind) || ['EMA_CROSS_ABOVE','EMA_CROSS_BELOW','MACD_CROSS_ABOVE','MACD_CROSS_BELOW'].includes(structuredExitKind)) && <>
              <div><label className={labelBase}>Fast EMA period</label><input type="number" min={2} max={50} step={1} className={inputBase} value={fastPeriod} onChange={e=>setFastPeriod(Number(e.target.value))} /></div>
              <div><label className={labelBase}>Slow EMA period</label><input type="number" min={3} max={200} step={1} className={inputBase} value={slowPeriod} onChange={e=>setSlowPeriod(Number(e.target.value))} /></div>
            </>}
            {(['MACD_CROSS_ABOVE','MACD_CROSS_BELOW'].includes(structuredEntryKind) || ['MACD_CROSS_ABOVE','MACD_CROSS_BELOW'].includes(structuredExitKind)) && <div><label className={labelBase}>MACD signal period</label><input type="number" min={2} max={50} step={1} className={inputBase} value={signalPeriod} onChange={e=>setSignalPeriod(Number(e.target.value))} /></div>}
            {(['RSI_ABOVE','RSI_BELOW','RSI_CROSS_ABOVE','RSI_CROSS_BELOW'].includes(structuredEntryKind) || ['RSI_ABOVE','RSI_BELOW','RSI_CROSS_ABOVE','RSI_CROSS_BELOW'].includes(structuredExitKind)) && <>
              <div><label className={labelBase}>RSI period</label><input type="number" min={2} max={100} step={1} className={inputBase} value={indicatorPeriod} onChange={e=>setIndicatorPeriod(Number(e.target.value))} /></div>
              <div><label className={labelBase}>RSI threshold</label><input type="number" min={1} max={99} step={0.5} className={inputBase} value={threshold} onChange={e=>setThreshold(Number(e.target.value))} /></div>
            </>}
            <div><label className={labelBase}>Direction</label><select className={selectBase} value={structuredSide} onChange={e=>setStructuredSide(e.target.value as 'LONG' | 'SHORT' | 'ANY')}><option value="LONG">Long</option><option value="SHORT">Short</option><option value="ANY">Any direction</option></select></div>
            <div><label className={labelBase}>Rule origin</label><select className={selectBase} value={structuredProvenance} onChange={e=>setStructuredProvenance(e.target.value as 'MANUAL' | 'SOURCE')}><option value="MANUAL">Manual</option><option value="SOURCE" disabled={!(draft.evidence || []).length}>From source evidence</option></select></div>
            <div><label className={labelBase}>Supporting evidence</label><select className={selectBase} value={structuredEvidenceRef} onChange={e=>setStructuredEvidenceRef(e.target.value)} disabled={structuredProvenance !== 'SOURCE' || !(draft.evidence || []).length}><option value="">Select evidence record</option>{(draft.evidence || []).slice(0,100).map((item,index)=><option key={'source-evidence-'+(index+1)} value={'source-evidence-'+(index+1)}>{'source-evidence-'+(index+1)+' · '+item.locator+' · '+item.rule.slice(0,70)}</option>)}</select></div>
            <div><label className={labelBase}>Entry condition</label><select className={selectBase} value={structuredEntryKind} onChange={e=>setStructuredEntryKind(e.target.value as StrategyConditionKind)}>{[['BOS_UP','Confirmed break of structure up'],['BOS_DOWN','Confirmed break of structure down'],['CHOCH_UP','Confirmed bullish change of character'],['CHOCH_DOWN','Confirmed bearish change of character'],['EMA_CROSS_ABOVE','EMA fast crosses above slow'],['EMA_CROSS_BELOW','EMA fast crosses below slow'],['RSI_ABOVE','RSI above threshold'],['RSI_BELOW','RSI below threshold'],['RSI_CROSS_ABOVE','RSI crosses above threshold'],['RSI_CROSS_BELOW','RSI crosses below threshold'],['MACD_CROSS_ABOVE','MACD line crosses above signal'],['MACD_CROSS_BELOW','MACD line crosses below signal'],['CLOSE_ABOVE_PREVIOUS_HIGH','Close above previous high'],['CLOSE_BELOW_PREVIOUS_LOW','Close below previous low'],['BULLISH_ENGULFING','Bullish engulfing'],['BEARISH_ENGULFING','Bearish engulfing'],['BULLISH_FVG','Bullish 3-candle FVG forms'],['BEARISH_FVG','Bearish 3-candle FVG forms']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></div>
            <div className="flex items-end"><button type="button" className={btnSecondary+' w-full'} disabled={structuredProvenance === 'SOURCE' && (!(draft.evidence || []).length || !structuredEvidenceRef)} onClick={()=>setStructuredEntry(prev=>[...prev,{id:'entry-'+Date.now(),kind:structuredEntryKind,side:structuredSide,provenance:structuredProvenance,...(['BOS_UP','BOS_DOWN','CHOCH_UP','CHOCH_DOWN'].includes(structuredEntryKind) ? {swingStrength} : {}),...(['EMA_CROSS_ABOVE','EMA_CROSS_BELOW'].includes(structuredEntryKind) ? {fastPeriod,slowPeriod} : {}),...(['RSI_ABOVE','RSI_BELOW','RSI_CROSS_ABOVE','RSI_CROSS_BELOW'].includes(structuredEntryKind) ? {indicatorPeriod,threshold} : {}),...(['MACD_CROSS_ABOVE','MACD_CROSS_BELOW'].includes(structuredEntryKind) ? {fastPeriod,slowPeriod,signalPeriod} : {}),...(structuredProvenance === 'SOURCE' ? {sourceEvidenceRef:structuredEvidenceRef} : {})}])}>Add entry condition</button></div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div><label className={labelBase}>Exit condition</label><select className={selectBase} value={structuredExitKind} onChange={e=>setStructuredExitKind(e.target.value as StrategyConditionKind)}>{[['BOS_UP','Confirmed break of structure up'],['BOS_DOWN','Confirmed break of structure down'],['CHOCH_UP','Confirmed bullish change of character'],['CHOCH_DOWN','Confirmed bearish change of character'],['EMA_CROSS_ABOVE','EMA fast crosses above slow'],['EMA_CROSS_BELOW','EMA fast crosses below slow'],['RSI_ABOVE','RSI above threshold'],['RSI_BELOW','RSI below threshold'],['RSI_CROSS_ABOVE','RSI crosses above threshold'],['RSI_CROSS_BELOW','RSI crosses below threshold'],['MACD_CROSS_ABOVE','MACD line crosses above signal'],['MACD_CROSS_BELOW','MACD line crosses below signal'],['CLOSE_ABOVE_PREVIOUS_HIGH','Close above previous high'],['CLOSE_BELOW_PREVIOUS_LOW','Close below previous low'],['BULLISH_ENGULFING','Bullish engulfing'],['BEARISH_ENGULFING','Bearish engulfing'],['BULLISH_FVG','Bullish 3-candle FVG forms'],['BEARISH_FVG','Bearish 3-candle FVG forms']].map(([v,l])=><option key={v} value={v} >{l}</option>)}</select></div>
            <div className="flex items-end"><button type="button" className={btnSecondary+' w-full'} disabled={structuredProvenance === 'SOURCE' && (!(draft.evidence || []).length || !structuredEvidenceRef)} onClick={()=>setStructuredExit(prev=>[...prev,{id:'exit-'+Date.now(),kind:structuredExitKind,side:structuredSide,provenance:structuredProvenance,...(['BOS_UP','BOS_DOWN','CHOCH_UP','CHOCH_DOWN'].includes(structuredExitKind) ? {swingStrength} : {}),...(['EMA_CROSS_ABOVE','EMA_CROSS_BELOW'].includes(structuredExitKind) ? {fastPeriod,slowPeriod} : {}),...(['RSI_ABOVE','RSI_BELOW','RSI_CROSS_ABOVE','RSI_CROSS_BELOW'].includes(structuredExitKind) ? {indicatorPeriod,threshold} : {}),...(['MACD_CROSS_ABOVE','MACD_CROSS_BELOW'].includes(structuredExitKind) ? {fastPeriod,slowPeriod,signalPeriod} : {}),...(structuredProvenance === 'SOURCE' ? {sourceEvidenceRef:structuredEvidenceRef} : {})}])}>Add exit condition</button></div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div><b>Entry conditions ({structuredEntry.length})</b>{structuredEntry.map(item=>{const evidence=(draft.evidence||[]).find((e,index)=>'source-evidence-'+(index+1)===item.sourceEvidenceRef);return <div key={item.id} className="flex justify-between gap-2 mt-1 rounded bg-slate-100 dark:bg-slate-800 p-2"><div><div>{item.kind.replaceAll('_',' ')} · {item.side} · {item.provenance}{item.swingStrength ? ' · swing '+item.swingStrength : ''+(item.fastPeriod ? ' · EMA '+item.fastPeriod+'/'+item.slowPeriod : '')+(item.indicatorPeriod ? ' · RSI '+item.indicatorPeriod+' @ '+item.threshold : '')+(item.signalPeriod ? ' · MACD '+item.fastPeriod+'/'+item.slowPeriod+'/'+item.signalPeriod : '')}</div>{item.sourceEvidenceRef&&<div className="text-[11px] text-slate-500 mt-1">{item.sourceEvidenceRef}{evidence?' · '+evidence.locator+' · '+evidence.rule:''}</div>}</div><button type="button" className="text-red-500" onClick={()=>setStructuredEntry(prev=>prev.filter(x=>x.id!==item.id))}>Remove</button></div>;})}</div>
            <div><b>Exit conditions ({structuredExit.length})</b>{structuredExit.map(item=>{const evidence=(draft.evidence||[]).find((e,index)=>'source-evidence-'+(index+1)===item.sourceEvidenceRef);return <div key={item.id} className="flex justify-between gap-2 mt-1 rounded bg-slate-100 dark:bg-slate-800 p-2"><div><div>{item.kind.replaceAll('_',' ')} · {item.side} · {item.provenance}{item.swingStrength ? ' · swing '+item.swingStrength : ''+(item.fastPeriod ? ' · EMA '+item.fastPeriod+'/'+item.slowPeriod : '')+(item.indicatorPeriod ? ' · RSI '+item.indicatorPeriod+' @ '+item.threshold : '')+(item.signalPeriod ? ' · MACD '+item.fastPeriod+'/'+item.slowPeriod+'/'+item.signalPeriod : '')}</div>{item.sourceEvidenceRef&&<div className="text-[11px] text-slate-500 mt-1">{item.sourceEvidenceRef}{evidence?' · '+evidence.locator+' · '+evidence.rule:''}</div>}</div><button type="button" className="text-red-500" onClick={()=>setStructuredExit(prev=>prev.filter(x=>x.id!==item.id))}>Remove</button></div>;})}</div>
          </div>
          <p className="text-xs text-amber-600">SOURCE conditions must select an evidence record above; the saved condition keeps that exact evidence ID. MANUAL conditions remain separate and are never presented as source-supported. This is traceability only, not proof that the rule semantics are correct.</p>
        </section>
        <section className="rounded-xl border border-slate-200 dark:border-slate-700 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="font-semibold text-sm">Strategy readiness check</h3><p className="text-xs text-slate-500 mt-1">Checks completeness only. A passing result still requires human rule review.</p></div>
            <button type="button" className={btnSecondary} onClick={checkReadiness} disabled={readinessLoading}>
              {readinessLoading ? <><Loader2 className="w-4 h-4 animate-spin" /> Checking…</> : <><ShieldCheck className="w-4 h-4" /> Check strategy readiness</>}
            </button>
          </div>
          {readiness && <div className="space-y-2 text-sm">
            <div className={readiness.status === 'INCOMPLETE' ? 'rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:bg-amber-950/20 dark:text-amber-200' : 'rounded-lg border border-sky-300 bg-sky-50 p-3 text-sky-900 dark:bg-sky-950/20 dark:text-sky-200'}>
              <b>{readiness.status === 'INCOMPLETE' ? 'Incomplete — requirements remain' : 'Completeness screen passed — human review required'}</b>
              {readiness.missingRequirements.length > 0 && <ul className="mt-2 list-disc pl-5">{readiness.missingRequirements.map((item, index) => <li key={'missing-'+index}>{item}</li>)}</ul>}
              {readiness.unsupportedRules.length > 0 && <ul className="mt-2 list-disc pl-5">{readiness.unsupportedRules.map((item, index) => <li key={'unsupported-'+index}>{item}</li>)}</ul>}
            </div>
            <p className="text-xs text-slate-500">{readiness.note}</p>
            <p className="text-xs font-semibold text-amber-600">Backtesting: disabled · Bot execution: disabled</p>
          </div>}
        </section>
        {unverifiedRuleCount > 0 && <label className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300"><input type="checkbox" checked={unverifiedEvidenceAcknowledged} onChange={e=>setUnverifiedEvidenceAcknowledged(e.target.checked)} className="mt-1" />I acknowledge that {unverifiedRuleCount} rule(s) have no exact source-evidence match and will remain unverified in this draft.</label>}
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)} className="mt-1" />I have reviewed the extracted rules, structured suggestions and evidence. I understand unspecified rules remain unspecified.</label>
        <div className="flex justify-end gap-2"><button type="button" className={btnSecondary} onClick={()=>{setDraft(null);setReviewed(false);setUnverifiedEvidenceAcknowledged(false);}}> <Trash2 className="w-4 h-4" /> Discard draft</button><button type="button" disabled={!reviewed || (unverifiedRuleCount > 0 && !unverifiedEvidenceAcknowledged)} onClick={saveDraft} className={btnPrimary}><Save className="w-4 h-4" /> Save to Strategy Library</button></div>
      </Card>}
    </div>
  );
};
