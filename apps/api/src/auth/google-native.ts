import { createHash } from "node:crypto";
import { digestRefresh, newRefreshToken, validRefreshToken } from "./policy.js";
import {
  createGoogleAuthorization,
  GOOGLE_ATTEMPT_TTL_SECONDS,
  verifyGoogleCallback,
  type GoogleProvider,
} from "./google.js";
import type { AuthStore, NativePlatform } from "./store.js";

const NATIVE_STATE_PREFIX = "n.";
const EXCHANGE_TTL_SECONDS = 2 * 60;

const nativeReturnUris = {
  MOBILE: "dev.almostflow.mobile://google-callback",
  DESKTOP: "dev.almostflow.desktop://google-callback",
} satisfies Record<NativePlatform, string>;

export type NativeGoogleReturns = Partial<Record<NativePlatform, string>>;

export function readNativeGoogleReturns(
  env: NodeJS.ProcessEnv,
  googleConfigured: boolean,
): NativeGoogleReturns {
  const result: NativeGoogleReturns = {};
  const configured = {
    MOBILE: env.AUTH_GOOGLE_MOBILE_RETURN_URI,
    DESKTOP: env.AUTH_GOOGLE_DESKTOP_RETURN_URI,
  };
  for (const platform of ["MOBILE", "DESKTOP"] as const) {
    const uri = configured[platform];
    if (uri === undefined) continue;
    if (!googleConfigured || uri !== nativeReturnUris[platform]) {
      throw new Error(
        `Google ${platform} sign-in requires Google web credentials and the valid registered app return URI.`,
      );
    }
    result[platform] = uri;
  }
  return result;
}

export function isNativeGoogleState(value: unknown): value is string {
  return typeof value === "string" && value.startsWith(NATIVE_STATE_PREFIX);
}

export function isNativePlatform(value: unknown): value is NativePlatform {
  return value === "MOBILE" || value === "DESKTOP";
}

export function validCodeVerifier(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._~-]{43,128}$/.test(value);
}

type NativeGoogleStore = Pick<
  AuthStore,
  | "createGoogleNativeAttempt"
  | "consumeGoogleNativeAttempt"
  | "createGoogleNativeExchange"
  | "redeemGoogleNativeExchange"
>;

export class GoogleNativeFlow {
  constructor(
    private readonly returns: NativeGoogleReturns,
    private readonly clientId: string,
    private readonly store: NativeGoogleStore,
    private readonly provider: GoogleProvider,
  ) {}

  supports(platform: NativePlatform): boolean {
    return this.returns[platform] !== undefined;
  }

  async start(
    platform: NativePlatform,
    codeChallenge: string,
    clientState: string,
  ): Promise<string> {
    const state = NATIVE_STATE_PREFIX + newRefreshToken();
    const { authorizationUrl, nonce, codeVerifier } = createGoogleAuthorization(
      this.provider,
      state,
    );
    await this.store.createGoogleNativeAttempt({
      stateDigest: digestRefresh(state),
      platform,
      clientState,
      clientChallenge: codeChallenge,
      nonce,
      codeVerifier,
      ttlSeconds: GOOGLE_ATTEMPT_TTL_SECONDS,
    });
    return authorizationUrl;
  }

  async complete(input: {
    state: string;
    code: unknown;
    error: unknown;
  }): Promise<string | undefined> {
    if (
      !isNativeGoogleState(input.state) ||
      !validRefreshToken(input.state.slice(NATIVE_STATE_PREFIX.length))
    )
      return;
    const attempt = await this.store.consumeGoogleNativeAttempt(
      digestRefresh(input.state),
    );
    if (!attempt) return;
    const returnUri = this.returns[attempt.platform];
    if (!returnUri) return;

    const destination = new URL(returnUri);
    destination.searchParams.set("state", attempt.clientState);
    const identity = await verifyGoogleCallback(
      this.provider,
      this.clientId,
      attempt,
      input,
    );
    if (!identity) {
      destination.searchParams.set("error", "google_failed");
      return destination.href;
    }

    const code = newRefreshToken();
    await this.store.createGoogleNativeExchange({
      ...identity,
      codeDigest: digestRefresh(code),
      platform: attempt.platform,
      clientChallenge: attempt.clientChallenge,
      ttlSeconds: EXCHANGE_TTL_SECONDS,
    });
    destination.searchParams.set("code", code);
    return destination.href;
  }

  redeem(platform: NativePlatform, code: string, verifier: string) {
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    return this.store.redeemGoogleNativeExchange(
      digestRefresh(code),
      platform,
      challenge,
    );
  }
}
