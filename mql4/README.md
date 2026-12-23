# ALGONEX X Universal MT4 Connector (`ALGONEX X_MT4_Connector.mq4`)

This Expert Advisor connects your **MetaTrader 4** terminal to ALGONEX X's Universal Broker Gateway (`mt4` adapter) using native **MQL4** APIs (`WebRequest`, `OrderSend`, `OrderModify`, `OrderClose`, `OrderDelete`, `MarketInfo`, `iTime`/`iOpen`/`iHigh`/`iLow`/`iClose`).

MQL4 and MQL5 are separate languages/runtimes — do **not** install `ALGONEX X_Connector.mq5` in MT4.

## Setup
1. Open ALGONEX X → **Broker Connections** → select **MetaTrader 4 (MQL4)**.
2. Click **Generate MT4 Pairing Code** (`CABX-XXXX-XXXX`, 10-minute TTL, single use).
3. Download `ALGONEX X_MT4_Connector.mq4` and copy it to `MQL4/Experts/ALGONEX X/`.
4. Open **MetaEditor 4** (`F4`) and compile (`F7`).
5. In MT4: **Tools → Options → Expert Advisors → Allow WebRequest for listed URL**, and add your exact ALGONEX X origin URL.
6. Attach the EA to a chart, set `InpGatewayBaseUrl` and `InpPairingCode`, and enable **AutoTrading**.

## Known MT4 Capability Limits (Declared Honestly)
- `stopLimitOrders`: **Unsupported** (MT4 only supports Market, Buy/Sell Limit, Buy/Sell Stop).
- `streamingWebSocket`: **Unsupported natively** (uses HTTPS `WebRequest` polling).
- Zero broker passwords are stored or transmitted.

## Security Model (Parity with MT5 Connector)
- **Memory-Only Tokens (No Disk Persistence):** Access tokens (15-minute TTL) and rotating refresh tokens (24-hour TTL) stay strictly in RAM. Legacy plaintext token files (`cabnexa_mt4_trm_<login>.dat`, `cabnexa_trm_<login>.dat`) are overwritten and deleted on startup.
- **Re-Pairing After Restart:** Restarting MT4 requires a fresh one-time pairing code.
- **Reuse Detection & Explicit Logout:** Reusing a rotated refresh token invalidates all active sessions for that terminal and disconnects it. Detaching the EA calls `POST /api/universal/mt4/logout` to revoke the session immediately.
- **Secret-Free Logging:** Raw error bodies, pairing codes, tokens, and `Authorization` headers are never logged.
- **Shared Server Risk Invariants:** Immutable 2.0% risk ceiling, mandatory Stop Loss, Emergency Stop, and `REAL` locked on boot apply identically to MT4.
