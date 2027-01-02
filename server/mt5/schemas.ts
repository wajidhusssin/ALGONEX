import { z } from 'zod';
import { PROTOCOL_VERSION } from './types.ts';

export const AccountModeSchema = z.enum(['DEMO', 'CONTEST', 'REAL']);
export const OrderSideSchema = z.enum(['BUY', 'SELL', 'BUY_LIMIT', 'SELL_LIMIT', 'BUY_STOP', 'SELL_STOP']);
export const CommandActionSchema = z.enum([
  'PLACE_MARKET_ORDER',
  'PLACE_PENDING_ORDER',
  'MODIFY_POSITION',
  'CLOSE_POSITION',
  'CANCEL_ORDER'
]);
export const AckStateSchema = z.enum([
  'RECEIVED',
  'VALIDATION_FAILED',
  'SUBMITTED',
  'ACCEPTED',
  'PARTIALLY_FILLED',
  'FILLED',
  'REJECTED',
  'CANCELLED',
  'EXPIRED',
  'UNKNOWN'
]);

export const ProtocolEnvelopeSchema = <T extends z.ZodTypeAny>(payloadSchema: T) =>
  z.object({
    protocolVersion: z.literal(PROTOCOL_VERSION),
    messageId: z.string().min(4).max(128),
    type: z.string().min(2).max(64),
    sessionId: z.string().max(128).optional().default(''),
    terminalId: z.string().max(128).optional().default(''),
    accountId: z.string().max(128).optional().default(''),
    timestampUtc: z.string().min(10).max(64),
    correlationId: z.string().max(128).nullable().optional(),
    payload: payloadSchema
  });

export const SessionIssueRequestSchema = z.object({ displayName: z.string().min(1).max(80).optional() });

export const OwnerLoginRequestSchema = z.object({ password: z.string().min(1).max(256) });

export const PairingRequestSchema = z.object({
  label: z.string().min(1).max(64).optional()
});

export const RegisterTerminalSchema = z.object({
  pairingCode: z.string().min(6).max(32),
  broker: z.string().min(1).max(120),
  server: z.string().min(1).max(120),
  login: z.string().min(1).max(32),
  accountMode: AccountModeSchema,
  currency: z.string().min(1).max(12).optional().default('USD'),
  leverage: z.number().int().min(1).max(5000).optional().default(100),
  terminalCompany: z.string().max(120).optional().default('MetaQuotes'),
  terminalBuild: z.number().int().min(0).max(1_000_000).optional().default(0),
  connectorVersion: z.string().min(1).max(32).optional().default('1.0.0'),
  protocolVersion: z.literal(PROTOCOL_VERSION).optional().default(PROTOCOL_VERSION)
});

export const AuthenticateTerminalSchema = z.object({
  terminalId: z.string().min(4).max(128),
  refreshToken: z.string().min(16).max(256),
  accountMode: AccountModeSchema.optional()
});

export const RefreshTokenSchema = z.object({
  terminalId: z.string().min(4).max(128),
  refreshToken: z.string().min(16).max(256),
  accountMode: AccountModeSchema.optional()
});

export const HeartbeatPayloadSchema = z.object({
  broker: z.string().min(1).max(120),
  server: z.string().min(1).max(120),
  accountMode: AccountModeSchema,
  terminalConnected: z.boolean(),
  tradeAllowed: z.boolean(),
  pingMs: z.number().min(0).max(60_000).default(0),
  brokerOffsetSec: z.number().int().min(-86_400).max(86_400).default(0),
  connectorVersion: z.string().max(32).optional().default('1.0.0')
});

export const SymbolSnapshotSchema = z.object({
  symbol: z.string().min(1).max(32).regex(/^[A-Za-z0-9._-]+$/),
  digits: z.number().finite().int().min(0).max(10),
  point: z.number().finite().positive(),
  tickSize: z.number().finite().positive(),
  tickValue: z.number().finite().min(0),
  contractSize: z.number().finite().positive(),
  volumeMin: z.number().finite().positive(),
  volumeMax: z.number().finite().positive(),
  volumeStep: z.number().finite().positive(),
  stopsLevel: z.number().finite().int().min(0).default(0),
  spread: z.number().finite().int().min(0).default(0),
  bid: z.number().finite().min(0),
  ask: z.number().finite().min(0),
  last: z.number().finite().min(0).default(0),
  tickTimeUtc: z.string().max(64).default('')
}).superRefine((spec, ctx) => {
  if (spec.volumeMin > spec.volumeMax) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['volumeMax'], message: 'Maximum volume must be at least minimum volume.' });
  }
  if (spec.volumeStep > spec.volumeMax) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['volumeStep'], message: 'Volume step cannot exceed maximum volume.' });
  }
  const minSteps = spec.volumeMin / spec.volumeStep;
  if (!Number.isFinite(minSteps) || Math.abs(minSteps - Math.round(minSteps)) > 1e-8) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['volumeMin'], message: 'Minimum volume must align to the broker volume-step grid anchored at zero.' });
  }
});

export const AccountSnapshotPayloadSchema = z.object({
  login: z.string().min(1).max(32),
  broker: z.string().min(1).max(120),
  server: z.string().min(1).max(120),
  accountMode: AccountModeSchema,
  currency: z.string().min(1).max(12),
  leverage: z.number().int().min(1).max(5000),
  balance: z.number().finite(),
  equity: z.number().finite(),
  margin: z.number().finite().min(0),
  freeMargin: z.number().finite(),
  marginLevel: z.number().finite().min(0).default(0),
  profit: z.number().finite().default(0),
  tradeAllowed: z.boolean().default(false),
  brokerOffsetSec: z.number().int().min(-86_400).max(86_400).default(0)
});

export const PositionSnapshotSchema = z.object({
  ticket: z.string().min(1).max(32).regex(/^[A-Za-z0-9_-]+$/),
  symbol: z.string().min(1).max(32).regex(/^[A-Za-z0-9._-]+$/),
  side: z.enum(['BUY', 'SELL']),
  volume: z.number().finite().positive(),
  openPrice: z.number().finite().positive(),
  currentPrice: z.number().finite().min(0).default(0),
  stopLoss: z.number().finite().min(0).default(0),
  takeProfit: z.number().finite().min(0).default(0),
  profit: z.number().finite().default(0),
  swap: z.number().finite().default(0),
  commission: z.number().finite().default(0),
  magic: z.number().finite().int().default(0),
  comment: z.string().max(128).default(''),
  openTimeUtc: z.string().max(64).default('')
});

export const OrderSnapshotSchema = z.object({
  ticket: z.string().min(1).max(32).regex(/^[A-Za-z0-9_-]+$/),
  symbol: z.string().min(1).max(32).regex(/^[A-Za-z0-9._-]+$/),
  orderType: z.string().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/),
  volume: z.number().finite().positive(),
  openPrice: z.number().finite().positive(),
  stopLoss: z.number().finite().min(0).default(0),
  takeProfit: z.number().finite().min(0).default(0),
  state: z.string().max(40).regex(/^[A-Za-z0-9_-]*$/).default('ORDER_STATE_PLACED'),
  magic: z.number().finite().int().default(0),
  comment: z.string().max(128).default(''),
  setupTimeUtc: z.string().max(64).default('')
});

export const DealSnapshotSchema = z.object({
  ticket: z.string().min(1).max(32),
  orderTicket: z.string().max(32).default(''),
  symbol: z.string().max(32).default(''),
  dealType: z.string().max(40).default(''),
  entry: z.string().max(40).default(''),
  volume: z.number().min(0).default(0),
  price: z.number().min(0).default(0),
  profit: z.number().finite().default(0),
  commission: z.number().finite().default(0),
  swap: z.number().finite().default(0),
  magic: z.number().int().default(0),
  comment: z.string().max(128).default(''),
  timeUtc: z.string().max(64).default('')
});

export const CandleBarSchema = z.object({
  timeUtc: z.string().min(10).max(64),
  open: z.number().positive(),
  high: z.number().positive(),
  low: z.number().positive(),
  close: z.number().positive(),
  volume: z.number().min(0).default(0)
});

export const CandleSeriesPayloadSchema = z.object({
  symbol: z.string().min(1).max(32),
  timeframe: z.enum(['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1']),
  brokerOffsetSec: z.number().int().min(-86_400).max(86_400).default(0),
  candles: z.array(CandleBarSchema).max(500)
});

export const SyncPayloadSchema = z.object({
  account: AccountSnapshotPayloadSchema,
  symbols: z.array(SymbolSnapshotSchema).max(100).default([]).superRefine((specs, ctx) => {
    const seen = new Set<string>();
    specs.forEach((spec, index) => {
      const key = spec.symbol.toUpperCase();
      if (seen.has(key)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'symbol'], message: 'Duplicate symbol names are not allowed in one account snapshot.' });
      }
      seen.add(key);
    });
  }),
  positions: z.array(PositionSnapshotSchema).max(200).default([]).superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      if (seen.has(item.ticket)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'ticket'], message: 'Duplicate position tickets are not allowed in one account snapshot.' });
      }
      seen.add(item.ticket);
    });
  }),
  orders: z.array(OrderSnapshotSchema).max(200).default([]).superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach((item, index) => {
      if (seen.has(item.ticket)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [index, 'ticket'], message: 'Duplicate order tickets are not allowed in one account snapshot.' });
      }
      seen.add(item.ticket);
    });
  }),
  deals: z.array(DealSnapshotSchema).max(500).default([]),
  candleSeries: z.array(CandleSeriesPayloadSchema).max(30).default([])
});

export const CommandAckPayloadSchema = z.object({
  commandId: z.string().min(4).max(128),
  state: AckStateSchema,
  brokerRetcode: z.number().int().min(0).max(100_000).default(0),
  brokerMessage: z.string().max(256).default(''),
  orderTicket: z.string().max(32).default(''),
  dealTicket: z.string().max(32).default(''),
  fillPrice: z.number().min(0).default(0),
  fillVolume: z.number().min(0).default(0),
  accountMode: AccountModeSchema.optional()
});

export const CreateCommandRequestSchema = z.object({
  accountId: z.string().min(4).max(128),
  idempotencyKey: z.string().min(6).max(128),
  requestedEnvironment: AccountModeSchema,
  action: CommandActionSchema,
  symbol: z.string().min(1).max(32),
  side: OrderSideSchema.optional(),
  volume: z.number().positive().max(1000).optional(),
  price: z.number().positive().optional(),
  stopLoss: z.number().positive().optional(),
  takeProfit: z.number().positive().optional(),
  ticket: z.string().min(1).max(32).optional(),
  comment: z.string().max(64).optional()
});

export const EmergencyStopRequestSchema = z.object({
  enabled: z.boolean(),
  reason: z.string().max(200).optional()
});

export const RealLockRequestSchema = z.object({
  unlocked: z.boolean(),
  confirmationPhrase: z.string().max(64).optional()
});
