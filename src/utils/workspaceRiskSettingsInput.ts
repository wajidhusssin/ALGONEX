export interface WorkspaceRiskFormValues { maxRiskPerTrade: number; dailyLossLimit: number; maxOpenPositions: number; }

export function validateWorkspaceRiskForm(input: WorkspaceRiskFormValues): WorkspaceRiskFormValues {
  if (!Number.isFinite(input.maxRiskPerTrade) || input.maxRiskPerTrade < 0.1 || input.maxRiskPerTrade > 2) throw new Error('Maximum risk per trade must be between 0.1% and 2%.');
  if (!Number.isFinite(input.dailyLossLimit) || input.dailyLossLimit < 50) throw new Error('Daily loss limit must be at least $50.');
  if (!Number.isInteger(input.maxOpenPositions) || input.maxOpenPositions < 1 || input.maxOpenPositions > 20) throw new Error('Maximum open positions must be a whole number from 1 to 20.');
  return { ...input };
}
