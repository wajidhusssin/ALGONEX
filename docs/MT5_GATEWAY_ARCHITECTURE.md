# ALGONEX X Proprietary MT5 Broker Gateway
## Phase 1 — Repository Audit & Architecture Specification

**Protocol Version:** `1.0.0`  
**Status:** Architecture implemented locally; live broker verification requires attaching `ALGONEX X_Connector.mq5` to a real MetaTrader 5 terminal.

---

## 1. Repository Audit (Existing Codebase)

### 1.1 Tech Stack Identified
- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Recharts, Lucide icons (`src/`).
- **Backend:** Express 4 running via `tsx server.ts` on port `3000` (same port serves Vite middleware in dev and `dist/` in production).
- **AI Integration:** `@google/genai` server-side routes (`/api/ai/generate-strategy`, `/api/ai/analyze-performance`).
- **Persistence (Before Gateway):** None on the server; UI state lived in React context (`src/context/TradingContext.tsx`) and `localStorage` for theme/timezone only.
- **Database / External Auth:** Not yet provisioned.

### 1.2 Audit Classification

| Component | Classification | Notes / Action Taken |
| --- | --- | --- |
| UI Shell, Pure White Light Mode & Dark Mode | **Operational** | Preserved unchanged; upgraded Broker, Owner, and Chart views to reflect real gateway state |
| AI Strategy & Performance Routes (`server.ts`) | **Operational** | Preserved (fallback parser remains labeled when `GEMINI_API_KEY` is unset) |
| `/api/broker/connect` (old) | **Simulated (Exness hardcoded)** | **Replaced / Deprecated** — returned hardcoded `Exness-MT5Trial` balances with `setTimeout`. Replaced with honest `410` directing callers to `/api/mt5/connect/register`. |
| `TradingContext.tsx` price ticker & initial `Exness` accounts | **Simulated** | Re-labeled honestly as disconnected until an authenticated MT5 connector registers; live MT5 stream hook added |
| `ChartsView.tsx` candlestick series | **Simulated** | Upgraded to consume genuine MT5 ticks & historical candles when connected; explicitly displays **Preview / Disconnected** banner when no terminal is attached |
| `BacktestingView.tsx` (`/api/strategies/backtest`) | **Simulated** | Preserved and explicitly labeled `SIMULATED` (unchanged scope) |
| WebSocket Server (`/ws/mt5`) | **Missing** | **Implemented** using `ws` attached to the Express HTTP server on port 3000 |
| Proprietary MQL5 Connector (`ALGONEX X_Connector.mq5`) | **Missing** | **Implemented** under `/mql5/ALGONEX X_Connector.mq5` with `/mql5/README.md` |
| Durable Server-Side Gateway Store | **Missing** | **Implemented** as atomic JSON/JSONL repository under `./data/mt5-gateway/` with clean interface for future PostgreSQL/Firestore migration |
| Server-Side Risk Engine (2.0% immutable ceiling) | **Incomplete (client-only)** | **Implemented** authoritatively server-side in `server/mt5/riskEngine.ts` |
| Idempotent Command State Machine | **Missing** | **Implemented** with immutable `commandId`, `idempotencyKey`, `UNKNOWN` timeout handling, and MT5 reconciliation |
| Server-Side Emergency Stop & REAL Lock | **Incomplete (client-only)** | **Implemented** durably server-side; REAL remains `LOCKED` by default |

---

## 2. Proprietary Architecture

```
ALGONEX X Frontend (React)
        │  REST (/api/mt5/*) + Browser WS (/ws/ui)
        ▼
ALGONEX X Backend API (Express)
        │  Server-verified auth, tenant isolation, Risk Engine, Emergency Stop
        ▼
ALGONEX X Proprietary MT5 Gateway (server/mt5/gateway.ts)
        ├── Secure WebSocket (/ws/mt5) — live terminal bridge & future native clients
        └── Versioned HTTPS JSON (/api/mt5/connector/*) — native MQL5 WebRequest transport
        ▼
ALGONEX X_Connector.mq5 (Custom MQL5 Expert Advisor)
        │  Official MQL5 APIs: AccountInfo*, SymbolInfo*, SymbolInfoTick, CopyRates, CTrade
        ▼
Trader's MetaTrader 5 Terminal
        ▼
Trader's Chosen MT5 Broker (Broker-Independent)
```

### Why Dual Transport (WSS + HTTPS `WebRequest`)?
Native MQL5 inside MetaTrader 5 does **not** include a built-in WebSocket client in its standard library (`WebRequest` supports HTTPS/HTTP REST only; raw TCP/TLS requires low-level `SocketCreate`/`SocketTlsHandshake` framing). Providing **both**:
1. **HTTPS JSON Connector endpoints** (`/api/mt5/connector/*`) for out-of-the-box compatibility with MT5's official `WebRequest` allowlist.
2. **Real `ws` WebSocket Server** (`/ws/mt5` + `/ws/ui`) speaking the **exact same Protocol v1.0.0 envelope** for sub-second streaming and real-time browser updates.

Zero Exness API dependencies, zero third-party broker gateways, zero browser session scraping.

---

## 3. Protocol v1.0.0 Envelope

Every message sent over `/ws/mt5` or `/api/mt5/connector/*` uses:

```json
{
  "protocolVersion": "1.0.0",
  "messageId": "uuid-v4",
  "type": "terminal.heartbeat | account.snapshot | market.tick | market.candles | sync.positions | sync.orders | sync.deals | command.dispatch | command.ack | emergency.stop | error",
  "sessionId": "server-issued-session-id",
  "terminalId": "trm_...",
  "accountId": "acc_...",
  "timestampUtc": "2026-12-20T05:20:00.000Z",
  "correlationId": "optional-correlation-id",
  "payload": {}
}
```

### Protections
- Strict Zod schema validation on every REST route and WebSocket frame.
- Payload size cap (`256 KB` Express JSON limit and `ws` `maxPayload`).
- Replay protection via bounded `messageId` sliding cache + `±5 min` timestamp skew check.
- Short-lived access tokens (15 min TTL) stored **only as SHA-256 hashes** on disk; rotated via refresh token.
- Timing-safe token comparison (`crypto.timingSafeEqual`).
- Per-user and per-terminal rate limiting.
- Strict tenant isolation: user identity is **always derived from the server-verified session**, never trusted from client request bodies.
- Broker passwords are **never** requested, transmitted, or stored by ALGONEX X.

---

## 4. Command Lifecycle & Idempotency

States:
`CREATED` → `AUTHORIZED` → `DISPATCHED` → `RECEIVED` → `VALIDATION_FAILED` | `SUBMITTED` → `ACCEPTED` → `PARTIALLY_FILLED` | `FILLED` | `REJECTED` | `CANCELLED` | `EXPIRED` | `UNKNOWN`

- Every command requires a unique `idempotencyKey`.
- Re-submitting the same `idempotencyKey` returns the existing durable record without dispatching a second order.
- Commands unacknowledged past TTL transition to `UNKNOWN` (**never blindly retried**) until reconciled against actual MT5 orders/positions/deals.
- Connector also caches processed `commandId` values locally to prevent duplicate `CTrade` execution across retries.

---

## 5. Non-Negotiable Safety Controls (Server-Side)

1. **Immutable 2.0% Combined Open-Risk Ceiling** (`server/mt5/riskEngine.ts`): calculated from current account equity, existing open positions, applicable pending orders, and proposed order exposure using real terminal symbol specs (`tickValue`, `tickSize`, `contractSize`, SL distance). Cannot be overridden by any role, strategy, AI draft, API request, or connector.
2. **Environment Separation**: REAL starts `LOCKED` server-side. Server cross-checks the **connector-reported MT5 `accountMode`** (`DEMO`, `CONTEST`, `REAL`). Mismatched environment orders are rejected. Reconnection never auto-unlocks REAL.
3. **Emergency Stop**: Persisted durably on disk. Blocks all new entry/pending commands server-side even across restarts and disconnects; notifies connected terminals; keeps safe close/cancel management available.

---

## 6. Durable Schema & Migration Plan

Runtime files live in `./data/mt5-gateway/` (gitignored, atomic write-via-rename, append-only `audit.jsonl`):
- `terminals.json` — registered terminals, owner `userId`, pairing hash, status, metadata.
- `sessions.json` — active/rotated token hashes, TTLs, terminal binding, last heartbeat.
- `accounts.json` — latest genuine MT5 account snapshots (login masked in UI/logs).
- `positions.json`, `orders.json`, `deals.json` — synchronized terminal records.
- `symbols.json` — genuine symbol specifications & latest ticks with `source` & `timestampUtc`.
- `candles.json` — bounded historical OHLC candles normalized to UTC + `brokerOffsetSec`.
- `commands.json` — durable execution commands, `idempotencyKey` index, risk decision, broker return codes.
- `reconciliations.json` — reconciliation reports after reconnect/timeout.
- `state.json` — server-side `emergencyStop`, `realAuthorized` locks, global settings.
- `audit.jsonl` — append-only immutable audit log.

To migrate to PostgreSQL or Firestore in Phase 8, implement the `GatewayStore` interface in `server/mt5/store.ts` with SQL tables / Firestore collections matching the exact same keys, unique constraints (`idempotencyKey`, `terminalId`, `tokenHash`), and `userId` ownership indexes.

---

## 7. What Still Requires a Real MT5 Terminal
- Attaching `ALGONEX X_Connector.mq5` in MetaTrader 5 Desktop (Windows/Wine/macOS) with `WebRequest` URL allowlisted.
- Compiling `ALGONEX X_Connector.mq5` in MetaEditor (`0 errors, 0 warnings`).
- End-to-end verification against a genuine MT5 DEMO account with live broker ticks, `CopyRates` candles, and real `CTrade` execution return codes.
- TLS certificate termination (`https://` / `wss://`) via production reverse proxy (e.g. Cloud Run).
