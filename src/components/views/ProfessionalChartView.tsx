import React from 'react';
import { useTrading } from '../../context/TradingContext';
import { CTraderMarketChart } from './CTraderMarketChart';

export const ProfessionalChartView: React.FC = () => {
  const { userRole } = useTrading();
  return <div className="w-full min-w-0"><CTraderMarketChart role={userRole === 'owner' ? 'OWNER' : 'TRADER'} /></div>;
};
