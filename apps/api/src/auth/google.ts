import { createHash, timingSafeEqual } from "node:crypto";
import { loginRequestSchema } from "@almostflow/contracts";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";
import {
  digestRefresh,
  newRefreshToken,
  validRefreshToken,
  type AuthConfig,
} from "./policy.js";
import type { AuthStore, SessionGrant } from "./store.js";

export const GOOGLE_WEB_CALLBACK_PATH = "/v1/auth/google/callback";
export const GOOGLE_ATTEMPT_TTL_SECONDS = 10 * 60;

export interface GoogleWebConfig {
  clientId: string;
  clientSecret: string;
  callbackUrl: string;
  returnUrl: string;
  webOrigin: string;
}

export function readGoogleWebConfig(
  env: NodeJS.ProcessEnv,
  auth: AuthConfig,
): GoogleWebConfig | undefined {
  const {
    AUTH_GOOGLE_CLIENT_ID: clientId,
    AUTH_GOOGLE_CLIENT_SECRET: clientSecret,
    AUTH_GOOGLE_WEB_CALLBACK_URL: callbackUrl,
    AUTH_GOOGLE_WEB_RETURN_URL: returnUrl,
  } = env;
  if (
    ![clientId, clientSecret, callbackUrl, returnUrl].some(
      (value) => value !== undefined,
    )
  )
    return;
  if (
    !clientId?.trim() ||
    !clientSecret?.trim() ||
    !callbackUrl ||
    !returnUrl
  ) {
    throw new Error(
      "Google web sign-in requires all four AUTH_GOOGLE configuration values.",
    );
  }
  const callback = validateWebUrl(callbackUrl, auth.secureCookies);
  const destination = validateWebUrl(returnUrl, auth.secureCookies);
  if (
    callback.pathname !== GOOGLE_WEB_CALLBACK_PATH ||
    !auth.webOrigins.includes(destination.origin)
  ) {
    throw new Error(
      "Google web sign-in requires the exact callback path and an approved return origin.",
    );
  }
  return {
    clientId,
    clientSecret,
    callbackUrl: callback.href,
    returnUrl: destination.href,
    webOrigin: destination.origin,
  };
}

function validateWebUrl(value: string, production: boolean): URL {
  const url = URL.parse(value);
  const loopback =
    url && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    !url ||
    value !== value.trim() ||
    url.username ||
    url.password ||
    value.includes("?") ||
    value.includes("#") ||
    (url.protocol !== "https:" &&
      (production || url.protocol !== "http:" || !loopback))
  ) {
    throw new Error(
      "Google sign-in URLs must use HTTPS, except for development loopback URLs, and omit query strings and fragments.",
    );
  }
  return url;
}

interface AuthorizationInput {
  state: string;
  nonce: string;
  codeChallenge: string;
}

export interface GoogleClaims {
  iss?: unknown;
  aud?: unknown;
  azp?: unknown;
  sub?: unknown;
  exp?: unknown;
  nonce?: unknown;
  email?: unknown;
  email_verified?: unknown;
}

export interface GoogleProvider {
  authorizationUrl(input: AuthorizationInput): string;
  // Claims must come from a signature-verified Google ID token.
  exchange(
    code: string,
    codeVerifier: string,
  ): Promise<GoogleClaims | undefined>;
}

export class GoogleOidcProvider implements GoogleProvider {
  private readonly client: OAuth2Client;

  constructor(private readonly config: GoogleWebConfig) {
    this.client = new OAuth2Client({
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.callbackUrl,
      transporterOptions: { timeout: 10_000 },
    });
  }

  authorizationUrl(input: AuthorizationInput): string {
    const url = new URL(
      this.client.generateAuthUrl({
        scope: ["openid", "email"],
        response_type: "code",
        access_type: "online",
        state: input.state,
        code_challenge: input.codeChallenge,
        code_challenge_method: CodeChallengeMethod.S256,
      }),
    );
    url.searchParams.set("nonce", input.nonce);
    return url.href;
  }

  async exchange(
    code: string,
    codeVerifier: string,
  ): Promise<GoogleClaims | undefined> {
    const { tokens } = await this.client.getToken({
      code,
      codeVerifier,
      redirect_uri: this.config.callbackUrl,
    });
    if (!tokens.id_token) return;
    const verified = await this.client.verifyIdToken({
      idToken: tokens.id_token,
      audience: this.config.clientId,
    });
    return verified.getPayload();
  }
}

type GoogleAttemptStore = Pick<
  AuthStore,
  "createGoogleWebAttempt" | "consumeGoogleWebAttempt" | "createGoogleLogin"
>;

type GoogleCompletion =
  | { kind: "invalid-state" }
  | { kind: "failed" }
  | { kind: "authenticated"; grant: SessionGrant };

export class GoogleWebFlow {
  constructor(
    readonly config: GoogleWebConfig,
    private readonly store: GoogleAttemptStore,
    private readonly provider: GoogleProvider,
  ) {}

  async start(): Promise<{ authorizationUrl: string; binding: string }> {
    const state = newRefreshToken();
    const binding = newRefreshToken();
    const { authorizationUrl, nonce, codeVerifier } = createGoogleAuthorization(
      this.provider,
      state,
    );
    await this.store.createGoogleWebAttempt({
      stateDigest: digestRefresh(state),
      bindingDigest: digestRefresh(binding),
      nonce,
      codeVerifier,
      ttlSeconds: GOOGLE_ATTEMPT_TTL_SECONDS,
    });
    return { authorizationUrl, binding };
  }

  async complete(input: {
    state: unknown;
    binding: unknown;
    code: unknown;
    error: unknown;
  }): Promise<GoogleCompletion> {
    if (!validRefreshToken(input.state) || !validRefreshToken(input.binding))
      return { kind: "invalid-state" };
    const attempt = await this.store.consumeGoogleWebAttempt(
      digestRefresh(input.state),
      digestRefresh(input.binding),
    );
    if (!attempt) return { kind: "invalid-state" };
    const identity = await verifyGoogleCallback(
      this.provider,
      this.config.clientId,
      attempt,
      input,
    );
    if (!identity) return { kind: "failed" };
    const grant = await this.store.createGoogleLogin(
      identity.subject,
      identity.email,
    );
    return grant ? { kind: "authenticated", grant } : { kind: "failed" };
  }
}

export function createGoogleAuthorization(
  provider: GoogleProvider,
  state: string,
) {
  const nonce = newRefreshToken();
  const codeVerifier = newRefreshToken();
  const codeChallenge = createHash("sha256")
    .update(codeVerifier)
    .digest("base64url");
  const authorizationUrl = provider.authorizationUrl({
    state,
    nonce,
    codeChallenge,
  });
  return { authorizationUrl, nonce, codeVerifier };
}

export async function verifyGoogleCallback(
  provider: GoogleProvider,
  clientId: string,
  attempt: { nonce: string; codeVerifier: string },
  input: { code: unknown; error: unknown },
) {
  if (
    input.error !== undefined ||
    typeof input.code !== "string" ||
    !/^[\x21-\x7e]{1,4096}$/.test(input.code)
  )
    return;

  let claims: GoogleClaims | undefined;
  try {
    claims = await provider.exchange(input.code, attempt.codeVerifier);
  } catch {
    return;
  }
  if (
    !claims ||
    (claims.iss !== "accounts.google.com" &&
      claims.iss !== "https://accounts.google.com") ||
    claims.aud !== clientId ||
    (claims.azp !== undefined && claims.azp !== clientId) ||
    typeof claims.exp !== "number" ||
    !Number.isSafeInteger(claims.exp) ||
    claims.exp <= Math.floor(Date.now() / 1000) ||
    !validRefreshToken(claims.nonce) ||
    !timingSafeEqual(Buffer.from(attempt.nonce), Buffer.from(claims.nonce)) ||
    typeof claims.sub !== "string" ||
    !/^[\x21-\x7e]{1,255}$/.test(claims.sub) ||
    claims.email_verified !== true
  )
    return;

  const email = loginRequestSchema.shape.email.safeParse(claims.email);
  if (!email.success) return;
  return { subject: claims.sub, email: email.data };
}
