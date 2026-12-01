// Vite config. Scaffold by systems-architect (ADR 0001). Security-relevant settings
// (envPrefix, no sourcemaps) are part of REQ-SEC-01; change them only via an ADR.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Only variables with this prefix are ever exposed to client code. The default
  // VITE_ prefix is deliberately NOT used, so a mis-named VITE_ANTHROPIC_API_KEY
  // can never be inlined into dist/ (REQ-SEC-01). No secret may use this prefix.
  envPrefix: 'MGFS_PUBLIC_',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2022',
  },
  worker: {
    format: 'es',
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
