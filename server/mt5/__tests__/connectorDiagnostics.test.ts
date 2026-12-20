import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('MT5 Connector Pairing Diagnostics & Preview Host Warning', () => {
  it('trims pairing code, logs safe HTTP/proxy diagnostics without secrets, and retries only transient failures', () => {
    const mql5Path = path.resolve(process.cwd(), 'mql5', 'CABNEXA_Connector.mq5');
    const mql5 = fs.readFileSync(mql5Path, 'utf8');

    // 1. Pairing code trimmed before validation and JSON serialization
    assert.match(mql5, /string pairingCode = InpPairingCode;\s*StringTrimLeft\(pairingCode\);\s*StringTrimRight\(pairingCode\);/);
    assert.equal(mql5.includes('JsonEscape(pairingCode)'), true);
    assert.equal(mql5.includes('JsonEscape(InpPairingCode)'), false);

    // 2. Safe header/HTML/cookie-check/redirect diagnostics
    assert.equal(mql5.includes('GetHeaderValueSafe('), true);
    assert.equal(mql5.includes('SanitizeDiagContentType('), true);
    assert.equal(mql5.includes('SanitizeDiagLocation('), true);
    assert.equal(mql5.includes('ResponseLooksLikeHtml('), true);
    assert.equal(mql5.includes('IsCookieCheckResponse('), true);
    assert.equal(mql5.includes('Registration blocked by redirect or HTML proxy'), true);
    assert.equal(mql5.includes('Registration received HTML/cookie-check instead of JSON'), true);
    assert.equal(mql5.includes('Registration returned invalid JSON or missing session fields'), true);
    assert.equal(mql5.includes('Token refresh received HTML/cookie-check instead of JSON'), true);
    assert.equal(mql5.includes('Token refresh returned invalid JSON or missing accessToken'), true);

    // 3. Never logs pairing codes, tokens, Authorization headers, or raw response bodies
    const printCalls = mql5.match(/Print(Format)?\([^;]*\);/g) || [];
    for (const call of printCalls) {
      const codeOnly = call.replace(/"(?:\\.|[^"\\])*"/g, '""');
      assert.equal(/\b(pairingCode|InpPairingCode|g_accessToken|g_refreshToken|responseHeaders|resp)\b/.test(codeOnly), false, `Unsafe print call: ${call}`);
    }

    // 4 & 5. Bounded transient retries; locks on definitive server rejections and consumed success
    assert.equal(mql5.includes('MAX_TRANSIENT_PAIR_RETRIES'), true);
    assert.equal(mql5.includes('g_pairTransientRetries'), true);
    assert.equal(mql5.includes('IsDefinitivePairingRejection('), true);
    assert.equal(mql5.includes('INVALID_PAIRING_CODE'), true);
    assert.equal(mql5.includes('PAIRING_USED'), true);
    assert.equal(mql5.includes('PAIRING_EXPIRED'), true);
    assert.equal(mql5.includes('g_pairingAttempted = true; // Pairing code consumed; never reuse it'), true);

    // Preserves memory-only token security (no disk writes of tokens)
    assert.equal(mql5.includes('SaveTerminalState'), false);
    assert.equal(mql5.includes('LoadTerminalState'), false);
    assert.equal(mql5.includes('WipeLegacyTokenFile'), true);
    assert.equal(mql5.includes('ClearSessionMemory'), true);
    assert.equal(mql5.includes('LogoutSession'), true);
  });

  it('warns users in Broker Connections when running on a cookie-gated ais-dev/ais-pre preview host', () => {
    const viewPath = path.resolve(process.cwd(), 'src', 'components', 'views', 'BrokerConnectionsView.tsx');
    const view = fs.readFileSync(viewPath, 'utf8');

    assert.equal(view.includes('isCookieGatedPreviewHost'), true);
    assert.match(view, /ais-\(dev\|pre\)-/);
    assert.equal(view.includes('/__cookie_check.html'), true);
    assert.equal(view.includes('http://localhost:3000'), true);
    assert.equal(view.includes('Preview host cannot receive MT5 / MT4 WebRequest connections'), true);
  });
});
