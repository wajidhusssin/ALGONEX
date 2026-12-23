import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

export type AppLanguage = 'en' | 'ur' | 'hi' | 'ar';

const translations: Record<AppLanguage, Record<string, string>> = {
  en: {},
  ur: {
    'Language':'زبان','English':'انگریزی','Urdu':'اردو','Hindi':'ہندی','Arabic':'عربی',
    'Workspace':'ورک اسپیس','Overview':'جائزہ','Market News':'مارکیٹ خبریں','Economic Calendar':'اقتصادی کیلنڈر',
    'Research':'تحقیق','Broker Finder':'بروکر تلاش کریں','Trading':'ٹریڈنگ','Live Trading':'لائیو ٹریڈنگ',
    'Charts Analysis':'چارٹ تجزیہ','Open Positions':'کھلی پوزیشنز','Orders':'آرڈرز','Strategy Builder':'اسٹریٹجی بلڈر',
    'My Strategies':'میری حکمت عملیاں','Automated Trading':'خودکار ٹریڈنگ','Analytics':'تجزیات','Backtesting':'بیک ٹیسٹنگ',
    'Trade History':'ٹریڈ کی تاریخ','Trading Sidekick':'ٹریڈنگ معاون','Management':'انتظام','Broker Connections':'بروکر کنکشنز',
    'Trading Accounts':'ٹریڈنگ اکاؤنٹس','Risk Management':'رسک مینجمنٹ','Settings':'ترتیبات','Trader':'ٹریڈر','Owner':'مالک',
    'Account profile':'اکاؤنٹ پروفائل','Risk ceiling':'رسک کی حد','Connected':'منسلک','Offline':'آف لائن',
    'Emergency Stop':'ایمرجنسی اسٹاپ','Resume Trading':'ٹریڈنگ دوبارہ شروع کریں','Owner Dashboard':'مالک ڈیش بورڈ',
    'Owner Console':'مالک کنسول','Switch to':'تبدیل کریں','Trader View':'ٹریڈر ویو','Workspace Settings':'ورک اسپیس ترتیبات',
    'Lock REAL Environment':'حقیقی ماحول لاک کریں','Platform Owner':'پلیٹ فارم مالک','Trader Account':'ٹریڈر اکاؤنٹ',
  },
  hi: {
    'Language':'भाषा','English':'अंग्रेज़ी','Urdu':'उर्दू','Hindi':'हिंदी','Arabic':'अरबी',
    'Workspace':'कार्यस्थल','Overview':'अवलोकन','Market News':'बाज़ार समाचार','Economic Calendar':'आर्थिक कैलेंडर',
    'Research':'अनुसंधान','Broker Finder':'ब्रोकर खोजें','Trading':'ट्रेडिंग','Live Trading':'लाइव ट्रेडिंग',
    'Charts Analysis':'चार्ट विश्लेषण','Open Positions':'खुली पोज़िशन','Orders':'ऑर्डर','Strategy Builder':'रणनीति निर्माता',
    'My Strategies':'मेरी रणनीतियाँ','Automated Trading':'स्वचालित ट्रेडिंग','Analytics':'विश्लेषण','Backtesting':'बैकटेस्टिंग',
    'Trade History':'ट्रेड इतिहास','Trading Sidekick':'ट्रेडिंग सहायक','Management':'प्रबंधन','Broker Connections':'ब्रोकर कनेक्शन',
    'Trading Accounts':'ट्रेडिंग खाते','Risk Management':'जोखिम प्रबंधन','Settings':'सेटिंग्स','Trader':'ट्रेडर','Owner':'मालिक',
    'Account profile':'खाता प्रोफ़ाइल','Risk ceiling':'जोखिम सीमा','Connected':'कनेक्टेड','Offline':'ऑफ़लाइन',
    'Emergency Stop':'आपातकालीन रोक','Resume Trading':'ट्रेडिंग फिर शुरू करें','Owner Dashboard':'मालिक डैशबोर्ड',
    'Owner Console':'मालिक कंसोल','Switch to':'बदलें','Trader View':'ट्रेडर दृश्य','Workspace Settings':'वर्कस्पेस सेटिंग्स',
    'Lock REAL Environment':'रियल वातावरण लॉक करें','Platform Owner':'प्लेटफ़ॉर्म मालिक','Trader Account':'ट्रेडर खाता',
  },
  ar: {
    'Language':'اللغة','English':'الإنجليزية','Urdu':'الأردية','Hindi':'الهندية','Arabic':'العربية',
    'Workspace':'مساحة العمل','Overview':'نظرة عامة','Market News':'أخبار السوق','Economic Calendar':'التقويم الاقتصادي',
    'Research':'الأبحاث','Broker Finder':'البحث عن وسيط','Trading':'التداول','Live Trading':'التداول المباشر',
    'Charts Analysis':'تحليل الرسوم البيانية','Open Positions':'الصفقات المفتوحة','Orders':'الأوامر','Strategy Builder':'منشئ الاستراتيجيات',
    'My Strategies':'استراتيجياتي','Automated Trading':'التداول الآلي','Analytics':'التحليلات','Backtesting':'اختبار الاستراتيجيات',
    'Trade History':'سجل التداول','Trading Sidekick':'مساعد التداول','Management':'الإدارة','Broker Connections':'اتصالات الوسطاء',
    'Trading Accounts':'حسابات التداول','Risk Management':'إدارة المخاطر','Settings':'الإعدادات','Trader':'متداول','Owner':'المالك',
    'Account profile':'ملف الحساب','Risk ceiling':'حد المخاطر','Connected':'متصل','Offline':'غير متصل',
    'Emergency Stop':'إيقاف الطوارئ','Resume Trading':'استئناف التداول','Owner Dashboard':'لوحة تحكم المالك',
    'Owner Console':'لوحة المالك','Switch to':'التبديل إلى','Trader View':'واجهة المتداول','Workspace Settings':'إعدادات مساحة العمل',
    'Lock REAL Environment':'قفل بيئة التداول الحقيقي','Platform Owner':'مالك المنصة','Trader Account':'حساب المتداول',
  },
};

interface LanguageContextValue { language: AppLanguage; setLanguage: (language: AppLanguage) => void; t: (text: string) => string; }
const LanguageContext = createContext<LanguageContextValue | null>(null);

export const LanguageProvider: React.FC<React.PropsWithChildren> = ({ children }) => {
  const [language, setLanguageState] = useState<AppLanguage>(() => {
    const saved = window.localStorage.getItem('algonex-language');
    return saved === 'ur' || saved === 'hi' || saved === 'ar' ? saved : 'en';
  });
  const setLanguage = (next: AppLanguage) => {
    setLanguageState(next);
    window.localStorage.setItem('algonex-language', next);
  };
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ur' || language === 'ar' ? 'rtl' : 'ltr';
  }, [language]);
  const value = useMemo(() => ({ language, setLanguage, t: (text: string) => translations[language][text] || text }), [language]);
  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider');
  return context;
};
