import { isIos, isLinux, isMobileApp } from '@/lib/platform';
import { routeExternalLinks } from '@/lib/android';
import { openExternal } from '@/lib/native';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if (isMobileApp() || isLinux()) routeExternalLinks(openExternal);

// The web view has its own audio session; without this iOS treats the music as page sound.
if (isIos()) {
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
}
