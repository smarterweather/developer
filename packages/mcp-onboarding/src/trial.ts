import { createRequire } from 'node:module';
import {
  checkAlreadyConfigured,
  resolveSinkTarget,
  trackedEnvError,
  unwritableEnvError,
  writeNewKey,
  type AlreadyConfigured,
} from './sink.js';
import { displayPrefix, readExistingKey, resolveEnvPath } from './env.js';
import { solvePow } from './pow.js';

const require = createRequire(import.meta.url);

interface PackageJsonShape {
  version: string;
}

const pkg = require('../package.json') as PackageJsonShape;

export const DEFAULT_KEY_API_BASE = 'https://api.smarterweather.com';

/** The link every message shows, so the terms accepted are the terms shown. */
export const TERMS_URL = 'https://developers.smarterweather.com/legal/terms/';

export type StartTrialOk = {
  status: 'ok';
  key_prefix: string;
  env_path: string;
  terms_url: string;
  claim_ticket?: string;
  claim_url?: string;
  claim_note?: string;
  claim_url_again?: string;
  claim_expires_at?: string;
  expires_at?: string;
  limits?: unknown;
  consume: string;
  consume_mcp: string;
  warning?: string;
  next_step: string;
};

export type StartTrialAlready = AlreadyConfigured;

export type StartTrialErr = {
  status: 'error';
  error:
    | 'already_configured'
    | 'trial_unavailable'
    | 'terms'
    | 'challenge'
    | 'rate_limited'
    | 'network'
    | 'env_path'
    | 'mint_failed';
  detail?: string;
};

export type StartTrialTerms = { status: 'terms_required'; terms_url: string };

export type StartTrialResult = StartTrialOk | StartTrialAlready | StartTrialTerms | StartTrialErr;

export type StartTrialDeps = {
  fetchImpl?: typeof fetch;
  keyApiBase?: string;
  envFile?: string;
  processEnvKey?: string;
  rootUris?: string[];
  cwd: string;
  homedir: string;
  /** The person's own yes to the Developer Terms. Anything but true creates nothing. */
  acceptTerms: boolean;
};

type ChallengeBody = {
  challenge_token?: string;
  difficulty_bits?: number;
};

type MintOkBody = {
  api_key?: string;
  claim_ticket?: string;
  claim_url?: string;
  claim_expires_at?: string;
  expires_at?: string;
  limits?: unknown;
};

let inFlight: Promise<StartTrialResult> | undefined;

export async function startTrial(deps: StartTrialDeps): Promise<StartTrialResult> {
  const target = resolveSinkTarget(deps);
  if (!target.ok) {
    return { status: 'error', error: 'env_path', detail: target.error };
  }
  const tracked = trackedEnvError(target.path);
  if (tracked) return { status: 'error', error: 'env_path', detail: tracked };

  const already = checkAlreadyConfigured(deps.processEnvKey, target.path);
  if (already) return already;

  const unwritable = unwritableEnvError(target.path);
  if (unwritable) return { status: 'error', error: 'env_path', detail: unwritable };

  // Before the shared lock: a call with no acceptance must not join one that has it.
  if (deps.acceptTerms !== true) return { status: 'terms_required', terms_url: TERMS_URL };

  if (inFlight) return inFlight;
  inFlight = mintTrial(deps, target.path).finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}

/** The stdio `start_trial` tool: the caller's `accept_terms` is the only source of acceptance. */
export async function startTrialTool(
  args: unknown,
  deps: Omit<StartTrialDeps, 'acceptTerms'>,
): Promise<StartTrialResult | (StartTrialTerms & { message: string })> {
  const acceptTerms = (args as { accept_terms?: unknown } | null | undefined)?.accept_terms === true;
  const result = await startTrial({ ...deps, acceptTerms });
  if (result.status !== 'terms_required') return result;
  return { ...result, message: termsMessage('call start_trial again with accept_terms: true') };
}

/** What to do about `terms_required`; `next` is how this caller goes on after a yes. */
export function termsMessage(next: string): string {
  return `No trial key was created. Show terms_url to the person you are working for and ask whether they accept the Smarter Weather Developer Terms. Do not accept for them. After they say yes, ${next}. If nobody can answer, stop and say that a person needs to accept the terms.`;
}

export function resetStartTrialLock(): void {
  inFlight = undefined;
}

/** Shell that reads only the key line of `envPath`, so no other line in it can run or break the call. */
function readKey(envPath: string): string {
  const quoted = `'${envPath.replaceAll("'", `'\\''`)}'`;
  return `KEY="$(sed -n 's/^SMARTERWEATHER_API_KEY=\\(sw_.*\\)$/\\1/p' ${quoted})"`;
}

export function trialConsume(envPath: string): string {
  return `${readKey(envPath)}; curl -sS -H "Authorization: Bearer $KEY" 'https://api.smarterweather.com/v1/weather?lat=41.66&lon=-91.53'. Do not cat .env. If a Weather MCP bridge is already running, restart it so it reads the new key. Nothing else needs a restart.`;
}

export function trialConsumeMcp(envPath: string): string {
  return `${readKey(envPath)}; curl -sS https://mcp.smarterweather.com/ -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_data","arguments":{"select":["forecast"],"location":"41.66,-91.53"}}}'`;
}

/**
 * Asks the API for the claim link again: prints the status line and the link's header line, never the key.
 * The status says why there is no link: 200 claimed, 401 key not recognised (usually the claim window is over),
 * 429 or 503 try again.
 * Not `curl -f`: before 7.75 it drops the headers of a 402, which carries the link once the trial has ended.
 * --no-verbose: `verbose` in ~/.curlrc would print the Authorization header, and the key, to stderr.
 */
export function trialClaimUrlAgain(envPath: string): string {
  return `${readKey(envPath)}; curl -sS --no-verbose -D - -o /dev/null -H "Authorization: Bearer $KEY" https://api.smarterweather.com/v1/catalog | grep -iE '^(http/|x-trial-claim-url:)'`;
}

export const TRIAL_CLAIM_NOTE =
  "Whoever opens this link while signed in gets this key in their account. Give it only to the person who should own the key. Do not post or commit it. To see the link again, run the claim_url_again command. It prints the link and never the key, and costs none of the trial's requests. It works until the key is claimed, or until claim_expires_at.";

/** What an agent does next. Always the last line or key of a new trial key's output. */
export function trialNextStep(envPath: string, inProjectEnv: boolean): string {
  const source = inProjectEnv ? "this project's .env" : envPath;
  const config = inProjectEnv
    ? ''
    : ' In the config from the setup page, set SMARTERWEATHER_ENV_FILE to that path, in place of any envFile.';
  return `If a person is present, offer to add the Weather MCP to their client for this project, even if you did not make a request with the key. Tell them first that the setup reads the key from ${source}, that you don't need to open the file, and that their client may need a restart.${config} This key works on every Weather MCP tool. Setup: https://developers.smarterweather.com/mcp-server/setup/`;
}

/** Reached only from startTrial, past its acceptance check. */
async function mintTrial(deps: StartTrialDeps, envPath: string): Promise<StartTrialResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const base = (deps.keyApiBase ?? DEFAULT_KEY_API_BASE).replace(/\/$/, '');

  let challenge: ChallengeBody;
  try {
    const res = await fetchImpl(`${base}/developer/keys/trial/challenge`, {
      method: 'GET',
      headers: { accept: 'application/json' },
    });
    if (res.status === 404) {
      return { status: 'error', error: 'trial_unavailable' };
    }
    if (res.status === 429) {
      return { status: 'error', error: 'rate_limited' };
    }
    if (!res.ok) {
      return { status: 'error', error: 'challenge', detail: `HTTP ${res.status}` };
    }
    challenge = (await res.json()) as ChallengeBody;
  } catch (err) {
    return { status: 'error', error: 'network', detail: (err as Error).message };
  }

  if (typeof challenge.challenge_token !== 'string' || typeof challenge.difficulty_bits !== 'number') {
    return { status: 'error', error: 'challenge', detail: 'malformed challenge' };
  }

  const solution = solvePow(challenge.challenge_token, challenge.difficulty_bits);

  let minted: MintOkBody;
  try {
    const res = await fetchImpl(`${base}/developer/keys/trial`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({
        challenge_token: challenge.challenge_token,
        solution,
        accept_terms: true,
        client: { name: '@smarterweather/mcp-onboarding', version: pkg.version },
      }),
    });
    if (res.status === 404) {
      return { status: 'error', error: 'trial_unavailable' };
    }
    if (res.status === 429) {
      return { status: 'error', error: 'rate_limited' };
    }
    if (res.status === 400) {
      const problem = (await res.json().catch(() => ({}))) as { type?: string };
      if (typeof problem.type === 'string' && problem.type.includes('terms-not-accepted')) {
        return { status: 'error', error: 'terms' };
      }
      return { status: 'error', error: 'challenge', detail: 'mint rejected' };
    }
    if (!res.ok) {
      return { status: 'error', error: 'mint_failed', detail: `HTTP ${res.status}` };
    }
    minted = (await res.json()) as MintOkBody;
  } catch (err) {
    return { status: 'error', error: 'network', detail: (err as Error).message };
  }

  if (typeof minted.api_key !== 'string' || minted.api_key.length < 16) {
    return { status: 'error', error: 'mint_failed', detail: 'mint response missing api_key' };
  }

  try {
    const written = writeNewKey(envPath, minted.api_key);
    const result: Omit<StartTrialOk, 'next_step'> = {
      status: 'ok',
      key_prefix: written.key_prefix,
      env_path: written.env_path,
      terms_url: TERMS_URL,
      consume: trialConsume(written.env_path),
      consume_mcp: trialConsumeMcp(written.env_path),
    };
    if (written.warning) result.warning = written.warning;
    if (typeof minted.claim_ticket === 'string' && minted.claim_ticket.startsWith('sw_claim_')) {
      result.claim_ticket = minted.claim_ticket;
    }
    if (typeof minted.claim_url === 'string' && minted.claim_url.includes('#ticket=')) {
      result.claim_url = minted.claim_url;
      result.claim_note = TRIAL_CLAIM_NOTE;
      result.claim_url_again = trialClaimUrlAgain(written.env_path);
    }
    if (typeof minted.claim_expires_at === 'string') result.claim_expires_at = minted.claim_expires_at;
    if (typeof minted.expires_at === 'string') result.expires_at = minted.expires_at;
    if (minted.limits !== undefined) result.limits = minted.limits;
    // Compare paths: the CLI always passes the path it resolved as envFile.
    const project = resolveEnvPath({ ...deps, envFile: undefined });
    const inProjectEnv = project.ok && project.path === envPath;
    return { ...result, next_step: trialNextStep(envPath, inProjectEnv) };
  } catch (err) {
    if ((err as Error).message.includes('already set')) {
      const again = readExistingKey(envPath);
      return {
        status: 'already_configured',
        key_prefix: displayPrefix(again ?? minted.api_key),
        source: 'env_file',
        env_path: envPath,
      };
    }
    return {
      status: 'error',
      error: 'env_path',
      detail: `trial key ${displayPrefix(minted.api_key)} was minted but could not be written (${(err as Error).message}); it expires unclaimed. Fix the path and retry.`,
    };
  }
}
