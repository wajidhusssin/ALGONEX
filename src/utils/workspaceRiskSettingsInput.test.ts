import test from 'node:test';
import assert from 'node:assert/strict';
import { validateWorkspaceRiskForm } from './workspaceRiskSettingsInput.ts';
const valid = { maxRiskPerTrade: 1, dailyLossLimit: 500, maxOpenPositions: 3 };
test('preserves valid workspace risk values exactly', () => assert.deepEqual(validateWorkspaceRiskForm(valid), valid));
test('rejects risk values outside 0.1% to 2%', () => { assert.throws(() => validateWorkspaceRiskForm({ ...valid, maxRiskPerTrade: 2.1 }), /0.1% and 2%/); assert.throws(() => validateWorkspaceRiskForm({ ...valid, maxRiskPerTrade: 0 }), /0.1% and 2%/); });
test('rejects invalid loss limits and non-integer position limits', () => { assert.throws(() => validateWorkspaceRiskForm({ ...valid, dailyLossLimit: 49 }), /at least/); assert.throws(() => validateWorkspaceRiskForm({ ...valid, maxOpenPositions: 1.5 }), /whole number/); });
