//+------------------------------------------------------------------+
//|                                            CABNEXA_Connector.mq5 |
//|                     ALGONEX X Proprietary MT5 Broker Gateway EA    |
//|                                  Protocol Version: 1.0.0         |
//+------------------------------------------------------------------+
#property copyright "ALGONEX X Algorithmic Trading Platform"
#property link      "https://algonex-21df.onrender.com"
#property version   "1.00"
#property strict
#property description "Broker-independent MetaTrader 5 connector for the ALGONEX X Proprietary Gateway."
#property description "Uses official MT5 WebRequest HTTPS transport and CTrade execution APIs."
#property description "Does NOT request, store, or transmit broker or account passwords."

#include <Trade\Trade.mqh>

//--- Input Parameters
input string InpGatewayBaseUrl   = "https://YOUR_ALGONEX_HOST"; // ALGONEX X Gateway Base URL (allowlist in MT5 Options)
input string InpPairingCode      = "";                          // One-time Pairing Code (e.g. CABX-XXXX-XXXX)
input string InpSymbols          = "EURUSD,GBPUSD,XAUUSD";      // Comma-separated symbols to sync (must exist in Market Watch)
input int    InpHeartbeatSec     = 10;                          // Heartbeat interval (seconds)
input int    InpSyncSec          = 5;                           // Account/Positions/Orders/Deals sync interval (seconds)
input int    InpPollSec          = 2;                           // Command polling interval (seconds)
input int    InpCandleCount      = 500;                         // Initial/periodic candles per symbol/timeframe (10..500)
input string InpCandleTimeframes = "M1,M5,M15,M30,H1,H4,D1";    // Comma-separated timeframes to sync
input int    InpRequestTimeoutMs = 7000;                        // HTTP WebRequest timeout (ms)
input ulong  InpMagicNumber      = 26082026;                    // Magic number for ALGONEX X-managed orders
input int    InpSlippagePoints   = 20;                          // Max deviation in points
input bool   InpAllowAutoTrading = true;                        // Master EA safety switch (false = read-only telemetry)
input bool   InpVerboseLogging   = false;                       // Print verbose protocol diagnostics

//--- Constants
#define PROTOCOL_VERSION    "1.0.0"
#define CONNECTOR_VERSION   "1.0.0"
#define MAX_CMD_CACHE       200
#define TOKEN_REFRESH_LEAD         90      // Refresh access token 90s before expiry
#define MAX_BACKOFF_SEC            60
#define MAX_TRANSIENT_PAIR_RETRIES 5
#define CANDLE_BATCH_SIZE          2       // Max series per HTTP request (auto-drops to 1 for >250 bars)
#define CANDLE_SAFE_MAX_BYTES      200000  // Stay safely below 256 KB Express JSON limit
#define CANDLE_BATCH_INTERVAL_SEC  2       // Active sweep pacing (stays below 25 syncs / 10s limit)
#define CANDLE_RESYNC_INTERVAL_SEC 60      // Pause between completed full round-robin sweeps

//--- Runtime State
CTrade   g_trade;
string   g_terminalId          = "";
string   g_accountId           = "";
string   g_sessionId           = "";
string   g_accessToken         = "";
string   g_refreshToken        = "";
datetime g_accessExpiresAt     = 0;
bool     g_authenticated       = false;
bool     g_pairingAttempted    = false;
int      g_pairTransientRetries = 0;
bool     g_emergencyStop       = false;
int      g_consecutiveErrors   = 0;
datetime g_nextRetryAt         = 0;
datetime g_lastHeartbeat       = 0;
datetime g_lastSync            = 0;
datetime g_lastPoll            = 0;
datetime g_lastCandlesSync     = 0;
int      g_candleCursor         = 0;
int      g_candleBatchFailCount = 0;
datetime g_candleNextRetryAt    = 0;
datetime g_lastCandleBatchAt    = 0;
bool     g_candleCycleComplete  = false;
datetime g_candleCycleDoneAt    = 0;
string   g_lastRespContentType = "";
string   g_lastRespLocation    = "";
string   g_symbols[];
int      g_symbolCount         = 0;
string   g_timeframes[];
int      g_timeframeCount      = 0;
string   g_processedCmds[];
int      g_processedCmdCount   = 0;
string   g_cacheFileName       = "cabnexa_connector_cache.dat";
int      g_msgCounter          = 0;

//+------------------------------------------------------------------+
//| Utility: ISO-8601 UTC timestamp                                  |
//+------------------------------------------------------------------+
string GetUtcIsoString()
{
   datetime gmt = TimeGMT();
   MqlDateTime dt;
   TimeToStruct(gmt, dt);
   return StringFormat("%04d-%02d-%02dT%02d:%02d:%02d.000Z",
                       dt.year, dt.mon, dt.day, dt.hour, dt.min, dt.sec);
}

//+------------------------------------------------------------------+
//| Utility: Convert datetime (server time) to UTC ISO-8601          |
//+------------------------------------------------------------------+
int GetBrokerOffsetSec()
{
   return (int)(TimeCurrent() - TimeGMT());
}

string ServerTimeToUtcIso(datetime serverTime)
{
   if(serverTime <= 0)
      return "";
   datetime utc = serverTime - GetBrokerOffsetSec();
   MqlDateTime dt;
   TimeToStruct(utc, dt);
   return StringFormat("%04d-%02d-%02dT%02d:%02d:%02d.000Z",
                       dt.year, dt.mon, dt.day, dt.hour, dt.min, dt.sec);
}

//+------------------------------------------------------------------+
//| Utility: Generate unique messageId                               |
//+------------------------------------------------------------------+
string GenerateMessageId()
{
   g_msgCounter++;
   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   ulong ticks = GetMicrosecondCount();
   return StringFormat("mql-%I64d-%I64u-%d", login, ticks, g_msgCounter);
}

//+------------------------------------------------------------------+
//| Utility: JSON string escaping                                    |
//+------------------------------------------------------------------+
string JsonEscape(const string raw)
{
   string out = raw;
   StringReplace(out, "\\", "\\\\");
   StringReplace(out, "\"", "\\\"");
   StringReplace(out, "\r", "\\r");
   StringReplace(out, "\n", "\\n");
   StringReplace(out, "\t", "\\t");
   return out;
}

//+------------------------------------------------------------------+
//| Utility: Lightweight JSON readers (flat/keyed fields)            |
//+------------------------------------------------------------------+
string JsonGetString(const string json, const string key)
{
   string pattern = "\"" + key + "\":";
   int pos = StringFind(json, pattern);
   if(pos < 0)
   {
      pattern = "\"" + key + "\" :";
      pos = StringFind(json, pattern);
      if(pos < 0)
         return "";
   }
   int start = pos + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && (StringGetCharacter(json, start) == ' ' || StringGetCharacter(json, start) == '\t'))
      start++;
   if(start >= len || StringGetCharacter(json, start) != '"')
      return "";
   start++;
   string result = "";
   for(int i = start; i < len; i++)
   {
      ushort ch = StringGetCharacter(json, i);
      if(ch == '\\' && i + 1 < len)
      {
         ushort next = StringGetCharacter(json, i + 1);
         if(next == '"') { result += "\""; i++; continue; }
         if(next == '\\') { result += "\\"; i++; continue; }
         if(next == 'n') { result += "\n"; i++; continue; }
         if(next == 'r') { result += "\r"; i++; continue; }
         if(next == 't') { result += "\t"; i++; continue; }
      }
      if(ch == '"')
         break;
      result += ShortToString(ch);
   }
   return result;
}

double JsonGetDouble(const string json, const string key, double defaultValue = 0.0)
{
   string pattern = "\"" + key + "\":";
   int pos = StringFind(json, pattern);
   if(pos < 0)
   {
      pattern = "\"" + key + "\" :";
      pos = StringFind(json, pattern);
      if(pos < 0)
         return defaultValue;
   }
   int start = pos + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && (StringGetCharacter(json, start) == ' ' || StringGetCharacter(json, start) == '\t'))
      start++;
   if(start >= len)
      return defaultValue;
   if(StringSubstr(json, start, 4) == "null")
      return defaultValue;
   int end = start;
   while(end < len)
   {
      ushort ch = StringGetCharacter(json, end);
      if((ch >= '0' && ch <= '9') || ch == '-' || ch == '+' || ch == '.' || ch == 'e' || ch == 'E')
         end++;
      else
         break;
   }
   if(end == start)
      return defaultValue;
   return StringToDouble(StringSubstr(json, start, end - start));
}

// Precision-safe 64-bit unsigned integer parser (accepts JSON string or number)
ulong JsonGetUlong(const string json, const string key, ulong defaultValue = 0)
{
   string strVal = JsonGetString(json, key);
   if(StringLen(strVal) > 0)
   {
      long parsed = StringToInteger(strVal);
      return parsed > 0 ? (ulong)parsed : defaultValue;
   }
   string pattern = "\"" + key + "\":";
   int pos = StringFind(json, pattern);
   if(pos < 0)
   {
      pattern = "\"" + key + "\" :";
      pos = StringFind(json, pattern);
      if(pos < 0)
         return defaultValue;
   }
   int start = pos + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && (StringGetCharacter(json, start) == ' ' || StringGetCharacter(json, start) == '\t'))
      start++;
   int end = start;
   while(end < len)
   {
      ushort ch = StringGetCharacter(json, end);
      if(ch >= '0' && ch <= '9')
         end++;
      else
         break;
   }
   if(end == start)
      return defaultValue;
   long parsedNum = StringToInteger(StringSubstr(json, start, end - start));
   return parsedNum > 0 ? (ulong)parsedNum : defaultValue;
}

bool JsonGetBool(const string json, const string key, bool defaultValue = false)
{
   string pattern = "\"" + key + "\":";
   int pos = StringFind(json, pattern);
   if(pos < 0)
   {
      pattern = "\"" + key + "\" :";
      pos = StringFind(json, pattern);
      if(pos < 0)
         return defaultValue;
   }
   int start = pos + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && (StringGetCharacter(json, start) == ' ' || StringGetCharacter(json, start) == '\t'))
      start++;
   if(StringSubstr(json, start, 4) == "true")
      return true;
   if(StringSubstr(json, start, 5) == "false")
      return false;
   return defaultValue;
}

//+------------------------------------------------------------------+
//| Utility: Map MT5 trade mode to ALGONEX X accountMode               |
//+------------------------------------------------------------------+
string GetAccountModeString()
{
   long mode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   if(mode == ACCOUNT_TRADE_MODE_REAL)    return "REAL";
   if(mode == ACCOUNT_TRADE_MODE_CONTEST) return "CONTEST";
   return "DEMO";
}

//+------------------------------------------------------------------+
//| Utility: Map Timeframe string to ENUM_TIMEFRAMES                 |
//+------------------------------------------------------------------+
ENUM_TIMEFRAMES ParseTimeframe(const string tf)
{
   if(tf == "M1")  return PERIOD_M1;
   if(tf == "M5")  return PERIOD_M5;
   if(tf == "M15") return PERIOD_M15;
   if(tf == "M30") return PERIOD_M30;
   if(tf == "H1")  return PERIOD_H1;
   if(tf == "H4")  return PERIOD_H4;
   if(tf == "D1")  return PERIOD_D1;
   if(tf == "W1")  return PERIOD_W1;
   if(tf == "MN1") return PERIOD_MN1;
   return PERIOD_M15;
}

//+------------------------------------------------------------------+
//| Utility: Base URL normalization (strip trailing slash)           |
//+------------------------------------------------------------------+
string NormalizeBaseUrl(const string raw)
{
   string url = raw;
   StringTrimLeft(url);
   StringTrimRight(url);
   while(StringLen(url) > 0 && StringSubstr(url, StringLen(url) - 1, 1) == "/")
      url = StringSubstr(url, 0, StringLen(url) - 1);
   return url;
}

//+------------------------------------------------------------------+
//| Utility: Build Protocol v1.0.0 envelope                          |
//+------------------------------------------------------------------+
string BuildEnvelope(const string msgType, const string payloadJson, const string correlationId = "")
{
   string corr = (StringLen(correlationId) > 0) ? ("\"" + JsonEscape(correlationId) + "\"") : "null";
   string header = StringFormat(
      "{\"protocolVersion\":\"%s\",\"messageId\":\"%s\",\"type\":\"%s\","
      "\"sessionId\":\"%s\",\"terminalId\":\"%s\",\"accountId\":\"%s\","
      "\"timestampUtc\":\"%s\",\"correlationId\":%s,\"payload\":",
      PROTOCOL_VERSION,
      JsonEscape(GenerateMessageId()),
      JsonEscape(msgType),
      JsonEscape(g_sessionId),
      JsonEscape(g_terminalId),
      JsonEscape(g_accountId),
      GetUtcIsoString(),
      corr
   );
   return header + payloadJson + "}";
}

//+------------------------------------------------------------------+
//| Utility: Extract safe header metadata (never cookies/tokens)     |
//+------------------------------------------------------------------+
string GetHeaderValueSafe(const string rawHeaders, const string headerName)
{
   string lowerHeaders = rawHeaders;
   string lowerKey = headerName + ":";
   StringToLower(lowerHeaders);
   StringToLower(lowerKey);
   int pos = StringFind(lowerHeaders, lowerKey);
   if(pos < 0)
      return "";
   int start = pos + StringLen(lowerKey);
   int end = StringFind(rawHeaders, "\n", start);
   string value = (end >= 0) ? StringSubstr(rawHeaders, start, end - start) : StringSubstr(rawHeaders, start);
   StringReplace(value, "\r", "");
   StringTrimLeft(value);
   StringTrimRight(value);
   return value;
}

string SanitizeDiagContentType(const string rawCt)
{
   string ct = rawCt;
   int semi = StringFind(ct, ";");
   if(semi >= 0) ct = StringSubstr(ct, 0, semi);
   StringTrimLeft(ct);
   StringTrimRight(ct);
   StringToLower(ct);
   if(StringLen(ct) > 48) ct = StringSubstr(ct, 0, 48);
   return StringLen(ct) > 0 ? ct : "unknown";
}

string SanitizeDiagLocation(const string rawLoc)
{
   string loc = rawLoc;
   int q = StringFind(loc, "?");
   if(q >= 0) loc = StringSubstr(loc, 0, q);
   int h = StringFind(loc, "#");
   if(h >= 0) loc = StringSubstr(loc, 0, h);
   StringTrimLeft(loc);
   StringTrimRight(loc);
   if(StringLen(loc) > 80) loc = StringSubstr(loc, 0, 80);
   return loc;
}

bool ResponseLooksLikeHtml(const string contentType, const string body)
{
   if(StringFind(contentType, "text/html") >= 0)
      return true;
   string head = StringSubstr(body, 0, 96);
   StringTrimLeft(head);
   StringToLower(head);
   return (StringFind(head, "<!doctype html") == 0 || StringFind(head, "<html") == 0);
}

bool IsCookieCheckResponse(const string locationPath, const string body)
{
   string locLower = locationPath;
   StringToLower(locLower);
   if(StringFind(locLower, "__cookie_check") >= 0)
      return true;
   string head = StringSubstr(body, 0, 512);
   StringToLower(head);
   return (StringFind(head, "__cookie_check") >= 0);
}

bool IsDefinitivePairingRejection(int httpStatus, const string errCode)
{
   if(errCode == "INVALID_PAIRING_CODE" || errCode == "PAIRING_USED" || errCode == "PAIRING_EXPIRED")
      return true;
   if(httpStatus == 400 && StringLen(errCode) > 0)
      return true;
   return false;
}

//+------------------------------------------------------------------+
//| Utility: HTTP JSON request via official MQL5 WebRequest          |
//+------------------------------------------------------------------+
int HttpPostJson(const string path, const string body, bool useAuth, string &responseText)
{
   g_lastRespContentType = "unknown";
   g_lastRespLocation    = "";

   string baseUrl = NormalizeBaseUrl(InpGatewayBaseUrl);
   string url = baseUrl + path;
   string headers = "Content-Type: application/json\r\nAccept: application/json\r\n";
   if(useAuth && StringLen(g_accessToken) > 0)
      headers += "Authorization: Bearer " + g_accessToken + "\r\n";

   char postData[];
   int bodyLen = StringToCharArray(body, postData, 0, WHOLE_ARRAY, CP_UTF8);
   if(bodyLen > 0)
      ArrayResize(postData, bodyLen - 1); // Strip trailing null terminator

   char result[];
   string responseHeaders = "";
   ResetLastError();
   int status = WebRequest("POST", url, headers, InpRequestTimeoutMs, postData, result, responseHeaders);
   if(status == -1)
   {
      int err = GetLastError();
      PrintFormat("[ALGONEX X] WebRequest failed (path=%s, err=%d). Verify gateway origin is allowlisted under Tools->Options->Expert Advisors.", path, err);
      responseText = "";
      return -1;
   }

   g_lastRespContentType = SanitizeDiagContentType(GetHeaderValueSafe(responseHeaders, "Content-Type"));
   g_lastRespLocation    = SanitizeDiagLocation(GetHeaderValueSafe(responseHeaders, "Location"));
   responseText = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   if(InpVerboseLogging)
      PrintFormat("[ALGONEX X] POST %s -> HTTP %d (contentType=%s, bytes=%d)", path, status, g_lastRespContentType, StringLen(responseText));
   return status;
}

//+------------------------------------------------------------------+
//| Utility: Duplicate command cache (persisted in MQL5/Files)       |
//+------------------------------------------------------------------+
void LoadProcessedCommands()
{
   g_processedCmdCount = 0;
   ArrayResize(g_processedCmds, 0);
   if(!FileIsExist(g_cacheFileName))
      return;
   int handle = FileOpen(g_cacheFileName, FILE_READ | FILE_TXT | FILE_ANSI);
   if(handle == INVALID_HANDLE)
      return;
   while(!FileIsEnding(handle) && g_processedCmdCount < MAX_CMD_CACHE)
   {
      string line = FileReadString(handle);
      StringTrimLeft(line);
      StringTrimRight(line);
      if(StringLen(line) > 0)
      {
         ArrayResize(g_processedCmds, g_processedCmdCount + 1);
         g_processedCmds[g_processedCmdCount] = line;
         g_processedCmdCount++;
      }
   }
   FileClose(handle);
}

void SaveProcessedCommands()
{
   int handle = FileOpen(g_cacheFileName, FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(handle == INVALID_HANDLE)
      return;
   for(int i = 0; i < g_processedCmdCount; i++)
      FileWriteString(handle, g_processedCmds[i] + "\n");
   FileClose(handle);
}

bool HasProcessedCommand(const string commandId)
{
   for(int i = 0; i < g_processedCmdCount; i++)
      if(g_processedCmds[i] == commandId)
         return true;
   return false;
}

void MarkCommandProcessed(const string commandId)
{
   if(StringLen(commandId) == 0 || HasProcessedCommand(commandId))
      return;
   if(g_processedCmdCount >= MAX_CMD_CACHE)
   {
      for(int i = 1; i < g_processedCmdCount; i++)
         g_processedCmds[i - 1] = g_processedCmds[i];
      g_processedCmds[g_processedCmdCount - 1] = commandId;
   }
   else
   {
      ArrayResize(g_processedCmds, g_processedCmdCount + 1);
      g_processedCmds[g_processedCmdCount] = commandId;
      g_processedCmdCount++;
   }
   SaveProcessedCommands();
}

//+------------------------------------------------------------------+
//| Security: Zero persistent token storage (memory-only lifecycle)  |
//| Overwrites and deletes any legacy plaintext cabnexa_trm_*.dat    |
//| file from prior connector versions.                              |
//+------------------------------------------------------------------+
void WipeLegacyTokenFile()
{
   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   string legacyFile = StringFormat("cabnexa_trm_%I64d.dat", login);
   if(!FileIsExist(legacyFile))
      return;
   int h = FileOpen(legacyFile, FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h != INVALID_HANDLE)
   {
      FileWriteString(h, "00000000000000000000000000000000\n");
      FileClose(h);
   }
   if(FileDelete(legacyFile))
      Print("[ALGONEX X] Removed legacy local terminal state file. Sessions are now strictly memory-only.");
}

void ClearSessionMemory()
{
   g_accessToken     = "";
   g_refreshToken    = "";
   g_sessionId       = "";
   g_accessExpiresAt = 0;
   g_authenticated   = false;
}

void LogoutSession()
{
   if(StringLen(g_accessToken) > 0)
   {
      string resp = "";
      HttpPostJson("/api/mt5/connect/logout", "{}", true, resp);
   }
   ClearSessionMemory();
}

//+------------------------------------------------------------------+
//| Symbol list parsing                                              |
//+------------------------------------------------------------------+
void ParseSymbolsList()
{
   g_symbolCount = 0;
   ArrayResize(g_symbols, 0);
   string parts[];
   int count = StringSplit(InpSymbols, ',', parts);
   for(int i = 0; i < count; i++)
   {
      string sym = parts[i];
      StringTrimLeft(sym);
      StringTrimRight(sym);
      if(StringLen(sym) == 0)
         continue;
      if(SymbolSelect(sym, true))
      {
         ArrayResize(g_symbols, g_symbolCount + 1);
         g_symbols[g_symbolCount] = sym;
         g_symbolCount++;
      }
      else
      {
         PrintFormat("[ALGONEX X] Warning: Symbol '%s' not available on this broker.", sym);
      }
   }
}

void ParseTimeframesList()
{
   g_timeframeCount = 0;
   ArrayResize(g_timeframes, 0);
   string parts[];
   int count = StringSplit(InpCandleTimeframes, ',', parts);
   for(int i = 0; i < count; i++)
   {
      string tf = parts[i];
      StringTrimLeft(tf);
      StringTrimRight(tf);
      StringToUpper(tf);
      if(tf == "M1" || tf == "M5" || tf == "M15" || tf == "M30" || tf == "H1" || tf == "H4" || tf == "D1" || tf == "W1" || tf == "MN1")
      {
         ArrayResize(g_timeframes, g_timeframeCount + 1);
         g_timeframes[g_timeframeCount] = tf;
         g_timeframeCount++;
      }
   }
   if(g_timeframeCount == 0)
   {
      ArrayResize(g_timeframes, 1);
      g_timeframes[0] = "M15";
      g_timeframeCount = 1;
   }
}

//+------------------------------------------------------------------+
//| Step 1: Register terminal using one-time pairing code            |
//+------------------------------------------------------------------+
bool RegisterWithPairingCode()
{
   string pairingCode = InpPairingCode;
   StringTrimLeft(pairingCode);
   StringTrimRight(pairingCode);

   if(StringLen(pairingCode) < 6)
   {
      g_pairingAttempted = true;
      Print("[ALGONEX X] Missing or too-short InpPairingCode. Generate a pairing code in ALGONEX X -> Broker Connections and re-attach EA.");
      return false;
   }

   if(g_pairingAttempted)
      return false;

   string payload = StringFormat(
      "{\"pairingCode\":\"%s\",\"broker\":\"%s\",\"server\":\"%s\",\"login\":\"%I64d\","
      "\"accountMode\":\"%s\",\"currency\":\"%s\",\"leverage\":%I64d,"
      "\"terminalCompany\":\"%s\",\"terminalBuild\":%I64d,\"connectorVersion\":\"%s\","
      "\"protocolVersion\":\"%s\"}",
      JsonEscape(pairingCode),
      JsonEscape(AccountInfoString(ACCOUNT_COMPANY)),
      JsonEscape(AccountInfoString(ACCOUNT_SERVER)),
      AccountInfoInteger(ACCOUNT_LOGIN),
      GetAccountModeString(),
      JsonEscape(AccountInfoString(ACCOUNT_CURRENCY)),
      AccountInfoInteger(ACCOUNT_LEVERAGE),
      JsonEscape(TerminalInfoString(TERMINAL_COMPANY)),
      TerminalInfoInteger(TERMINAL_BUILD),
      CONNECTOR_VERSION,
      PROTOCOL_VERSION
   );

   string resp = "";
   int status = HttpPostJson("/api/mt5/connect/register", payload, false, resp);
   if(status == -1)
   {
      g_pairTransientRetries++;
      if(g_pairTransientRetries >= MAX_TRANSIENT_PAIR_RETRIES)
      {
         g_pairingAttempted = true;
         PrintFormat("[ALGONEX X] Registration stopped after %d network failures. Verify InpGatewayBaseUrl and MT5 WebRequest allowlist, then re-attach EA.",
                     g_pairTransientRetries);
      }
      else
      {
         PrintFormat("[ALGONEX X] Transient network failure during registration (attempt %d/%d); retrying with backoff.",
                     g_pairTransientRetries, MAX_TRANSIENT_PAIR_RETRIES);
      }
      ClearSessionMemory();
      return false;
   }

   bool isRedirect    = (status >= 300 && status < 400);
   bool isHtml        = ResponseLooksLikeHtml(g_lastRespContentType, resp);
   bool isCookieCheck = IsCookieCheckResponse(g_lastRespLocation, resp);

   if(status < 200 || status >= 300)
   {
      string errCode = JsonGetString(resp, "code");
      if(IsDefinitivePairingRejection(status, errCode))
      {
         g_pairingAttempted = true;
         PrintFormat("[ALGONEX X] Registration rejected (HTTP %d, contentType=%s, code=%s). Generate a new pairing code and re-attach EA.",
                     status, g_lastRespContentType, errCode);
      }
      else if(isRedirect || isCookieCheck || isHtml || status == 405)
      {
         g_pairingAttempted = true;
         PrintFormat("[ALGONEX X] Registration blocked by redirect or HTML proxy (HTTP %d, contentType=%s, cookieCheck=%s, location=%s). Use a direct ALGONEX X server URL without a cookie-check proxy (e.g., localhost:3000 or direct HTTPS host).",
                     status, g_lastRespContentType,
                     isCookieCheck ? "true" : "false",
                     StringLen(g_lastRespLocation) > 0 ? g_lastRespLocation : "none");
      }
      else
      {
         if(StringLen(errCode) == 0) errCode = "HTTP_ERROR";
         g_pairTransientRetries++;
         if(g_pairTransientRetries >= MAX_TRANSIENT_PAIR_RETRIES)
         {
            g_pairingAttempted = true;
            PrintFormat("[ALGONEX X] Registration stopped after %d server failures (HTTP %d, contentType=%s, code=%s). Check gateway availability and re-attach EA.",
                        g_pairTransientRetries, status, g_lastRespContentType, errCode);
         }
         else
         {
            PrintFormat("[ALGONEX X] Transient registration error (HTTP %d, contentType=%s, code=%s, attempt %d/%d); retrying with backoff.",
                        status, g_lastRespContentType, errCode, g_pairTransientRetries, MAX_TRANSIENT_PAIR_RETRIES);
         }
      }
      ClearSessionMemory();
      return false;
   }

   if(isHtml || isCookieCheck)
   {
      g_pairingAttempted = true;
      PrintFormat("[ALGONEX X] Registration received HTML/cookie-check instead of JSON (HTTP %d, contentType=%s, cookieCheck=%s). Use a direct ALGONEX X server URL without a cookie-check proxy.",
                  status, g_lastRespContentType, isCookieCheck ? "true" : "false");
      ClearSessionMemory();
      return false;
   }

   g_terminalId   = JsonGetString(resp, "terminalId");
   g_accountId    = JsonGetString(resp, "accountId");
   g_sessionId    = JsonGetString(resp, "sessionId");
   g_accessToken  = JsonGetString(resp, "accessToken");
   g_refreshToken = JsonGetString(resp, "refreshToken");
   double ttlSec  = JsonGetDouble(resp, "expiresInSec", 900);
   g_accessExpiresAt = TimeGMT() + (int)ttlSec;
   g_authenticated = (StringLen(g_accessToken) > 0 && StringLen(g_terminalId) > 0);

   if(g_authenticated)
   {
      g_pairTransientRetries = 0;
      g_pairingAttempted = true; // Pairing code consumed; never reuse it
      RecordSuccess();
      // Tokens remain strictly in RAM — never written to disk
      PrintFormat("[ALGONEX X] Registered terminal=%s account=%s mode=%s broker=%s (memory-only session).",
                  g_terminalId, g_accountId, GetAccountModeString(), AccountInfoString(ACCOUNT_COMPANY));
   }
   else
   {
      g_pairTransientRetries++;
      bool lockNow = (g_pairTransientRetries >= MAX_TRANSIENT_PAIR_RETRIES);
      if(lockNow) g_pairingAttempted = true;
      PrintFormat("[ALGONEX X] Registration returned invalid JSON or missing session fields (HTTP %d, contentType=%s, attempt %d/%d)%s.",
                  status, g_lastRespContentType, g_pairTransientRetries, MAX_TRANSIENT_PAIR_RETRIES,
                  lockNow ? "; stopping retries" : "; retrying with backoff");
      ClearSessionMemory();
   }
   return g_authenticated;
}

//+------------------------------------------------------------------+
//| Step 2: Refresh short-lived access token via rotated refresh     |
//+------------------------------------------------------------------+
bool RefreshSessionToken()
{
   if(StringLen(g_terminalId) == 0 || StringLen(g_refreshToken) == 0)
      return false;

   string payload = StringFormat(
      "{\"terminalId\":\"%s\",\"refreshToken\":\"%s\",\"accountMode\":\"%s\"}",
      JsonEscape(g_terminalId),
      JsonEscape(g_refreshToken),
      GetAccountModeString()
   );

   string resp = "";
   int status = HttpPostJson("/api/mt5/connect/refresh", payload, false, resp);
   if(status < 200 || status >= 300)
   {
      string errCode = JsonGetString(resp, "code");
      if(StringLen(errCode) == 0) errCode = "HTTP_ERROR";
      PrintFormat("[ALGONEX X] Token refresh failed (HTTP %d, contentType=%s, code=%s). Clearing session; re-pairing required.",
                  status, g_lastRespContentType, errCode);
      ClearSessionMemory();
      return false;
   }

   if(ResponseLooksLikeHtml(g_lastRespContentType, resp) || IsCookieCheckResponse(g_lastRespLocation, resp))
   {
      PrintFormat("[ALGONEX X] Token refresh received HTML/cookie-check instead of JSON (HTTP %d, contentType=%s). Clearing session; re-pairing required.",
                  status, g_lastRespContentType);
      ClearSessionMemory();
      return false;
   }

   g_sessionId    = JsonGetString(resp, "sessionId");
   g_accessToken  = JsonGetString(resp, "accessToken");
   g_refreshToken = JsonGetString(resp, "refreshToken");
   double ttlSec  = JsonGetDouble(resp, "expiresInSec", 900);
   g_accessExpiresAt = TimeGMT() + (int)ttlSec;
   g_emergencyStop = JsonGetBool(resp, "emergencyStop", g_emergencyStop);
   g_authenticated = (StringLen(g_accessToken) > 0);
   if(!g_authenticated)
   {
      PrintFormat("[ALGONEX X] Token refresh returned invalid JSON or missing accessToken (HTTP %d, contentType=%s). Clearing session.",
                  status, g_lastRespContentType);
      ClearSessionMemory();
   }
   return g_authenticated;
}

//+------------------------------------------------------------------+
//| Backoff handler                                                  |
//+------------------------------------------------------------------+
void RecordFailure()
{
   g_consecutiveErrors++;
   int waitSec = (int)MathMin(MAX_BACKOFF_SEC, MathPow(2, MathMin(6, g_consecutiveErrors)));
   g_nextRetryAt = TimeGMT() + waitSec;
}

void RecordSuccess()
{
   g_consecutiveErrors = 0;
   g_nextRetryAt = 0;
}

//+------------------------------------------------------------------+
//| Heartbeat                                                        |
//+------------------------------------------------------------------+
bool SendHeartbeat()
{
   string payload = StringFormat(
      "{\"broker\":\"%s\",\"server\":\"%s\",\"accountMode\":\"%s\","
      "\"terminalConnected\":%s,\"tradeAllowed\":%s,\"pingMs\":%I64d,"
      "\"brokerOffsetSec\":%d,\"connectorVersion\":\"%s\"}",
      JsonEscape(AccountInfoString(ACCOUNT_COMPANY)),
      JsonEscape(AccountInfoString(ACCOUNT_SERVER)),
      GetAccountModeString(),
      TerminalInfoInteger(TERMINAL_CONNECTED) ? "true" : "false",
      (TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) && MQLInfoInteger(MQL_TRADE_ALLOWED) && InpAllowAutoTrading) ? "true" : "false",
      TerminalInfoInteger(TERMINAL_PING_LAST) / 1000,
      GetBrokerOffsetSec(),
      CONNECTOR_VERSION
   );
   string env = BuildEnvelope("terminal.heartbeat", payload);
   string resp = "";
   int status = HttpPostJson("/api/mt5/connector/heartbeat", env, true, resp);
   if(status == 401)
   {
      ClearSessionMemory();
      return false;
   }
   if(status < 200 || status >= 300)
   {
      RecordFailure();
      return false;
   }
   g_emergencyStop = JsonGetBool(resp, "emergencyStop", g_emergencyStop);
   RecordSuccess();
   return true;
}

//+------------------------------------------------------------------+
//| Build JSON snapshot arrays                                       |
//+------------------------------------------------------------------+
string BuildAccountJson()
{
   return StringFormat(
      "{\"login\":\"%I64d\",\"broker\":\"%s\",\"server\":\"%s\",\"accountMode\":\"%s\","
      "\"currency\":\"%s\",\"leverage\":%I64d,\"balance\":%.2f,\"equity\":%.2f,"
      "\"margin\":%.2f,\"freeMargin\":%.2f,\"marginLevel\":%.2f,\"profit\":%.2f,"
      "\"tradeAllowed\":%s,\"brokerOffsetSec\":%d}",
      AccountInfoInteger(ACCOUNT_LOGIN),
      JsonEscape(AccountInfoString(ACCOUNT_COMPANY)),
      JsonEscape(AccountInfoString(ACCOUNT_SERVER)),
      GetAccountModeString(),
      JsonEscape(AccountInfoString(ACCOUNT_CURRENCY)),
      AccountInfoInteger(ACCOUNT_LEVERAGE),
      AccountInfoDouble(ACCOUNT_BALANCE),
      AccountInfoDouble(ACCOUNT_EQUITY),
      AccountInfoDouble(ACCOUNT_MARGIN),
      AccountInfoDouble(ACCOUNT_MARGIN_FREE),
      AccountInfoDouble(ACCOUNT_MARGIN_LEVEL),
      AccountInfoDouble(ACCOUNT_PROFIT),
      (AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) && TerminalInfoInteger(TERMINAL_TRADE_ALLOWED)) ? "true" : "false",
      GetBrokerOffsetSec()
   );
}

string BuildSymbolsJson()
{
   string arr = "[";
   int written = 0;
   for(int i = 0; i < g_symbolCount; i++)
   {
      string sym = g_symbols[i];
      double point = SymbolInfoDouble(sym, SYMBOL_POINT);
      double tickSize = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);
      double contractSize = SymbolInfoDouble(sym, SYMBOL_TRADE_CONTRACT_SIZE);
      double volMin = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
      double volMax = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
      double volStep = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
      if(point <= 0 || tickSize <= 0 || contractSize <= 0 || volMin <= 0 || volMax <= 0 || volStep <= 0)
      {
         if(InpVerboseLogging)
            PrintFormat("[ALGONEX X] Skipping unready symbol spec for %s (broker spec not yet loaded).", sym);
         continue;
      }
      MqlTick tick;
      SymbolInfoTick(sym, tick);
      int digits = (int)MathMax((long)0, SymbolInfoInteger(sym, SYMBOL_DIGITS));
      long stopsLv = MathMax((long)0, SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL));
      long spreadVal = MathMax((long)0, SymbolInfoInteger(sym, SYMBOL_SPREAD));
      string item = StringFormat(
         "{\"symbol\":\"%s\",\"digits\":%d,\"point\":%.10f,\"tickSize\":%.10f,"
         "\"tickValue\":%.6f,\"contractSize\":%.2f,\"volumeMin\":%.4f,\"volumeMax\":%.4f,"
         "\"volumeStep\":%.4f,\"stopsLevel\":%I64d,\"spread\":%I64d,"
         "\"bid\":%.*f,\"ask\":%.*f,\"last\":%.*f,\"tickTimeUtc\":\"%s\"}",
         JsonEscape(sym), digits,
         point,
         tickSize,
         MathMax(0.0, SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_VALUE)),
         contractSize,
         volMin,
         volMax,
         volStep,
         stopsLv,
         spreadVal,
         digits, MathMax(0.0, tick.bid), digits, MathMax(0.0, tick.ask), digits, MathMax(0.0, tick.last),
         ServerTimeToUtcIso((datetime)tick.time)
      );
      if(written > 0) arr += ",";
      arr += item;
      written++;
   }
   arr += "]";
   return arr;
}

string BuildPositionsJson()
{
   string arr = "[";
   int total = PositionsTotal();
   int written = 0;
   for(int i = 0; i < total; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      string sym = PositionGetString(POSITION_SYMBOL);
      int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      string side = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY) ? "BUY" : "SELL";
      string item = StringFormat(
         "{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"side\":\"%s\",\"volume\":%.4f,"
         "\"openPrice\":%.*f,\"currentPrice\":%.*f,\"stopLoss\":%.*f,\"takeProfit\":%.*f,"
         "\"profit\":%.2f,\"swap\":%.2f,\"commission\":0,\"magic\":%I64d,"
         "\"comment\":\"%s\",\"openTimeUtc\":\"%s\"}",
         ticket, JsonEscape(sym), side,
         PositionGetDouble(POSITION_VOLUME),
         digits, PositionGetDouble(POSITION_PRICE_OPEN),
         digits, PositionGetDouble(POSITION_PRICE_CURRENT),
         digits, PositionGetDouble(POSITION_SL),
         digits, PositionGetDouble(POSITION_TP),
         PositionGetDouble(POSITION_PROFIT),
         PositionGetDouble(POSITION_SWAP),
         PositionGetInteger(POSITION_MAGIC),
         JsonEscape(PositionGetString(POSITION_COMMENT)),
         ServerTimeToUtcIso((datetime)PositionGetInteger(POSITION_TIME))
      );
      if(written > 0) arr += ",";
      arr += item;
      written++;
   }
   arr += "]";
   return arr;
}

string BuildOrdersJson()
{
   string arr = "[";
   int total = OrdersTotal();
   int written = 0;
   for(int i = 0; i < total; i++)
   {
      ulong ticket = OrderGetTicket(i);
      if(ticket == 0) continue;
      string sym = OrderGetString(ORDER_SYMBOL);
      int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      long otype = OrderGetInteger(ORDER_TYPE);
      string typeStr = EnumToString((ENUM_ORDER_TYPE)otype);
      string item = StringFormat(
         "{\"ticket\":\"%I64u\",\"symbol\":\"%s\",\"orderType\":\"%s\",\"volume\":%.4f,"
         "\"openPrice\":%.*f,\"stopLoss\":%.*f,\"takeProfit\":%.*f,"
         "\"state\":\"%s\",\"magic\":%I64d,\"comment\":\"%s\",\"setupTimeUtc\":\"%s\"}",
         ticket, JsonEscape(sym), JsonEscape(typeStr),
         OrderGetDouble(ORDER_VOLUME_CURRENT),
         digits, OrderGetDouble(ORDER_PRICE_OPEN),
         digits, OrderGetDouble(ORDER_SL),
         digits, OrderGetDouble(ORDER_TP),
         JsonEscape(EnumToString((ENUM_ORDER_STATE)OrderGetInteger(ORDER_STATE))),
         OrderGetInteger(ORDER_MAGIC),
         JsonEscape(OrderGetString(ORDER_COMMENT)),
         ServerTimeToUtcIso((datetime)OrderGetInteger(ORDER_TIME_SETUP))
      );
      if(written > 0) arr += ",";
      arr += item;
      written++;
   }
   arr += "]";
   return arr;
}

string BuildDealsJson()
{
   datetime toTime = TimeCurrent() + 60;
   datetime fromTime = TimeCurrent() - 7 * 86400; // Last 7 days
   if(!HistorySelect(fromTime, toTime))
      return "[]";
   string arr = "[";
   int total = HistoryDealsTotal();
   int startIdx = MathMax(0, total - 100);
   int written = 0;
   for(int i = startIdx; i < total; i++)
   {
      ulong ticket = HistoryDealGetTicket(i);
      if(ticket == 0) continue;
      string sym = HistoryDealGetString(ticket, DEAL_SYMBOL);
      int digits = StringLen(sym) > 0 ? (int)SymbolInfoInteger(sym, SYMBOL_DIGITS) : 2;
      string item = StringFormat(
         "{\"ticket\":\"%I64u\",\"orderTicket\":\"%I64u\",\"symbol\":\"%s\","
         "\"dealType\":\"%s\",\"entry\":\"%s\",\"volume\":%.4f,\"price\":%.*f,"
         "\"profit\":%.2f,\"commission\":%.2f,\"swap\":%.2f,\"magic\":%I64d,"
         "\"comment\":\"%s\",\"timeUtc\":\"%s\"}",
         ticket,
         HistoryDealGetInteger(ticket, DEAL_ORDER),
         JsonEscape(sym),
         JsonEscape(EnumToString((ENUM_DEAL_TYPE)HistoryDealGetInteger(ticket, DEAL_TYPE))),
         JsonEscape(EnumToString((ENUM_DEAL_ENTRY)HistoryDealGetInteger(ticket, DEAL_ENTRY))),
         HistoryDealGetDouble(ticket, DEAL_VOLUME),
         digits, HistoryDealGetDouble(ticket, DEAL_PRICE),
         HistoryDealGetDouble(ticket, DEAL_PROFIT),
         HistoryDealGetDouble(ticket, DEAL_COMMISSION),
         HistoryDealGetDouble(ticket, DEAL_SWAP),
         HistoryDealGetInteger(ticket, DEAL_MAGIC),
         JsonEscape(HistoryDealGetString(ticket, DEAL_COMMENT)),
         ServerTimeToUtcIso((datetime)HistoryDealGetInteger(ticket, DEAL_TIME))
      );
      if(written > 0) arr += ",";
      arr += item;
      written++;
   }
   arr += "]";
   return arr;
}

string BuildCandlesJsonForSymbol(const string sym, const string tfStr, int count)
{
   int safeCount = MathMax(10, MathMin(500, count));
   ENUM_TIMEFRAMES tf = ParseTimeframe(tfStr);
   MqlRates rates[];
   ArraySetAsSeries(rates, false);
   int copied = CopyRates(sym, tf, 0, safeCount, rates);
   if(copied <= 0)
      return "";
   int digits = (int)MathMax((long)0, SymbolInfoInteger(sym, SYMBOL_DIGITS));
   string arr = "[";
   int written = 0;
   for(int i = 0; i < copied; i++)
   {
      if(rates[i].open <= 0 || rates[i].high <= 0 || rates[i].low <= 0 || rates[i].close <= 0)
         continue;
      if(written > 0) arr += ",";
      arr += StringFormat(
         "{\"timeUtc\":\"%s\",\"open\":%.*f,\"high\":%.*f,\"low\":%.*f,\"close\":%.*f,\"volume\":%I64d}",
         ServerTimeToUtcIso(rates[i].time),
         digits, rates[i].open,
         digits, rates[i].high,
         digits, rates[i].low,
         digits, rates[i].close,
         MathMax((long)0, rates[i].tick_volume)
      );
      written++;
   }
   arr += "]";
   if(written == 0)
      return "";
   return StringFormat("{\"symbol\":\"%s\",\"timeframe\":\"%s\",\"brokerOffsetSec\":%d,\"candles\":%s}",
                       JsonEscape(sym), JsonEscape(tfStr), GetBrokerOffsetSec(), arr);
}

//+------------------------------------------------------------------+
//| Candle batching helpers (stays safely under 256 KB limit)        |
//+------------------------------------------------------------------+
void ResetCandleSyncState()
{
   g_candleCursor         = 0;
   g_candleBatchFailCount = 0;
   g_candleNextRetryAt    = 0;
   g_lastCandleBatchAt    = 0;
   g_candleCycleComplete  = false;
   g_candleCycleDoneAt    = 0;
}

int GetCandlePairCount()
{
   return g_symbolCount * g_timeframeCount;
}

int GetCandleBatchSize()
{
   int safeCount = MathMax(10, MathMin(500, InpCandleCount));
   return (safeCount > 250) ? 1 : CANDLE_BATCH_SIZE;
}

string BuildCandleBatchPayload(int startCursor, int maxSeries, int &slotsConsumed, int &seriesWritten)
{
   int totalPairs = GetCandlePairCount();
   slotsConsumed = 0;
   seriesWritten = 0;
   if(totalPairs <= 0 || startCursor >= totalPairs)
      return "[]";

   string arr = "[";
   int target = MathMax(1, maxSeries);
   while(slotsConsumed < target && (startCursor + slotsConsumed) < totalPairs)
   {
      int idx = startCursor + slotsConsumed;
      int symIdx = idx / g_timeframeCount;
      int tfIdx  = idx % g_timeframeCount;
      string series = BuildCandlesJsonForSymbol(g_symbols[symIdx], g_timeframes[tfIdx], InpCandleCount);
      slotsConsumed++;
      if(StringLen(series) > 0)
      {
         if(seriesWritten > 0) arr += ",";
         arr += series;
         seriesWritten++;
      }
   }
   arr += "]";
   return arr;
}

string BuildSyncEnvelopeWithCandles(const string acctJson, const string symsJson,
                                    const string posJson, const string ordJson,
                                    const string dealsJson, const string candlesPayload)
{
   string payload = "{\"account\":" + acctJson +
                    ",\"symbols\":" + symsJson +
                    ",\"positions\":" + posJson +
                    ",\"orders\":" + ordJson +
                    ",\"deals\":" + dealsJson +
                    ",\"candleSeries\":" + candlesPayload + "}";
   return BuildEnvelope("account.snapshot", payload);
}

void RecordCandleBatchFailure()
{
   g_candleBatchFailCount++;
   int waitSec = (int)MathMin(MAX_BACKOFF_SEC, MathPow(2, MathMin(6, g_candleBatchFailCount)));
   g_candleNextRetryAt = TimeGMT() + waitSec;
}

//+------------------------------------------------------------------+
//| Lightweight state sync (candles=false) & round-robin batch sync  |
//+------------------------------------------------------------------+
bool SendStateSync(bool includeCandles)
{
   string acctJson  = BuildAccountJson();
   string symsJson  = BuildSymbolsJson();
   string posJson   = BuildPositionsJson();
   string ordJson   = BuildOrdersJson();
   string dealsJson = BuildDealsJson();

   if(!includeCandles)
   {
      string envLight = BuildSyncEnvelopeWithCandles(acctJson, symsJson, posJson, ordJson, dealsJson, "[]");
      if(StringLen(envLight) > CANDLE_SAFE_MAX_BYTES)
         envLight = BuildSyncEnvelopeWithCandles(acctJson, symsJson, posJson, ordJson, "[]", "[]");

      string respLight = "";
      int statusLight = HttpPostJson("/api/mt5/connector/sync", envLight, true, respLight);
      if(statusLight == 401)
      {
         ClearSessionMemory();
         return false;
      }
      if(statusLight < 200 || statusLight >= 300)
      {
         string errCode = JsonGetString(respLight, "code");
         if(StringLen(errCode) == 0) errCode = "HTTP_ERROR";
         PrintFormat("[ALGONEX X] Lightweight sync failed (HTTP %d, contentType=%s, code=%s).",
                     statusLight, g_lastRespContentType, errCode);
         return false;
      }
      g_emergencyStop = JsonGetBool(respLight, "emergencyStop", g_emergencyStop);
      RecordSuccess();
      return true;
   }

   int totalPairs = GetCandlePairCount();
   if(totalPairs <= 0)
   {
      g_candleCycleComplete = true;
      g_candleCycleDoneAt = TimeGMT();
      return true;
   }
   if(g_candleCursor < 0 || g_candleCursor >= totalPairs)
      g_candleCursor = 0;

   int batchSize = GetCandleBatchSize();
   int slotsConsumed = 0;
   int seriesWritten = 0;
   string candlesPayload = BuildCandleBatchPayload(g_candleCursor, batchSize, slotsConsumed, seriesWritten);
   string env = BuildSyncEnvelopeWithCandles(acctJson, symsJson, posJson, ordJson, dealsJson, candlesPayload);

   // Dynamic safety guard: shrink batch to 1 series (and omit deals if needed) to stay below 256 KB
   if(StringLen(env) > CANDLE_SAFE_MAX_BYTES && batchSize > 1)
   {
      batchSize = 1;
      candlesPayload = BuildCandleBatchPayload(g_candleCursor, 1, slotsConsumed, seriesWritten);
      env = BuildSyncEnvelopeWithCandles(acctJson, symsJson, posJson, ordJson, dealsJson, candlesPayload);
   }
   if(StringLen(env) > CANDLE_SAFE_MAX_BYTES)
   {
      env = BuildSyncEnvelopeWithCandles(acctJson, symsJson, posJson, ordJson, "[]", candlesPayload);
   }

   // If no bars were ready for these slots, advance cleanly without wasting a POST
   if(seriesWritten == 0)
   {
      g_candleCursor += slotsConsumed;
      if(g_candleCursor >= totalPairs)
      {
         g_candleCursor = 0;
         g_candleCycleComplete = true;
         g_candleCycleDoneAt = TimeGMT();
      }
      return true;
   }

   string resp = "";
   int status = HttpPostJson("/api/mt5/connector/sync", env, true, resp);
   if(status == 401)
   {
      ClearSessionMemory();
      return false;
   }
   if(status < 200 || status >= 300)
   {
      // Keep g_candleCursor unchanged so only this failed batch is retried with independent backoff.
      // Do NOT call RecordFailure() so heartbeat and lightweight state sync remain completely unblocked.
      string errCode = JsonGetString(resp, "code");
      if(StringLen(errCode) == 0) errCode = "HTTP_ERROR";
      RecordCandleBatchFailure();
      PrintFormat("[ALGONEX X] Candle batch failed (HTTP %d, contentType=%s, code=%s, cursor=%d/%d, bytes=%d); retrying batch independently.",
                  status, g_lastRespContentType, errCode, g_candleCursor, totalPairs, StringLen(env));
      return false;
   }

   g_emergencyStop = JsonGetBool(resp, "emergencyStop", g_emergencyStop);
   g_candleBatchFailCount = 0;
   g_candleNextRetryAt    = 0;
   g_candleCursor        += slotsConsumed;
   if(g_candleCursor >= totalPairs)
   {
      g_candleCursor = 0;
      g_candleCycleComplete = true;
      g_candleCycleDoneAt = TimeGMT();
      g_lastCandlesSync = g_candleCycleDoneAt;
      if(InpVerboseLogging)
         PrintFormat("[ALGONEX X] Completed full candle sync cycle (%d series).", totalPairs);
   }
   RecordSuccess();
   return true;
}

//+------------------------------------------------------------------+
//| Command acknowledgement back to gateway                          |
//+------------------------------------------------------------------+
void SendCommandAck(const string commandId, const string state, uint retcode,
                    const string brokerMessage, const string orderTicket,
                    const string dealTicket, double fillPrice, double fillVolume)
{
   string payload = StringFormat(
      "{\"commandId\":\"%s\",\"state\":\"%s\",\"brokerRetcode\":%u,"
      "\"brokerMessage\":\"%s\",\"orderTicket\":\"%s\",\"dealTicket\":\"%s\","
      "\"fillPrice\":%.8f,\"fillVolume\":%.4f,\"accountMode\":\"%s\"}",
      JsonEscape(commandId),
      JsonEscape(state),
      retcode,
      JsonEscape(brokerMessage),
      JsonEscape(orderTicket),
      JsonEscape(dealTicket),
      fillPrice,
      fillVolume,
      GetAccountModeString()
   );
   string env = BuildEnvelope("command.ack", payload, commandId);
   string resp = "";
   HttpPostJson("/api/mt5/connector/ack", env, true, resp);
}

//+------------------------------------------------------------------+
//| Validate symbol/volume/stops before CTrade execution             |
//+------------------------------------------------------------------+
bool ValidateOrderParams(const string sym, double volume, double sl, double tp, bool isBuy,
                         double refPriceOverride, string &errorMsg)
{
   if(!SymbolSelect(sym, true))
   {
      errorMsg = "Symbol not available on broker terminal: " + sym;
      return false;
   }
   double minVol = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
   double maxVol = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   double step   = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
   if(volume < minVol || volume > maxVol)
   {
      errorMsg = StringFormat("Volume %.4f outside broker bounds [%.4f, %.4f]", volume, minVol, maxVol);
      return false;
   }
   if(step > 0)
   {
      double rounded = MathRound(volume / step) * step;
      if(MathAbs(volume - rounded) > 1e-6)
      {
         errorMsg = StringFormat("Volume %.4f does not match step %.4f", volume, step);
         return false;
      }
   }
   if(sl <= 0)
   {
      errorMsg = "Stop Loss is required for all new entry orders.";
      return false;
   }

   MqlTick tick;
   if(!SymbolInfoTick(sym, tick) || tick.ask <= 0 || tick.bid <= 0)
   {
      errorMsg = "No valid market quote available for " + sym;
      return false;
   }

   double refPrice = refPriceOverride > 0 ? refPriceOverride : (isBuy ? tick.ask : tick.bid);
   double point = SymbolInfoDouble(sym, SYMBOL_POINT);
   long stopsLevel = SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL);
   double minStopDist = stopsLevel * point;

   if(isBuy && sl >= refPrice)
   {
      errorMsg = "BUY Stop Loss must be below entry price.";
      return false;
   }
   if(!isBuy && sl <= refPrice)
   {
      errorMsg = "SELL Stop Loss must be above entry price.";
      return false;
   }
   if(tp > 0)
   {
      if(isBuy && tp <= refPrice)
      {
         errorMsg = "BUY Take Profit must be above entry price.";
         return false;
      }
      if(!isBuy && tp >= refPrice)
      {
         errorMsg = "SELL Take Profit must be below entry price.";
         return false;
      }
   }
   if(minStopDist > 0 && MathAbs(refPrice - sl) < minStopDist)
   {
      errorMsg = StringFormat("Stop Loss closer than broker minimum stopsLevel (%I64d points).", stopsLevel);
      return false;
   }
   if(tp > 0 && minStopDist > 0 && MathAbs(refPrice - tp) < minStopDist)
   {
      errorMsg = StringFormat("Take Profit closer than broker minimum stopsLevel (%I64d points).", stopsLevel);
      return false;
   }

   // Margin verification
   double marginRequired = 0;
   ENUM_ORDER_TYPE ot = isBuy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   if(!OrderCalcMargin(ot, sym, volume, refPrice, marginRequired))
   {
      errorMsg = "OrderCalcMargin failed for " + sym;
      return false;
   }
   if(marginRequired > AccountInfoDouble(ACCOUNT_MARGIN_FREE))
   {
      errorMsg = StringFormat("Insufficient free margin (need %.2f, free %.2f).",
                              marginRequired, AccountInfoDouble(ACCOUNT_MARGIN_FREE));
      return false;
   }
   return true;
}

//+------------------------------------------------------------------+
//| Execute single validated command from gateway                    |
//+------------------------------------------------------------------+
void ProcessSingleCommand(const string cmdJson)
{
   string commandId   = JsonGetString(cmdJson, "commandId");
   string action      = JsonGetString(cmdJson, "action");
   string symbol      = JsonGetString(cmdJson, "symbol");
   string side        = JsonGetString(cmdJson, "side");
   string envExpected = JsonGetString(cmdJson, "expectedAccountMode");
   double volume      = JsonGetDouble(cmdJson, "volume", 0.0);
   double price       = JsonGetDouble(cmdJson, "price", 0.0);
   double sl          = JsonGetDouble(cmdJson, "stopLoss", 0.0);
   double tp          = JsonGetDouble(cmdJson, "takeProfit", 0.0);
   ulong  ticket      = JsonGetUlong(cmdJson, "ticket", 0);
   string comment     = JsonGetString(cmdJson, "comment");

   if(StringLen(commandId) == 0)
      return;

   if(HasProcessedCommand(commandId))
   {
      // Suppress locally without overwriting a previously FILLED/ACCEPTED server command state
      if(InpVerboseLogging)
         PrintFormat("[ALGONEX X] Suppressed duplicate commandId=%s (already processed locally).", commandId);
      return;
   }
   MarkCommandProcessed(commandId);

   // Acknowledge receipt
   SendCommandAck(commandId, "RECEIVED", 0, "Received by MT5 EA", "", "", 0, 0);

   // Verify environment match
   string actualMode = GetAccountModeString();
   if(StringLen(envExpected) > 0 && envExpected != actualMode)
   {
      SendCommandAck(commandId, "VALIDATION_FAILED", 0,
                     "Account mode mismatch: expected " + envExpected + " but terminal is " + actualMode, "", "", 0, 0);
      return;
   }

   // Safety checks
   bool isSafeManagement = (action == "CLOSE_POSITION" || action == "CANCEL_ORDER" || action == "EMERGENCY_CLOSE_ALL");
   if(!isSafeManagement && (g_emergencyStop || !InpAllowAutoTrading))
   {
      SendCommandAck(commandId, "VALIDATION_FAILED", 0,
                     "Blocked by Emergency Stop or InpAllowAutoTrading=false.", "", "", 0, 0);
      return;
   }
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED))
   {
      SendCommandAck(commandId, "VALIDATION_FAILED", 0,
                     "AutoTrading is disabled in MT5 terminal toolbar/options.", "", "", 0, 0);
      return;
   }

   g_trade.SetExpertMagicNumber(InpMagicNumber);
   g_trade.SetDeviationInPoints(InpSlippagePoints);
   g_trade.SetTypeFillingBySymbol(symbol);

   bool ok = false;
   if(action == "PLACE_MARKET_ORDER")
   {
      bool isBuy = (side == "BUY");
      string err = "";
      if(!ValidateOrderParams(symbol, volume, sl, tp, isBuy, 0.0, err))
      {
         SendCommandAck(commandId, "VALIDATION_FAILED", 0, err, "", "", 0, 0);
         return;
      }
      SendCommandAck(commandId, "SUBMITTED", 0, "Submitting market order to broker via CTrade", "", "", 0, 0);
      string tag = (StringLen(comment) > 0) ? comment : ("CABX:" + StringSubstr(commandId, 0, 12));
      ok = isBuy ? g_trade.Buy(volume, symbol, 0.0, sl, tp, tag)
                 : g_trade.Sell(volume, symbol, 0.0, sl, tp, tag);
   }
   else if(action == "CLOSE_POSITION")
   {
      if(ticket == 0)
      {
         SendCommandAck(commandId, "VALIDATION_FAILED", 0, "Missing position ticket.", "", "", 0, 0);
         return;
      }
      ok = g_trade.PositionClose(ticket, InpSlippagePoints);
   }
   else if(action == "MODIFY_POSITION")
   {
      if(ticket == 0)
      {
         SendCommandAck(commandId, "VALIDATION_FAILED", 0, "Missing position ticket.", "", "", 0, 0);
         return;
      }
      if(sl <= 0)
      {
         SendCommandAck(commandId, "VALIDATION_FAILED", 0, "Stop Loss cannot be removed or set to zero.", "", "", 0, 0);
         return;
      }
      ok = g_trade.PositionModify(ticket, sl, tp);
   }
   else if(action == "CANCEL_ORDER")
   {
      if(ticket == 0)
      {
         SendCommandAck(commandId, "VALIDATION_FAILED", 0, "Missing pending order ticket.", "", "", 0, 0);
         return;
      }
      ok = g_trade.OrderDelete(ticket);
   }
   else if(action == "PLACE_PENDING_ORDER")
   {
      bool isBuy = (side == "BUY_LIMIT" || side == "BUY_STOP" || side == "BUY");
      string err = "";
      if(price <= 0 || !ValidateOrderParams(symbol, volume, sl, tp, isBuy, price, err))
      {
         SendCommandAck(commandId, "VALIDATION_FAILED", 0,
                        StringLen(err) > 0 ? err : "Valid pending price required.", "", "", 0, 0);
         return;
      }
      string tag = (StringLen(comment) > 0) ? comment : ("CABX:" + StringSubstr(commandId, 0, 12));
      if(side == "BUY_LIMIT")       ok = g_trade.BuyLimit(volume, price, symbol, sl, tp, ORDER_TIME_GTC, 0, tag);
      else if(side == "SELL_LIMIT") ok = g_trade.SellLimit(volume, price, symbol, sl, tp, ORDER_TIME_GTC, 0, tag);
      else if(side == "BUY_STOP")   ok = g_trade.BuyStop(volume, price, symbol, sl, tp, ORDER_TIME_GTC, 0, tag);
      else if(side == "SELL_STOP")  ok = g_trade.SellStop(volume, price, symbol, sl, tp, ORDER_TIME_GTC, 0, tag);
      else
      {
         SendCommandAck(commandId, "VALIDATION_FAILED", 0, "Unsupported pending order side: " + side, "", "", 0, 0);
         return;
      }
   }
   else
   {
      SendCommandAck(commandId, "VALIDATION_FAILED", 0, "Unsupported action: " + action, "", "", 0, 0);
      return;
   }

   uint retcode = g_trade.ResultRetcode();
   string retDesc = g_trade.ResultRetcodeDescription();
   string orderTk = StringFormat("%I64u", g_trade.ResultOrder());
   string dealTk  = StringFormat("%I64u", g_trade.ResultDeal());
   double resPrice = g_trade.ResultPrice();
   double resVol   = g_trade.ResultVolume();

   string finalState = "REJECTED";
   if(ok && retcode == TRADE_RETCODE_DONE)          finalState = "FILLED";
   else if(ok && retcode == TRADE_RETCODE_DONE_PARTIAL) finalState = "PARTIALLY_FILLED";
   else if(ok && retcode == TRADE_RETCODE_PLACED)   finalState = "ACCEPTED";
   else if(retcode == TRADE_RETCODE_CANCEL)         finalState = "CANCELLED";
   else if(retcode == TRADE_RETCODE_TIMEOUT)        finalState = "UNKNOWN";

   SendCommandAck(commandId, finalState, retcode, retDesc, orderTk, dealTk, resPrice, resVol);
   SendStateSync(false);
}

//+------------------------------------------------------------------+
//| Poll pending commands from gateway                               |
//+------------------------------------------------------------------+
void PollCommands()
{
   string env = BuildEnvelope("command.poll", "{}");
   string resp = "";
   int status = HttpPostJson("/api/mt5/connector/commands/poll", env, true, resp);
   if(status == 401)
   {
      ClearSessionMemory();
      return;
   }
   if(status < 200 || status >= 300)
   {
      RecordFailure();
      return;
   }
   g_emergencyStop = JsonGetBool(resp, "emergencyStop", g_emergencyStop);
   RecordSuccess();

   // Extract individual command objects inside "commands":[{...},{...}]
   int arrPos = StringFind(resp, "\"commands\":[");
   if(arrPos < 0)
      return;
   int cursor = arrPos + StringLen("\"commands\":[");
   int len = StringLen(resp);
   while(cursor < len)
   {
      int objStart = StringFind(resp, "{", cursor);
      int arrEnd   = StringFind(resp, "]", cursor);
      if(objStart < 0 || (arrEnd >= 0 && arrEnd < objStart))
         break;
      int depth = 0;
      int objEnd = -1;
      bool inStr = false;
      for(int i = objStart; i < len; i++)
      {
         ushort ch = StringGetCharacter(resp, i);
         if(ch == '"' && (i == 0 || StringGetCharacter(resp, i - 1) != '\\'))
            inStr = !inStr;
         if(!inStr)
         {
            if(ch == '{') depth++;
            else if(ch == '}')
            {
               depth--;
               if(depth == 0) { objEnd = i; break; }
            }
         }
      }
      if(objEnd < 0)
         break;
      string cmdObj = StringSubstr(resp, objStart, objEnd - objStart + 1);
      ProcessSingleCommand(cmdObj);
      cursor = objEnd + 1;
   }
}

//+------------------------------------------------------------------+
//| Expert initialization function                                   |
//+------------------------------------------------------------------+
int OnInit()
{
   string baseUrl = NormalizeBaseUrl(InpGatewayBaseUrl);
   if(StringLen(baseUrl) == 0 || StringFind(baseUrl, "YOUR_ALGONEX_HOST") >= 0)
   {
      Print("[ALGONEX X] Please set InpGatewayBaseUrl to your running ALGONEX X server URL.");
      return INIT_PARAMETERS_INCORRECT;
   }

   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   g_cacheFileName = StringFormat("cabnexa_cmd_%I64d.dat", login);

   ParseSymbolsList();
   ParseTimeframesList();
   LoadProcessedCommands();
   WipeLegacyTokenFile();
   ClearSessionMemory();
   ResetCandleSyncState();
   g_pairingAttempted     = false;
   g_pairTransientRetries = 0;
   g_consecutiveErrors    = 0;
   g_nextRetryAt          = 0;

   EventSetTimer(1);
   PrintFormat("[ALGONEX X] Connector v%s initialized for account %I64d (%s / %s). Mode=%s Symbols=%d Timeframes=%d BatchSize=%d (memory-only tokens; re-pair on restart).",
               CONNECTOR_VERSION, login,
               AccountInfoString(ACCOUNT_COMPANY), AccountInfoString(ACCOUNT_SERVER),
               GetAccountModeString(), g_symbolCount, g_timeframeCount, GetCandleBatchSize());
   return INIT_SUCCEEDED;
}

//+------------------------------------------------------------------+
//| Expert deinitialization function                                 |
//+------------------------------------------------------------------+
void OnDeinit(const int reason)
{
   EventKillTimer();
   LogoutSession();
   PrintFormat("[ALGONEX X] Connector stopped (reason=%d); session logged out and cleared from memory.", reason);
}

//+------------------------------------------------------------------+
//| Expert timer loop                                                |
//+------------------------------------------------------------------+
void OnTimer()
{
   datetime now = TimeGMT();

   if(!g_authenticated)
   {
      if(g_nextRetryAt > now)
         return;
      if(StringLen(g_refreshToken) > 0 && RefreshSessionToken())
      {
         ResetCandleSyncState();
         SendStateSync(false); // Immediate lightweight state sync without candles
         g_lastSync = now;
         g_lastHeartbeat = now;
         return;
      }
      if(!g_pairingAttempted && RegisterWithPairingCode())
      {
         ResetCandleSyncState();
         SendStateSync(false); // Immediate lightweight state sync without candles
         g_lastSync = now;
         g_lastHeartbeat = now;
         return;
      }
      RecordFailure();
      return;
   }

   // Proactive token rotation (honors auth backoff if refresh fails)
   if(g_accessExpiresAt > 0 && (g_accessExpiresAt - now) < TOKEN_REFRESH_LEAD)
   {
      if(!RefreshSessionToken())
      {
         RecordFailure();
         return;
      }
   }

   // Heartbeat runs independently of candle synchronization and candle retry backoff
   if(now - g_lastHeartbeat >= InpHeartbeatSec)
   {
      SendHeartbeat();
      g_lastHeartbeat = now;
   }

   // Start next round-robin candle sweep after pause
   if(g_candleCycleComplete && (now - g_candleCycleDoneAt >= CANDLE_RESYNC_INTERVAL_SEC))
   {
      g_candleCycleComplete = false;
      g_candleCursor = 0;
   }

   // Round-robin candle batch sync (1-2 series per request with independent failure backoff)
   bool ranCandleBatchOk = false;
   if(!g_candleCycleComplete && now >= g_candleNextRetryAt && (now - g_lastCandleBatchAt >= CANDLE_BATCH_INTERVAL_SEC))
   {
      g_lastCandleBatchAt = now;
      ranCandleBatchOk = SendStateSync(true);
      if(ranCandleBatchOk)
         g_lastSync = now;
   }

   // Lightweight account/positions/orders/deals/ticks sync stays fresh even while candles back off
   if(!ranCandleBatchOk && (now - g_lastSync >= InpSyncSec))
   {
      SendStateSync(false);
      g_lastSync = now;
   }

   if(now - g_lastPoll >= InpPollSec)
   {
      PollCommands();
      g_lastPoll = now;
   }
}
//+------------------------------------------------------------------+
