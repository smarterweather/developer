import { spawnSync } from 'node:child_process';
import {
  accessSync,
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

export const KEY_VAR = 'SMARTERWEATHER_API_KEY';
export const ENV_FILE_VAR = 'SMARTERWEATHER_ENV_FILE';

const DISPLAY_PREFIX_LEN = 12;

export function displayPrefix(key: string): string {
  return key.slice(0, DISPLAY_PREFIX_LEN);
}

const KEY_SHAPED_RE = /sw_(?:live|test|trial|claim|internal_[a-z0-9-]{1,32})_[A-Za-z0-9_-]{8,}/g;

/** Text safe to print back to the caller: any key or claim ticket in it is cut to its prefix. */
export function maskKeys(text: string): string {
  return text.replace(KEY_SHAPED_RE, (k) => `${displayPrefix(k)}…`);
}

export function isGuardedCwd(cwd: string, homedir: string): boolean {
  return resolve(cwd) === resolve('/') || resolve(cwd) === resolve(homedir);
}

const UNEXPANDED_RE = /^\$\{.+\}$/;

/** Empty or still-unexpanded `${…}` (a host that didn't interpolate) counts as unset. */
export function isUsableKey(value: string | undefined): value is string {
  if (value === undefined) return false;
  const trimmed = value.trim();
  return trimmed !== '' && !UNEXPANDED_RE.test(trimmed);
}

export function parseEnvKey(contents: string): string | undefined {
  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const name = line.slice(0, eq).trim();
    if (name !== KEY_VAR) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value || undefined;
  }
  return undefined;
}

export function fileUriToPath(uri: string): string | undefined {
  if (!uri.startsWith('file://')) return undefined;
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== 'file:') return undefined;
    if (parsed.hostname && parsed.hostname !== 'localhost' && parsed.hostname !== '') {
      return undefined;
    }
    return decodeURIComponent(parsed.pathname);
  } catch {
    return undefined;
  }
}

export type EnvTarget =
  | { ok: true; path: string; source: 'env' | 'root' | 'cwd' }
  | { ok: false; error: string };

export function resolveEnvPath(opts: {
  envFile?: string;
  rootUris?: string[];
  cwd: string;
  homedir: string;
}): EnvTarget {
  if (opts.envFile && opts.envFile.trim()) {
    return { ok: true, path: resolve(opts.envFile.trim()), source: 'env' };
  }

  for (const uri of opts.rootUris ?? []) {
    const dir = fileUriToPath(uri);
    if (!dir) continue;
    if (isGuardedCwd(dir, opts.homedir)) continue;
    return { ok: true, path: resolve(dir, '.env'), source: 'root' };
  }

  if (isGuardedCwd(opts.cwd, opts.homedir)) {
    return {
      ok: false,
      error:
        'no writable project directory: set SMARTERWEATHER_ENV_FILE or open a project folder (not / or $HOME)',
    };
  }

  return { ok: true, path: resolve(opts.cwd, '.env'), source: 'cwd' };
}

export function readExistingKey(filePath: string): string | undefined {
  try {
    return parseEnvKey(readFileSync(filePath, 'utf8'));
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined;
    throw err;
  }
}

/** True when git tracks `filePath`. No git, not a repo, or untracked → false. */
export function isGitTracked(filePath: string): boolean {
  const res = spawnSync('git', ['ls-files', '--error-unmatch', '--', basename(filePath)], {
    cwd: dirname(filePath),
    stdio: 'ignore',
    timeout: 5000,
  });
  return res.status === 0;
}

function writeAtomic(filePath: string, body: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, body, { encoding: 'utf8', mode: 0o600 });
    renameSync(tmp, filePath);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  chmodSync(filePath, 0o600);
}

export function upsertEnvKey(filePath: string, key: string): void {
  let existing = '';
  try {
    existing = readFileSync(filePath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  if (existing && parseEnvKey(existing) !== undefined) {
    throw new Error(`${KEY_VAR} already set in ${filePath}`);
  }

  const next =
    existing.length === 0 || existing.endsWith('\n')
      ? `${existing}${KEY_VAR}=${key}\n`
      : `${existing}\n${KEY_VAR}=${key}\n`;

  writeAtomic(filePath, next);
}

/** Replace (or append) SMARTERWEATHER_API_KEY. Atomic tmp+rename, mode 0600. */
export function replaceEnvKey(filePath: string, key: string): void {
  let existing = '';
  try {
    existing = readFileSync(filePath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  const lines = existing.length === 0 ? [] : existing.split(/\r?\n/);
  let replaced = false;
  const out: string[] = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      out.push(rawLine);
      continue;
    }
    const eq = trimmed.indexOf('=');
    if (eq >= 0 && trimmed.slice(0, eq).trim() === KEY_VAR) {
      if (!replaced) {
        out.push(`${KEY_VAR}=${key}`);
        replaced = true;
      }
      continue;
    }
    out.push(rawLine);
  }
  if (!replaced) {
    if (out.length > 0 && out[out.length - 1] === '') {
      out[out.length - 1] = `${KEY_VAR}=${key}`;
      out.push('');
    } else {
      out.push(`${KEY_VAR}=${key}`);
    }
  }

  let body = out.join('\n');
  if (!body.endsWith('\n')) body += '\n';
  writeAtomic(filePath, body);
}

function readGitignore(gi: string): { body: string; ignoresEnv: boolean } {
  let body = '';
  try {
    body = readFileSync(gi, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const lines = body.split(/\r?\n/);
  return {
    body,
    ignoresEnv: lines.some((line) => line.trim() === '.env' || line.trim() === '/.env'),
  };
}

/** Throws when `dir` cannot take a new .env and its .gitignore line. Writes nothing. */
export function assertEnvDirWritable(dir: string): void {
  let existing = resolve(dir);
  while (!existsSync(existing)) existing = dirname(existing);
  accessSync(existing, constants.W_OK | constants.X_OK);
  const gi = resolve(dir, '.gitignore');
  const { ignoresEnv } = readGitignore(gi);
  if (!ignoresEnv && existsSync(gi)) accessSync(gi, constants.W_OK);
}

export function ensureGitignore(dir: string): void {
  const gi = resolve(dir, '.gitignore');
  const { body, ignoresEnv } = readGitignore(gi);
  if (ignoresEnv) return;
  const prefix = body.length === 0 || body.endsWith('\n') ? '' : '\n';
  writeFileSync(gi, `${body}${prefix}.env\n`, { encoding: 'utf8' });
}
