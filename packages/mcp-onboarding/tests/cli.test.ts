import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deviceVerificationUrl,
  KEY_NAME_MAX,
  keyNameForEnvPath,
  parseCliArgs,
  runLoginCli,
  runTrialCli,
  USAGE,
} from '../src/cli.js';
import { resetStartTrialLock } from '../src/trial.js';

const FAKE = `sw_live_${'ij'.repeat(20)}`;
const FAKE_TOKEN = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.faketoken.sig';
const KEY_LEAK_RE = /sw_(?:live|test)_[A-Za-z0-9_-]{20,}/;
const TOKEN_LEAK_RE = /eyJ[A-Za-z0-9_-]{10,}/;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('parseCliArgs', () => {
  it('detects trial/login and --json', () => {
    expect(parseCliArgs(['trial'])).toEqual({
      command: 'trial',
      json: false,
      acceptTerms: false,
    });
    expect(parseCliArgs(['login', '--json'])).toEqual({ command: 'login', json: true });
    expect(parseCliArgs(['--debug'])).toBeNull();
  });

  it('reads --accept-terms before and after the command word', () => {
    const accepted = { command: 'trial', json: false, acceptTerms: true };
    expect(parseCliArgs(['trial', '--accept-terms'])).toEqual(accepted);
    expect(parseCliArgs(['--accept-terms', 'trial'])).toEqual(accepted);
    expect(parseCliArgs(['--json', '--accept-terms', 'trial'])).toEqual({ ...accepted, json: true });
  });

  it.each([
    ['trial', '--accept-terms', 'false'],
    ['trial', '--accept-terms', '--accept-terms=false'],
    ['trial', '--accept-terms=true'],
    ['--accept-terms=true', 'trial'],
    ['trial', '--accept-term'],
    ['trial', 'login'],
    ['--accept-terms'],
    ['--accept-terms', 'login'],
    ['--accept-terms', 'https://mcp.example.com'],
  ])('is a usage error, never acceptance or the bridge: %s %s %s', (...argv) => {
    expect(parseCliArgs(argv.filter((a) => a !== undefined))).toMatchObject({ command: 'usage' });
  });

  it('--help after a command prints help instead of running it', () => {
    expect(parseCliArgs(['trial', '--accept-terms', '--help'])).toEqual({ command: 'help' });
    expect(parseCliArgs(['trial', '-h'])).toEqual({ command: 'help' });
    expect(parseCliArgs(['login', '--help'])).toEqual({ command: 'help' });
  });

  it('routes help and unknown words instead of starting the proxy', () => {
    expect(parseCliArgs(['help'])).toEqual({ command: 'help' });
    expect(parseCliArgs(['--help'])).toEqual({ command: 'help' });
    expect(parseCliArgs(['-h'])).toEqual({ command: 'help' });
    expect(parseCliArgs(['signup'])).toEqual({ command: 'unknown', arg: 'signup' });
    expect(parseCliArgs([])).toBeNull();
    expect(parseCliArgs(['https://mcp.example.com', '--header', 'X:1'])).toBeNull();
  });
});

describe('deviceVerificationUrl', () => {
  it('points at our /device page and encodes the code', () => {
    expect(deviceVerificationUrl('ABCD-EFGH')).toBe(
      'https://developers.smarterweather.com/device?user_code=ABCD-EFGH',
    );
    expect(deviceVerificationUrl('AB CD&x=1')).toBe(
      'https://developers.smarterweather.com/device?user_code=AB%20CD%26x%3D1',
    );
  });
});

describe('keyNameForEnvPath', () => {
  it('labels by the directory holding the .env and caps length', () => {
    expect(keyNameForEnvPath('/work/acme-app/.env')).toBe('cli acme-app');
    expect(keyNameForEnvPath(`/work/${'x'.repeat(100)}/.env`)).toHaveLength(KEY_NAME_MAX);
  });
});

function device(): Response {
  return jsonResponse(200, {
    device_code: 'x',
    user_code: 'Y',
    verification_uri: 'https://example.com',
    expires_in: 100,
    interval: 1,
  });
}

const frozenNow = () => 1_000_000;

const TERMS = 'https://developers.smarterweather.com/legal/terms/';
const ACCEPT = 'npx -y @smarterweather/mcp-onboarding@latest trial --accept-terms';
const STOP_TEXT = `terms_required ${TERMS}
No trial key was created. A trial key is issued under the Smarter Weather Developer Terms, and the person or organization that will use it has to accept them first.
If you are an agent: show that link to the person you are working for and ask whether they accept. Do not accept for them.
After they say yes, run: ${ACCEPT}
If you are that person and you accept, run the same command.
If nobody can answer, stop here and say that a person needs to accept the terms.`;
const CLAIM_NOTE =
  "Whoever opens this link while signed in gets this key in their account. Give it only to the person who should own the key. Do not post or commit it. To see the link again, run the claim_url_again command. It prints the link and never the key, and costs none of the trial's requests. It works until the key is claimed, or until claim_expires_at.";
const NEXT_STEP =
  "If a person is present, offer to add the Weather MCP to their client for this project, even if you did not make a request with the key. Tell them first that the setup reads the key from this project's .env, that you don't need to open the file, and that their client may need a restart. This key works on every Weather MCP tool. Setup: https://developers.smarterweather.com/mcp-server/setup/";
const nextStepElsewhere = (envPath: string) =>
  `If a person is present, offer to add the Weather MCP to their client for this project, even if you did not make a request with the key. Tell them first that the setup reads the key from ${envPath}, that you don't need to open the file, and that their client may need a restart. In the config from the setup page, set SMARTERWEATHER_ENV_FILE to that path, in place of any envFile. This key works on every Weather MCP tool. Setup: https://developers.smarterweather.com/mcp-server/setup/`;
const readKey = (envPath: string) =>
  String.raw`KEY="$(sed -n 's/^SMARTERWEATHER_API_KEY=\(sw_.*\)$/\1/p' '${envPath}')"; `;
const claimUrlAgain = (envPath: string) =>
  `${readKey(envPath)}curl -sS --no-verbose -D - -o /dev/null -H "Authorization: Bearer $KEY" https://api.smarterweather.com/v1/catalog | grep -iE '^(http/|x-trial-claim-url:)'`;
const consume = (envPath: string) =>
  `${readKey(envPath)}curl -sS -H "Authorization: Bearer $KEY" 'https://api.smarterweather.com/v1/weather?lat=41.66&lon=-91.53'. Do not cat .env. If a Weather MCP bridge is already running, restart it so it reads the new key. Nothing else needs a restart.`;
const consumeMcp = (envPath: string) =>
  `${readKey(envPath)}curl -sS https://mcp.smarterweather.com/ -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_data","arguments":{"select":["forecast"],"location":"41.66,-91.53"}}}'`;

/** A trial run in an empty folder. By default any request is an error, and is counted. */
function trialRun(fetchImpl?: typeof fetch) {
  resetStartTrialLock();
  const dir = mkdtempSync(join(tmpdir(), 'sw-cli-trial-'));
  const run = { dir, stdout: [] as string[], stderr: [] as string[], requests: 0 };
  const deps = {
    cwd: dir,
    homedir: '/Users/nobody',
    stdout: (l: string) => run.stdout.push(l),
    stderr: (l: string) => run.stderr.push(l),
    fetchImpl: (async (input, init) => {
      run.requests += 1;
      if (!fetchImpl) throw new Error('no request may be sent before acceptance');
      return fetchImpl(input, init);
    }) as typeof fetch,
  };
  return { run, deps };
}

const mintOk: typeof fetch = async (input) =>
  String(input).endsWith('/challenge')
    ? jsonResponse(200, { challenge_token: 'sw-pow-vector-v1', difficulty_bits: 12 })
    : jsonResponse(200, {
        api_key: FAKE,
        claim_url: 'https://smarterweather.com/claim#ticket=sw_claim_abc',
        expires_at: '2099-01-01T00:00:00Z',
        claim_expires_at: '2099-01-08T00:00:00Z',
      });

describe('runTrialCli', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ['no terminal', undefined],
    ['a terminal', true],
  ])('without --accept-terms and with %s: stop text, exit 3, no input read', async (_name, isTTY) => {
    const { run, deps } = trialRun();
    const before = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
    Object.defineProperty(process.stdin, 'isTTY', { value: isTTY, configurable: true });
    const reads = (['on', 'read', 'resume'] as const).map((m) => vi.spyOn(process.stdin, m));
    try {
      expect(await runTrialCli(deps, { acceptTerms: false })).toBe(3);
      for (const read of reads) expect(read).not.toHaveBeenCalled();
    } finally {
      if (before) Object.defineProperty(process.stdin, 'isTTY', before);
      else delete (process.stdin as { isTTY?: boolean }).isTTY;
    }
    expect(run.stdout.join('\n')).toBe(STOP_TEXT);
    expect(run.stderr).toEqual([]);
    expect(run.requests).toBe(0);
    expect(existsSync(join(run.dir, '.env'))).toBe(false);
  });

  it('--json without --accept-terms: one terms_required object, exit 3', async () => {
    const { run, deps } = trialRun();
    expect(await runTrialCli(deps, { json: true, acceptTerms: false })).toBe(3);
    expect(run.stdout).toHaveLength(1);
    expect(JSON.parse(run.stdout[0])).toEqual({
      status: 'terms_required',
      terms_url: TERMS,
      message:
        'No trial key was created. Show terms_url to the person you are working for and ask whether they accept the Smarter Weather Developer Terms. Do not accept for them. After they say yes, run command. If nobody can answer, stop and say that a person needs to accept the terms.',
      command: `${ACCEPT} --json`,
    });
    expect(run.stderr).toEqual([]);
    expect(run.requests).toBe(0);
    expect(existsSync(join(run.dir, '.env'))).toBe(false);
  });

  it('--accept-terms: writes .env 0600, prints every line, never prints the key', async () => {
    const { run, deps } = trialRun(mintOk);
    expect(await runTrialCli(deps, { acceptTerms: true })).toBe(0);
    const envPath = join(run.dir, '.env');
    expect(run.stdout).toEqual([
      `ok ${FAKE.slice(0, 12)} ${envPath}`,
      `terms_accepted ${TERMS}`,
      'claim_url https://smarterweather.com/claim#ticket=sw_claim_abc',
      `claim_note ${CLAIM_NOTE}`,
      `claim_url_again ${claimUrlAgain(envPath)}`,
      'expires_at 2099-01-01T00:00:00Z',
      'claim_expires_at 2099-01-08T00:00:00Z',
      `consume ${consume(envPath)}`,
      `consume_mcp ${consumeMcp(envPath)}`,
      `next_step ${NEXT_STEP}`,
    ]);
    expect(run.stderr).toEqual([]);
    expect(KEY_LEAK_RE.test(run.stdout.join('\n'))).toBe(false);
    expect(statSync(envPath).mode & 0o777).toBe(0o600);
    expect(readFileSync(envPath, 'utf8')).toContain(FAKE);
  });

  it('--json --accept-terms: gains terms_url, the claim fields and consume_mcp, never the key', async () => {
    const { run, deps } = trialRun(mintOk);
    expect(await runTrialCli(deps, { json: true, acceptTerms: true })).toBe(0);
    expect(run.stdout).toHaveLength(1);
    expect(JSON.parse(run.stdout[0])).toEqual({
      status: 'ok',
      key_prefix: FAKE.slice(0, 12),
      env_path: join(run.dir, '.env'),
      terms_url: TERMS,
      claim_url: 'https://smarterweather.com/claim#ticket=sw_claim_abc',
      claim_note: CLAIM_NOTE,
      claim_url_again: claimUrlAgain(join(run.dir, '.env')),
      expires_at: '2099-01-01T00:00:00Z',
      claim_expires_at: '2099-01-08T00:00:00Z',
      consume: consume(join(run.dir, '.env')),
      consume_mcp: consumeMcp(join(run.dir, '.env')),
      next_step: NEXT_STEP,
    });
    const keys = Object.keys(JSON.parse(run.stdout[0]));
    expect(keys[keys.indexOf('claim_note') + 1]).toBe('claim_url_again');
    expect(keys.at(-1)).toBe('next_step');
    expect(KEY_LEAK_RE.test(run.stdout[0])).toBe(false);
  });

  it.each([
    ['plain output', false],
    ['--json', true],
  ])('%s without a claim link: no claim_note and no claim_url_again', async (_name, json) => {
    const { run, deps } = trialRun(async (input, init) =>
      String(input).endsWith('/challenge') ? mintOk(input, init) : jsonResponse(200, { api_key: FAKE }),
    );
    expect(await runTrialCli(deps, { json, acceptTerms: true })).toBe(0);
    const names = json
      ? Object.keys(JSON.parse(run.stdout[0]))
      : run.stdout.map((line) => line.split(' ')[0]);
    expect(names).toContain('consume');
    expect(names.filter((name) => name.startsWith('claim_'))).toEqual([]);
  });

  it('an agent that masks secrets hides the claim link, not how to see it again', async () => {
    const ticket = `sw_claim_${'ab'.repeat(20)}`;
    const { run, deps } = trialRun(async (input, init) =>
      String(input).endsWith('/challenge')
        ? mintOk(input, init)
        : jsonResponse(200, { api_key: FAKE, claim_url: `https://smarterweather.com/claim#ticket=${ticket}` }),
    );
    expect(await runTrialCli(deps, { acceptTerms: true })).toBe(0);
    const masked = run.stdout.map((line) =>
      line.replace(/(sw_[a-z]+_[A-Za-z0-9]{4})[A-Za-z0-9_-]{12,}/g, '$1…'),
    );
    expect(masked.filter((line, i) => line !== run.stdout[i])).toEqual([
      'claim_url https://smarterweather.com/claim#ticket=sw_claim_abab…',
    ]);
    expect(masked).toContain(`claim_note ${CLAIM_NOTE}`);
    expect(masked).toContain(`claim_url_again ${claimUrlAgain(join(run.dir, '.env'))}`);
  });

  it.each([
    ['plain output', false],
    ['--json', true],
  ])('%s with a warning: next_step still comes last', async (_name, json) => {
    const { run, deps } = trialRun(async (input, init) => {
      // .gitignore breaks after the pre-mint check, so the key is saved with a warning.
      if (!String(input).endsWith('/challenge')) mkdirSync(join(run.dir, '.gitignore'));
      return mintOk(input, init);
    });
    expect(await runTrialCli(deps, { json, acceptTerms: true })).toBe(0);
    if (json) {
      const entries = Object.entries(JSON.parse(run.stdout[0]));
      expect(entries.at(-2)?.[0]).toBe('warning');
      expect(entries.at(-1)).toEqual(['next_step', NEXT_STEP]);
    } else {
      expect(run.stdout.at(-2)).toMatch(/^warning The key is saved in /);
      expect(run.stdout.at(-1)).toBe(`next_step ${NEXT_STEP}`);
    }
    expect(KEY_LEAK_RE.test(run.stdout.join('\n'))).toBe(false);
  });

  it.each([
    ['another file, plain', 'keys/sw.env', false],
    ['another file, --json', 'keys/sw.env', true],
    ['a path that is ./.env, plain', 'keys/../.env', false],
    ['a path that is ./.env, --json', 'keys/../.env', true],
  ])('SMARTERWEATHER_ENV_FILE set to %s: next_step names the file to read', async (_name, file, json) => {
    const { run, deps } = trialRun(mintOk);
    const envFile = `${run.dir}/${file}`;
    expect(await runTrialCli({ ...deps, envFile }, { json, acceptTerms: true })).toBe(0);
    const expected = file === 'keys/sw.env' ? nextStepElsewhere(envFile) : NEXT_STEP;
    if (json) {
      expect(Object.entries(JSON.parse(run.stdout[0])).at(-1)).toEqual(['next_step', expected]);
    } else {
      expect(run.stdout.at(-1)).toBe(`next_step ${expected}`);
    }
    expect(KEY_LEAK_RE.test(run.stdout.join('\n'))).toBe(false);
  });

  it('help names the terms link, the flag and exit code 3', () => {
    expect(USAGE).toContain(`Issued under the Developer Terms: ${TERMS}`);
    expect(USAGE).toContain('--accept-terms   The person or organization using the key has read and accepted the');
    expect(USAGE).toContain('3 the Developer Terms are not accepted yet; nothing was created.');
  });

  it('returns already_configured without the flag, the terms step or a request', async () => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-trial-'));
    let calls = 0;
    const lines: string[] = [];
    const code = await runTrialCli(
      {
        cwd: dir,
        homedir: '/Users/nobody',
        processEnvKey: FAKE,
        stdout: (l) => lines.push(l),
        fetchImpl: async () => {
          calls += 1;
          return jsonResponse(500, {});
        },
      },
      { json: true, acceptTerms: false },
    );
    expect(code).toBe(0);
    expect(calls).toBe(0);
    expect(KEY_LEAK_RE.test(lines.join('\n'))).toBe(false);
    expect(JSON.parse(lines[0]).status).toBe('already_configured');
  });
});

describe('runLoginCli', () => {
  it('polls pending → slow_down → success, sinks key, never prints token or key', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-login-'));
    const lines: string[] = [];
    let polls = 0;
    let createBody: unknown;
    const code = await runLoginCli(
      {
        cwd: dir,
        homedir: '/Users/nobody',
        stdout: (l) => lines.push(l),
        stderr: (l) => lines.push(`ERR:${l}`),
        sleep: async () => undefined,
        now: (() => {
          let t = 1_000_000;
          return () => t;
        })(),
        uuid: () => 'idem-1',
        fetchImpl: async (input, init) => {
          const url = String(input);
          if (url.includes('/oauth/device_authorization')) {
            return jsonResponse(200, {
              device_code: 'devcode-secret',
              user_code: 'ABCD-EFGH',
              verification_uri: 'https://accounts.smarterweather.com/device',
              verification_uri_complete:
                'https://accounts.smarterweather.com/device?user_code=ABCD-EFGH',
              expires_in: 599,
              interval: 5,
            });
          }
          if (url.includes('/oauth/token')) {
            polls += 1;
            if (polls === 1) return jsonResponse(400, { error: 'authorization_pending' });
            if (polls === 2) return jsonResponse(400, { error: 'slow_down' });
            return jsonResponse(200, { access_token: FAKE_TOKEN, token_type: 'Bearer' });
          }
          if (url.endsWith('/developer/keys') && init?.method === 'POST') {
            createBody = JSON.parse(String(init.body));
            const auth = (init.headers as Record<string, string>).authorization;
            expect(auth).toBe(`Bearer ${FAKE_TOKEN}`);
            return jsonResponse(200, {
              key: FAKE,
              keyPrefix: FAKE.slice(0, 12),
              keyId: 'key_1',
            });
          }
          return jsonResponse(404, {});
        },
      },
      { json: false },
    );
    expect(code).toBe(0);
    expect(polls).toBe(3);
    expect(createBody).toMatchObject({
      origin: { channel: 'device_flow' },
    });
    const joined = lines.join('\n');
    expect(KEY_LEAK_RE.test(joined)).toBe(false);
    expect(TOKEN_LEAK_RE.test(joined)).toBe(false);
    expect(joined.includes('devcode-secret')).toBe(false);
    expect(joined).toContain(
      'Open this URL to approve: https://developers.smarterweather.com/device?user_code=ABCD-EFGH',
    );
    expect(joined).toContain('Code: ABCD-EFGH');
    expect(joined).not.toContain('accounts.smarterweather.com');
    expect(joined).toContain(FAKE.slice(0, 12));
    expect(statSync(join(dir, '.env')).mode & 0o777).toBe(0o600);
  });

  it('exits 1 on access_denied', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-login-'));
    const lines: string[] = [];
    const code = await runLoginCli(
      {
        cwd: dir,
        homedir: '/Users/nobody',
        stdout: (l) => lines.push(l),
        stderr: (l) => lines.push(l),
        sleep: async () => undefined,
        now: (() => {
          let t = 1_000_000;
          return () => t;
        })(),
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.includes('/device_authorization')) {
            return jsonResponse(200, {
              device_code: 'devcode-secret',
              user_code: 'WXYZ-2345',
              verification_uri: 'https://accounts.smarterweather.com/device',
              verification_uri_complete:
                'https://accounts.smarterweather.com/device?user_code=WXYZ-2345',
              expires_in: 100,
              interval: 1,
            });
          }
          return jsonResponse(400, { error: 'access_denied' });
        },
      },
      { json: true },
    );
    expect(code).toBe(1);
    expect(KEY_LEAK_RE.test(lines.join('\n'))).toBe(false);
    expect(lines.join('\n')).not.toContain('devcode-secret');
    const pending = JSON.parse(lines[0]);
    expect(pending).toMatchObject({
      status: 'pending_approval',
      verification_uri: 'https://developers.smarterweather.com/device?user_code=WXYZ-2345',
      user_code: 'WXYZ-2345',
    });
    expect(pending).not.toHaveProperty('device_code');
  });

  it('exits 1 on expired_token', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-login-'));
    const code = await runLoginCli(
      {
        cwd: dir,
        homedir: '/Users/nobody',
        stdout: () => undefined,
        stderr: () => undefined,
        sleep: async () => undefined,
        now: (() => {
          let t = 1_000_000;
          return () => t;
        })(),
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.includes('/device_authorization')) {
            return jsonResponse(200, {
              device_code: 'x',
              user_code: 'Y',
              verification_uri: 'https://example.com',
              expires_in: 100,
              interval: 1,
            });
          }
          return jsonResponse(400, { error: 'expired_token' });
        },
      },
      {},
    );
    expect(code).toBe(1);
  });

  it('maps key-cap create errors', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-login-'));
    const lines: string[] = [];
    const code = await runLoginCli(
      {
        cwd: dir,
        homedir: '/Users/nobody',
        stdout: (l) => lines.push(l),
        stderr: (l) => lines.push(l),
        sleep: async () => undefined,
        now: (() => {
          let t = 1_000_000;
          return () => t;
        })(),
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.includes('/device_authorization')) {
            return jsonResponse(200, {
              device_code: 'x',
              user_code: 'Y',
              verification_uri: 'https://example.com',
              expires_in: 100,
              interval: 1,
            });
          }
          if (url.includes('/oauth/token')) {
            return jsonResponse(200, { access_token: FAKE_TOKEN });
          }
          return jsonResponse(400, { error: 'Maximum of 25 API keys reached. Revoke an existing key before creating a new one.' });
        },
      },
      { json: true },
    );
    expect(code).toBe(1);
    expect(lines.join('\n')).toMatch(/key_cap|25\/owner|dashboard\/api-keys/);
    expect(TOKEN_LEAK_RE.test(lines.join('\n'))).toBe(false);
  });

  it('keeps polling through a transient network error', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-login-'));
    const errs: string[] = [];
    let polls = 0;
    const code = await runLoginCli(
      {
        cwd: dir,
        homedir: '/Users/nobody',
        stdout: () => undefined,
        stderr: (l) => errs.push(l),
        sleep: async () => undefined,
        now: frozenNow,
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.includes('/device_authorization')) return device();
          if (url.includes('/oauth/token')) {
            polls += 1;
            if (polls <= 2) throw new Error('ECONNRESET');
            return jsonResponse(200, { access_token: FAKE_TOKEN });
          }
          return jsonResponse(200, { key: FAKE, keyId: 'key_1' });
        },
      },
      {},
    );
    expect(code).toBe(0);
    expect(polls).toBe(3);
    expect(errs.filter((l) => l.includes('ECONNRESET'))).toHaveLength(1);
  });

  it('with --json, reports failures as one JSON object on stdout', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-login-'));
    const stdout: string[] = [];
    const code = await runLoginCli(
      {
        cwd: dir,
        homedir: '/Users/nobody',
        stdout: (l) => stdout.push(l),
        stderr: () => undefined,
        fetchImpl: async () => {
          throw new Error('getaddrinfo ENOTFOUND');
        },
      },
      { json: true },
    );
    expect(code).toBe(1);
    expect(JSON.parse(stdout[0])).toMatchObject({ status: 'error', error: 'network' });
  });

  it('names the keyId to revoke when the minted key cannot be written', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-login-'));
    const blocker = join(dir, 'not-a-dir');
    const stdout: string[] = [];
    const code = await runLoginCli(
      {
        envFile: join(blocker, '.env'),
        cwd: dir,
        homedir: '/Users/nobody',
        stdout: (l) => stdout.push(l),
        stderr: () => undefined,
        sleep: async () => undefined,
        now: frozenNow,
        fetchImpl: async (input) => {
          const url = String(input);
          if (url.includes('/device_authorization')) return device();
          if (url.includes('/oauth/token')) return jsonResponse(200, { access_token: FAKE_TOKEN });
          writeFileSync(blocker, ''); // the path breaks after the check, once the key exists
          return jsonResponse(200, { key: FAKE, keyId: 'key_orphan' });
        },
      },
      { json: true },
    );
    expect(code).toBe(1);
    const last = JSON.parse(stdout[stdout.length - 1]);
    expect(last).toMatchObject({ status: 'error', error: 'env_write' });
    expect(last.detail).toContain('key_orphan');
    expect(last.detail).toContain(FAKE.slice(0, 12));
    expect(KEY_LEAK_RE.test(stdout.join('\n'))).toBe(false);
  });
});

describe('git-tracked .env', () => {
  it('refuses trial and login before any network call', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-git-'));
    writeFileSync(join(dir, '.env'), 'OTHER=1\n');
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['add', '.env'], { cwd: dir });
    let fetched = 0;
    const deps = {
      cwd: dir,
      homedir: '/Users/nobody',
      stdout: () => undefined,
      stderr: () => undefined,
      fetchImpl: async () => {
        fetched += 1;
        return jsonResponse(500, {});
      },
    };
    resetStartTrialLock();
    // Exit 2, not 3: the .env check comes before the terms step.
    expect(await runTrialCli(deps, { acceptTerms: false })).toBe(2);
    expect(await runTrialCli(deps, { acceptTerms: true })).toBe(2);
    expect(await runLoginCli(deps, {})).toBe(2);
    expect(fetched).toBe(0);
    expect(readFileSync(join(dir, '.env'), 'utf8')).toBe('OTHER=1\n');
  });
});

describe('.gitignore that cannot take the .env line', () => {
  const noFetch = async (): Promise<Response> => {
    throw new Error('must not be called');
  };
  const run = async (command: 'trial' | 'login', dir: string, fetchImpl: typeof fetch) => {
    resetStartTrialLock();
    const stdout: string[] = [];
    const deps = {
      cwd: dir,
      homedir: '/Users/nobody',
      stdout: (l: string) => stdout.push(l),
      stderr: () => undefined,
      sleep: async () => undefined,
      now: frozenNow,
      fetchImpl,
    };
    const code =
      command === 'trial'
        ? await runTrialCli(deps, { json: true, acceptTerms: true })
        : await runLoginCli(deps, { json: true });
    return { code, last: JSON.parse(stdout[stdout.length - 1]) };
  };

  it.each(['trial', 'login'] as const)('%s: exit 2, no request, no .env', async (command) => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-gi-'));
    mkdirSync(join(dir, '.gitignore'));
    const { code, last } = await run(command, dir, noFetch);
    expect(code).toBe(2);
    expect(last).toMatchObject({ status: 'error', error: 'env_path' });
    expect(last.detail).toMatch(/^no key was created or replaced/);
    expect(existsSync(join(dir, '.env'))).toBe(false);
  });

  it.each(['trial', 'login'] as const)('%s: a read-only one that already lists .env is fine', async (command) => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-gi-'));
    writeFileSync(join(dir, '.gitignore'), 'node_modules\n.env\n');
    chmodSync(join(dir, '.gitignore'), 0o444);
    const { code, last } = await run(command, dir, createsKey(() => undefined));
    expect(code).toBe(0);
    expect(last).not.toHaveProperty('warning');
  });

  it.each(['trial', 'login'] as const)('%s: if it breaks after the check, the key is kept and the result says so', async (command) => {
    const dir = mkdtempSync(join(tmpdir(), 'sw-cli-gi-'));
    const { code, last } = await run(command, dir, createsKey(() => mkdirSync(join(dir, '.gitignore'))));
    expect(code).toBe(0);
    expect(last.status).toBe('ok');
    expect(last.warning).toMatch(/^The key is saved in .*, but \.env could not be added to \.gitignore/);
    expect(KEY_LEAK_RE.test(JSON.stringify(last))).toBe(false);
    expect(readFileSync(join(dir, '.env'), 'utf8')).toContain(FAKE);
  });

  function createsKey(onCreate: () => void): typeof fetch {
    return async (input) => {
      const url = String(input);
      if (url.includes('/device_authorization')) return device();
      if (url.includes('/oauth/token')) return jsonResponse(200, { access_token: FAKE_TOKEN });
      if (url.endsWith('/challenge')) {
        return jsonResponse(200, { challenge_token: 'sw-pow-vector-v1', difficulty_bits: 12 });
      }
      onCreate();
      return jsonResponse(200, { key: FAKE, api_key: FAKE, keyId: 'key_1' });
    };
  }
});
