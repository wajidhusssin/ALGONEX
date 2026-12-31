/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, lazy, useEffect, useState } from 'react';
import { TradingProvider, useTrading } from './context/TradingContext';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
const DashboardView = lazy(() => import('./components/views/DashboardView').then((module) => ({ default: module.DashboardView })));
const LiveTradingView = lazy(() => import('./components/views/LiveTradingView').then((module) => ({ default: module.LiveTradingView })));
const Mt5WebTerminalView = lazy(() => import('./components/views/Mt5WebTerminalView').then((module) => ({ default: module.Mt5WebTerminalView })));
const BrokerConnectionsView = lazy(() => import('./components/views/BrokerConnectionsView').then((module) => ({ default: module.BrokerConnectionsView })));
const BrokerFinderView = lazy(() => import('./components/views/BrokerFinderView').then((module) => ({ default: module.BrokerFinderView })));
const TradingAccountsView = lazy(() => import('./components/views/TradingAccountsView').then((module) => ({ default: module.TradingAccountsView })));
const StrategyBuilderView = lazy(() => import('./components/views/StrategyBuilderView').then((module) => ({ default: module.StrategyBuilderView })));
const MyStrategiesView = lazy(() => import('./components/views/MyStrategiesView').then((module) => ({ default: module.MyStrategiesView })));
const BacktestingView = lazy(() => import('./components/views/BacktestingView').then((module) => ({ default: module.BacktestingView })));
const AutomatedTradingView = lazy(() => import('./components/views/AutomatedTradingView').then((module) => ({ default: module.AutomatedTradingView })));
const CTraderBotSystemView = lazy(() => import('./components/views/CTraderBotSystemView').then((module) => ({ default: module.CTraderBotSystemView })));
const ProfessionalChartView = lazy(() => import('./components/views/ProfessionalChartView').then((module) => ({ default: module.ProfessionalChartView })));
const OpenPositionsView = lazy(() => import('./components/views/OpenPositionsView').then((module) => ({ default: module.OpenPositionsView })));
const OrdersView = lazy(() => import('./components/views/OrdersView').then((module) => ({ default: module.OrdersView })));
const TradeHistoryView = lazy(() => import('./components/views/TradeHistoryView').then((module) => ({ default: module.TradeHistoryView })));
const AnalyticsView = lazy(() => import('./components/views/AnalyticsView').then((module) => ({ default: module.AnalyticsView })));
const AiAssistantView = lazy(() => import('./components/views/AiAssistantView').then((module) => ({ default: module.AiAssistantView })));
const RiskManagementView = lazy(() => import('./components/views/RiskManagementView').then((module) => ({ default: module.RiskManagementView })));
const NotificationsView = lazy(() => import('./components/views/NotificationsView').then((module) => ({ default: module.NotificationsView })));
const MarketIntelligenceView = lazy(() => import('./components/views/MarketIntelligenceView').then((module) => ({ default: module.MarketIntelligenceView })));
const EconomicCalendarView = lazy(() => import('./components/views/EconomicCalendarView').then((module) => ({ default: module.EconomicCalendarView })));
const SettingsView = lazy(() => import('./components/views/SettingsView').then((module) => ({ default: module.SettingsView })));
const OwnerConsoleView = lazy(() => import('./components/views/OwnerConsoleView').then((module) => ({ default: module.OwnerConsoleView })));
import { ConversationalAiWidget } from './components/ConversationalAiWidget';
import { TradingSessionStrip } from './components/TradingSessionStrip';
import { LanguageProvider } from './context/LanguageContext';
import { LandingPage } from './components/LandingPage';

const MainContent: React.FC = () => {
  const { activeTab, theme, setActiveTab, setEnvironment } = useTrading();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showLanding, setShowLanding] = useState(() => {
    // Keep the workspace open across page refreshes in this tab, but show the
    // public landing page on a fresh visit or after an explicit return to it.
    try {
      return window.sessionStorage.getItem('algonex-workspace-launched') !== 'true';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const openTerminal = () => {
      try { window.sessionStorage.setItem('algonex-workspace-launched', 'true'); } catch { /* Storage may be unavailable. */ }
      setShowLanding(false);
    };
    window.addEventListener('algonex-open-web-terminal', openTerminal);
    return () => window.removeEventListener('algonex-open-web-terminal', openTerminal);
  }, []);

  const launchWorkspace = () => {
    // Explore opens the parallel TradingView + broker terminal with an empty, unsaved broker list.
    try {
      window.sessionStorage.setItem('algonex-workspace-launched', 'true');
      window.sessionStorage.setItem('algonex-broker-list-mode', 'temporary');
    } catch { /* Storage may be unavailable. */ }
    setEnvironment('DEMO');
    setActiveTab('mt5_web_terminal');
    setShowLanding(false);
  };

  const loginToTerminal = () => {
    // Login opens the parallel terminal with the user's saved broker list; REAL remains locked.
    try {
      window.sessionStorage.setItem('algonex-workspace-launched', 'true');
      window.sessionStorage.setItem('algonex-broker-list-mode', 'saved');
    } catch { /* Storage may be unavailable. */ }
    setEnvironment('DEMO');
    setActiveTab('mt5_web_terminal');
    setShowLanding(false);
  };

  const returnToLanding = () => {
    try { window.sessionStorage.removeItem('algonex-workspace-launched'); } catch { /* Storage may be unavailable. */ }
    setShowLanding(true);
  };


  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) icon.href = '/algonex-mark.svg';
    const themeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (themeColor) themeColor.content = theme === 'dark' ? '#07172D' : '#FFFFFF';
  }, [theme]);

  if (showLanding) return (
    <>
      <LandingPage onLaunch={launchWorkspace} onLogin={loginToTerminal} />
      <ConversationalAiWidget />
    </>
  );

  const renderView = () => {
    switch (activeTab) {
      case 'dashboard': return <DashboardView />;
      case 'live_trading': return <LiveTradingView />;
      case 'charts': return <ProfessionalChartView />;
      case 'mt5_web_terminal': return null; // The broker iframe is rendered persistently below so navigation does not destroy its login session.
      case 'broker_connections': return <BrokerConnectionsView />;
      case 'broker_finder': return <BrokerFinderView />;
      case 'trading_accounts': return <TradingAccountsView />;
      case 'strategy_builder': return <StrategyBuilderView />;
      case 'my_strategies': return <MyStrategiesView />;
      case 'backtesting': return <BacktestingView />;
      case 'automated_trading': return <AutomatedTradingView />;
      case 'ctrader_bot_system': return <CTraderBotSystemView />;
      case 'open_positions': return <OpenPositionsView />;
      case 'orders': return <OrdersView />;
      case 'trade_history': return <TradeHistoryView />;
      case 'analytics': return <AnalyticsView />;
      case 'ai_assistant': return <AiAssistantView />;
      case 'risk_management': return <RiskManagementView />;
      case 'notifications': return <NotificationsView />;
      case 'market_intelligence': return <MarketIntelligenceView />;
      case 'economic_calendar': return <EconomicCalendarView />;
      case 'settings': return <SettingsView />;
      case 'owner_dashboard':
      case 'user_management':
      case 'broker_management':
      case 'account_monitoring':
      case 'strategy_monitoring':
      case 'system_health':
      case 'execution_logs':
      case 'security_permissions':
      case 'global_risk_controls':
      case 'audit_logs':
      case 'platform_configuration':
        return <OwnerConsoleView />;
      default: return <DashboardView />;
    }
  };

  return (
    <div className="flex h-[100dvh] min-h-0 w-full overflow-hidden bg-white dark:bg-[#0B1220]">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Navbar onOpenMobileMenu={() => setMobileMenuOpen(true)} onBackToLanding={returnToLanding} />
        <main className="app-main-background h-0 flex-[1_1_0%] min-w-0 min-h-0 overflow-x-hidden overflow-y-scroll bg-white dark:bg-[#0B1220] scroll-smooth overscroll-y-contain [touch-action:pan-y] [-webkit-overflow-scrolling:touch]">
          {activeTab === 'dashboard' && <div className="w-full min-w-0 px-2.5 min-[480px]:px-3 sm:px-4 lg:px-5 2xl:px-6 pt-3 sm:pt-5"><TradingSessionStrip /></div>}
          <div
            className={
              activeTab === 'charts'
                ? 'w-full min-w-0 h-full px-0 py-0'
                : 'w-full min-w-0 px-2.5 min-[480px]:px-3 sm:px-4 lg:px-5 2xl:px-6 py-3 sm:py-5'
            }
          >
            {activeTab !== 'mt5_web_terminal' && <Suspense fallback={<div className="flex min-h-[40vh] items-center justify-center"><div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"><span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />Loading workspace…</div></div>}>{renderView()}</Suspense>}
            <div
              aria-hidden={activeTab !== 'mt5_web_terminal'}
              style={{ display: activeTab === 'mt5_web_terminal' ? 'block' : 'none' }}
            >
              <Suspense fallback={<div className="flex min-h-[40vh] items-center justify-center"><div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-600 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"><span className="h-4 w-4 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />Restoring broker terminal…</div></div>}>
                <Mt5WebTerminalView />
              </Suspense>
            </div>
          </div>
        </main>
      </div>
      <ConversationalAiWidget />
    </div>
  );
};

export default function App() {
  return (
    <TradingProvider>
      <LanguageProvider>
        <MainContent />
      </LanguageProvider>
    </TradingProvider>
  );
}
