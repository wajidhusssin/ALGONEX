export type BotOperatorAction = 'PAUSE' | 'STOP' | 'RETURN_TO_DRAFT';
export type BotOperatorLifecycleState =
  | 'NEEDS_CONFIGURATION' | 'CONFIGURED_DRAFT' | 'PAUSED' | 'STOPPED' | 'BLOCKED';

export interface BotOperatorControlInput {
  ownerId: unknown;
  strategyId: unknown;
  botId: unknown;
  currentState: unknown;
  action: unknown;
  workerEnabled: unknown;
  backtestingEnabled: unknown;
  executionEnabled: unknown;
  strategyReady?: unknown;
}

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const STATES = new Set<BotOperatorLifecycleState>([
  'NEEDS_CONFIGURATION', 'CONFIGURED_DRAFT', 'PAUSED', 'STOPPED', 'BLOCKED'
]);

/**
 * Computes an owner-requested lifecycle intent only. It can pause or stop the
 * registry record, or return it to a non-running draft. It never starts a worker,
 * backtest, scheduler, broker command or order.
 */
export function validateBotOperatorControl(input: BotOperatorControlInput) {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') return { valid: false as const, errors: ['Bot control request must be an object.'], transition: null };
  if (typeof input.ownerId !== 'string' || !ID_PATTERN.test(input.ownerId)) errors.push('Invalid owner identity.');
  if (typeof input.strategyId !== 'string' || !ID_PATTERN.test(input.strategyId)) errors.push('Invalid strategy identity.');
  if (typeof input.botId !== 'string' || !ID_PATTERN.test(input.botId)) errors.push('Invalid bot identity.');
  if (typeof input.currentState !== 'string' || !STATES.has(input.currentState as BotOperatorLifecycleState)) errors.push('Invalid current bot lifecycle state.');
  if (!['PAUSE', 'STOP', 'RETURN_TO_DRAFT'].includes(String(input.action))) errors.push('Unsupported bot control action.');
  if (input.workerEnabled !== false) errors.push('Worker runtime must be explicitly disabled before changing lifecycle intent.');
  if (input.backtestingEnabled !== false) errors.push('Backtesting must remain explicitly disabled.');
  if (input.executionEnabled !== false) errors.push('Broker execution must remain explicitly disabled.');
  if (errors.length) return { valid: false as const, errors, transition: null };

  const current = input.currentState as BotOperatorLifecycleState;
  const action = input.action as BotOperatorAction;
  let next: BotOperatorLifecycleState;
  let pauseRequested: boolean;
  let eventType: 'BOT_PAUSED' | 'BOT_STOPPED' | 'BOT_RETURNED_TO_DRAFT';
  if (action === 'PAUSE') {
    if (current !== 'CONFIGURED_DRAFT' && current !== 'PAUSED') {
      return { valid: false as const, errors: ['Only a configured draft bot can be paused.'], transition: null };
    }
    next = 'PAUSED'; pauseRequested = true; eventType = 'BOT_PAUSED';
  } else if (action === 'STOP') {
    if (current === 'BLOCKED') return { valid: false as const, errors: ['A blocked bot cannot be changed by operator lifecycle controls.'], transition: null };
    next = 'STOPPED'; pauseRequested = true; eventType = 'BOT_STOPPED';
  } else {
    if (current !== 'PAUSED' && current !== 'STOPPED') {
      return { valid: false as const, errors: ['Only a paused or stopped bot can return to draft.'], transition: null };
    }
    if (input.strategyReady !== true) {
      return { valid: false as const, errors: ['The saved strategy must pass configuration readiness before it can return to draft.'], transition: null };
    }
    next = 'CONFIGURED_DRAFT'; pauseRequested = false; eventType = 'BOT_RETURNED_TO_DRAFT';
  }

  return {
    valid: true as const,
    errors: [],
    transition: {
      ownerId: input.ownerId as string,
      strategyId: input.strategyId as string,
      botId: input.botId as string,
      previousState: current,
      lifecycleState: next,
      action,
      eventType,
      workerEnabled: false as const,
      pauseRequested,
      workerRuntimeEnabled: false as const,
      schedulerEnabled: false as const,
      backtestingEnabled: false as const,
      executionEnabled: false as const,
      startsWorker: false as const,
      dispatchesJobs: false as const,
      sendsBrokerCommands: false as const
    }
  };
}
