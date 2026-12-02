// Entry point (owner: frontend-engineer). Global styles live in src/styles/ (ux-designer); they are pulled in
// by glob so the build works whether or not those files exist yet. The shell's own scoped CSS is imported by App.jsx.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';

import.meta.glob('./styles/*.css', { eager: true });

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
