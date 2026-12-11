import { isMobileApp } from '@/lib/platform';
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

if (isMobileApp()) routeExternalLinks(openExternal);
