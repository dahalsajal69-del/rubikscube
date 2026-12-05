import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

// Suppress deprecated THREE.Clock warning triggered by @react-three/fiber with Three.js r183+
const originalWarn = console.warn;
console.warn = (...args: unknown[]) => {
  if (
    typeof args[0] === 'string' &&
    (args[0].includes('Clock: This module has been deprecated') ||
      args[0].includes('THREE.Clock: This module has been deprecated'))
  ) {
    return;
  }
  originalWarn.apply(console, args);
};

// Safeguard against third-party extension injection errors
window.addEventListener('error', (event) => {
  if (
    event.filename?.startsWith('chrome-extension://') ||
    event.message?.includes('Cannot set property fetch')
  ) {
    event.preventDefault();
    event.stopPropagation();
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
