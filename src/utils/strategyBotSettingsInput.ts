import type { StrategyBotSettings } from '../types/trading';
import { validateStrategyRiskSettings } from '../../server/universal/strategyRiskSettings';

/**
 * Validate the owner's exact bot settings before persistence.
 * Never clamp, floor, or silently substitute a different risk configuration.
 */
export function prepareStrategyBotSettingsForSave(input: StrategyBotSettings): StrategyBotSettings {
  const validation = validateStrategyRiskSettings(input);
  if (!validation.ready) {
    throw new Error('Bot settings are invalid. Correct these fields before saving: ' + validation.errors.join(', ') + '. No values were changed.');
  }
  return { ...input };
}
