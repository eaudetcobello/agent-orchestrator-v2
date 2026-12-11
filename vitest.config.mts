import { defineConfig } from 'vitest/config';
import renderer from './vite.renderer.config.mjs';

export default defineConfig({ resolve: renderer.resolve });
