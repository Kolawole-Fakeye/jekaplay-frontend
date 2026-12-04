import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(<App />);

// Keep the app itself on this laptop so it opens with no internet. Only in the live build.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Ask the browser not to clear this laptop's saved menu and waiting orders when it is short of space.
try {
  navigator.storage?.persist?.();
} catch {
  /* not available */
}
