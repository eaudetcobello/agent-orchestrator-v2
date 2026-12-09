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

/**
 * The dependencies the app ships in node_modules: the Claude Agent SDK, which the main build leaves external,
 * and Backlog.md, each with its platform binary.
 */
const SHIPPED_PATHS = ['/node_modules/@anthropic-ai/claude-agent-sdk', '/node_modules/backlog.md'];

/** Whether packaging skips a file. It keeps the Vite build, package.json, the shipped dependencies, and the folders that lead to them. */
function ignoreFile(file: string): boolean {
  if (!file) {
    return false;
  }

  const kept = ['/.vite', '/package.json', ...SHIPPED_PATHS];
  const isKept = kept.some((path) => file.startsWith(path));
  const leadsToKept = SHIPPED_PATHS.some((path) => path.startsWith(file + '/'));

  return !isKept && !leadsToKept;
}

/**
 * Signs a packaged macOS app again, ad hoc, when no Developer ID identity signs it. The fuses change the Electron binary after packaging,
 * which breaks its signature, and macOS then calls the downloaded app damaged instead of offering Open Anyway.
 */
function signAdHoc(outputPaths: string[], appName: string): void {
  for (const outputPath of outputPaths) {
    const app = join(outputPath, `${appName}.app`);
    execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  }
}

/** The Developer ID identity that signs the macOS app, from APPLE_SIGNING_IDENTITY. Without it the app is signed ad hoc. */
const SIGNING_IDENTITY = process.env.APPLE_SIGNING_IDENTITY;

/**
 * Entitlements of the Claude and Backlog.md binaries. Both are Bun executables, which need JIT
 * and writable executable memory under the hardened runtime.
 */
const BUN_ENTITLEMENTS = [
  'com.apple.security.cs.allow-jit',
  'com.apple.security.cs.allow-unsigned-executable-memory',
  'com.apple.security.cs.disable-library-validation',
];

/** The signing options of one file: the Bun entitlements for the shipped binaries, the osx-sign defaults for the rest. */
function signOptionsForFile(filePath: string): { entitlements?: string[] } {
  if (filePath.includes('app.asar.unpacked')) {
    return { entitlements: BUN_ENTITLEMENTS };
  }

  return {};
}

/**
 * The credentials that notarize the signed app: the notarytool keychain profile named by NOTARYTOOL_PROFILE,
 * else an Apple ID with an app-specific password, else an App Store Connect API key, else nothing.
 */
function notarizeOptions(): NonNullable<ForgeConfig['packagerConfig']>['osxNotarize'] {
  const env = process.env;

  if (env.NOTARYTOOL_PROFILE) {
    return { keychainProfile: env.NOTARYTOOL_PROFILE };
  }

  if (env.APPLE_ID && env.APPLE_PASSWORD && env.APPLE_TEAM_ID) {
    return {
      appleId: env.APPLE_ID,
      appleIdPassword: env.APPLE_PASSWORD,
      teamId: env.APPLE_TEAM_ID,
    };
  }

  if (env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER) {
    return {
      appleApiKey: env.APPLE_API_KEY,
      appleApiKeyId: env.APPLE_API_KEY_ID,
      appleApiIssuer: env.APPLE_API_ISSUER,
    };
  }

  return undefined;
}

const config: ForgeConfig = {
  packagerConfig: {
    // The Claude and Backlog.md binaries must sit outside the archive to be spawned.
    asar: { unpack: '**/node_modules/{@anthropic-ai/claude-agent-sdk-*,backlog.md-*}/**' },
    ignore: ignoreFile,
    ...(SIGNING_IDENTITY
      ? {
          osxSign: { identity: SIGNING_IDENTITY, optionsForFile: signOptionsForFile },
          osxNotarize: notarizeOptions(),
        }
      : {}),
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
    async postPackage(forgeConfig, { platform, outputPaths }) {
      if (platform !== 'darwin' || SIGNING_IDENTITY) {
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
