import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Load Flagsmith DevProxy floating Shadow-DOM DevTools widget dynamically (zero Vite bundle warning)
if (typeof document !== 'undefined' && !document.getElementById('devproxy-widget-loader')) {
  const s = document.createElement('script');
  s.id = 'devproxy-widget-loader';
  s.src = '/_devproxy/widget.js';
  s.defer = true;
  document.head.appendChild(s);
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
