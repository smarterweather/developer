// Shared .env sink for start_trial, CLI trial/login, and proxy create/rotate.
// Every recommended mint path writes SMARTERWEATHER_API_KEY (0600, gitignored)
// and returns only a 12-char prefix — never the bearer.

import { basename, dirname } from 'node:path';
import {
  assertEnvDirWritable,
  displayPrefix,
  ensureGitignore,
  isGitTracked,
  isUsableKey,
  readExistingKey,
  replaceEnvKey,
  resolveEnvPath,
  upsertEnvKey,
  type EnvTarget,
} from './env.js';

export { displayPrefix, readExistingKey, resolveEnvPath };
export type { EnvTarget };

export type SinkWritten = {
  key_prefix: string;
  env_path: string;
  /** The key is saved, but .env is not in .gitignore. */
  warning?: string;
};

/** `env_path` is set only when the key is in that file; a process-env key has no file. */
export type AlreadyConfigured = {
  status: 'already_configured';
  key_prefix: string;
  source: 'process_env' | 'env_file';
  env_path?: string;
};

export type SinkResolveDeps = {
  envFile?: string;
  rootUris?: string[];
  cwd: string;
  homedir: string;
  processEnvKey?: string;
};

/** Resolve the .env target or return the path error string. */
export function resolveSinkTarget(deps: SinkResolveDeps): EnvTarget {
  return resolveEnvPath({
    envFile: deps.envFile,
    rootUris: deps.rootUris,
    cwd: deps.cwd,
    homedir: deps.homedir,
  });
}

/** Refusal copy when the target .env is committed to git; checked before any mint. */
export function trackedEnvError(targetPath: string): string | undefined {
  if (!isGitTracked(targetPath)) return undefined;
  return `${targetPath} is tracked by git, so a key written there would be committed. Run \`git rm --cached ${basename(targetPath)}\` (and rotate any key already committed), or set SMARTERWEATHER_ENV_FILE to an untracked path, then retry.`;
}

/** If process env or the target .env already has a usable key, return already_configured. */
export function checkAlreadyConfigured(
  processEnvKey: string | undefined,
  targetPath: string,
): AlreadyConfigured | undefined {
  if (isUsableKey(processEnvKey)) {
    return {
      status: 'already_configured',
      key_prefix: displayPrefix(processEnvKey.trim()),
      source: 'process_env',
    };
  }
  const fromFile = readExistingKey(targetPath);
  if (!isUsableKey(fromFile)) return undefined;
  return {
    status: 'already_configured',
    key_prefix: displayPrefix(fromFile),
    source: 'env_file',
    env_path: targetPath,
  };
}

/** Handling copy for an already_configured result; never contains the key. */
export function alreadyConfiguredHandling(a: AlreadyConfigured): string {
  return a.source === 'env_file'
    ? `SMARTERWEATHER_API_KEY is already in ${a.env_path}; not shown. Remove that line to mint a fresh key.`
    : 'SMARTERWEATHER_API_KEY is already set in this process environment; not shown. Unset it to write a key to .env.';
}

/** Refusal copy when a key could not be saved safely at the target; checked before any key exists. */
export function unwritableEnvError(targetPath: string): string | undefined {
  try {
    readExistingKey(targetPath);
    assertEnvDirWritable(dirname(targetPath));
    return undefined;
  } catch (err) {
    return `no key was created or replaced: ${targetPath} cannot be written and kept out of git (${(err as Error).message}). Fix that, then retry. If only .gitignore is read-only, adding .env to it is enough.`;
  }
}

/** Runs after the key is saved: a .gitignore failure is reported and never loses the key. */
function sinkWritten(envPath: string, key: string): SinkWritten {
  const written: SinkWritten = { key_prefix: displayPrefix(key), env_path: envPath };
  try {
    ensureGitignore(dirname(envPath));
  } catch (err) {
    written.warning = `The key is saved in ${envPath}, but .env could not be added to .gitignore (${(err as Error).message}). Add it before you commit.`;
  }
  return written;
}

/**
 * Write a new key (fails if a usable one is set), then ensure .gitignore has .env.
 * A placeholder line counts as unset everywhere else, so it is replaced here too.
 */
export function writeNewKey(envPath: string, key: string): SinkWritten {
  const current = readExistingKey(envPath);
  if (current !== undefined && !isUsableKey(current)) replaceEnvKey(envPath, key);
  else upsertEnvKey(envPath, key);
  return sinkWritten(envPath, key);
}

/** Replace the key line (or append), then ensure .gitignore has .env. */
export function writeReplacedKey(envPath: string, key: string): SinkWritten {
  replaceEnvKey(envPath, key);
  return sinkWritten(envPath, key);
}
