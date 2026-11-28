import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';
import { captureClientError, initFrontendSentry, Sentry } from './utils/sentry';

initFrontendSentry();

function CrashFallback({ error, eventId, resetError }) {
  return (
    <div className="min-h-screen bg-[#07090E] text-white flex items-center justify-center p-6">
      <div className="max-w-md w-full rounded-2xl bg-[#0D1119] border border-rose-500/30 p-6 space-y-4 shadow-2xl">
        <div className="text-xs font-bold uppercase tracking-wider text-rose-400">
          NEXIS Proactive Error Guard
        </div>
        <h1 className="text-lg font-extrabold">Something went wrong</h1>
        <p className="text-xs text-slate-400">
          This runtime issue was automatically captured for diagnostics.
          {eventId ? ` Reference ID: ${eventId}` : ''}
        </p>
        {error?.message && (
          <pre className="p-3 rounded-xl bg-black/50 border border-white/10 text-[11px] text-rose-300 overflow-x-auto">
            {error.message}
          </pre>
        )}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={resetError}
            className="flex-1 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white"
          >
            Recover View
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-white"
          >
            Reload
          </button>
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Sentry.ErrorBoundary
      fallback={(props) => <CrashFallback {...props} />}
      onError={(error, componentStack) => {
        captureClientError(error, {
          route: window.location.pathname,
          level: 'fatal',
          extra: { componentStack },
        });
      }}
    >
      <App />
    </Sentry.ErrorBoundary>
  </React.StrictMode>
);
