import express, { type Request, type Response, type NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { GatewayError, MT5GatewayService, type WorkspaceUserSession } from '../mt5/gateway.ts';
import {
  CommandActionSchema,
  AccountModeSchema,
  OrderSideSchema,
  RegisterTerminalSchema,
  RefreshTokenSchema,
  EmergencyStopRequestSchema,
  RealLockRequestSchema
} from '../mt5/schemas.ts';
import type { BrokerAdapterManager } from './adapterManager.ts';
import { UniversalGatewayError } from './types.ts';

const UniversalCommandSchema = z.object({
  adapterId: z.string().min(2).max(32),
  accountId: z.string().min(4).max(128),
  idempotencyKey: z.string().min(6).max(128),
  requestedEnvironment: AccountModeSchema,
  action: CommandActionSchema,
  nativeSymbol: z.string().min(1).max(32),
  side: OrderSideSchema.optional(),
  volume: z.number().positive().max(1000).optional(),
  price: z.number().positive().optional(),
  stopLoss: z.number().positive().optional(),
  takeProfit: z.number().positive().optional(),
  ticket: z.string().min(1).max(32).optional(),
  comment: z.string().max(64).optional(),
  isStopLimit: z.boolean().optional()
});

const SymbolMapRequestSchema = z.object({
  adapterId: z.string().min(2).max(32),
  accountId: z.string().min(4).max(128),
  brokerId: z.string().min(2).max(80),
  nativeSymbol: z.string().min(1).max(32),
  canonicalSymbol: z.string().min(1).max(32),
  category: z.enum(['FOREX', 'METALS', 'INDICES', 'CRYPTO', 'COMMODITIES', 'EQUITIES', 'OTHER']).default('FOREX')
});

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim() || null;
}

function handleErr(res: Response, err: unknown) {
  if (err instanceof UniversalGatewayError || err instanceof GatewayError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  const msg = err instanceof Error ? err.message : 'Internal universal gateway error';
  return res.status(500).json({ error: msg, code: 'INTERNAL_ERROR' });
}

export function createUniversalRouter(
  manager: BrokerAdapterManager,
  authGateway: MT5GatewayService,
  mt4Gateway: MT5GatewayService
) {
  const router = express.Router();

  const requireUser = (req: Request, res: Response, next: NextFunction) => {
    try {
      (req as Request & { user?: WorkspaceUserSession }).user = authGateway.verifyWorkspaceToken(extractBearer(req));
      next();
    } catch (err) {
      handleErr(res, err);
    }
  };

  const getUser = (req: Request) => {
    const sess = (req as Request & { user: WorkspaceUserSession }).user;
    return { userId: sess.userId, role: sess.role, displayName: sess.displayName };
  };

  const requireMt4Terminal = (req: Request, res: Response, next: NextFunction) => {
    try {
      (req as Request & { mt4Auth?: ReturnType<MT5GatewayService['verifyTerminalAccessToken']> }).mt4Auth =
        mt4Gateway.verifyTerminalAccessToken(extractBearer(req));
      next();
    } catch (err) {
      handleErr(res, err);
    }
  };

  // -------------------------------------------------------------------------
  // Adapter Catalog & Status
  // -------------------------------------------------------------------------
  router.get('/adapters', (_req, res) => {
    res.json({ adapters: manager.listDescriptors() });
  });

  router.get('/status', requireUser, async (req, res) => {
    try {
      const user = getUser(req);
      const [statuses, portfolio] = await Promise.all([
        manager.listStatuses(user),
        manager.getPortfolioSummary(user)
      ]);
      res.json({ statuses, portfolio });
    } catch (err) {
      handleErr(res, err);
    }
  });

  // Adapter pairing / connect initiation
  router.post('/adapters/:adapterId/pairing-code', requireUser, async (req, res) => {
    try {
      const adapter = manager.getAdapter(req.params.adapterId);
      const label = typeof req.body?.label === 'string' ? req.body.label : undefined;
      const result = await adapter.connect(getUser(req), { label });
      res.status(201).json(result);
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/adapters/:adapterId/disconnect', requireUser, async (req, res) => {
    try {
      const adapter = manager.getAdapter(req.params.adapterId);
      const id = String(req.body?.deviceId || req.body?.accountId || '');
      if (!id) return res.status(400).json({ error: 'deviceId or accountId is required.' });
      res.json(await adapter.disconnect(getUser(req), id));
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/adapters/:adapterId/reconcile', requireUser, async (req, res) => {
    try {
      const adapter = manager.getAdapter(req.params.adapterId);
      const id = String(req.body?.deviceId || req.body?.accountId || '');
      if (!id) return res.status(400).json({ error: 'deviceId or accountId is required.' });
      res.json(await adapter.reconcileAccount(getUser(req), id));
    } catch (err) {
      handleErr(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Normalized Multi-Broker Accounts, Positions, Orders & Symbol Mapping
  // -------------------------------------------------------------------------
  router.get('/accounts', requireUser, async (req, res) => {
    try {
      const user = getUser(req);
      const [accounts, portfolio] = await Promise.all([
        manager.listAllAccounts(user),
        manager.getPortfolioSummary(user)
      ]);
      res.json({ accounts, portfolio });
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.get('/symbols', requireUser, async (req, res) => {
    try {
      const user = getUser(req);
      const adapterId = typeof req.query.adapterId === 'string' ? req.query.adapterId : undefined;
      const accountId = typeof req.query.accountId === 'string' ? req.query.accountId : undefined;
      const canonicalSymbol = typeof req.query.canonical === 'string' ? req.query.canonical : undefined;
      const specs = await manager.listAllSymbols(user, { adapterId, accountId, canonicalSymbol });
      const mappings = manager.symbolMapper.listMappings({ adapterId, accountId });
      res.json({ specs, mappings });
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/symbols/map', requireUser, async (req, res) => {
    try {
      const parsed = SymbolMapRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid symbol mapping payload.' });
      const adapter = manager.getAdapter(parsed.data.adapterId);
      await adapter.getAccountInfo(getUser(req), parsed.data.accountId);
      const entry = manager.symbolMapper.registerExplicitMapping(parsed.data);
      res.status(201).json(entry);
    } catch (err) {
      handleErr(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // Capability-Checked Multi-Adapter Command Routing & Global Safety Controls
  // -------------------------------------------------------------------------
  router.post('/commands', requireUser, async (req, res) => {
    try {
      const parsed = UniversalCommandSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      }
      const result = await manager.routeCommand(getUser(req), parsed.data);
      res.status(result.state === 'REJECTED' ? 422 : 201).json(result);
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/emergency-stop', requireUser, async (req, res) => {
    try {
      const parsed = EmergencyStopRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid emergency stop payload.' });
      if (!parsed.data.enabled && getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required to clear Emergency Stop.', code: 'OWNER_REQUIRED' });
      res.json(await manager.broadcastEmergencyStop(getUser(req), parsed.data.enabled, parsed.data.reason));
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/real-lock', requireUser, async (req, res) => {
    try {
      const parsed = RealLockRequestSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid real lock payload.' });
      if (parsed.data.unlocked && getUser(req).role !== 'OWNER') return res.status(403).json({ error: 'Owner authentication required to unlock REAL trading.', code: 'OWNER_REQUIRED' });
      res.json(await manager.broadcastRealLock(getUser(req), parsed.data.unlocked, parsed.data.confirmationPhrase));
    } catch (err) {
      handleErr(res, err);
    }
  });

  // -------------------------------------------------------------------------
  // MT4 Native MQL4 Connector Download & HTTPS WebRequest Endpoints
  // -------------------------------------------------------------------------
  router.get('/mt4/download', requireUser, (req, res) => {
    const filename = 'CABNEXA_MT4_Connector.mq4';
    const routesDir = path.dirname(fileURLToPath(import.meta.url));
    const baseDir = path.resolve(routesDir, '..', '..', 'mql4');
    const filePath = path.resolve(baseDir, filename);

    if (!filePath.startsWith(baseDir + path.sep) || !fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'MT4 connector file not found.', code: 'CONNECTOR_NOT_FOUND' });
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      return res.status(404).json({ error: 'MT4 connector file not found.', code: 'CONNECTOR_NOT_FOUND' });
    }

    const content = fs.readFileSync(filePath);
    const user = getUser(req);
    authGateway.audit('INFO', 'CONNECTOR_DOWNLOADED', `Downloaded ${filename} (${content.length} bytes).`, {
      userId: user.userId,
      meta: { filename, bytes: content.length, role: user.role }
    });

    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(content.length));
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Vary', 'Authorization');
    res.status(200).send(content);
  });

  router.post('/mt4/register', (req, res) => {
    try {
      const parsed = RegisterTerminalSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues.map((i) => i.message).join('; ') });
      }
      res.status(201).json(mt4Gateway.registerTerminal(parsed.data));
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/mt4/refresh', (req, res) => {
    try {
      const parsed = RefreshTokenSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid refresh payload.' });
      res.json(mt4Gateway.refreshTerminalSession(parsed.data));
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/mt4/logout', requireMt4Terminal, (req, res) => {
    try {
      const auth = (req as Request & { mt4Auth: ReturnType<MT5GatewayService['verifyTerminalAccessToken']> }).mt4Auth;
      res.json(mt4Gateway.logoutTerminal(auth));
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/mt4/heartbeat', requireMt4Terminal, (req, res) => {
    try {
      const auth = (req as Request & { mt4Auth: ReturnType<MT5GatewayService['verifyTerminalAccessToken']> }).mt4Auth;
      res.json(mt4Gateway.handleHeartbeat(auth, req.body, 'HTTPS_WEBREQUEST'));
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/mt4/sync', requireMt4Terminal, (req, res) => {
    try {
      const auth = (req as Request & { mt4Auth: ReturnType<MT5GatewayService['verifyTerminalAccessToken']> }).mt4Auth;
      res.json(mt4Gateway.handleStateSync(auth, req.body, 'HTTPS_WEBREQUEST'));
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/mt4/commands/poll', requireMt4Terminal, (req, res) => {
    try {
      const auth = (req as Request & { mt4Auth: ReturnType<MT5GatewayService['verifyTerminalAccessToken']> }).mt4Auth;
      res.json(mt4Gateway.pollAuthorizedCommands(auth, req.body));
    } catch (err) {
      handleErr(res, err);
    }
  });

  router.post('/mt4/ack', requireMt4Terminal, (req, res) => {
    try {
      const auth = (req as Request & { mt4Auth: ReturnType<MT5GatewayService['verifyTerminalAccessToken']> }).mt4Auth;
      res.json(mt4Gateway.handleCommandAck(auth, req.body));
    } catch (err) {
      handleErr(res, err);
    }
  });

  return router;
}
