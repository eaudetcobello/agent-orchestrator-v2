import type { ForgeConfig } from '@electron-forge/shared-types';
import { MakerSquirrel } from '@electron-forge/maker-squirrel';
import { MakerZIP } from '@electron-forge/maker-zip';
import { MakerDMG } from '@electron-forge/maker-dmg';
import { MakerDeb } from '@electron-forge/maker-deb';
import { MakerRpm } from '@electron-forge/maker-rpm';
import { VitePlugin } from '@electron-forge/plugin-vite';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { FuseV1Options, FuseVersion } from '@electron/fuses';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

/** The Claude Agent SDK and its platform binary: the main build leaves the SDK external, so the app ships it in node_modules. */
const SDK_PATH = '/node_modules/@anthropic-ai/claude-agent-sdk';

/** Whether packaging skips a file. It keeps the Vite build, package.json and the SDK, and the folders that lead to them. */
function ignoreFile(file: string): boolean {
  if (!file) {
    return false;
  }

  const kept = ['/.vite', '/package.json', SDK_PATH];
  const isKept = kept.some((path) => file.startsWith(path));
  const leadsToSdk = SDK_PATH.startsWith(file + '/');

  return !isKept && !leadsToSdk;
}

/**
 * Signs a packaged macOS app again, ad hoc. The fuses change the Electron binary after packaging,
 * which breaks its signature, and macOS then calls the downloaded app damaged instead of offering Open Anyway.
 */
function signAdHoc(outputPaths: string[], appName: string): void {
  for (const outputPath of outputPaths) {
    const app = join(outputPath, `${appName}.app`);
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  }
}

const config: ForgeConfig = {
  packagerConfig: {
    // The Claude binary must sit outside the archive to be spawned.
    asar: { unpack: '**/node_modules/@anthropic-ai/claude-agent-sdk-*/**' },
    ignore: ignoreFile,
  },
  rebuildConfig: {},
  makers: [
    new MakerSquirrel({}),
    new MakerZIP({}, ['darwin']),
    new MakerDMG({ format: 'ULFO' }, ['darwin']),
    new MakerRpm({}),
    new MakerDeb({}),
  ],
  hooks: {
    postPackage: async (forgeConfig, { platform, outputPaths }) => {
      if (platform !== 'darwin') {
        return;
      }

      signAdHoc(outputPaths, forgeConfig.packagerConfig.name ?? 'agent-orchestrator-desktop');
    },
  },
  plugins: [
    new VitePlugin({
      // `build` can specify multiple entry builds, which can be Main process, Preload scripts, Worker process, etc.
      // If you are familiar with Vite configuration, it will look really familiar.
      build: [
        {
          // `entry` is just an alias for `build.lib.entry` in the corresponding file of `config`.
          entry: 'src/main.ts',
          config: 'vite.main.config.mts',
          target: 'main',
        },
        {
          entry: 'src/preload.ts',
          config: 'vite.preload.config.mts',
          target: 'preload',
        },
      ],
      renderer: [
        {
          name: 'main_window',
          config: 'vite.renderer.config.mts',
        },
      ],
    }),
    // Fuses are used to enable/disable various Electron functionality
    // at package time, before code signing the application
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
