import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.error('ALGONEX X app install support could not initialize:', error);
    });
  });
}

createRoot(document.getElementById('root')!).render(<App />);
