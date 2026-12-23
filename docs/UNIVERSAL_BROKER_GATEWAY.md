# ALGONEX X Universal Multi-Broker Gateway Architecture

**Status:** Core architecture, Adapter Manager, Symbol Mapping Service, MT5 adapter (wrapping Proprietary MT5 Gateway), MT4 adapter + MQL4 Expert Advisor, and honest stubs/contracts for cTrader Open API, FIX 4.4, and Official Broker APIs are implemented locally. Live broker execution remains pending real terminal attachment / broker credentials.

---

## 1. Architecture Flow

```
ALGONEX X AI / Strategy / Risk / Dashboard
                │
                ▼
     Universal Broker Gateway (/api/universal/*)
                │  Capability Discovery · Symbol Mapping · Shared 2.0% Risk · REAL Lock · Emergency Stop
                ▼
       Broker Adapter Manager (server/universal/adapterManager.ts)
        ├── mt5           → MT5Adapter (wraps server/mt5/gateway.ts + ALGONEX X_Connector.mq5)
        ├── mt4           → MT4Adapter (independent MQL4 gateway + ALGONEX X_MT4_Connector.mq4)
        ├── ctrader       → CTraderOpenApiAdapter (REQUIRES_CREDENTIALS — OAuth 2.0 app keys)
        ├── fix           → FixApiAdapter (IN_DEVELOPMENT — broker FIX 4.4 endpoint & TLS cert)
        └── official_api  → OfficialBrokerApiAdapter (IN_DEVELOPMENT — documented REST/WS APIs)
                │
                ▼
    Trader's Own Broker Account / Terminal (Broker-Independent)
```

---

## 2. Capability Discovery & Honest Status Labels

Every adapter explicitly declares `integrationStatus` and `capabilities`. Unsupported actions (for example, `stopLimitOrders` on MT4) are rejected server-side with `HTTP 422 CAPABILITY_UNSUPPORTED` rather than emulated or silently dropped.

| Adapter | Priority | Status | Transport | Notes |
| --- | --- | --- | --- | --- |
| `mt5` | 1 | `AVAILABLE_UNVERIFIED` | WSS `/ws/mt5` + HTTPS `WebRequest` | Full EA source ready; live broker test pending real MT5 terminal |
| `mt4` | 2 | `AVAILABLE_UNVERIFIED` | HTTPS `WebRequest` (`/api/universal/mt4/*`) | Separate MQL4 EA (`ALGONEX X_MT4_Connector.mq4`); no `stopLimitOrders` or native WS |
| `ctrader` | 3 | `REQUIRES_CREDENTIALS` | Official cTrader Open API (OAuth 2.0) | Requires registered `CTRADER_CLIENT_ID` / `CTRADER_CLIENT_SECRET` |
| `fix` | 4 | `IN_DEVELOPMENT` | FIX 4.4 over TLS | Requires broker FIX gateway host, SenderCompID/TargetCompID, and conformance test |
| `official_api` | 5 | `IN_DEVELOPMENT` | Broker-documented REST/WS | Adapter framework for future official broker APIs |

---

## 3. Universal Symbol Mapping & Spec Isolation

`SymbolMappingService` maps broker-native conventions (`EURUSD`, `EURUSD.a`, `EURUSDm`, `EURUSD.pro`, `GOLD`) to canonical instruments (`EURUSD`, `XAUUSD`) for strategy portability while storing **separate contract specifications per `(adapterId, accountId, nativeSymbol)`**. Two similarly named symbols across different brokers are **never** assumed to share digits, tick size, tick value, contract size, or volume step.

---

## 4. Shared Risk & Portfolio Controls

- **Per-Account Ceiling:** Every broker adapter routes execution through the same immutable **2.0% combined open-risk ceiling** per account equity (open positions + pending orders + proposed order).
- **Cross-Account Portfolio Exposure:** The Universal Gateway computes combined open equity and exposure across all connected accounts for a user so connecting extra brokers never obscures total risk.
- **REAL Lock:** Locked by default globally across all adapters.
- **Emergency Stop:** Authoritatively broadcast across **all** registered adapters simultaneously.
