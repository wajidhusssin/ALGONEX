import test from 'node:test';
import assert from 'node:assert/strict';
import { BrokerAdapterManager } from './adapterManager.ts';
import {
  UniversalGatewayError,
  type BrokerAdapter,
  type UniversalCommandRequest,
  type UserContext
} from './types.ts';

const user: UserContext = { userId: 'owner-1', role: 'OWNER' };

test('unknown runtime command actions are rejected without calling placeOrder', async () => {
  let placeOrderCalled = false;
  const adapter = {
    descriptor: {
      adapterId: 'test-adapter',
      displayName: 'Test adapter',
      capabilities: {
        marketOrders: true,
        limitOrders: true,
        stopOrders: true,
        stopLimitOrders: true,
        modifyPendingOrder: true,
        modifySLTP: true,
        partialClose: true,
        fullClose: true,
        cancelOrder: true,
        historicalCandles: true,
        supportedTimeframes: [],
        liveTicks: false,
        streamingWebSocket: false,
        accountSync: true,
        reconciliation: true,
        passwordlessPairing: false,
        oauthRequired: false,
        requiresBrokerApproval: false
      }
    },
    placeOrder: async () => {
      placeOrderCalled = true;
      throw new Error('placeOrder must not be called');
    }
  } as unknown as BrokerAdapter;
  const manager = new BrokerAdapterManager();
  manager.register(adapter);
  const request = {
    adapterId: 'test-adapter',
    action: 'UNRECOGNIZED_ACTION'
  } as unknown as UniversalCommandRequest;

  await assert.rejects(
    manager.routeCommand(user, request),
    (error: unknown) => error instanceof UniversalGatewayError && error.code === 'ACTION_UNSUPPORTED'
  );
  assert.equal(placeOrderCalled, false);
});
