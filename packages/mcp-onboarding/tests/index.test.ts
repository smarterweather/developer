// Runs the real entry point (src/index.ts) with stubbed argv, streams and fetch,
// so the acceptance a caller gives is seen to reach the mint, and only then.
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const FAKE = `sw_live_${'op'.repeat(20)}`;
const KEY_LEAK_RE = /sw_(?:live|test)_[A-Za-z0-9_-]{20,}/;
const spawn = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  spawn,
}));

class Exit extends Error {
  constructor(readonly code: unknown) {
    super(`exit ${String(code)}`);
  }
}

const argv = process.argv;
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
let envFile: string;
let signalListeners: Function[][];
let mintBodies: unknown[];
let requests: number;

beforeEach(() => {
  vi.resetModules();
  spawn.mockReset();
  envFile = join(mkdtempSync(join(tmpdir(), 'sw-index-')), '.env');
  vi.stubEnv('SMARTERWEATHER_ENV_FILE', envFile);
  vi.stubEnv('SMARTERWEATHER_API_KEY', '');
  signalListeners = SIGNALS.map((s) => process.listeners(s));
  requests = 0;
  mintBodies = [];
  vi.stubGlobal('fetch', async (input: unknown, init?: RequestInit) => {
    requests += 1;
    if (String(input).endsWith('/developer/keys/trial/challenge')) {
      return Response.json({ challenge_token: 'sw-pow-vector-v1', difficulty_bits: 12 });
    }
    mintBodies.push(JSON.parse(String(init?.body)));
    return Response.json({ api_key: FAKE });
  });
});

afterEach(() => {
  process.argv = argv;
  SIGNALS.forEach((s, i) => {
    for (const l of process.listeners(s)) {
      if (!signalListeners[i].includes(l)) process.off(s, l as () => void);
    }
  });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function runCli(...args: string[]): Promise<{ code: unknown; output: string; stdout: string }> {
  process.argv = ['node', 'index.js', ...args];
  let stdout = '';
  let stderr = '';
  const toStdout = (chunk: unknown): boolean => {
    stdout += `${String(chunk)}\n`;
    return true;
  };
  vi.spyOn(process.stdout, 'write').mockImplementation(toStdout);
  vi.spyOn(console, 'log').mockImplementation(toStdout);
  vi.spyOn(console, 'error').mockImplementation((chunk) => {
    stderr += `${String(chunk)}\n`;
  });
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Exit(code);
  });
  const code = await import('../src/index.js').then(
    () => 'still running',
    (e: unknown) => {
      if (e instanceof Exit) return e.code;
      throw e;
    },
  );
  return { code, output: stdout + stderr, stdout };
}

describe('entry point: trial', () => {
  it('passes --accept-terms through to the mint', async () => {
    const { code, output } = await runCli('trial', '--accept-terms');
    expect(code).toBe(0);
    expect(mintBodies).toMatchObject([{ accept_terms: true }]);
    expect(readFileSync(envFile, 'utf8')).toContain(FAKE);
    expect(output.trimEnd().split('\n').at(-1)).toContain(`reads the key from ${envFile},`);
    expect(KEY_LEAK_RE.test(output)).toBe(false);
  });

  it.each([
    [3, ['trial']],
    [2, ['trial', '--accept-terms', 'false']],
    [2, ['--accept-terms=true', 'trial']],
    [0, ['trial', '--accept-terms', '--help']],
  ])('exits %i and sends nothing for %j', async (expected, args) => {
    const { code } = await runCli(...args);
    expect(code).toBe(expected);
    expect(requests).toBe(0);
    expect(spawn).not.toHaveBeenCalled();
    expect(existsSync(envFile)).toBe(false);
  });
});

describe('entry point: usage errors', () => {
  const TICKET = ['sw', 'claim', 'st'.repeat(12)].join('_');

  it.each([
    ['trial', FAKE],
    ['trial', '--json', FAKE],
    ['trial', `--accept-terms=${FAKE}`],
    ['trial', `https://example.com/claim#ticket=${TICKET}`],
    [FAKE],
    [`KEY=${FAKE}`, 'trial'],
  ])('never prints a key back: case %#', async (...args) => {
    const { code, output } = await runCli(...args);
    expect(code).toBe(2);
    expect(output).toContain('…');
    expect(output).not.toContain(FAKE);
    expect(output).not.toContain(TICKET);
    expect(requests).toBe(0);
  });

  it.each([
    [['trial', '--json', '--accept-terms', 'false'], 'trial does not take "false"'],
    [['--accept-terms', '--json'], '--accept-terms works only with trial'],
  ])('with --json prints one error object on stdout: %j', async (args, detail) => {
    const { code, output, stdout } = await runCli(...args);
    expect(code).toBe(2);
    expect(JSON.parse(stdout)).toEqual({ status: 'error', error: 'usage', detail });
    expect(output).toBe(stdout);
  });
});

describe('entry point: stdio start_trial', () => {
  it('passes the tool arguments through to the mint', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    vi.spyOn(process, 'stdin', 'get').mockReturnValue(stdin as unknown as typeof process.stdin);
    vi.spyOn(process, 'stdout', 'get').mockReturnValue(stdout as unknown as typeof process.stdout);
    spawn.mockReturnValue(
      Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough() }),
    );
    process.argv = ['node', 'index.js'];
    await import('../src/index.js');

    const call = async (id: number, args: unknown) => {
      const line = new Promise<string>((resolve) => {
        stdout.once('data', (c: Buffer) => resolve(c.toString('utf8')));
      });
      stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: 'start_trial', arguments: args } })}\n`,
      );
      return line;
    };

    expect(JSON.parse(await call(1, {})).result.structuredContent.status).toBe('terms_required');
    expect(requests).toBe(0);
    const accepted = await call(2, { accept_terms: true });
    expect(JSON.parse(accepted).result.structuredContent.status).toBe('ok');
    expect(mintBodies).toMatchObject([{ accept_terms: true }]);
    expect(KEY_LEAK_RE.test(accepted)).toBe(false);
  });
});
