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
  XAUUSD: 'METALS', XAGUSD: 'METALS', GOLD: 'METALS', SILVER: 'METALS',
  US30: 'INDICES', NAS100: 'INDICES', SPX500: 'INDICES', GER40: 'INDICES', UK100: 'INDICES',
  BTCUSD: 'CRYPTO', ETHUSD: 'CRYPTO',
  WTI: 'COMMODITIES', BRENT: 'COMMODITIES', USOIL: 'COMMODITIES'
};

const ALIAS_MAP: Record<string, string> = {
  GOLD: 'XAUUSD', SILVER: 'XAGUSD', DJ30: 'US30', WS30: 'US30',
  US100: 'NAS100', USTEC: 'NAS100', US500: 'SPX500', DE40: 'GER40', XBTUSD: 'BTCUSD'
};

const CATEGORIES = new Set<InstrumentCategory>([
  'FOREX', 'METALS', 'INDICES', 'CRYPTO', 'COMMODITIES', 'EQUITIES', 'OTHER'
]);

function safeText(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= maxLength &&
    value.trim() === value && !/[\\u0000-\\u001f\\u007f]/.test(value);
}

function safeCanonicalSymbol(value: unknown): value is string {
  return safeText(value, 32) && /^[A-Z0-9][A-Z0-9._/+-]{0,31}$/i.test(value);
}

/** Normalize a broker-native symbol name into a canonical instrument label. */
export function inferCanonicalSymbol(nativeSymbol: string): { canonicalSymbol: string; category: InstrumentCategory } {
  if (!safeText(nativeSymbol, 64) || !/^[A-Z0-9][A-Z0-9._/+#-]*$/i.test(nativeSymbol)) {
    return { canonicalSymbol: '', category: 'OTHER' };
  }
  const upper = nativeSymbol.toUpperCase();
  let stripped = upper;
  for (const suffix of KNOWN_SUFFIXES) {
    const sufUpper = suffix.toUpperCase();
    if (stripped.endsWith(sufUpper) && stripped.length - sufUpper.length >= 3) {
      stripped = stripped.slice(0, -sufUpper.length);
      break;
    }
  }
  if (/^[A-Z]{6}[MCZ]$/.test(upper)) stripped = upper.slice(0, 6);
  const canonical = ALIAS_MAP[stripped] || stripped;
  const category: InstrumentCategory = CATEGORY_MAP[canonical] || (/^[A-Z]{6}$/.test(canonical) ? 'FOREX' : 'OTHER');
  return { canonicalSymbol: canonical, category };
}

/**
 * Universal Symbol Mapping Service.
 * Keys are tuple-encoded to prevent delimiter collisions; stored values are
 * isolated from caller mutation so a returned object cannot rewrite mappings.
 */
export class SymbolMappingService {
  private readonly mappings = new Map<string, SymbolMappingEntry>();
  private readonly specs = new Map<string, NormalizedSymbolSpec>();

  private key(adapterId: string, accountId: string, nativeSymbol: string): string {
    return JSON.stringify([adapterId, accountId, nativeSymbol.toUpperCase()]);
  }

  private validateIdentity(adapterId: unknown, accountId: unknown, nativeSymbol: unknown): void {
    if (!safeText(adapterId, 128) || !safeText(accountId, 128) ||
        !safeText(nativeSymbol, 64) || !/^[A-Z0-9][A-Z0-9._/+#-]*$/i.test(nativeSymbol)) {
      throw new TypeError('A valid adapter, account and broker-native symbol identity is required.');
    }
  }

  registerExplicitMapping(entry: Omit<SymbolMappingEntry, 'explicitOverride' | 'updatedAtUtc'>): SymbolMappingEntry {
    if (!entry || typeof entry !== 'object') throw new TypeError('A mapping record is required.');
    this.validateIdentity(entry.adapterId, entry.accountId, entry.nativeSymbol);
    if (!safeText(entry.brokerId, 128) || !safeCanonicalSymbol(entry.canonicalSymbol) ||
        !CATEGORIES.has(entry.category)) {
      throw new TypeError('Broker ID, canonical symbol and instrument category must be valid.');
    }
    const record: SymbolMappingEntry = {
      adapterId: entry.adapterId,
      accountId: entry.accountId,
      brokerId: entry.brokerId,
      nativeSymbol: entry.nativeSymbol,
      canonicalSymbol: entry.canonicalSymbol.toUpperCase(),
      category: entry.category,
      explicitOverride: true,
      updatedAtUtc: new Date().toISOString()
    };
    this.mappings.set(this.key(record.adapterId, record.accountId, record.nativeSymbol), record);
    return { ...record };
  }

  resolve(adapterId: string, accountId: string, nativeSymbol: string): { canonicalSymbol: string; category: InstrumentCategory; explicit: boolean } {
    try {
      this.validateIdentity(adapterId, accountId, nativeSymbol);
    } catch {
      return { canonicalSymbol: '', category: 'OTHER', explicit: false };
    }
    const existing = this.mappings.get(this.key(adapterId, accountId, nativeSymbol));
    if (existing) return {
      canonicalSymbol: existing.canonicalSymbol,
      category: existing.category,
      explicit: existing.explicitOverride
    };
    const inferred = inferCanonicalSymbol(nativeSymbol);
    return { ...inferred, explicit: false };
  }

  recordSpec(spec: NormalizedSymbolSpec): NormalizedSymbolSpec {
    if (!spec || typeof spec !== 'object') throw new TypeError('A normalized symbol specification is required.');
    this.validateIdentity(spec.adapterId, spec.accountId, spec.nativeSymbol);
    if (!safeText(spec.brokerId, 128)) throw new TypeError('A valid broker ID is required.');
    const resolved = this.resolve(spec.adapterId, spec.accountId, spec.nativeSymbol);
    if (!resolved.canonicalSymbol) throw new TypeError('The symbol identity could not be normalized.');
    const stored: NormalizedSymbolSpec = {
      ...spec,
      canonicalSymbol: resolved.canonicalSymbol,
      category: resolved.category
    };
    const key = this.key(spec.adapterId, spec.accountId, spec.nativeSymbol);
    this.specs.set(key, stored);
    if (!this.mappings.has(key)) {
      this.mappings.set(key, {
        adapterId: spec.adapterId, accountId: spec.accountId, brokerId: spec.brokerId,
        nativeSymbol: spec.nativeSymbol, canonicalSymbol: resolved.canonicalSymbol,
        category: resolved.category, explicitOverride: false, updatedAtUtc: spec.updatedAtUtc
      });
    }
    return { ...stored };
  }

  getSpec(adapterId: string, accountId: string, nativeSymbol: string): NormalizedSymbolSpec | null {
    try { this.validateIdentity(adapterId, accountId, nativeSymbol); } catch { return null; }
    const value = this.specs.get(this.key(adapterId, accountId, nativeSymbol));
    return value ? { ...value } : null;
  }

  listMappings(filter?: { adapterId?: string; accountId?: string }): SymbolMappingEntry[] {
    return Array.from(this.mappings.values())
      .filter((m) => (!filter?.adapterId || m.adapterId === filter.adapterId) &&
        (!filter?.accountId || m.accountId === filter.accountId))
      .map((m) => ({ ...m }));
  }

  listSpecs(filter?: { adapterId?: string; accountId?: string; canonicalSymbol?: string }): NormalizedSymbolSpec[] {
    return Array.from(this.specs.values())
      .filter((s) => (!filter?.adapterId || s.adapterId === filter.adapterId) &&
        (!filter?.accountId || s.accountId === filter.accountId) &&
        (!filter?.canonicalSymbol || s.canonicalSymbol === filter.canonicalSymbol.toUpperCase()))
      .map((s) => ({ ...s }));
  }
}
