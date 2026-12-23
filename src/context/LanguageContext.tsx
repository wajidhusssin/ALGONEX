import React, { createContext, useContext, useEffect, useMemo } from 'react';

export type AppLanguage = 'en';

interface LanguageContextValue {
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => void;
  t: (text: string) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  useEffect(() => {
    document.documentElement.lang = 'en';
    document.documentElement.dir = 'ltr';
    window.localStorage.setItem('algonex-language', 'en');
  }, []);

  const value = useMemo(() => ({
    language: 'en' as const,
    setLanguage: (_language: AppLanguage) => {},
    t: (text: string) => text,
  }), []);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider');
  return context;
};
