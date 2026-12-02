import { defineConfig } from 'vite';

// https://vitejs.dev/config
export default defineConfig({
  build: {
    rollupOptions: {
      // The SDK uses import.meta.url to find its native CLI binary, which breaks when bundled to CJS.
      external: ['@anthropic-ai/claude-agent-sdk'],
    },
  },
});
