/**
 * Main Renderer Entry Point
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import './theme.css';
import './counters.css';
import { initTheme } from './theme';
import { AuthGate, AuthProvider } from './auth/AuthContext';
import PostHelperModal from './components/PostHelperModal';

initTheme();

const root = ReactDOM.createRoot(document.getElementById('root')!);

// El navegador integrado carga esta misma interfaz, solo el Post Helper, como modal
if (new URLSearchParams(window.location.search).get('view') === 'post-helper') {
  root.render(
    <React.StrictMode>
      <PostHelperModal />
    </React.StrictMode>
  );
} else {
  root.render(
    <React.StrictMode>
      <AuthProvider>
        <AuthGate>
          <App />
        </AuthGate>
      </AuthProvider>
    </React.StrictMode>
  );
}
