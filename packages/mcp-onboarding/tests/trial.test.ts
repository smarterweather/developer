import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { solvePow } from '../src/pow.js';
import {
  resetStartTrialLock,
  startTrial,
  startTrialTool,
  TERMS_URL,
  trialClaimUrlAgain,
  trialConsume,
  trialConsumeMcp,
  trialNextStep,
} from '../src/trial.js';

const FAKE = `sw_live_${'cd'.repeat(20)}`;
const TOKEN = 'sw-pow-vector-v1';
const BITS = 12;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('startTrial', () => {
  it('mints, writes .env, and never returns the bearer', async () => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-trial-'));
    const envPath = join(dir, '.env');
    const calls: string[] = [];
    const result = await startTrial({
      cwd: dir,
      homedir: '/Users/nobody',
      envFile: envPath,
      acceptTerms: true,
      fetchImpl: async (input) => {
        const url = String(input);
        calls.push(url);
        if (url.endsWith('/developer/keys/trial/challenge')) {
          return jsonResponse(200, { challenge_token: TOKEN, difficulty_bits: BITS });
        }
        if (url.endsWith('/developer/keys/trial')) {
          return jsonResponse(200, {
            api_key: FAKE,
            claim_ticket: 'sw_claim_testticket', // log-scrubber-allow (fake fixture)
            claim_url: `https://smarterweather.com/claim#key=${FAKE}`,
          });
        }
        return jsonResponse(404, {});
      },
    });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.key_prefix).toBe(FAKE.slice(0, 12));
      expect(result.env_path).toBe(envPath);
      expect(result.claim_ticket).toBe('sw_claim_testticket'); // log-scrubber-allow (fake fixture)
      expect(result.claim_url).toBeUndefined();
      expect(result.consume).toContain(`'${envPath}'`);
      const dumped = JSON.stringify(result);
      expect(dumped.includes(FAKE)).toBe(false);
      expect(dumped.includes('#key=')).toBe(false);
    }
    expect(readFileSync(envPath, 'utf8').includes(FAKE)).toBe(true);
    expect(calls).toHaveLength(2);
  });

  it('is already_configured when the key is set', async () => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-trial-'));
    let minted = 0;
    const result = await startTrial({
      cwd: dir,
      homedir: '/Users/nobody',
      processEnvKey: FAKE,
      acceptTerms: false,
      fetchImpl: async () => {
        minted += 1;
        return jsonResponse(500, {});
      },
    });
    expect(result.status).toBe('already_configured');
    if (result.status === 'already_configured') {
      expect(result.key_prefix).toBe(FAKE.slice(0, 12));
      expect(JSON.stringify(result).includes(FAKE)).toBe(false);
    }
    expect(minted).toBe(0);
  });

  it('shares one mint across concurrent calls', async () => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-trial-'));
    let mints = 0;
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/challenge')) {
        return jsonResponse(200, { challenge_token: TOKEN, difficulty_bits: BITS });
      }
      mints += 1;
      await new Promise((r) => setTimeout(r, 20));
      return jsonResponse(200, { api_key: FAKE });
    };
    const [ra, rb] = await Promise.all([
      startTrial({ cwd: dir, homedir: '/Users/nobody', acceptTerms: true, fetchImpl }),
      startTrial({ cwd: dir, homedir: '/Users/nobody', acceptTerms: true, fetchImpl }),
    ]);
    expect(ra.status).toBe('ok');
    expect(rb.status).toBe('ok');
    expect(mints).toBe(1);
  });

  it('does not let a call without acceptance join a mint in flight', async () => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-trial-'));
    const fetchImpl: typeof fetch = async (input) =>
      String(input).endsWith('/challenge')
        ? jsonResponse(200, { challenge_token: TOKEN, difficulty_bits: BITS })
        : jsonResponse(200, { api_key: FAKE });
    const deps = { cwd: dir, homedir: '/Users/nobody', fetchImpl };
    const [accepted, bare] = await Promise.all([
      startTrial({ ...deps, acceptTerms: true }),
      startTrial({ ...deps, acceptTerms: false }),
    ]);
    expect(accepted.status).toBe('ok');
    expect(bare).toEqual({ status: 'terms_required', terms_url: TERMS_URL });
  });

  it('maps a 404 challenge to trial_unavailable', async () => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-trial-'));
    const result = await startTrial({
      cwd: dir,
      homedir: '/Users/nobody',
      acceptTerms: true,
      fetchImpl: async () => jsonResponse(404, {}),
    });
    expect(result.status).toBe('error');
    if (result.status === 'error') expect(result.error).toBe('trial_unavailable');
  });

  it('sends no request when .gitignore cannot take the .env line', async () => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-trial-'));
    mkdirSync(join(dir, '.gitignore'));
    const result = await startTrialTool(
      { accept_terms: true },
      {
        cwd: dir,
        homedir: '/Users/nobody',
        fetchImpl: async () => {
          throw new Error('must not be called');
        },
      },
    );
    expect(result).toMatchObject({ status: 'error', error: 'env_path' });
    expect((result as { detail: string }).detail).toMatch(/^no key was created or replaced/);
    expect(existsSync(join(dir, '.env'))).toBe(false);
  });

  it.each([undefined, false])(
    'stops for the terms before any request when acceptTerms is %s',
    async (acceptTerms) => {
      resetStartTrialLock();
      const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-trial-'));
      let requests = 0;
      const result = await startTrial({
        cwd: dir,
        homedir: '/Users/nobody',
        acceptTerms: acceptTerms as boolean,
        fetchImpl: async () => {
          requests += 1;
          throw new Error('no request may be sent before acceptance');
        },
      });
      expect(result).toEqual({
        status: 'terms_required',
        terms_url: 'https://developers.smarterweather.com/legal/terms/',
      });
      expect(requests).toBe(0);
      expect(existsSync(join(dir, '.env'))).toBe(false);
    },
  );

  it('uses the shared PoW vector against the challenge token', () => {
    expect(solvePow(TOKEN, BITS)).toBe('10961');
  });
});

describe('startTrialTool', () => {
  it.each([undefined, null, {}, { accept_terms: false }, { accept_terms: 'true' }, { accept_terms: 1 }])(
    'returns terms_required with no request for arguments %j',
    async (args) => {
      resetStartTrialLock();
      const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-tool-'));
      let requests = 0;
      const result = await startTrialTool(args, {
        cwd: dir,
        homedir: '/Users/nobody',
        fetchImpl: async () => {
          requests += 1;
          throw new Error('no request may be sent before acceptance');
        },
      });
      expect(result).toEqual({
        status: 'terms_required',
        terms_url: 'https://developers.smarterweather.com/legal/terms/',
        message:
          'No trial key was created. Show terms_url to the person you are working for and ask whether they accept the Smarter Weather Developer Terms. Do not accept for them. After they say yes, call start_trial again with accept_terms: true. If nobody can answer, stop and say that a person needs to accept the terms.',
      });
      expect(requests).toBe(0);
      expect(existsSync(join(dir, '.env'))).toBe(false);
    },
  );

  it('creates the key with accept_terms: true and never returns the bearer', async () => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-tool-'));
    let mintBody: unknown;
    const result = await startTrialTool(
      { accept_terms: true },
      {
        cwd: dir,
        homedir: '/Users/nobody',
        fetchImpl: async (input, init) => {
          if (String(input).endsWith('/challenge')) {
            return jsonResponse(200, { challenge_token: TOKEN, difficulty_bits: BITS });
          }
          mintBody = JSON.parse(String(init?.body));
          return jsonResponse(200, { api_key: FAKE });
        },
      },
    );
    expect(mintBody).toMatchObject({ accept_terms: true });
    expect(result).toMatchObject({ status: 'ok', terms_url: TERMS_URL });
    expect(result).not.toHaveProperty('claim_note');
    expect(result).not.toHaveProperty('claim_url_again');
    expect(JSON.stringify(result).includes(FAKE)).toBe(false);
    expect(readFileSync(join(dir, '.env'), 'utf8')).toContain(FAKE);
  });

  it.each([
    ["the host's project folder", undefined],
    ['another file', 'keys/sw.env'],
  ])('puts next_step after every optional field, key in %s', async (_name, file) => {
    resetStartTrialLock();
    const dir = mkdtempSync(join(tmpdir(), 'sw-onboarding-tool-'));
    const envFile = file && join(dir, file);
    const envPath = envFile ?? join(dir, '.env');
    const result = await startTrialTool(
      { accept_terms: true },
      {
        cwd: '/',
        rootUris: envFile ? [] : [pathToFileURL(dir).href],
        envFile,
        homedir: '/Users/nobody',
        fetchImpl: async (input) => {
          if (String(input).endsWith('/challenge')) {
            return jsonResponse(200, { challenge_token: TOKEN, difficulty_bits: BITS });
          }
          mkdirSync(join(envPath, '../.gitignore'), { recursive: true }); // breaks after the pre-mint check: adds a warning
          return jsonResponse(200, {
            api_key: FAKE,
            claim_url: 'https://smarterweather.com/claim#ticket=sw_claim_abc',
            claim_expires_at: '2099-01-08T00:00:00Z',
            expires_at: '2099-01-01T00:00:00Z',
            limits: { requests: 1 },
          });
        },
      },
    );
    expect(Object.keys(result)).toEqual(
      expect.arrayContaining(['warning', 'claim_url', 'claim_expires_at', 'expires_at', 'limits']),
    );
    expect(result).toHaveProperty('claim_url_again', trialClaimUrlAgain(envPath));
    expect(Object.entries(result).at(-1)).toEqual([
      'next_step',
      trialNextStep(envPath, envFile === undefined),
    ]);
    expect(JSON.stringify(result).includes(FAKE)).toBe(false);
  });
});

describe('consume lines', () => {
  const shells = ['bash', 'zsh', 'sh', 'dash'].filter(
    (sh) => spawnSync(sh, ['-c', 'exit 0']).status === 0,
  );

  it.each(shells)('send the key from the written path in %s and never print it', (shell) => {
    const root = mkdtempSync(join(tmpdir(), 'sw-consume-'));
    const dir = join(root, "it's a folder");
    mkdirSync(dir);
    const envPath = join(dir, 'my.env');
    // Sourcing this file would fail or run a command; an empty key line comes first.
    writeFileSync(
      envPath,
      `GREETING=it's fine\nX=$(touch "${root}/ran")\nSMARTERWEATHER_API_KEY=\nSMARTERWEATHER_API_KEY=${FAKE}\n`,
    );
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'curl'), '#!/bin/sh\nprintf "%s\\n" "$@" > "$CURL_ARGS"\nprintf %s "$CURL_PRINTS"\n', { mode: 0o755 });

    const claim = 'x-trial-claim-url: https://smarterweather.com/claim#ticket=sw_claim_abc\r\n';
    const ok = 'HTTP/2 200 \r\n';
    const headers = (extra: string) => `${ok}content-type: application/json\r\n${extra}x-request-id: 1\r\n\r\n`;
    const again = trialClaimUrlAgain(envPath);
    const catalog = 'https://api.smarterweather.com/v1/catalog';
    for (const [line, url, curlPrints = '', prints = ''] of [
      [trialConsume(envPath).split('. Do not cat')[0], 'https://api.smarterweather.com/v1/weather?lat=41.66&lon=-91.53'],
      [trialConsumeMcp(envPath), 'https://mcp.smarterweather.com/'],
      [again, catalog, headers(claim), ok + claim],
      [again, catalog, headers(''), ok],
    ] as [string, string, string?, string?][]) {
      const args = join(root, 'args');
      writeFileSync(args, '');
      const run = spawnSync(shell, ['-c', line], {
        cwd: root,
        encoding: 'utf8',
        env: { PATH: `${bin}:${process.env.PATH}`, CURL_ARGS: args, CURL_PRINTS: curlPrints },
      });
      expect(run.status).toBe(0);
      const sent = readFileSync(args, 'utf8').split('\n');
      expect(sent).toContain(`Authorization: Bearer ${FAKE}`);
      expect(sent).toContain(url);
      expect(run.stdout + run.stderr).toBe(prints);
      expect(line).not.toContain(FAKE);
    }
    expect(existsSync(join(root, 'ran'))).toBe(false);
  });

  it.each([
    ['200 with the link', '200 OK', true],
    ['402 with the link (trial ended)', '402 Payment Required', true],
    ['429 without it', '429 Too Many Requests', false],
  ])('claim_url_again through the real curl, with verbose in ~/.curlrc: %s', async (_name, status, hasLink) => {
    const root = mkdtempSync(join(tmpdir(), 'sw-again-'));
    const envPath = join(root, '.env');
    writeFileSync(envPath, `SMARTERWEATHER_API_KEY=${FAKE}\n`);
    writeFileSync(join(root, '.curlrc'), 'verbose\n'); // prints the Authorization header to stderr
    // The line as printed, with only its URL pointed at the local server.
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'curl'),
      `#!/bin/sh
for a; do
  shift
  [ "$a" = https://api.smarterweather.com/v1/catalog ] && a="$LOCAL_URL"
  set -- "$@" "$a"
done
PATH="$REAL_PATH"
exec curl "$@"
`,
      { mode: 0o755 },
    );
    const link = 'https://smarterweather.com/claim#ticket=sw_claim_abc';
    let auth: string | undefined;
    const server = createServer((req, res) => {
      auth = req.headers.authorization;
      res.writeHead(parseInt(status), hasLink ? { 'X-Trial-Claim-Url': link } : {}).end('{}');
    }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const run = spawn('sh', ['-c', trialClaimUrlAgain(envPath)], {
        env: {
          HOME: root,
          PATH: `${bin}:${process.env.PATH}`,
          REAL_PATH: process.env.PATH,
          LOCAL_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
        },
      });
      let stdout = '';
      let stderr = '';
      run.stdout.on('data', (d) => (stdout += d));
      run.stderr.on('data', (d) => (stderr += d));
      const [code] = await once(run, 'close');
      expect(auth).toBe(`Bearer ${FAKE}`);
      expect(code).toBe(0);
      expect(stdout).toBe(`HTTP/1.1 ${status}\r\n${hasLink ? `X-Trial-Claim-Url: ${link}\r\n` : ''}`);
      expect(stderr).toBe('');
      expect(stdout + stderr).not.toContain(FAKE);
    } finally {
      server.close();
    }
  });
});
