import React, { useState } from 'react';
import { useTrading } from '../../context/TradingContext';
import { ShieldAlert } from 'lucide-react';
import { CrossBrokerPortfolioPanel } from './CrossBrokerPortfolioPanel';
import { validateWorkspaceRiskForm } from '../../utils/workspaceRiskSettingsInput';
import {
  Card,
  InlineBanner,
  KpiCard,
  PageHeader,
  ProgressBar,
  btnDangerSolid,
  btnPrimary,
  inputBase,
  labelBase,
} from '../ui';

export const RiskManagementView: React.FC = () => {
  const { riskSettings, updateRiskSettings, toggleEmergencyStop, account, positions } =
    useTrading();
  const [maxRisk, setMaxRisk] = useState(riskSettings.maxRiskPerTrade);
  const [dailyLimit, setDailyLimit] = useState(riskSettings.dailyLossLimit);
  const [maxPositions, setMaxPositions] = useState(riskSettings.maxOpenPositions);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const marginUsedPct = account.equity > 0 ? (account.margin / account.equity) * 100 : 0;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    let validated;
    try {
      validated = validateWorkspaceRiskForm({ maxRiskPerTrade: maxRisk, dailyLossLimit: dailyLimit, maxOpenPositions: maxPositions });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Risk settings are invalid.');
      setSavedMsg(null);
      return;
    }
    setFormError(null);
    updateRiskSettings(validated);
    setSavedMsg('Workspace values updated for this session only; they are not persisted to the broker or enforced for orders.');
    setTimeout(() => setSavedMsg(null), 4000);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Risk Management"
        description="Independent exposure limits and emergency controls with priority over every trading strategy."
        actions={
          <button
            type="button"
            onClick={toggleEmergencyStop}
            className={riskSettings.emergencyStop ? btnPrimary : btnDangerSolid}
          >
            <ShieldAlert className="w-4 h-4" />
            <span>
              {riskSettings.emergencyStop ? 'Resume Automated Trading' : 'Emergency Stop'}
            </span>
          </button>
        }
      />

      {savedMsg && (
        <InlineBanner tone="success" title="Workspace values updated">
          {savedMsg}
        </InlineBanner>
      )}

      {riskSettings.emergencyStop && (
        <InlineBanner tone="danger" title="Emergency Stop active">
          All running strategies are paused and new order submissions are blocked.
        </InlineBanner>
      )}

      {/* Top Risk KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Combined Open Risk"
          value="Not verified"
          subtext="Requires broker positions and validated stop valuations"
        />
        <KpiCard
          label="Max Risk Per Trade"
          value={`${riskSettings.maxRiskPerTrade.toFixed(1)}%`}
          subtext="Configured limit"
        />
        <KpiCard
          label="Daily Loss Limit"
          value={`$${riskSettings.dailyLossLimit.toLocaleString()}`}
          subtext={`Max drawdown ${riskSettings.maxDrawdown}%`}
        />
        <KpiCard
          label="Margin Usage"
          value={`${marginUsedPct.toFixed(1)}%`}
          subtext={`$${account.margin.toLocaleString()} used`}
        />
      </div>

      <CrossBrokerPortfolioPanel />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Exposure Bars */}
        <Card padding="lg" className="space-y-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-[#1C293B]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Exposure Monitors
            </h2>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Broker risk not verified
            </span>
          </div>

          <InlineBanner tone="warning" title="Combined open risk is not verified">
            This screen does not yet calculate aggregate broker stop risk. No percentage is displayed until broker inventory and every position's stop valuation can be validated.
          </InlineBanner>
          <ProgressBar
            label="Open Positions Capacity"
            valueLabel={`${positions.length} / ${riskSettings.maxOpenPositions}`}
            value={positions.length}
            max={riskSettings.maxOpenPositions}
            tone={positions.length >= riskSettings.maxOpenPositions ? 'amber' : 'blue'}
          />
          <ProgressBar
            label="Margin Utilization"
            valueLabel={`${marginUsedPct.toFixed(1)}%`}
            value={marginUsedPct}
            max={100}
            tone={marginUsedPct > 50 ? 'amber' : 'emerald'}
          />

          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed pt-2 border-t border-slate-100 dark:border-[#1C293B]">
            The 2.0% value is a workspace policy setting only. This screen does not enforce an aggregate limit against broker positions.
          </p>
        </Card>

        {/* Configuration Form */}
        <Card padding="lg" className="lg:col-span-2 space-y-5">
          <div className="pb-3 border-b border-slate-200 dark:border-[#1C293B]">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Risk Thresholds
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              These values update this workspace session only; they are not persisted to the broker or used to authorize orders.
            </p>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className={labelBase} htmlFor="rk-trade">
                  Max Risk Per Trade (%)
                </label>
                <input
                  id="rk-trade"
                  type="number"
                  step="0.1"
                  min="0.1"
                  max="2.0"
                  value={maxRisk}
                  onChange={(e) => setMaxRisk(e.target.value === "" ? Number.NaN : Number(e.target.value))}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelBase} htmlFor="rk-daily">
                  Daily Loss Limit ($)
                </label>
                <input
                  id="rk-daily"
                  type="number"
                  min="50"
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(e.target.value === "" ? Number.NaN : Number(e.target.value))}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelBase} htmlFor="rk-pos">
                  Max Open Positions
                </label>
                <input
                  id="rk-pos"
                  type="number"
                  min="1"
                  max="20"
                  value={maxPositions}
                  onChange={(e) => setMaxPositions(e.target.value === "" ? Number.NaN : Number(e.target.value))}
                  className={`${inputBase} font-mono tabular-nums`}
                />
              </div>
            </div>
            {formError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{formError}</p>}

            <div className="flex justify-end pt-2">
              <button type="submit" className={btnPrimary}>
                Save Risk Settings
              </button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
};
