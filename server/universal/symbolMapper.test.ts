import assert from 'node:assert/strict';
import test from 'node:test';
import { inferCanonicalSymbol, SymbolMappingService } from './symbolMapper.ts';
import type { NormalizedSymbolSpec } from './types.ts';

function spec(overrides: Partial<NormalizedSymbolSpec> = {}): NormalizedSymbolSpec {
  return {
    userId: 'user-1', adapterId: 'ctrader', accountId: '123', brokerId: 'broker-1',
    nativeSymbol: 'EURUSD.raw', canonicalSymbol: 'EURUSD', category: 'FOREX',
    digits: 5, point: 0.00001, tickSize: 0.00001, tickValue: 1,
    contractSize: 100000, volumeMin: 0.01, volumeMax: 100, volumeStep: 0.01,
    stopsLevel: 0, spreadPoints: 2, bid: 1.1, ask: 1.1002, last: 1.1,
    tickTimeUtc: '2027-01-02T00:00:00.000Z', source: 'test',
    updatedAtUtc: '2027-01-02T00:00:00.000Z', ...overrides
  };
}

test('preserves known canonical symbol aliases and suffix normalization', () => {
  assert.deepEqual(inferCanonicalSymbol('EURUSD.raw'), { canonicalSymbol: 'EURUSD', category: 'FOREX' });
  assert.deepEqual(inferCanonicalSymbol('GOLD'), { canonicalSymbol: 'XAUUSD', category: 'METALS' });
  assert.deepEqual(inferCanonicalSymbol('US100'), { canonicalSymbol: 'NAS100', category: 'INDICES' });
  assert.deepEqual(inferCanonicalSymbol('BTCUSD'), { canonicalSymbol: 'BTCUSD', category: 'CRYPTO' });
});

test('fails closed for malformed broker symbol names', () => {
  for (const value of ['', ' EURUSD', 'EURUSD ', 'EUR/USD\\n', 'EUR USD', 'A'.repeat(65), null, 123]) {
    assert.deepEqual(inferCanonicalSymbol(value as string), { canonicalSymbol: '', category: 'OTHER' });
  }
});

test('rejects invalid explicit mapping identities and categories', () => {
  const service = new SymbolMappingService();
  const base = { adapterId: 'ctrader', accountId: '1', brokerId: 'broker', nativeSymbol: 'EURUSD', canonicalSymbol: 'EURUSD', category: 'FOREX' as const };
  for (const invalid of [
    { ...base, adapterId: '' }, { ...base, accountId: ' 1' },
    { ...base, brokerId: '' }, { ...base, nativeSymbol: 'EURUSD\\n' },
    { ...base, canonicalSymbol: 'EUR USD' }, { ...base, category: 'UNKNOWN' as never }
  ]) assert.throws(() => service.registerExplicitMapping(invalid), TypeError);
});

test('tuple-encodes identity keys so delimiter-containing identities cannot collide', () => {
  const service = new SymbolMappingService();
  service.registerExplicitMapping({
    adapterId: 'a::b', accountId: 'c', brokerId: 'broker', nativeSymbol: 'EURUSD',
    canonicalSymbol: 'EURUSD', category: 'FOREX'
  });
  service.registerExplicitMapping({
    adapterId: 'a', accountId: 'b::c', brokerId: 'broker', nativeSymbol: 'EURUSD',
    canonicalSymbol: 'GBPUSD', category: 'FOREX'
  });
  assert.equal(service.resolve('a::b', 'c', 'EURUSD').canonicalSymbol, 'EURUSD');
  assert.equal(service.resolve('a', 'b::c', 'EURUSD').canonicalSymbol, 'GBPUSD');
});

test('returned mapping and specification objects cannot mutate stored state', () => {
  const service = new SymbolMappingService();
  const returned = service.registerExplicitMapping({
    adapterId: 'ctrader', accountId: '1', brokerId: 'broker',
    nativeSymbol: 'EURUSD', canonicalSymbol: 'GBPUSD', category: 'FOREX'
  });
  returned.canonicalSymbol = 'XAUUSD';
  assert.equal(service.resolve('ctrader', '1', 'EURUSD').canonicalSymbol, 'GBPUSD');

  const recorded = service.recordSpec(spec());
  recorded.bid = 0;
  const fetched = service.getSpec('ctrader', '123', 'EURUSD.raw');
  assert.equal(fetched?.bid, 1.1);
  if (fetched) fetched.bid = 0;
  assert.equal(service.getSpec('ctrader', '123', 'EURUSD.raw')?.bid, 1.1);
  const listed = service.listSpecs();
  listed[0].bid = 0;
  assert.equal(service.listSpecs()[0].bid, 1.1);
  const mappings = service.listMappings();
  mappings[0].canonicalSymbol = 'XAUUSD';
  assert.equal(service.resolve('ctrader', '123', 'EURUSD.raw').canonicalSymbol, 'EURUSD');
});

test('rejects invalid spec identity and returns null for malformed lookup keys', () => {
  const service = new SymbolMappingService();
  assert.throws(() => service.recordSpec(spec({ nativeSymbol: ' EURUSD' })), TypeError);
  assert.equal(service.getSpec('', '123', 'EURUSD'), null);
  assert.deepEqual(service.resolve('', '123', 'EURUSD'), {
    canonicalSymbol: '', category: 'OTHER', explicit: false
  });
});
