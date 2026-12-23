//+------------------------------------------------------------------+
//|                                        CABNEXA_MT4_Connector.mq4 |
//|                 ALGONEX X Universal Broker Gateway — MT4 EA        |
//|                       Native MQL4 (Separate from MQL5)           |
//+------------------------------------------------------------------+
#property copyright "ALGONEX X Algorithmic Trading Platform"
#property version   "1.00"
#property strict
#property description "Broker-independent MetaTrader 4 connector using native MQL4 WebRequest and OrderSend APIs."
#property description "Does NOT request, store, or transmit broker or account passwords."

//--- Input Parameters
input string InpGatewayBaseUrl   = "https://YOUR_ALGONEX_HOST"; // Allowlist in MT4 Tools->Options->Expert Advisors
input string InpPairingCode      = "";                          // One-time Pairing Code (CABX-XXXX-XXXX)
input string InpSymbols          = "EURUSD,GBPUSD,XAUUSD";      // Comma-separated Market Watch symbols
input int    InpHeartbeatSec     = 10;
input int    InpSyncSec          = 5;
input int    InpPollSec          = 2;
input int    InpCandleCount      = 100;
input int    InpRequestTimeoutMs = 7000;
input int    InpMagicNumber      = 26082024;
input int    InpSlippagePoints   = 20;
input bool   InpAllowAutoTrading = true;

#define PROTOCOL_VERSION   "1.0.0"
#define CONNECTOR_VERSION  "1.0.0"
#define MAX_CMD_CACHE      200
#define TOKEN_REFRESH_LEAD 90
#define MAX_BACKOFF_SEC    60

string   g_terminalId       = "";
string   g_accountId        = "";
string   g_sessionId        = "";
string   g_accessToken      = "";
string   g_refreshToken     = "";
datetime g_accessExpiresAt  = 0;
bool     g_authenticated    = false;
bool     g_pairingAttempted = false;
bool     g_emergencyStop    = false;
int      g_consecutiveErrs  = 0;
datetime g_nextRetryAt      = 0;
datetime g_lastHeartbeat    = 0;
datetime g_lastSync         = 0;
datetime g_lastPoll         = 0;
datetime g_lastCandlesSync  = 0;
string   g_symbols[];
int      g_symbolCount      = 0;
string   g_processedCmds[];
int      g_processedCount   = 0;
int      g_msgCounter       = 0;

string GetUtcIsoString()
{
   datetime gmt = TimeGMT();
   return StringFormat("%04d-%02d-%02dT%02d:%02d:%02d.000Z",
                       TimeYear(gmt), TimeMonth(gmt), TimeDay(gmt),
                       TimeHour(gmt), TimeMinute(gmt), TimeSeconds(gmt));
}

int GetBrokerOffsetSec()
{
   return (int)(TimeCurrent() - TimeGMT());
}

string ServerTimeToUtcIso(datetime serverTime)
{
   if(serverTime <= 0) return "";
   datetime utc = serverTime - GetBrokerOffsetSec();
   return StringFormat("%04d-%02d-%02dT%02d:%02d:%02d.000Z",
                       TimeYear(utc), TimeMonth(utc), TimeDay(utc),
                       TimeHour(utc), TimeMinute(utc), TimeSeconds(utc));
}

string GenerateMessageId()
{
   g_msgCounter++;
   return StringFormat("mq4-%d-%u-%d", AccountNumber(), GetTickCount(), g_msgCounter);
}

string JsonEscape(string raw)
{
   StringReplace(raw, "\\", "\\\\");
   StringReplace(raw, "\"", "\\\"");
   StringReplace(raw, "\r", "\\r");
   StringReplace(raw, "\n", "\\n");
   return raw;
}

string JsonGetString(string json, string key)
{
   string pattern = "\"" + key + "\":";
   int pos = StringFind(json, pattern);
   if(pos < 0) return "";
   int start = pos + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && StringGetChar(json, start) == ' ') start++;
   if(start >= len || StringGetChar(json, start) != '"') return "";
   start++;
   string out = "";
   for(int i = start; i < len; i++)
   {
      int ch = StringGetChar(json, i);
      if(ch == '\\' && i + 1 < len) { i++; out += CharToStr((uchar)StringGetChar(json, i)); continue; }
      if(ch == '"') break;
      out += CharToStr((uchar)ch);
   }
   return out;
}

double JsonGetDouble(string json, string key, double defVal = 0.0)
{
   string pattern = "\"" + key + "\":";
   int pos = StringFind(json, pattern);
   if(pos < 0) return defVal;
   int start = pos + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && StringGetChar(json, start) == ' ') start++;
   if(StringSubstr(json, start, 4) == "null") return defVal;
   int end = start;
   while(end < len)
   {
      int ch = StringGetChar(json, end);
      if((ch >= '0' && ch <= '9') || ch == '-' || ch == '+' || ch == '.' || ch == 'e' || ch == 'E') end++;
      else break;
   }
   if(end == start) return defVal;
   return StrToDouble(StringSubstr(json, start, end - start));
}

int JsonGetInt(string json, string key, int defVal = 0)
{
   string s = JsonGetString(json, key);
   if(StringLen(s) > 0)
   {
      int parsed = (int)StrToInteger(s);
      return parsed > 0 ? parsed : defVal;
   }
   string pattern = "\"" + key + "\":";
   int pos = StringFind(json, pattern);
   if(pos < 0) return defVal;
   int start = pos + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && StringGetChar(json, start) == ' ') start++;
   int end = start;
   while(end < len)
   {
      int ch = StringGetChar(json, end);
      if(ch >= '0' && ch <= '9') end++;
      else break;
   }
   if(end == start) return defVal;
   return (int)StrToInteger(StringSubstr(json, start, end - start));
}

bool JsonGetBool(string json, string key, bool defVal = false)
{
   string pattern = "\"" + key + "\":";
   int pos = StringFind(json, pattern);
   if(pos < 0) return defVal;
   int start = pos + StringLen(pattern);
   while(start < StringLen(json) && StringGetChar(json, start) == ' ') start++;
   if(StringSubstr(json, start, 4) == "true") return true;
   if(StringSubstr(json, start, 5) == "false") return false;
   return defVal;
}

string GetAccountModeString()
{
   return IsDemo() ? "DEMO" : "REAL";
}

int ParseTimeframe(string tf)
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

string NormalizeBaseUrl(string raw)
{
   StringTrimLeft(raw);
   StringTrimRight(raw);
   while(StringLen(raw) > 0 && StringSubstr(raw, StringLen(raw) - 1, 1) == "/")
      raw = StringSubstr(raw, 0, StringLen(raw) - 1);
   return raw;
}

string BuildEnvelope(string msgType, string payloadJson, string corrId = "")
{
   string corr = (StringLen(corrId) > 0) ? ("\"" + JsonEscape(corrId) + "\"") : "null";
   return StringFormat(
      "{\"protocolVersion\":\"%s\",\"messageId\":\"%s\",\"type\":\"%s\","
      "\"sessionId\":\"%s\",\"terminalId\":\"%s\",\"accountId\":\"%s\","
      "\"timestampUtc\":\"%s\",\"correlationId\":%s,\"payload\":%s}",
      PROTOCOL_VERSION, GenerateMessageId(), msgType,
      JsonEscape(g_sessionId), JsonEscape(g_terminalId), JsonEscape(g_accountId),
      GetUtcIsoString(), corr, payloadJson
   );
}

int HttpPostJson(string path, string body, bool useAuth, string &responseText)
{
   string url = NormalizeBaseUrl(InpGatewayBaseUrl) + path;
   string headers = "Content-Type: application/json\r\nAccept: application/json\r\n";
   if(useAuth && StringLen(g_accessToken) > 0)
      headers += "Authorization: Bearer " + g_accessToken + "\r\n";

   char postData[];
   int bodyLen = StringToCharArray(body, postData, 0, WHOLE_ARRAY, CP_UTF8);
   if(bodyLen > 0) ArrayResize(postData, bodyLen - 1);

   char result[];
   string respHeaders = "";
   ResetLastError();
   // Use headers overload so Content-Type and Authorization: Bearer are actually transmitted
   int status = WebRequest("POST", url, headers, InpRequestTimeoutMs, postData, result, respHeaders);
   if(status == -1)
   {
      PrintFormat("[ALGONEX X MT4] WebRequest failed (err=%d). Allowlist gateway origin in Tools->Options->Expert Advisors.", GetLastError());
      responseText = "";
      return -1;
   }
   responseText = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   return status;
}

void WipeLegacyTokenFile()
{
   int login = AccountNumber();
   string legacyFiles[2];
   legacyFiles[0] = StringFormat("cabnexa_mt4_trm_%d.dat", login);
   legacyFiles[1] = StringFormat("cabnexa_trm_%d.dat", login);
   for(int i = 0; i < 2; i++)
   {
      if(!FileIsExist(legacyFiles[i])) continue;
      int h = FileOpen(legacyFiles[i], FILE_WRITE | FILE_TXT | FILE_ANSI);
      if(h != INVALID_HANDLE)
      {
         FileWriteString(h, "00000000000000000000000000000000\n");
         FileClose(h);
      }
      if(FileDelete(legacyFiles[i]))
         Print("[ALGONEX X MT4] Removed legacy local token file. Sessions are strictly memory-only.");
   }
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
      HttpPostJson("/api/universal/mt4/logout", "{}", true, resp);
   }
   ClearSessionMemory();
}

void RecordFailure()
{
   g_consecutiveErrs++;
   int waitSec = (int)MathMin(MAX_BACKOFF_SEC, MathPow(2, MathMin(6, g_consecutiveErrs)));
   g_nextRetryAt = TimeGMT() + waitSec;
}

void RecordSuccess()
{
   g_consecutiveErrs = 0;
   g_nextRetryAt = 0;
}

bool HasProcessed(string cmdId)
{
   for(int i = 0; i < g_processedCount; i++)
      if(g_processedCmds[i] == cmdId) return true;
   return false;
}

void MarkProcessed(string cmdId)
{
   if(HasProcessed(cmdId)) return;
   if(g_processedCount >= MAX_CMD_CACHE)
   {
      for(int i = 1; i < g_processedCount; i++) g_processedCmds[i - 1] = g_processedCmds[i];
      g_processedCmds[g_processedCount - 1] = cmdId;
   }
   else
   {
      ArrayResize(g_processedCmds, g_processedCount + 1);
      g_processedCmds[g_processedCount] = cmdId;
      g_processedCount++;
   }
}

void ParseSymbols()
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
      if(StringLen(sym) == 0) continue;
      if(MarketInfo(sym, MODE_BID) > 0 || SymbolSelect(sym, true))
      {
         ArrayResize(g_symbols, g_symbolCount + 1);
         g_symbols[g_symbolCount] = sym;
         g_symbolCount++;
      }
   }
}

bool RegisterTerminal()
{
   if(StringLen(InpPairingCode) < 6)
   {
      Print("[ALGONEX X MT4] Missing InpPairingCode. Generate a pairing code under ALGONEX X -> Broker Connections -> MT4.");
      return false;
   }
   string payload = StringFormat(
      "{\"pairingCode\":\"%s\",\"broker\":\"%s\",\"server\":\"%s\",\"login\":\"%d\","
      "\"accountMode\":\"%s\",\"currency\":\"%s\",\"leverage\":%d,"
      "\"terminalCompany\":\"%s\",\"terminalBuild\":%d,\"connectorVersion\":\"%s\","
      "\"protocolVersion\":\"%s\"}",
      JsonEscape(InpPairingCode),
      JsonEscape(AccountCompany()),
      JsonEscape(AccountServer()),
      AccountNumber(),
      GetAccountModeString(),
      JsonEscape(AccountCurrency()),
      AccountLeverage(),
      JsonEscape(TerminalCompany()),
      TerminalInfoInteger(TERMINAL_BUILD),
      CONNECTOR_VERSION,
      PROTOCOL_VERSION
   );
   if(g_pairingAttempted) return false;
   g_pairingAttempted = true;

   string resp = "";
   int status = HttpPostJson("/api/universal/mt4/register", payload, false, resp);
   if(status < 200 || status >= 300)
   {
      string errCode = JsonGetString(resp, "code");
      if(StringLen(errCode) == 0) errCode = "HTTP_ERROR";
      PrintFormat("[ALGONEX X MT4] Registration rejected (HTTP %d, code=%s). Generate a new pairing code and re-attach EA.", status, errCode);
      ClearSessionMemory();
      return false;
   }
   g_terminalId   = JsonGetString(resp, "terminalId");
   g_accountId    = JsonGetString(resp, "accountId");
   g_sessionId    = JsonGetString(resp, "sessionId");
   g_accessToken  = JsonGetString(resp, "accessToken");
   g_refreshToken = JsonGetString(resp, "refreshToken");
   g_accessExpiresAt = TimeGMT() + (int)JsonGetDouble(resp, "expiresInSec", 900);
   g_authenticated = (StringLen(g_accessToken) > 0 && StringLen(g_terminalId) > 0);
   if(g_authenticated)
   {
      // Tokens stay strictly in RAM — never written to disk
      PrintFormat("[ALGONEX X MT4] Registered terminal=%s account=%s mode=%s (memory-only session).", g_terminalId, g_accountId, GetAccountModeString());
      RecordSuccess();
   }
   else
   {
      ClearSessionMemory();
   }
   return g_authenticated;
}

bool RefreshToken()
{
   if(StringLen(g_terminalId) == 0 || StringLen(g_refreshToken) == 0) return false;
   string payload = StringFormat("{\"terminalId\":\"%s\",\"refreshToken\":\"%s\",\"accountMode\":\"%s\"}",
                                 JsonEscape(g_terminalId), JsonEscape(g_refreshToken), GetAccountModeString());
   string resp = "";
   int status = HttpPostJson("/api/universal/mt4/refresh", payload, false, resp);
   if(status < 200 || status >= 300)
   {
      string errCode = JsonGetString(resp, "code");
      if(StringLen(errCode) == 0) errCode = "HTTP_ERROR";
      PrintFormat("[ALGONEX X MT4] Token refresh failed (HTTP %d, code=%s). Clearing session; re-pairing required.", status, errCode);
      ClearSessionMemory();
      return false;
   }
   g_sessionId = JsonGetString(resp, "sessionId");
   g_accessToken = JsonGetString(resp, "accessToken");
   g_refreshToken = JsonGetString(resp, "refreshToken");
   g_accessExpiresAt = TimeGMT() + (int)JsonGetDouble(resp, "expiresInSec", 900);
   g_emergencyStop = JsonGetBool(resp, "emergencyStop", g_emergencyStop);
   g_authenticated = (StringLen(g_accessToken) > 0);
   if(!g_authenticated) ClearSessionMemory();
   return g_authenticated;
}

void SendHeartbeat()
{
   string payload = StringFormat(
      "{\"broker\":\"%s\",\"server\":\"%s\",\"accountMode\":\"%s\","
      "\"terminalConnected\":%s,\"tradeAllowed\":%s,\"pingMs\":%d,"
      "\"brokerOffsetSec\":%d,\"connectorVersion\":\"%s\"}",
      JsonEscape(AccountCompany()), JsonEscape(AccountServer()), GetAccountModeString(),
      IsConnected() ? "true" : "false",
      (IsTradeAllowed() && InpAllowAutoTrading) ? "true" : "false",
      (int)(TerminalInfoInteger(TERMINAL_PING_LAST) / 1000),
      GetBrokerOffsetSec(), CONNECTOR_VERSION
   );
   string resp = "";
   int status = HttpPostJson("/api/universal/mt4/heartbeat", BuildEnvelope("terminal.heartbeat", payload), true, resp);
   if(status == 401) { ClearSessionMemory(); return; }
   if(status < 200 || status >= 300) { RecordFailure(); return; }
   g_emergencyStop = JsonGetBool(resp, "emergencyStop", g_emergencyStop);
   RecordSuccess();
}

void SendStateSync(bool includeCandles)
{
   string symArr = "[";
   for(int i = 0; i < g_symbolCount; i++)
   {
      string sym = g_symbols[i];
      int digits = (int)MarketInfo(sym, MODE_DIGITS);
      if(i > 0) symArr += ",";
      symArr += StringFormat(
         "{\"symbol\":\"%s\",\"digits\":%d,\"point\":%.10f,\"tickSize\":%.10f,"
         "\"tickValue\":%.6f,\"contractSize\":%.2f,\"volumeMin\":%.4f,\"volumeMax\":%.4f,"
         "\"volumeStep\":%.4f,\"stopsLevel\":%d,\"spread\":%d,"
         "\"bid\":%.*f,\"ask\":%.*f,\"last\":0,\"tickTimeUtc\":\"%s\"}",
         JsonEscape(sym), digits,
         MarketInfo(sym, MODE_POINT),
         MarketInfo(sym, MODE_TICKSIZE),
         MarketInfo(sym, MODE_TICKVALUE),
         MarketInfo(sym, MODE_LOTSIZE),
         MarketInfo(sym, MODE_MINLOT),
         MarketInfo(sym, MODE_MAXLOT),
         MarketInfo(sym, MODE_LOTSTEP),
         (int)MarketInfo(sym, MODE_STOPLEVEL),
         (int)MarketInfo(sym, MODE_SPREAD),
         digits, MarketInfo(sym, MODE_BID),
         digits, MarketInfo(sym, MODE_ASK),
         GetUtcIsoString()
      );
   }
   symArr += "]";

   string posArr = "[";
   string ordArr = "[";
   int pWritten = 0, oWritten = 0;
   int total = OrdersTotal();
   for(int i = 0; i < total; i++)
   {
      if(!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
      int type = OrderType();
      string sym = OrderSymbol();
      int digits = (int)MarketInfo(sym, MODE_DIGITS);
      if(type == OP_BUY || type == OP_SELL)
      {
         if(pWritten > 0) posArr += ",";
         posArr += StringFormat(
            "{\"ticket\":\"%d\",\"symbol\":\"%s\",\"side\":\"%s\",\"volume\":%.4f,"
            "\"openPrice\":%.*f,\"currentPrice\":%.*f,\"stopLoss\":%.*f,\"takeProfit\":%.*f,"
            "\"profit\":%.2f,\"swap\":%.2f,\"commission\":%.2f,\"magic\":%d,\"comment\":\"%s\",\"openTimeUtc\":\"%s\"}",
            OrderTicket(), JsonEscape(sym), (type == OP_BUY ? "BUY" : "SELL"),
            OrderLots(), digits, OrderOpenPrice(), digits, OrderClosePrice(),
            digits, OrderStopLoss(), digits, OrderTakeProfit(),
            OrderProfit(), OrderSwap(), OrderCommission(), OrderMagicNumber(),
            JsonEscape(OrderComment()), ServerTimeToUtcIso(OrderOpenTime())
         );
         pWritten++;
      }
      else
      {
         string tName = "ORDER_TYPE_BUY_LIMIT";
         if(type == OP_SELLLIMIT) tName = "ORDER_TYPE_SELL_LIMIT";
         else if(type == OP_BUYSTOP) tName = "ORDER_TYPE_BUY_STOP";
         else if(type == OP_SELLSTOP) tName = "ORDER_TYPE_SELL_STOP";
         if(oWritten > 0) ordArr += ",";
         ordArr += StringFormat(
            "{\"ticket\":\"%d\",\"symbol\":\"%s\",\"orderType\":\"%s\",\"volume\":%.4f,"
            "\"openPrice\":%.*f,\"stopLoss\":%.*f,\"takeProfit\":%.*f,\"state\":\"ORDER_STATE_PLACED\","
            "\"magic\":%d,\"comment\":\"%s\",\"setupTimeUtc\":\"%s\"}",
            OrderTicket(), JsonEscape(sym), tName, OrderLots(),
            digits, OrderOpenPrice(), digits, OrderStopLoss(), digits, OrderTakeProfit(),
            OrderMagicNumber(), JsonEscape(OrderComment()), ServerTimeToUtcIso(OrderOpenTime())
         );
         oWritten++;
      }
   }
   posArr += "]";
   ordArr += "]";

   string candlesArr = "[]";
   if(includeCandles)
   {
      candlesArr = "[";
      int cWritten = 0;
      for(int s = 0; s < g_symbolCount; s++)
      {
         string sym = g_symbols[s];
         int digits = (int)MarketInfo(sym, MODE_DIGITS);
         int bars = MathMin(InpCandleCount, iBars(sym, PERIOD_M15));
         if(bars <= 0) continue;
         string items = "[";
         for(int b = bars - 1; b >= 0; b--)
         {
            if(b < bars - 1) items += ",";
            items += StringFormat(
               "{\"timeUtc\":\"%s\",\"open\":%.*f,\"high\":%.*f,\"low\":%.*f,\"close\":%.*f,\"volume\":%d}",
               ServerTimeToUtcIso(iTime(sym, PERIOD_M15, b)),
               digits, iOpen(sym, PERIOD_M15, b),
               digits, iHigh(sym, PERIOD_M15, b),
               digits, iLow(sym, PERIOD_M15, b),
               digits, iClose(sym, PERIOD_M15, b),
               (int)iVolume(sym, PERIOD_M15, b)
            );
         }
         items += "]";
         if(cWritten > 0) candlesArr += ",";
         candlesArr += StringFormat("{\"symbol\":\"%s\",\"timeframe\":\"M15\",\"brokerOffsetSec\":%d,\"candles\":%s}",
                                    JsonEscape(sym), GetBrokerOffsetSec(), items);
         cWritten++;
      }
      candlesArr += "]";
   }

   string acct = StringFormat(
      "{\"login\":\"%d\",\"broker\":\"%s\",\"server\":\"%s\",\"accountMode\":\"%s\","
      "\"currency\":\"%s\",\"leverage\":%d,\"balance\":%.2f,\"equity\":%.2f,"
      "\"margin\":%.2f,\"freeMargin\":%.2f,\"marginLevel\":%.2f,\"profit\":%.2f,"
      "\"tradeAllowed\":%s,\"brokerOffsetSec\":%d}",
      AccountNumber(), JsonEscape(AccountCompany()), JsonEscape(AccountServer()), GetAccountModeString(),
      JsonEscape(AccountCurrency()), AccountLeverage(), AccountBalance(), AccountEquity(),
      AccountMargin(), AccountFreeMargin(),
      AccountMargin() > 0 ? (AccountEquity() / AccountMargin() * 100.0) : 0.0,
      AccountProfit(), IsTradeAllowed() ? "true" : "false", GetBrokerOffsetSec()
   );

   string payload = StringFormat(
      "{\"account\":%s,\"symbols\":%s,\"positions\":%s,\"orders\":%s,\"deals\":[],\"candleSeries\":%s}",
      acct, symArr, posArr, ordArr, candlesArr
   );
   string resp = "";
   int status = HttpPostJson("/api/universal/mt4/sync", BuildEnvelope("account.snapshot", payload), true, resp);
   if(status == 401) { ClearSessionMemory(); return; }
   if(status < 200 || status >= 300) { RecordFailure(); return; }
   g_emergencyStop = JsonGetBool(resp, "emergencyStop", g_emergencyStop);
   RecordSuccess();
}

void SendAck(string cmdId, string state, int retcode, string msg, int ticket, double fillPrice, double fillVol)
{
   string payload = StringFormat(
      "{\"commandId\":\"%s\",\"state\":\"%s\",\"brokerRetcode\":%d,\"brokerMessage\":\"%s\","
      "\"orderTicket\":\"%d\",\"dealTicket\":\"%d\",\"fillPrice\":%.8f,\"fillVolume\":%.4f,\"accountMode\":\"%s\"}",
      JsonEscape(cmdId), JsonEscape(state), retcode, JsonEscape(msg), ticket, ticket,
      fillPrice, fillVol, GetAccountModeString()
   );
   string resp = "";
   HttpPostJson("/api/universal/mt4/ack", BuildEnvelope("command.ack", payload, cmdId), true, resp);
}

void PollCommands()
{
   string resp = "";
   int status = HttpPostJson("/api/universal/mt4/commands/poll", BuildEnvelope("command.poll", "{}"), true, resp);
   if(status == 401) { ClearSessionMemory(); return; }
   if(status < 200 || status >= 300) { RecordFailure(); return; }
   g_emergencyStop = JsonGetBool(resp, "emergencyStop", g_emergencyStop);
   RecordSuccess();

   int arrPos = StringFind(resp, "\"commands\":[");
   if(arrPos < 0) return;
   int cursor = arrPos + 12;
   while(cursor < StringLen(resp))
   {
      int objStart = StringFind(resp, "{", cursor);
      int arrEnd   = StringFind(resp, "]", cursor);
      if(objStart < 0 || (arrEnd >= 0 && arrEnd < objStart)) break;
      int depth = 0, objEnd = -1;
      for(int i = objStart; i < StringLen(resp); i++)
      {
         int ch = StringGetChar(resp, i);
         if(ch == '{') depth++;
         else if(ch == '}') { depth--; if(depth == 0) { objEnd = i; break; } }
      }
      if(objEnd < 0) break;
      string cmd = StringSubstr(resp, objStart, objEnd - objStart + 1);
      string cmdId  = JsonGetString(cmd, "commandId");
      string action = JsonGetString(cmd, "action");
      string sym    = JsonGetString(cmd, "symbol");
      string side   = JsonGetString(cmd, "side");
      double vol    = JsonGetDouble(cmd, "volume", 0);
      double price  = JsonGetDouble(cmd, "price", 0);
      double sl     = JsonGetDouble(cmd, "stopLoss", 0);
      double tp     = JsonGetDouble(cmd, "takeProfit", 0);
      int    ticket = JsonGetInt(cmd, "ticket", 0);

      if(StringLen(cmdId) > 0 && !HasProcessed(cmdId))
      {
         MarkProcessed(cmdId);
         bool isSafe = (action == "CLOSE_POSITION" || action == "CANCEL_ORDER");
         if(!isSafe && (g_emergencyStop || !InpAllowAutoTrading || !IsTradeAllowed()))
         {
            SendAck(cmdId, "VALIDATION_FAILED", 0, "Blocked by Emergency Stop or disabled AutoTrading.", 0, 0, 0);
         }
         else if(action == "PLACE_MARKET_ORDER")
         {
            if(sl <= 0) { SendAck(cmdId, "VALIDATION_FAILED", 0, "Stop Loss required.", 0, 0, 0); }
            else
            {
               int ot = (side == "BUY") ? OP_BUY : OP_SELL;
               double execPrice = (side == "BUY") ? MarketInfo(sym, MODE_ASK) : MarketInfo(sym, MODE_BID);
               int tk = OrderSend(sym, ot, vol, execPrice, InpSlippagePoints, sl, tp, "CABX:" + StringSubstr(cmdId, 0, 12), InpMagicNumber, 0, clrNONE);
               if(tk > 0) SendAck(cmdId, "FILLED", 0, "MT4 OrderSend succeeded", tk, execPrice, vol);
               else SendAck(cmdId, "REJECTED", GetLastError(), "MT4 OrderSend failed", 0, 0, 0);
            }
         }
         else if(action == "CLOSE_POSITION" && ticket > 0 && OrderSelect(ticket, SELECT_BY_TICKET))
         {
            double closePrice = (OrderType() == OP_BUY) ? MarketInfo(OrderSymbol(), MODE_BID) : MarketInfo(OrderSymbol(), MODE_ASK);
            double closeVol = (vol > 0 && vol < OrderLots()) ? vol : OrderLots();
            bool ok = OrderClose(ticket, closeVol, closePrice, InpSlippagePoints, clrNONE);
            SendAck(cmdId, ok ? "FILLED" : "REJECTED", ok ? 0 : GetLastError(), ok ? "Closed" : "Close failed", ticket, closePrice, closeVol);
         }
         else if(action == "CANCEL_ORDER" && ticket > 0)
         {
            bool ok = OrderDelete(ticket);
            SendAck(cmdId, ok ? "CANCELLED" : "REJECTED", ok ? 0 : GetLastError(), ok ? "Deleted" : "Delete failed", ticket, 0, 0);
         }
         else if(action == "MODIFY_POSITION" && ticket > 0 && OrderSelect(ticket, SELECT_BY_TICKET))
         {
            if(sl <= 0) { SendAck(cmdId, "VALIDATION_FAILED", 0, "Stop Loss cannot be removed.", ticket, 0, 0); }
            else
            {
               bool ok = OrderModify(ticket, OrderOpenPrice(), sl, tp, 0, clrNONE);
               SendAck(cmdId, ok ? "ACCEPTED" : "REJECTED", ok ? 0 : GetLastError(), ok ? "Modified" : "Modify failed", ticket, OrderOpenPrice(), OrderLots());
            }
         }
         else
         {
            SendAck(cmdId, "VALIDATION_FAILED", 0, "Unsupported MT4 action or missing ticket.", 0, 0, 0);
         }
      }
      cursor = objEnd + 1;
   }
}

int OnInit()
{
   string baseUrl = NormalizeBaseUrl(InpGatewayBaseUrl);
   if(StringLen(baseUrl) == 0 || StringFind(baseUrl, "YOUR_ALGONEX_HOST") >= 0)
   {
      Print("[ALGONEX X MT4] Configure InpGatewayBaseUrl before attaching.");
      return INIT_PARAMETERS_INCORRECT;
   }
   ParseSymbols();
   WipeLegacyTokenFile();
   ClearSessionMemory();
   g_pairingAttempted = false;
   EventSetTimer(1);
   PrintFormat("[ALGONEX X MT4] Connector v%s initialized (memory-only tokens; re-pair on restart).", CONNECTOR_VERSION);
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   LogoutSession();
   PrintFormat("[ALGONEX X MT4] Connector stopped (reason=%d); session logged out and cleared from memory.", reason);
}

void OnTimer()
{
   datetime now = TimeGMT();
   if(g_nextRetryAt > now) return;
   if(!g_authenticated)
   {
      if(StringLen(g_refreshToken) > 0 && RefreshToken()) { SendStateSync(true); g_lastCandlesSync = now; return; }
      if(!g_pairingAttempted && RegisterTerminal()) { SendStateSync(true); g_lastCandlesSync = now; return; }
      RecordFailure();
      return;
   }
   if(g_accessExpiresAt > 0 && (g_accessExpiresAt - now) < TOKEN_REFRESH_LEAD)
   {
      if(!RefreshToken()) { RecordFailure(); return; }
   }
   if(now - g_lastHeartbeat >= InpHeartbeatSec) { SendHeartbeat(); g_lastHeartbeat = now; }
   if(now - g_lastSync >= InpSyncSec)
   {
      bool includeCandles = (now - g_lastCandlesSync >= 60);
      SendStateSync(includeCandles);
      if(includeCandles) g_lastCandlesSync = now;
      g_lastSync = now;
   }
   if(now - g_lastPoll >= InpPollSec) { PollCommands(); g_lastPoll = now; }
}
//+------------------------------------------------------------------+
