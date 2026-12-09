import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * The app root that holds node_modules: the project folder in development, app.asar.unpacked in a packaged app.
 * The main process runs from .vite/build, and binaries must sit outside the asar archive to be spawned.
 */
const APP_ROOT = path.join(__dirname, '..', '..').replace(/app\.asar$/, 'app.asar.unpacked');

/** The path of a binary that an npm dependency ships, or null when that package is not installed. */
function dependencyBinary(packageName: string, binaryName: string): string | null {
  const binary = path.join(APP_ROOT, 'node_modules', packageName, binaryName);

  if (!existsSync(binary)) {
    return null;
  }

  return binary;
}

/** The Claude Code binary of the Claude Agent SDK for this platform, or null to let the SDK find it. */
export function claudeBinary(): string | null {
  return dependencyBinary(
    `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`,
    'claude',
  );
}

/** The Backlog.md binary the app ships for this platform, or null when it is missing. */
export function backlogBinary(): string | null {
  const platform = process.platform === 'win32' ? 'windows' : process.platform;
  const binaryName = process.platform === 'win32' ? 'backlog.exe' : 'backlog';

  return dependencyBinary(`backlog.md-${platform}-${process.arch}`, binaryName);
}

/** The command that runs Backlog.md: the shipped binary, or `backlog` on the PATH when it is missing. */
export function backlogCommand(): string {
  return backlogBinary() ?? 'backlog';
}

/** The PATH of agent processes, with the shipped Backlog.md first so a `backlog` command an agent runs uses it. */
export function agentPath(): string {
  const backlog = backlogBinary();
  const current = process.env.PATH ?? '';

  if (!backlog) {
    return current;
  }

  return [path.dirname(backlog), current].filter((part) => part !== '').join(path.delimiter);
}
