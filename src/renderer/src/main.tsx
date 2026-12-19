import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';

type ErrorBoundaryState = {
  error: Error | null;
};

class AppErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#121214',
            color: '#f2f3f5',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            fontFamily: 'Segoe UI, system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 540,
              background: '#1a1b1e',
              border: '1px solid #3c3f46',
              borderRadius: 12,
              padding: 24,
            }}
          >
            <h2 style={{ margin: '0 0 8px', color: '#ff8e90' }}>Ошибка интерфейса Bunker P2P</h2>
            <p style={{ margin: '0 0 12px', color: '#b5bac1', fontSize: 13 }}>
              {this.state.error.message || String(this.state.error)}
            </p>
            <pre
              style={{
                margin: '0 0 16px',
                padding: 12,
                borderRadius: 8,
                background: '#121214',
                color: '#b5bac1',
                fontSize: 11,
                overflowX: 'auto',
                maxHeight: 220,
              }}
            >
              {this.state.error.stack || ''}
            </pre>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                padding: '9px 16px',
                borderRadius: 8,
                border: 0,
                background: '#5865f2',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Перезагрузить
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

window.addEventListener('error', (event) => {
  const root = document.getElementById('root');
  if (root && root.childElementCount === 0) {
    root.innerHTML = `<div style="padding:24px;color:#ff8e90;font-family:Segoe UI,sans-serif;background:#121214;min-height:100vh"><h3>Ошибка запуска:</h3><pre style="white-space:pre-wrap;color:#f2f3f5">${String(event.message || event.error)}</pre></div>`;
  }
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
