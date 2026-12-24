import React, { useEffect, useMemo, useRef, useState } from 'react';

type Tool = 'cursor' | 'trendline' | 'horizontal' | 'vertical' | 'rectangle';
type Mark = { id: string; tool: Exclude<Tool, 'cursor'>; x1: number; y1: number; x2: number; y2: number };
type DrawingTemplate = { id: string; name: string; savedAt: string; marks: Mark[] };

const TOOLS: { id: Tool; label: string; glyph: string; title: string }[] = [
  { id: 'cursor', label: 'Cursor', glyph: '↖', title: 'Chart interaction' },
  { id: 'trendline', label: 'Trend', glyph: '／', title: 'Trend line' },
  { id: 'horizontal', label: 'H-Line', glyph: '━', title: 'Horizontal line' },
  { id: 'vertical', label: 'V-Line', glyph: '┃', title: 'Vertical line' },
  { id: 'rectangle', label: 'Zone', glyph: '▱', title: 'Rectangle / price zone' },
];

export const LiveMarketDrawingLayer: React.FC<{ symbol: string; timeframe: string; isDark: boolean; chartUrl: string }> = ({ symbol, timeframe, isDark, chartUrl }) => {
  const storageKey = useMemo(() => 'algonex-live-market-drawings:' + encodeURIComponent(symbol), [symbol]);
  const [tool, setTool] = useState<Tool>('cursor');
  const [marks, setMarks] = useState<Mark[]>([]);
  const [templates, setTemplates] = useState<DrawingTemplate[]>([]);
  const [loadedTemplateKey, setLoadedTemplateKey] = useState('');
  const templateKey = useMemo(() => 'algonex-live-market-templates:' + encodeURIComponent(symbol), [symbol]);
  const [draft, setDraft] = useState<Mark | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? JSON.parse(raw) : [];
      setMarks(Array.isArray(parsed) ? parsed : []);
    } catch { setMarks([]); }
  }, [storageKey]);

  useEffect(() => {
    try { const raw = localStorage.getItem(templateKey); const parsed = raw ? JSON.parse(raw) : []; setTemplates(Array.isArray(parsed) ? parsed : []); } catch { setTemplates([]); }
    setLoadedTemplateKey(templateKey);
  }, [templateKey]);

  useEffect(() => {
    if (loadedTemplateKey !== templateKey) return;
    try { localStorage.setItem(templateKey, JSON.stringify(templates)); } catch { /* Browser storage unavailable */ }
  }, [templateKey, templates, loadedTemplateKey]);

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(marks)); } catch { /* Browser storage unavailable */ }
  }, [storageKey, marks]);

  const point = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: Math.max(0, Math.min(1000, ((event.clientX - rect.left) / rect.width) * 1000)),
      y: Math.max(0, Math.min(600, ((event.clientY - rect.top) / rect.height) * 600)),
    };
  };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (tool === 'cursor' || event.button !== 0) return;
    const p = point(event);
    if (!p) return;
    start.current = p;
    const mark: Mark = {
      id: 'lm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
      tool: tool as Mark['tool'], x1: p.x, y1: p.y, x2: p.x, y2: p.y,
    };
    if (tool === 'horizontal') { mark.y2 = p.y; setMarks((current) => [...current, mark]); start.current = null; return; }
    if (tool === 'vertical') { mark.x2 = p.x; setMarks((current) => [...current, mark]); start.current = null; return; }
    setDraft(mark);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!start.current || !draft) return;
    const p = point(event);
    if (!p) return;
    setDraft({ ...draft, x2: p.x, y2: p.y });
  };

  const onPointerUp = () => {
    if (draft && start.current) setMarks((current) => [...current, draft]);
    start.current = null;
    setDraft(null);
  };

  const saveTemplate = () => {
    const name = window.prompt('Name this chart drawing template:');
    if (!name?.trim()) return;
    const template: DrawingTemplate = { id: 'tpl-' + Date.now().toString(36), name: name.trim().slice(0, 48), savedAt: new Date().toISOString(), marks: marks.map((mark) => ({ ...mark })) };
    setTemplates((current) => [...current, template]);
  };
  const loadTemplate = (id: string) => {
    const template = templates.find((item) => item.id === id);
    if (template) { setMarks(template.marks.map((mark) => ({ ...mark, id: 'loaded-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7) }))); setDraft(null); setTool('cursor'); }
  };
  const deleteTemplate = (id: string) => setTemplates((current) => current.filter((item) => item.id !== id));

  const stroke = isDark ? '#FBBF24' : '#2563EB';
  const renderMark = (mark: Mark) => {
    if (mark.tool === 'horizontal') return <line key={mark.id} x1="0" x2="1000" y1={mark.y1} y2={mark.y1} stroke={stroke} strokeWidth="2" />;
    if (mark.tool === 'vertical') return <line key={mark.id} x1={mark.x1} x2={mark.x1} y1="0" y2="600" stroke={stroke} strokeWidth="2" />;
    if (mark.tool === 'rectangle') return <rect key={mark.id} x={Math.min(mark.x1, mark.x2)} y={Math.min(mark.y1, mark.y2)} width={Math.max(1, Math.abs(mark.x2 - mark.x1))} height={Math.max(1, Math.abs(mark.y2 - mark.y1))} fill={stroke} fillOpacity=".12" stroke={stroke} strokeWidth="2" />;
    return <line key={mark.id} x1={mark.x1} y1={mark.y1} x2={mark.x2} y2={mark.y2} stroke={stroke} strokeWidth="2" />;
  };

  return (
    <div className="flex h-full min-h-0">
      <aside className="z-10 flex w-12 shrink-0 flex-col items-center gap-1 border-r border-slate-200 bg-slate-50 py-2 dark:border-slate-700 dark:bg-slate-900" aria-label="Live Market Chart drawing tools">
        {TOOLS.map((item) => <button key={item.id} type="button" title={item.title} aria-label={item.title} aria-pressed={tool === item.id} onClick={() => setTool(item.id)} className={'flex h-9 w-9 items-center justify-center rounded text-lg ' + (tool === item.id ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-800')}>{item.glyph}</button>)}
        <div className="my-1 h-px w-7 bg-slate-300 dark:bg-slate-700" />
        <button type="button" title="Undo last drawing" aria-label="Undo last drawing" onClick={() => setMarks((current) => current.slice(0, -1))} disabled={!marks.length} className="flex h-9 w-9 items-center justify-center rounded text-lg text-slate-600 hover:bg-slate-200 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800">↶</button>
        <button type="button" title="Clear drawings for this symbol" aria-label="Clear drawings" onClick={() => { setMarks([]); setDraft(null); }} disabled={!marks.length} className="flex h-9 w-9 items-center justify-center rounded text-sm font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-30 dark:hover:bg-rose-950/30">×</button>
        <div className="my-1 h-px w-7 bg-slate-300 dark:bg-slate-700" />
        <button type="button" title="Save current drawings as a template" aria-label="Save chart template" onClick={saveTemplate} className="flex h-9 w-9 items-center justify-center rounded text-base text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-950/30">▣</button>
        <select aria-label="Load drawing template" title="Load saved chart template" defaultValue="" onChange={(event) => { if (event.target.value) loadTemplate(event.target.value); event.target.value = ''; }} className="h-8 w-9 rounded border border-slate-200 bg-white text-[9px] text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200" disabled={!templates.length}>
          <option value="">T</option>{templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
        </select>
        {templates.map((template) => <button key={template.id} type="button" title={'Delete template: ' + template.name} aria-label={'Delete template ' + template.name} onClick={() => deleteTemplate(template.id)} className="max-w-10 truncate text-[8px] text-rose-500 hover:text-rose-700">× {template.name}</button>)}
        <span className="mt-1 text-[8px] text-slate-400 [writing-mode:vertical-rl]">DRAWINGS</span>
      </aside>
      <div className="relative min-w-0 flex-1">
        <div className="pointer-events-none absolute right-2 top-2 z-20 rounded bg-slate-900/75 px-2 py-1 text-[9px] text-white">{tool === 'cursor' ? 'Chart controls active' : 'Drawing mode · ' + itemLabel(tool)}</div>
        <iframe title={'TradingView chart for ' + symbol + ' ' + timeframe} className="absolute inset-0 h-full w-full border-0" src={chartUrl} />
        <svg ref={svgRef} viewBox="0 0 1000 600" preserveAspectRatio="none" className={'absolute inset-0 h-full w-full ' + (tool === 'cursor' ? 'pointer-events-none' : 'cursor-crosshair touch-none')} style={{ pointerEvents: tool === 'cursor' ? 'none' : 'auto' }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
          {marks.map(renderMark)}
          {draft && renderMark(draft)}
        </svg>
      </div>
    </div>
  );
};

function itemLabel(tool: Tool): string {
  return TOOLS.find((item) => item.id === tool)?.label || tool;
}
