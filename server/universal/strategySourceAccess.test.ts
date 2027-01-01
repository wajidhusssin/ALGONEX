import test from 'node:test';
import assert from 'node:assert/strict';
import { isOwnerSourceExtractionRole } from './strategySourceAccess.ts';

test('allows source extraction only for an authenticated Owner role', () => {
  assert.equal(isOwnerSourceExtractionRole('OWNER'), true);
  assert.equal(isOwnerSourceExtractionRole('TRADER'), false);
  assert.equal(isOwnerSourceExtractionRole(undefined), false);
  assert.equal(isOwnerSourceExtractionRole(null), false);
  assert.equal(isOwnerSourceExtractionRole('owner'), false);
});
