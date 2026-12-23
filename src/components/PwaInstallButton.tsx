import React, { useEffect, useState } from 'react';
import { Download, MonitorDown, Smartphone, X } from 'lucide-react';

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }> };

const isIos = () => /iphone|ipad|ipod/i.test(window.navigator.userAgent) && !(window as Window & { MSStream?: unknown }).MSStream;
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

export const PwaInstallButton: React.FC = () => {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [installed, setInstalled] = useState(() => isStandalone());
  const [ios, setIos] = useState(false);

  useEffect(() => {
    setIos(isIos());
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallPrompt(event as InstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setInstallPrompt(null); setShowHelp(false); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  const install = async () => {
    if (!installPrompt) { setShowHelp(true); return; }
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice;
    if (choice.outcome === 'accepted') setInstallPrompt(null);
  };

  if (installed) return <span className="hidden xl:inline-flex items-center gap-1 rounded-md border border-emerald-300/30 bg-emerald-400/10 px-2 py-1.5 text-[10px] font-bold text-emerald-100"><MonitorDown className="h-3.5 w-3.5" /> App installed</span>;

  return <>
    <button type="button" onClick={install} title="Install ALGONEX X on this device" aria-label="Install ALGONEX X" className="inline-flex h-8 min-w-[66px] items-center justify-center gap-1 rounded-lg border border-sky-300/50 bg-sky-400/15 px-2 sm:px-2.5 text-[10px] font-extrabold text-white hover:bg-sky-400/25 transition-colors whitespace-nowrap shrink-0">
      <Download className="h-3.5 w-3.5" /><span className="inline">Install</span>
    </button>
    {showHelp && <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/60 p-4" onClick={() => setShowHelp(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="install-help-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-[#101D30] dark:text-white">
        <div className="mb-3 flex items-center justify-between"><div className="flex items-center gap-2"><Smartphone className="h-5 w-5 text-sky-500" /><h2 id="install-help-title" className="text-sm font-extrabold">Install ALGONEX X</h2></div><button type="button" onClick={() => setShowHelp(false)} aria-label="Close install instructions" className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X className="h-4 w-4" /></button></div>
        {ios ? <><p className="text-xs leading-5 text-slate-600 dark:text-slate-300">On iPhone or iPad, open this site in Safari, tap the <strong>Share</strong> icon, then choose <strong>Add to Home Screen</strong>.</p></> : <><p className="text-xs leading-5 text-slate-600 dark:text-slate-300">In Chrome or Edge, open the browser menu and choose <strong>Install ALGONEX X</strong> or <strong>Apps → Install this site as an app</strong>. You can then launch it from your desktop, Start menu or app launcher.</p><p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400">If the install option is missing, make sure you are using the latest browser and open this site over HTTPS.</p></>}
        <button type="button" onClick={() => setShowHelp(false)} className="mt-4 w-full rounded-lg bg-[#0B2F55] px-3 py-2 text-xs font-bold text-white">Got it</button>
      </div>
    </div>}
  </>;
};
