# ALGONEX X Proprietary MT5 Connector (`ALGONEX X_Connector.mq5`)

This Expert Advisor connects **your own MetaTrader 5 terminal** directly to the **ALGONEX X Proprietary MT5 Gateway** — with zero third-party broker gateways, zero Exness API dependencies, and zero broker passwords stored in ALGONEX X.

It is **broker-independent**: any broker providing a standard MetaTrader 5 terminal and account is supported.

---

## 1. Prerequisites
- MetaTrader 5 Desktop (Windows, Wine, or macOS wrapper) logged into your **DEMO** account first.
- A running ALGONEX X server URL (use `https://` in production; `http://localhost:3000` only for local dev testing on the same machine).
- **Important:** Do not enter your MT5 master/investor password into ALGONEX X. The EA authenticates to ALGONEX X using a one-time pairing code and short-lived rotated Bearer tokens.

---

## 2. Installation Steps

1. **Generate a Pairing Code in ALGONEX X**
   - Open ALGONEX X → **Broker Connections**.
   - Click **Generate Pairing Code** (format: `CABX-XXXX-XXXX`, valid for 10 minutes, single use).

2. **Install the EA in MetaTrader 5**
   - Download `ALGONEX X_Connector.mq5` directly from **Broker Connections** (or copy `/mql5/ALGONEX X_Connector.mq5`).
   - In MT5, go to **File → Open Data Folder**.
   - Copy `ALGONEX X_Connector.mq5` into `MQL5/Experts/ALGONEX X/`.
   - Open **MetaEditor** (`F4`), open `ALGONEX X_Connector.mq5`, and press **Compile (`F7`)**.
   - Confirm `0 errors, 0 warnings` in the Toolbox window.

3. **Allowlist Your ALGONEX X Server URL**
   - In MT5, go to **Tools → Options → Expert Advisors**.
   - Check **Allow WebRequest for listed URL**.
   - Add your exact ALGONEX X origin (without trailing slash), e.g.:
     - Production: `https://your-algonex-domain.com`
     - Local dev: `http://localhost:3000`
   - Click **OK**.

4. **Attach the EA to a Chart**
   - Drag `ALGONEX X_Connector` from the **Navigator → Expert Advisors** panel onto any open chart (e.g., `EURUSD M15`).
   - Under **Common**, enable **Allow Algo Trading**.
   - Under **Inputs**, configure:
     - `InpGatewayBaseUrl`: Your exact ALGONEX X origin URL (matching the allowlist above).
     - `InpPairingCode`: Your one-time `CABX-XXXX-XXXX` code.
     - `InpSymbols`: Comma-separated broker symbols present in Market Watch (e.g. `EURUSD,GBPUSD,XAUUSD`).
     - `InpAllowAutoTrading`: Leave `true` for command execution, or set `false` for read-only telemetry.
   - Click **OK**.

5. **Verify Connection**
   - Watch the MT5 **Experts** tab for:
     `[ALGONEX X] Registered terminal=trm_... account=acc_... mode=DEMO`
   - ALGONEX X's **Broker Connections** page will switch from **Disconnected** to **Connected** with real server time, masked login, broker name, live balance/equity, and tick feed status.

---

## 3. Transport Architecture Note

Native MQL5 does not ship a built-in WebSocket client inside its standard library (`WebRequest` supports HTTPS/HTTP REST). Therefore, `ALGONEX X_Connector.mq5` communicates with ALGONEX X over HTTPS JSON `WebRequest` endpoints (`/api/mt5/connector/*`) using **Protocol v1.0.0** envelopes, while ALGONEX X's proprietary gateway simultaneously runs a full WebSocket server (`/ws/mt5` and `/ws/ui`) speaking the exact same Protocol v1.0.0 schema for native bridges and real-time browser updates.

---

## 4. Security Model

- **Zero Broker Passwords:** ALGONEX X never receives your MT5 password.
- **One-Time Pairing:** Pairing codes expire after 10 minutes and are stored server-side only as SHA-256 hashes.
- **Memory-Only Short-Lived Tokens (No Plaintext Disk Storage):** Access tokens expire every 15 minutes and rotate automatically in RAM via 24-hour refresh tokens. Because pure MQL5 cannot invoke Windows DPAPI without enabling DLL imports, `ALGONEX X_Connector.mq5` intentionally writes **no tokens to disk** and automatically wipes any legacy `cabnexa_trm_<login>.dat` file on startup. Restarting MT5 requires generating a fresh one-time pairing code.
- **Reuse Detection & Explicit Logout:** Reusing a rotated refresh token immediately revokes all active sessions for that terminal and disconnects it. Removing the EA calls `POST /api/mt5/connect/logout` to revoke the active session server-side immediately.
- **Duplicate Execution Guard:** Every executed `commandId` is cached locally per MT5 login in `MQL5/Files/cabnexa_cmd_<login>.dat` (no secrets stored) to prevent duplicate `CTrade` orders across retries.
- **Server-Side Safety:** ALGONEX X enforces the immutable **2.0% combined open-risk ceiling**, **REAL Locked by default** (re-locked on every server boot), and durable **Emergency Stop** regardless of EA inputs.

---

## 5. Troubleshooting

| Symptom | Cause / Fix |
| --- | --- |
| `WebRequest failed err=4014` | URL is not allowlisted under **Tools → Options → Expert Advisors**. Match scheme (`https://`), host, and port exactly. |
| `HTTP 401` after pairing | Pairing code expired (10 min) or was already used. Generate a new code in ALGONEX X. |
| `Symbol 'XAUUSD' not available` | Your broker uses a suffix (e.g., `XAUUSDm` or `XAUUSD.raw`). Update `InpSymbols` to match Market Watch exactly. |
| `AutoTrading is disabled` | Enable the **Algo Trading** button on MT5's top toolbar and inside EA **Common** settings. |

---

## 6. Official MQL5 References
- [WebRequest](https://www.mql5.com/en/docs/network/webrequest)
- [CTrade Standard Library](https://www.mql5.com/en/docs/standardlibrary/tradeclasses/ctrade)
- [Account Information](https://www.mql5.com/en/docs/account)
- [CopyRates](https://www.mql5.com/en/docs/series/copyrates)
- [OrderCalcMargin](https://www.mql5.com/en/docs/trading/ordercalcmargin)
