/**
 * CABNEXA Chart Drawing System — exact 8 approved tools, undo/redo history,
 * Fibonacci & Measure calculations, and scoped localStorage persistence.
 */

export type DrawingTool =
  | 'crosshair'
  | 'trendline'
  | 'hline'
  | 'vline'
  | 'rect'
  | 'fib'
  | 'text'
  | 'measure'
  | 'ray'
  | 'arrow'
  | 'circle'
  | 'ellipse'
  | 'triangle'
  | 'fibext'
  | 'long'
  | 'short'
  | 'priceRange';

export interface DrawingPoint {
  barIndex: number;
  price: number;
  timeUtc?: string;
}

export type DrawingObject =
  | {
      id: string;
      tool: 'trendline';
      p1: DrawingPoint;
      p2: DrawingPoint;
      color: string;
      label?: string;
    }
  | {
      id: string;
      tool: 'hline';
      price: number;
      color: string;
      label?: string;
    }
  | {
      id: string;
      tool: 'vline';
      barIndex: number;
      timeUtc?: string;
      color: string;
      label?: string;
    }
  | {
      id: string;
      tool: 'rect';
      p1: DrawingPoint;
      p2: DrawingPoint;
      color: string;
      label?: string;
    }
  | {
      id: string;
      tool: 'fib';
      p1: DrawingPoint;
      p2: DrawingPoint;
      color: string;
      levels: number[];
    }
  | {
      id: string;
      tool: 'ray' | 'arrow' | 'circle' | 'ellipse' | 'triangle' | 'fibext' | 'long' | 'short' | 'priceRange';
      p1: DrawingPoint;
      p2: DrawingPoint;
      color: string;
    }
  | {
      id: string;
      tool: 'text';
      p1: DrawingPoint;
      text: string;
      color: string;
    };

export const FIB_DEFAULT_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

export interface FibLevelLine {
  ratio: number;
  price: number;
  label: string;
}

export function computeFibLevels(
  p1Price: number,
  p2Price: number,
  levels: number[] = FIB_DEFAULT_LEVELS
): FibLevelLine[] {
  const diff = p1Price - p2Price;
  return levels.map((ratio) => ({
    ratio,
    price: p2Price + diff * ratio,
    label: `${(ratio * 100).toFixed(1)}%`,
  }));
}

export interface MeasureResult {
  priceDelta: number;
  pctDelta: number;
  barCount: number;
  elapsedLabel: string;
  direction: 'UP' | 'DOWN' | 'FLAT';
}

export function computeMeasure(
  p1: DrawingPoint,
  p2: DrawingPoint,
  t1Ms?: number,
  t2Ms?: number
): MeasureResult {
  const priceDelta = p2.price - p1.price;
  const pctDelta = p1.price !== 0 ? (priceDelta / p1.price) * 100 : 0;
  const barCount = Math.abs(Math.round(p2.barIndex - p1.barIndex));

  let elapsedLabel = `${barCount} bars`;
  if (typeof t1Ms === 'number' && typeof t2Ms === 'number' && Number.isFinite(t1Ms) && Number.isFinite(t2Ms)) {
    const mins = Math.max(0, Math.round(Math.abs(t2Ms - t1Ms) / 60000));
    if (mins < 60) {
      elapsedLabel = `${mins}m`;
    } else if (mins < 1440) {
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      elapsedLabel = m > 0 ? `${h}h ${m}m` : `${h}h`;
    } else {
      const d = Math.floor(mins / 1440);
      const h = Math.floor((mins % 1440) / 60);
      elapsedLabel = h > 0 ? `${d}d ${h}h` : `${d}d`;
    }
  }

  return {
    priceDelta,
    pctDelta,
    barCount,
    elapsedLabel,
    direction: priceDelta > 0 ? 'UP' : priceDelta < 0 ? 'DOWN' : 'FLAT',
  };
}

export interface DrawingHistoryState {
  past: DrawingObject[][];
  present: DrawingObject[];
  future: DrawingObject[][];
}

export function createHistory(initial: DrawingObject[] = []): DrawingHistoryState {
  return { past: [], present: initial, future: [] };
}

export function pushHistory(
  state: DrawingHistoryState,
  next: DrawingObject[],
  maxSteps: number = 50
): DrawingHistoryState {
  const past = [...state.past, state.present];
  if (past.length > maxSteps) past.shift();
  return { past, present: next, future: [] };
}

export function undoHistory(state: DrawingHistoryState): DrawingHistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  const past = state.past.slice(0, -1);
  return {
    past,
    present: previous,
    future: [state.present, ...state.future],
  };
}

export function redoHistory(state: DrawingHistoryState): DrawingHistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  const future = state.future.slice(1);
  return {
    past: [...state.past, state.present],
    present: next,
    future,
  };
}

export function buildDrawingStorageKey(
  userId: string,
  accountId: string,
  symbol: string,
  timeframe: string
): string {
  const safe = (v: string) => v.trim().replace(/[^a-zA-Z0-9._-]/g, '_') || 'default';
  return `cabnexa_drawings:${safe(userId)}:${safe(accountId)}:${safe(symbol)}:${safe(timeframe)}`;
}

export function loadDrawings(key: string): DrawingObject[] {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DrawingObject[]) : [];
  } catch {
    return [];
  }
}

export function saveDrawings(key: string, drawings: DrawingObject[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, JSON.stringify(drawings));
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function makeDrawingId(tool: string): string {
  return `${tool}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
