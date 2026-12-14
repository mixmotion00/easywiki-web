import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { ApiError } from './errors.js';
import { GitHubAccount } from './github.js';

export type HostedSettings = { frontend: URL; api: URL; clientId: string; clientSecret: string };
const randomToken = () => randomBytes(32).toString('base64url');
const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
export const tokenSchema = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
const pairSchema = z.string().regex(/^[a-zA-Z0-9_-]{43}\.[a-zA-Z0-9_-]{43}$/);
const tokenResponse = z.object({ access_token: z.string().min(1), expires_in: z.int().positive().optional() });
const sessionError = () => new ApiError(401, 'session_expired', 'Sign in with GitHub to continue.');

class ExpiringEntries<T> {
  private readonly values = new Map<string, { until: number; value: T }>();

  add(key: string, value: T, duration: number) {
    const now = Date.now();
    for (const [id, entry] of this.values) if (entry.until <= now) this.values.delete(id);
    if (this.values.size >= 512) throw new ApiError(503, 'sign_in_busy', 'EasyWiki is handling too many sign-ins. Try again shortly.');
    this.values.set(key, { until: now + duration, value });
  }

  get(key: string): T | undefined {
    const entry = this.values.get(key);
    if (!entry || entry.until > Date.now()) return entry?.value;
    this.values.delete(key);
    return undefined;
  }

  remove(key: string) {
    this.values.delete(key);
  }
}

type Session = { id: string; secret: string; account: GitHubAccount };

export class HostedAuth {
  private readonly imageKey = randomBytes(32);
  private readonly states = new ExpiringEntries<{ challenge: string; verifier: string }>();
  private readonly tickets = new ExpiringEntries<{ challenge: string; accessToken: string; expiresAt: number }>();
  private readonly sessions = new ExpiringEntries<Session>();

  constructor(private readonly settings: HostedSettings, private readonly fetcher: typeof fetch) {}

  private get callback(): string {
    return new URL('/auth/callback', this.settings.api).href;
  }

  begin(challenge: string) {
    const state = randomToken();
    const verifier = randomToken();
    this.states.add(state, { challenge, verifier }, 10 * 60_000);
    const url = new URL('https://github.com/login/oauth/authorize');
    url.search = new URLSearchParams({
      client_id: this.settings.clientId, redirect_uri: this.callback, state,
      code_challenge: challengeOf(verifier), code_challenge_method: 'S256', scope: 'offline_access',
    }).toString();
    return { state, url };
  }

  async complete(state: string, cookie: string | undefined, code?: string): Promise<URL> {
    const entry = this.states.get(state);
    if (!entry || cookie !== state) throw new ApiError(400, 'invalid_sign_in', 'This sign-in request expired. Start again in EasyWiki.');
    this.states.remove(state);
    const url = new URL(this.settings.frontend);
    const token = code ? await this.exchange(code, entry.verifier) : undefined;
    if (!token) {
      url.hash = '/?authError=1';
      return url;
    }
    const ticket = randomToken();
    this.tickets.add(ticket, {
      challenge: entry.challenge,
      accessToken: token.access_token,
      expiresAt: Date.now() + (token.expires_in ?? 3600) * 1000,
    }, 2 * 60_000);
    url.hash = '/?ticket=' + ticket;
    return url;
  }

  redeem(ticket: string, verifier: string) {
    const entry = this.tickets.get(ticket);
    if (!entry || !matches(entry.challenge, challengeOf(verifier)) || entry.expiresAt <= Date.now()) throw sessionError();
    this.tickets.remove(ticket);
    const id = randomToken();
    const secret = randomToken();
    const account = new GitHubAccount(entry.accessToken, this.fetcher);
    const duration = Math.min(60 * 60_000, entry.expiresAt - Date.now());
    this.sessions.add(id, { id, secret, account }, duration);
    return { session: `${id}.${secret}` };
  }

  session(authorization?: string): Session {
    const parsed = pairSchema.safeParse(authorization?.replace(/^Bearer /i, ''));
    if (!authorization?.match(/^Bearer /i) || !parsed.success) throw sessionError();
    const [id, secret] = parsed.data.split('.');
    const session = this.sessions.get(id);
    if (!session || !matches(session.secret, secret)) throw sessionError();
    return session;
  }

  signOut(authorization?: string) {
    this.sessions.remove(this.session(authorization).id);
  }

  imageAccess(session: Session, repoId: number, wikiId: string): string {
    return `${session.id}.${this.imageSignature(session.id, repoId, wikiId)}`;
  }

  imageAccount(access: unknown, repoId: number, wikiId: string): GitHubAccount {
    const parsed = pairSchema.safeParse(access);
    if (!parsed.success) throw sessionError();
    const [id, signature] = parsed.data.split('.');
    const session = this.sessions.get(id);
    if (!session || !matches(signature, this.imageSignature(id, repoId, wikiId))) throw sessionError();
    return session.account;
  }

  private imageSignature(id: string, repoId: number, wikiId: string): string {
    return createHmac('sha256', this.imageKey).update(JSON.stringify([id, repoId, wikiId])).digest('base64url');
  }

  private async exchange(code: string, verifier: string): Promise<z.infer<typeof tokenResponse> | undefined> {
    try {
      const response = await this.fetcher('https://github.com/login/oauth/access_token', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
        headers: { Accept: 'application/json' },
        body: new URLSearchParams({
          client_id: this.settings.clientId, client_secret: this.settings.clientSecret, code,
          redirect_uri: this.callback, code_verifier: verifier,
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return undefined;
      }
      const result = tokenResponse.safeParse(await response.json());
      if (result.success) return result.data;
    } catch {
      // Return the browser to the sign-in screen even if GitHub cannot be reached.
    }
    return undefined;
  }
}

function matches(left: string, right: string): boolean {
  return left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
}
