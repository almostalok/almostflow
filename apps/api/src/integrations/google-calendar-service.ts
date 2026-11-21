import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  randomUUID,
} from "node:crypto";
import type { AuthConfig } from "../auth/policy.js";
import { synchronizeGoogleCalendar } from "./calendar-sync.js";
import {
  GoogleCalendarError,
  type GoogleCalendarProvider,
} from "./google-calendar.js";
import { GoogleCalendarStore } from "./google-calendar-store.js";

export const CALENDAR_CALLBACK_PATH =
  "/v1/integrations/google-calendar/callback";

const randomSecret = () => randomBytes(32).toString("base64url");
const digest = (value: string) =>
  createHash("sha256").update(value).digest("base64url");
const consentSecret = /^[A-Za-z0-9_-]{43}$/;

export function readGoogleCalendarConfig(
  env: NodeJS.ProcessEnv,
  auth: AuthConfig,
) {
  const clientId = env.AUTH_GOOGLE_CALENDAR_CLIENT_ID;
  const clientSecret = env.AUTH_GOOGLE_CALENDAR_CLIENT_SECRET;
  const redirectUri = env.AUTH_GOOGLE_CALENDAR_CALLBACK_URL;
  const encodedKey = env.AUTH_GOOGLE_CALENDAR_ENCRYPTION_KEY;
  if (!clientId && !clientSecret && !redirectUri && !encodedKey)
    return undefined;
  const webOrigin = env.AUTH_WEB_ORIGIN;
  const callback = redirectUri && URL.parse(redirectUri);
  const validProtocol =
    callback &&
    (callback.protocol === "https:" ||
      (!auth.secureCookies &&
        callback.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(callback.hostname)));
  if (
    !clientId ||
    !clientSecret ||
    clientId === env.AUTH_GOOGLE_CLIENT_ID ||
    !callback ||
    callback.pathname !== CALENDAR_CALLBACK_PATH ||
    callback.username ||
    callback.password ||
    callback.search ||
    callback.hash ||
    !validProtocol ||
    !webOrigin ||
    !auth.webOrigins.includes(webOrigin) ||
    !encodedKey ||
    !consentSecret.test(encodedKey)
  )
    throw new Error(
      "Google Calendar requires separate OAuth, callback, web origin and encryption settings.",
    );
  const canonicalKey = Buffer.from(encodedKey, "base64url");
  if (
    canonicalKey.length !== 32 ||
    canonicalKey.toString("base64url") !== encodedKey
  )
    throw new Error(
      "Google Calendar requires a canonical 32-byte encryption key.",
    );
  return {
    clientId,
    clientSecret,
    redirectUri: callback.href,
    webOrigin,
    encryptionKey: canonicalKey,
  };
}

type Provider = Pick<
  GoogleCalendarProvider,
  "authorizationUrl" | "exchangeCode" | "refresh" | "revoke" | "listPage"
>;
type Completion = "connected" | "denied" | "failed" | "invalid";

export class GoogleCalendarService {
  constructor(
    private readonly store: GoogleCalendarStore,
    private readonly provider: Provider,
    private readonly key: Buffer,
  ) {}

  private seal(value: string, context: string) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, nonce);
    cipher.setAAD(Buffer.from(context));
    return Buffer.concat([
      nonce,
      cipher.update(value, "utf8"),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString("base64url");
  }

  private open(value: string, context: string) {
    const bytes = Buffer.from(value, "base64url");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      this.key,
      bytes.subarray(0, 12),
    );
    decipher.setAAD(Buffer.from(context));
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([
      decipher.update(bytes.subarray(12, -16)),
      decipher.final(),
    ]).toString("utf8");
  }

  async begin(userId: string, sessionId: string) {
    const state = randomSecret();
    const binding = randomSecret();
    const verifier = randomSecret();
    const stateHash = digest(state);
    const prepared = await this.store.prepareConsent({
      userId,
      sessionId,
      stateHash,
      bindingHash: digest(binding),
      verifier: this.seal(verifier, "attempt." + userId + "." + stateHash),
    });
    if (!prepared) return null;
    return {
      binding,
      authorizationUrl: this.provider.authorizationUrl({
        state,
        codeChallenge: digest(verifier),
      }),
    };
  }

  async complete(input: {
    state: unknown;
    binding: string | undefined;
    code: unknown;
    error: unknown;
  }): Promise<Completion> {
    const { state, binding, code, error } = input;
    if (
      typeof state !== "string" ||
      !consentSecret.test(state) ||
      !binding ||
      !consentSecret.test(binding)
    )
      return "invalid";
    const stateHash = digest(state);
    const attempt = await this.store.consumeConsent(stateHash, digest(binding));
    if (!attempt) return "invalid";
    if (error !== undefined) return "denied";
    if (typeof code !== "string" || !code || code.length > 2048)
      return "failed";
    try {
      const codeVerifier = this.open(
        attempt.verifier,
        "attempt." + attempt.userId + "." + stateHash,
      );
      const grant = await this.provider.exchangeCode({ code, codeVerifier });
      if (!grant.refreshToken) return "failed";
      const generation = randomUUID();
      const encrypted = this.seal(
        grant.refreshToken,
        "grant." + attempt.userId + "." + generation,
      );
      return (await this.store.finishConsent(attempt, generation, encrypted))
        ? "connected"
        : "failed";
    } catch {
      return "failed";
    }
  }

  async sync(userId: string) {
    const snapshot = await this.store.grant(userId);
    if (!snapshot) return "disconnected";
    const context = "grant." + userId + "." + snapshot.generation;
    let sealedToken = snapshot.refreshToken;
    let refreshToken = this.open(sealedToken, context);

    const pull = async () => {
      const grant = await this.provider.refresh(refreshToken);
      if (grant.refreshToken && grant.refreshToken !== refreshToken) {
        const nextToken = this.seal(grant.refreshToken, context);
        if (!(await this.store.rotateRefresh(snapshot, sealedToken, nextToken)))
          return "stale";
        refreshToken = grant.refreshToken;
        sealedToken = nextToken;
      }
      return synchronizeGoogleCalendar(
        snapshot,
        grant.accessToken,
        this.provider,
        {
          commit: (before, update) => this.store.commit(before, update),
          revoke: (id, generation) =>
            this.store.revoke(id, generation, sealedToken),
        },
      );
    };
    try {
      try {
        return await pull();
      } catch (error) {
        if (
          !(error instanceof GoogleCalendarError) ||
          error.code !== "ACCESS_TOKEN_EXPIRED"
        )
          throw error;
        return await pull();
      }
    } catch (error) {
      if (
        !(error instanceof GoogleCalendarError) ||
        error.code !== "GRANT_REVOKED"
      )
        throw error;
      return (await this.store.revoke(userId, snapshot.generation, sealedToken))
        ? "revoked"
        : "stale";
    }
  }

  disconnect(userId: string) {
    return this.store.disconnect(userId, async (grant) => {
      try {
        const token = this.open(
          grant.refreshToken,
          "grant." + userId + "." + grant.generation,
        );
        await this.provider.revoke(token);
        return true;
      } catch (error) {
        return (
          error instanceof GoogleCalendarError && error.code === "GRANT_REVOKED"
        );
      }
    });
  }
}
