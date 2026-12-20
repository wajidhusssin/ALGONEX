import express from 'express';
import http from 'http';
import { GoogleGenAI } from '@google/genai';
import path from 'path';
import { fileURLToPath } from 'url';
import { MT5GatewayService } from './server/mt5/gateway.ts';
import { createMT5Router } from './server/mt5/routes.ts';
import { createDefaultAdapterManager } from './server/universal/adapterManager.ts';
import { createUniversalRouter } from './server/universal/routes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));
app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({
      error: 'Request payload exceeds the 256 KB limit. Batch candle synchronization into 1-2 series per request.',
      code: 'PAYLOAD_TOO_LARGE'
    });
  }
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON request body.', code: 'INVALID_JSON' });
  }
  next(err);
});

const PORT = Number(process.env.PORT || 3000);

// Initialize Gemini AI SDK if GEMINI_API_KEY is available
const apiKey = process.env.GEMINI_API_KEY;
const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

// Initialize CABNEXA Proprietary MT5 Broker Gateway + Universal Multi-Broker Adapter Manager
const mt5Gateway = new MT5GatewayService();
const { manager: adapterManager, mt4Gateway } = createDefaultAdapterManager(mt5Gateway);

// API Routes
app.get('/api/health', (_req, res) => {
  const terminals = mt5Gateway.store.getTerminals();
  const mt4Terminals = mt4Gateway.store.getTerminals();
  const connectedTerminals =
    terminals.filter((t) => t.status === 'CONNECTED').length +
    mt4Terminals.filter((t) => t.status === 'CONNECTED').length;
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    aiEnabled: !!ai,
    universalGateway: {
      protocolVersion: '1.0.0',
      registeredAdapters: adapterManager.listDescriptors().map((a) => a.adapterId),
      connectedTerminals,
      emergencyStop: mt5Gateway.store.getState().emergencyStop,
      realAuthorized: mt5Gateway.store.getState().realAuthorized
    }
  });
});

// Mount Proprietary MT5 Gateway + Universal Multi-Broker Gateway routes
app.use('/api/mt5', createMT5Router(mt5Gateway));
app.use('/api/universal', createUniversalRouter(adapterManager, mt5Gateway, mt4Gateway));

// AI Strategy Generation from Natural Language
app.post('/api/ai/generate-strategy', async (req, res) => {
  const { prompt } = req.body;
  if (!prompt) {
    return res.status(400).json({ error: 'Prompt is required' });
  }

  if (!ai) {
    // Fallback if no API key
    return res.json({
      name: 'AI Generated Strategy',
      description: prompt,
      instrument: 'EURUSD',
      timeframe: 'M15',
      rules: {
        entry: [
          { indicator: 'EMA 20', condition: 'crosses_above', compareTo: 'EMA 50' },
          { indicator: 'RSI', condition: 'greater_than', value: 50 }
        ],
        exit: [
          { type: 'stop_loss', pips: 30 },
          { type: 'take_profit', pips: 60 }
        ],
        riskPercent: 1.0
      },
      explanation: 'Generated via fallback parser: Entry triggered when EMA 20 crosses above EMA 50 with RSI > 50.'
    });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `You are an expert algorithmic trading strategy architect for CABNEXA. Convert this natural language strategy description into a structured JSON strategy object:
"${prompt}"

Return ONLY valid JSON with keys: name, description, instrument (e.g. EURUSD, GBPUSD, XAUUSD, BTCUSD, US30), timeframe (M1, M5, M15, H1, H4, D1), rules (object containing entry array of conditions, exit array, riskPercent capped at 2.0), and explanation string.`
    });

    const text = response.text || '';
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/) || [null, text];
    const jsonStr = jsonMatch[1].trim();
    const parsed = JSON.parse(jsonStr);
    // Clamp AI-suggested riskPercent so drafts never exceed the immutable 2.0% ceiling
    if (parsed?.rules && typeof parsed.rules.riskPercent === 'number' && parsed.rules.riskPercent > 2.0) {
      parsed.rules.riskPercent = 2.0;
    }
    res.json(parsed);
  } catch (error: any) {
    console.error('AI Strategy generation error:', error);
    res.status(500).json({ error: error.message || 'Failed to generate strategy with AI' });
  }
});

// AI Performance Analyst
app.post('/api/ai/analyze-performance', async (req, res) => {
  const { trades, metrics } = req.body;

  if (!ai) {
    return res.json({
      analysis: 'Based on your recent trading performance, your win rate is stable but average losses slightly exceed average wins during high volatility sessions (London/New York overlap). Consider tightening stop-losses on M15 timeframes and avoiding trades during high impact news releases.',
      recommendations: [
        'Reduce risk per trade from 1.5% to 1.0%',
        'Add session filter to avoid spread widening at market close',
        'Implement trailing stop after 1:1 risk-reward achieved'
      ]
    });
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `You are CABNEXA's elite AI Performance Analyst. Analyze these trading metrics and recent trades:
Metrics: ${JSON.stringify(metrics)}
Recent Trades summary: ${JSON.stringify(trades?.slice(-20) || [])}

Provide a professional performance analysis, identifying weaknesses, market regime risks, and 3 actionable recommendations. Return response as JSON with keys: analysis (string), recommendations (array of strings).`
    });

    const text = response.text || '';
    const jsonMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/) || [null, text];
    const parsed = JSON.parse(jsonMatch[1].trim());
    res.json(parsed);
  } catch (error: any) {
    console.error('AI Analysis error:', error);
    res.status(500).json({ error: error.message || 'Failed to analyze performance' });
  }
});

// Legacy simulated Exness-hardcoded endpoint removed — direct callers to proprietary gateway
app.post('/api/broker/connect', (_req, res) => {
  res.status(410).json({
    error: 'The legacy simulated broker connection endpoint has been deprecated and disabled.',
    code: 'LEGACY_SIMULATION_REMOVED',
    migration: {
      pairingEndpoint: 'POST /api/mt5/connect/pairing-code',
      registerEndpoint: 'POST /api/mt5/connect/register',
      connectorDownload: 'GET /api/mt5/connector/download',
      protocolVersion: '1.0.0'
    }
  });
});

// Backtest Simulation Engine (explicitly SIMULATED)
app.post('/api/strategies/backtest', (req, res) => {
  const { instrument, initialBalance = 10000 } = req.body;

  const tradesCount = Math.floor(Math.random() * 40) + 20;
  let balance = Number(initialBalance);
  const equityCurve = [{ date: 'Start', equity: balance }];
  const trades = [];
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let peak = balance;
  let maxDrawdown = 0;

  const basePrice = instrument === 'XAUUSD' ? 2650 : instrument === 'BTCUSD' ? 95000 : instrument === 'US30' ? 43500 : 1.0850;

  for (let i = 1; i <= tradesCount; i++) {
    const isWin = Math.random() > 0.42;
    const pnlPercent = isWin ? (Math.random() * 2.5 + 0.5) / 100 : -(Math.random() * 1.8 + 0.4) / 100;
    const pnl = balance * pnlPercent;
    balance += pnl;

    if (isWin) {
      wins++;
      grossProfit += pnl;
    } else {
      grossLoss += Math.abs(pnl);
    }

    if (balance > peak) peak = balance;
    const dd = peak > 0 ? ((peak - balance) / peak) * 100 : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;

    equityCurve.push({
      date: `Trade ${i}`,
      equity: Number(balance.toFixed(2))
    });

    trades.push({
      id: `TRD-${1000 + i}`,
      type: Math.random() > 0.5 ? 'BUY' : 'SELL',
      entryPrice: Number((basePrice * (1 + (Math.random() - 0.5) * 0.02)).toFixed(4)),
      exitPrice: Number((basePrice * (1 + (Math.random() - 0.5) * 0.02)).toFixed(4)),
      lotSize: 0.5,
      pnl: Number(pnl.toFixed(2)),
      result: isWin ? 'WIN' : 'LOSS',
      timestamp: new Date(Date.now() - (tradesCount - i) * 3600000 * 4).toISOString()
    });
  }

  const winRate = (wins / tradesCount) * 100;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;
  const netProfit = balance - Number(initialBalance);

  res.json({
    dataSource: 'SIMULATED',
    metrics: {
      initialBalance: Number(initialBalance),
      finalBalance: Number(balance.toFixed(2)),
      netProfit: Number(netProfit.toFixed(2)),
      winRate: Number(winRate.toFixed(1)),
      profitFactor: Number(profitFactor.toFixed(2)),
      maxDrawdown: Number(maxDrawdown.toFixed(2)),
      totalTrades: tradesCount,
      grossProfit: Number(grossProfit.toFixed(2)),
      grossLoss: Number(grossLoss.toFixed(2))
    },
    equityCurve,
    trades
  });
});

// Vite middleware integration for development
if (process.env.NODE_ENV !== 'production') {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: { middlewareMode: true },
    appType: 'spa'
  });
  app.use(vite.middlewares);
} else {
  const distPath = path.resolve(__dirname, 'dist');
  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.resolve(distPath, 'index.html'));
  });
}

const server = http.createServer(app);
mt5Gateway.attachWebSockets(server);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`CABNEXA server + Universal Broker Gateway listening on http://localhost:${PORT}`);
  console.log(`MT5 WS: /ws/mt5 | UI WS: /ws/ui | Universal API: /api/universal/* | MT4 HTTPS: /api/universal/mt4/*`);
});

process.on('SIGTERM', () => {
  adapterManager.destroy();
  mt5Gateway.destroy();
  server.close();
});

