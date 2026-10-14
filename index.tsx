
import './index.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import ErrorBoundary from './components/ErrorBoundary';
import ConfirmDialogHost from './components/common/ConfirmDialogHost';
import { installInAppAlert } from './utils/confirmDialog';

// Message boxes must work in browsers that suppress native dialogs.
installInAppAlert();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
      <ConfirmDialogHost />
    </ErrorBoundary>
  </React.StrictMode>
);

// PWA Service Worker Registration
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        // Check for updates every hour
        setInterval(() => { registration.update(); }, 60 * 60 * 1000);
      })
      .catch((_error) => {
        // SW registration failure is non-fatal; app still works without offline support
      });

    // Reload when new service worker takes control
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      window.location.reload();
    });
  });
}

// Make database initialization available globally for manual use
// Database initialization module is specific to local environment and not included in production build
// import('./databaseInit').then(({ initializeDatabase }) => {
//   (window as any).initializeNeoLinkDatabase = initializeDatabase;
//   console.log('🔧 Database initialization available: run initializeNeoLinkDatabase() in console');
// });
