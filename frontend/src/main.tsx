import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { applyDisplayPrefs } from './components';
import './styles.css';

// Ustawienia wyświetlania przed pierwszym rysowaniem, żeby strona nie mrugała.
applyDisplayPrefs();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
