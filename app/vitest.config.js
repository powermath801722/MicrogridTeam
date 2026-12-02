// Vitest config. Scaffold by systems-architect (ADR 0001).
// Two projects: *.test.jsx run in jsdom (React components), everything else in node
// (engine, functions, build/security checks).
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.js';

const NODE_TESTS = ['tests/**/*.test.{js,mjs}', 'src/**/*.test.{js,mjs}'];
const DOM_TESTS = ['tests/**/*.test.jsx', 'src/**/*.test.jsx'];

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // QA D-11: jsdom + axe tests (Resources, Dashboard) can exceed Vitest's 5 s default on a loaded machine.
      // A longer ceiling only stops false timeouts; no assertion is relaxed. Applies to both projects via extends.
      testTimeout: 20000,
      hookTimeout: 20000,
      restoreMocks: true,
      unstubEnvs: true,
      unstubGlobals: true,
      projects: [
        {
          extends: true,
          test: { name: 'node', environment: 'node', include: NODE_TESTS },
        },
        {
          extends: true,
          test: {
            name: 'dom',
            environment: 'jsdom',
            include: DOM_TESTS,
            setupFiles: ['./vitest.setup.dom.js'],
          },
        },
      ],
    },
  }),
);
