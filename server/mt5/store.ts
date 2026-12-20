import fs from 'fs';
import path from 'path';
import type {
  AccountSnapshotRecord,
  AuditLogEntry,
  CandleSeriesRecord,
  CommandRecord,
  DealRecord,
  GatewayGlobalState,
  OrderRecord,
  PairingCodeRecord,
  PositionRecord,
  ReconciliationReport,
  SymbolSpecRecord,
  TerminalRecord,
  TerminalSessionRecord
} from './types.ts';

export interface GatewayStoreData {
  pairings: PairingCodeRecord[];
  terminals: TerminalRecord[];
  sessions: TerminalSessionRecord[];
  accounts: AccountSnapshotRecord[];
  symbols: SymbolSpecRecord[];
  candles: CandleSeriesRecord[];
  positions: PositionRecord[];
  orders: OrderRecord[];
  deals: DealRecord[];
  commands: CommandRecord[];
  reconciliations: ReconciliationReport[];
  state: GatewayGlobalState;
}

const DEFAULT_STATE: GatewayGlobalState = {
  emergencyStop: false,
  emergencyStopReason: null,
  emergencyStopUpdatedAtUtc: null,
  emergencyStopUpdatedBy: null,
  realAuthorized: false,
  realAuthorizedAtUtc: null,
  realAuthorizedBy: null
};

export interface GatewayStore {
  getPairings(): PairingCodeRecord[];
  savePairings(records: PairingCodeRecord[]): void;
  getTerminals(): TerminalRecord[];
  saveTerminals(records: TerminalRecord[]): void;
  getSessions(): TerminalSessionRecord[];
  saveSessions(records: TerminalSessionRecord[]): void;
  getAccounts(): AccountSnapshotRecord[];
  saveAccounts(records: AccountSnapshotRecord[]): void;
  getSymbols(): SymbolSpecRecord[];
  saveSymbols(records: SymbolSpecRecord[]): void;
  getCandles(): CandleSeriesRecord[];
  saveCandles(records: CandleSeriesRecord[]): void;
  getPositions(): PositionRecord[];
  savePositions(records: PositionRecord[]): void;
  getOrders(): OrderRecord[];
  saveOrders(records: OrderRecord[]): void;
  getDeals(): DealRecord[];
  saveDeals(records: DealRecord[]): void;
  getCommands(): CommandRecord[];
  saveCommands(records: CommandRecord[]): void;
  getReconciliations(): ReconciliationReport[];
  saveReconciliations(records: ReconciliationReport[]): void;
  getState(): GatewayGlobalState;
  saveState(state: GatewayGlobalState): void;
  appendAudit(entry: AuditLogEntry): void;
  readAuditLogs(limit?: number): AuditLogEntry[];
}

/**
 * Atomic durable local file store (temp write + rename) with append-only audit.jsonl.
 * Designed behind GatewayStore interface for drop-in PostgreSQL / Firestore replacement.
 */
export class FileGatewayStore implements GatewayStore {
  private readonly dir: string;
  private cache: GatewayStoreData;

  constructor(baseDir?: string) {
    this.dir = path.resolve(baseDir || process.env.MT5_GATEWAY_DATA_DIR || path.join(process.cwd(), 'data', 'mt5-gateway'));
    fs.mkdirSync(this.dir, { recursive: true });
    this.cache = {
      pairings: this.readJson('pairings.json', []),
      terminals: this.readJson('terminals.json', []),
      sessions: this.readJson('sessions.json', []),
      accounts: this.readJson('accounts.json', []),
      symbols: this.readJson('symbols.json', []),
      candles: this.readJson('candles.json', []),
      positions: this.readJson('positions.json', []),
      orders: this.readJson('orders.json', []),
      deals: this.readJson('deals.json', []),
      commands: this.readJson('commands.json', []),
      reconciliations: this.readJson('reconciliations.json', []),
      state: this.readJson('state.json', { ...DEFAULT_STATE })
    };
  }

  getDataDir(): string {
    return this.dir;
  }

  private readJson<T>(fileName: string, fallback: T): T {
    const filePath = path.join(this.dir, fileName);
    if (!fs.existsSync(filePath)) return fallback;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJsonAtomic(fileName: string, data: unknown): void {
    const target = path.join(this.dir, fileName);
    const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, target);
  }

  getPairings() { return this.cache.pairings; }
  savePairings(records: PairingCodeRecord[]) {
    this.cache.pairings = records;
    this.writeJsonAtomic('pairings.json', records);
  }

  getTerminals() { return this.cache.terminals; }
  saveTerminals(records: TerminalRecord[]) {
    this.cache.terminals = records;
    this.writeJsonAtomic('terminals.json', records);
  }

  getSessions() { return this.cache.sessions; }
  saveSessions(records: TerminalSessionRecord[]) {
    this.cache.sessions = records;
    this.writeJsonAtomic('sessions.json', records);
  }

  getAccounts() { return this.cache.accounts; }
  saveAccounts(records: AccountSnapshotRecord[]) {
    this.cache.accounts = records;
    this.writeJsonAtomic('accounts.json', records);
  }

  getSymbols() { return this.cache.symbols; }
  saveSymbols(records: SymbolSpecRecord[]) {
    this.cache.symbols = records;
    this.writeJsonAtomic('symbols.json', records);
  }

  getCandles() { return this.cache.candles; }
  saveCandles(records: CandleSeriesRecord[]) {
    this.cache.candles = records;
    this.writeJsonAtomic('candles.json', records);
  }

  getPositions() { return this.cache.positions; }
  savePositions(records: PositionRecord[]) {
    this.cache.positions = records;
    this.writeJsonAtomic('positions.json', records);
  }

  getOrders() { return this.cache.orders; }
  saveOrders(records: OrderRecord[]) {
    this.cache.orders = records;
    this.writeJsonAtomic('orders.json', records);
  }

  getDeals() { return this.cache.deals; }
  saveDeals(records: DealRecord[]) {
    this.cache.deals = records;
    this.writeJsonAtomic('deals.json', records);
  }

  getCommands() { return this.cache.commands; }
  saveCommands(records: CommandRecord[]) {
    this.cache.commands = records;
    this.writeJsonAtomic('commands.json', records);
  }

  getReconciliations() { return this.cache.reconciliations; }
  saveReconciliations(records: ReconciliationReport[]) {
    this.cache.reconciliations = records;
    this.writeJsonAtomic('reconciliations.json', records);
  }

  getState() { return this.cache.state; }
  saveState(state: GatewayGlobalState) {
    this.cache.state = state;
    this.writeJsonAtomic('state.json', state);
  }

  appendAudit(entry: AuditLogEntry) {
    const filePath = path.join(this.dir, 'audit.jsonl');
    fs.appendFileSync(filePath, `${JSON.stringify(entry)}\n`, 'utf8');
  }

  readAuditLogs(limit = 200): AuditLogEntry[] {
    const filePath = path.join(this.dir, 'audit.jsonl');
    if (!fs.existsSync(filePath)) return [];
    try {
      const lines = fs.readFileSync(filePath, 'utf8').trim().split('\n').filter(Boolean);
      const slice = lines.slice(-Math.max(1, Math.min(limit, 500)));
      return slice
        .map((line) => {
          try {
            return JSON.parse(line) as AuditLogEntry;
          } catch {
            return null;
          }
        })
        .filter((x): x is AuditLogEntry => x !== null)
        .reverse();
    } catch {
      return [];
    }
  }
}
