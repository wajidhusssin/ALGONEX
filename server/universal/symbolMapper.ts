import type { InstrumentCategory, NormalizedSymbolSpec } from './types.ts';

export interface SymbolMappingEntry {
  adapterId: string;
  accountId: string;
  brokerId: string;
  nativeSymbol: string;
  canonicalSymbol: string;
  category: InstrumentCategory;
  explicitOverride: boolean;
  updatedAtUtc: string;
}

const KNOWN_SUFFIXES = [
  '.pro', '.raw', '.ecn', '.std', '.micro', '.mini', '.zero',
  '.a', '.b', '.c', '.i', '.m', '.r', '.x',
  '_i', '_m', '_sb', '#', '+'
];

const CATEGORY_MAP: Record<string, InstrumentCategory> = {
  XAUUSD: 'METALS',
  XAGUSD: 'METALS',
  GOLD: 'METALS',
  SILVER: 'METALS',
  US30: 'INDICES',
  NAS100: 'INDICES',
  SPX500: 'INDICES',
  GER40: 'INDICES',
  UK100: 'INDICES',
  BTCUSD: 'CRYPTO',
  ETHUSD: 'CRYPTO',
  WTI: 'COMMODITIES',
  BRENT: 'COMMODITIES',
  USOIL: 'COMMODITIES'
};

const ALIAS_MAP: Record<string, string> = {
  GOLD: 'XAUUSD',
  SILVER: 'XAGUSD',
  DJ30: 'US30',
  WS30: 'US30',
  US100: 'NAS100',
  USTEC: 'NAS100',
  US500: 'SPX500',
  DE40: 'GER40',
  XBTUSD: 'BTCUSD'
};

/**
 * Normalize a broker-native symbol name into a canonical instrument label.
 * NOTE: Canonicalization NEVER merges contract specifications across brokers.
 */
export function inferCanonicalSymbol(nativeSymbol: string): { canonicalSymbol: string; category: InstrumentCategory } {
  const raw = nativeSymbol.trim();
  const upper = raw.toUpperCase();

  let stripped = upper;
  for (const suffix of KNOWN_SUFFIXES) {
    const sufUpper = suffix.toUpperCase();
    if (stripped.endsWith(sufUpper) && stripped.length - sufUpper.length >= 3) {
      stripped = stripped.slice(0, stripped.length - sufUpper.length);
      break;
    }
  }

  // Handle single-letter MT4/MT5 micro/cent suffix directly after 6-char FX pair (e.g. EURUSDm, GBPUSDc)
  if (/^[A-Z]{6}[MCZ]$/.test(upper)) {
    stripped = upper.slice(0, 6);
  }

  const canonical = ALIAS_MAP[stripped] || stripped;
  const category: InstrumentCategory =
    CATEGORY_MAP[canonical] ||
    (/^[A-Z]{6}$/.test(canonical) ? 'FOREX' : 'OTHER');

  return { canonicalSymbol: canonical, category };
}

/**
 * Universal Symbol Mapping Service.
 * Keeps explicit per-(adapterId, accountId, nativeSymbol) mappings and broker-isolated
 * contract specifications so similarly named symbols never silently swap specs.
 */
export class SymbolMappingService {
  private readonly mappings = new Map<string, SymbolMappingEntry>();
  private readonly specs = new Map<string, NormalizedSymbolSpec>();

  private key(adapterId: string, accountId: string, nativeSymbol: string): string {
    return `${adapterId}::${accountId}::${nativeSymbol.trim().toUpperCase()}`;
  }

  registerExplicitMapping(entry: Omit<SymbolMappingEntry, 'explicitOverride' | 'updatedAtUtc'>): SymbolMappingEntry {
    const record: SymbolMappingEntry = {
      ...entry,
      nativeSymbol: entry.nativeSymbol.trim(),
      canonicalSymbol: entry.canonicalSymbol.trim().toUpperCase(),
      explicitOverride: true,
      updatedAtUtc: new Date().toISOString()
    };
    this.mappings.set(this.key(record.adapterId, record.accountId, record.nativeSymbol), record);
    return record;
  }

  resolve(adapterId: string, accountId: string, nativeSymbol: string): { canonicalSymbol: string; category: InstrumentCategory; explicit: boolean } {
    const existing = this.mappings.get(this.key(adapterId, accountId, nativeSymbol));
    if (existing) {
      return {
        canonicalSymbol: existing.canonicalSymbol,
        category: existing.category,
        explicit: existing.explicitOverride
      };
    }
    const inferred = inferCanonicalSymbol(nativeSymbol);
    return { ...inferred, explicit: false };
  }

  recordSpec(spec: NormalizedSymbolSpec): NormalizedSymbolSpec {
    const resolved = this.resolve(spec.adapterId, spec.accountId, spec.nativeSymbol);
    const stored: NormalizedSymbolSpec = {
      ...spec,
      canonicalSymbol: resolved.canonicalSymbol,
      category: resolved.category
    };
    this.specs.set(this.key(spec.adapterId, spec.accountId, spec.nativeSymbol), stored);
    if (!this.mappings.has(this.key(spec.adapterId, spec.accountId, spec.nativeSymbol))) {
      this.mappings.set(this.key(spec.adapterId, spec.accountId, spec.nativeSymbol), {
        adapterId: spec.adapterId,
        accountId: spec.accountId,
        brokerId: spec.brokerId,
        nativeSymbol: spec.nativeSymbol,
        canonicalSymbol: resolved.canonicalSymbol,
        category: resolved.category,
        explicitOverride: false,
        updatedAtUtc: spec.updatedAtUtc
      });
    }
    return stored;
  }

  getSpec(adapterId: string, accountId: string, nativeSymbol: string): NormalizedSymbolSpec | null {
    return this.specs.get(this.key(adapterId, accountId, nativeSymbol)) || null;
  }

  listMappings(filter?: { adapterId?: string; accountId?: string }): SymbolMappingEntry[] {
    const all = Array.from(this.mappings.values());
    return all.filter((m) => {
      if (filter?.adapterId && m.adapterId !== filter.adapterId) return false;
      if (filter?.accountId && m.accountId !== filter.accountId) return false;
      return true;
    });
  }

  listSpecs(filter?: { adapterId?: string; accountId?: string; canonicalSymbol?: string }): NormalizedSymbolSpec[] {
    const all = Array.from(this.specs.values());
    return all.filter((s) => {
      if (filter?.adapterId && s.adapterId !== filter.adapterId) return false;
      if (filter?.accountId && s.accountId !== filter.accountId) return false;
      if (filter?.canonicalSymbol && s.canonicalSymbol !== filter.canonicalSymbol.toUpperCase()) return false;
      return true;
    });
  }
}
