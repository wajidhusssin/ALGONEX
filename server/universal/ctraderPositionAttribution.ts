import { createHash } from 'crypto';

export function buildCTraderBotOrderLabel(strategyId: string): string | null {
  if (typeof strategyId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(strategyId)) return null;
  return 'ALG-BOT-' + createHash('sha256').update(strategyId).digest('hex').slice(0, 24);
}

export function resolveCTraderBotAttribution(label: string | null, strategyIds: string[]): { strategyId: string | null; status: 'MATCHED' | 'UNATTRIBUTED' | 'AMBIGUOUS' } {
  if (!label) return { strategyId: null, status: 'UNATTRIBUTED' };
  const matches = [...new Set(strategyIds.filter(id => typeof id === 'string').filter(id => buildCTraderBotOrderLabel(id) === label))];
  if (matches.length === 1) return { strategyId: matches[0], status: 'MATCHED' };
  if (matches.length > 1) return { strategyId: null, status: 'AMBIGUOUS' };
  return { strategyId: null, status: 'UNATTRIBUTED' };
}
