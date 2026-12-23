import React from 'react';
import {
  Crosshair,
  TrendingUp,
  Minus,
  SeparatorVertical,
  Square,
  SlidersHorizontal,
  Type,
  Ruler,
  Trash2,
  ArrowUpRight,
  Circle,
  Ellipse,
  Triangle,
  Target,
  MoveHorizontal,
  TrendingUpDown,
} from 'lucide-react';
import type { DrawingTool } from '../../lib/chartDrawings';

interface DrawingToolbarProps {
  activeTool: DrawingTool;
  onSelectTool: (tool: DrawingTool) => void;
  hasSelected: boolean;
  onDeleteSelected: () => void;
  drawingCount: number;
  onClearAll: () => void;
}

/**
 * Professional drawing and position-planning toolbar.
 */
const TOOLS: Array<{ id: DrawingTool; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'crosshair', label: 'Crosshair / Cursor', icon: Crosshair },
  { id: 'trendline', label: 'Trend Line', icon: TrendingUp },
  { id: 'hline', label: 'Horizontal Line', icon: Minus },
  { id: 'vline', label: 'Vertical Line', icon: SeparatorVertical },
  { id: 'rect', label: 'Rectangle / Price Zone', icon: Square },
  { id: 'fib', label: 'Fibonacci Retracement', icon: SlidersHorizontal },
  { id: 'text', label: 'Text / Notes', icon: Type },
  { id: 'measure', label: 'Measure / Ruler', icon: Ruler },
  { id: 'ray', label: 'Ray', icon: TrendingUp },
  { id: 'arrow', label: 'Arrow', icon: ArrowUpRight },
  { id: 'circle', label: 'Circle', icon: Circle },
  { id: 'ellipse', label: 'Ellipse', icon: Ellipse },
  { id: 'triangle', label: 'Triangle', icon: Triangle },
  { id: 'fibext', label: 'Fibonacci Extension', icon: SlidersHorizontal },
  { id: 'long', label: 'Long Position (visual plan)', icon: Target },
  { id: 'short', label: 'Short Position (visual plan)', icon: Target },
  { id: 'priceRange', label: 'Price Range', icon: MoveHorizontal },
];

export const DrawingToolbar: React.FC<DrawingToolbarProps> = ({
  activeTool,
  onSelectTool,
  hasSelected,
  onDeleteSelected,
  drawingCount,
  onClearAll,
}) => {
  return (
    <aside
      aria-label="Chart drawing tools"
      className="w-10 shrink-0 flex flex-col items-center py-2 gap-1 overflow-y-auto bg-white dark:bg-[#0A101C] border-r border-[#E2E8F0] dark:border-[#1C293B] select-none"
    >
      {TOOLS.map((tool) => {
        const Icon = tool.icon;
        const isActive = activeTool === tool.id;
        return (
          <button
            key={tool.id}
            type="button"
            title={tool.label}
            aria-label={tool.label}
            aria-pressed={isActive}
            onClick={() => onSelectTool(tool.id)}
            className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
              isActive
                ? 'bg-[#059669]/10 text-[#059669] dark:bg-[#10B981]/15 dark:text-[#10B981] ring-1 ring-[#059669]/30 dark:ring-[#10B981]/40'
                : 'text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F9] dark:hover:bg-[#1C293B] hover:text-[#0F172A] dark:hover:text-white'
            }`}
          >
            <Icon className="w-4 h-4" />
          </button>
        );
      })}

      <div className="w-5 h-px bg-[#E2E8F0] dark:bg-[#1C293B] my-1.5" />

      <button
        type="button"
        title="Delete selected drawing"
        aria-label="Delete selected drawing"
        disabled={!hasSelected}
        onClick={onDeleteSelected}
        className={`w-8 h-8 rounded flex items-center justify-center transition-colors ${
          hasSelected
            ? 'text-[#EF4444] hover:bg-red-50 dark:hover:bg-red-500/15'
            : 'text-[#CBD5E1] dark:text-[#334155] cursor-not-allowed'
        }`}
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>

      {drawingCount > 0 && (
        <button
          type="button"
          title={`Clear all drawings (${drawingCount})`}
          aria-label="Clear all drawings"
          onClick={onClearAll}
          className="mt-auto text-[10px] font-mono tabular-nums text-[#64748B] dark:text-[#94A3B8] hover:text-[#EF4444] px-1 py-0.5 rounded"
        >
          Clr
        </button>
      )}
    </aside>
  );
};
