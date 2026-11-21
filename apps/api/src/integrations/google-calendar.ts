export const GOOGLE_CALENDAR_SCOPE =
  "https://www.googleapis.com/auth/calendar.events.readonly";

const AUTHORIZATION_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const EVENTS_URL =
  "https://www.googleapis.com/calendar/v3/calendars/primary/events";
const EVENT_FIELDS =
  "nextPageToken,nextSyncToken,items(id,status,summary,start(date,dateTime,timeZone),end(date,dateTime,timeZone),recurringEventId,originalStartTime(date,dateTime,timeZone),recurrence)";

export type GoogleCalendarConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

export type GoogleCalendarDateTime =
  | { date: string; dateTime?: never; timeZone?: string }
  | { dateTime: string; date?: never; timeZone?: string };

export type GoogleCalendarEvent = {
  id: string;
  status: "confirmed" | "tentative" | "cancelled";
  summary: string | null;
  start: GoogleCalendarDateTime | null;
  end: GoogleCalendarDateTime | null;
  recurringEventId: string | null;
  originalStartTime: GoogleCalendarDateTime | null;
  recurrence: string[];
};

export type GoogleCalendarPage = {
  items: GoogleCalendarEvent[];
  nextPageToken: string | null;
  nextSyncToken: string | null;
};

export type GoogleCalendarTokenGrant = {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  scopes: string[];
};

type ErrorCode =
  | "CURSOR_EXPIRED"
  | "GRANT_REVOKED"
  | "ACCESS_TOKEN_EXPIRED"
  | "RATE_LIMITED"
  | "TEMPORARY"
  | "INVALID_RESPONSE"
  | "REQUEST_REJECTED";

export class GoogleCalendarError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly retryAfterMs: number | null = null,
  ) {
    super(`Google Calendar request failed (${code}).`);
    this.name = "GoogleCalendarError";
  }
}

function invalidResponse(): never {
  throw new GoogleCalendarError("INVALID_RESPONSE");
}

function object(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function nonempty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function optionalText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return invalidResponse();
  return value;
}

function opaqueToken(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (!nonempty(value)) return invalidResponse();
  return value;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const instant = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(instant.valueOf()) &&
    instant.toISOString().slice(0, 10) === value
  );
}

function dateTime(value: unknown): GoogleCalendarDateTime | null {
  if (value === undefined || value === null) return null;
  const input = object(value);
  if (!input) return invalidResponse();
  const { date, dateTime, timeZone } = input;
  if (timeZone !== undefined && !nonempty(timeZone)) return invalidResponse();
  const zone = timeZone === undefined ? {} : { timeZone };
  if (typeof date === "string" && dateTime === undefined && validDate(date))
    return { date, ...zone };
  if (
    typeof dateTime !== "string" ||
    date !== undefined ||
    !validDate(dateTime.slice(0, 10)) ||
    !/T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.test(
      dateTime.slice(10),
    ) ||
    (!/(?:Z|[+-]\d{2}:\d{2})$/.test(dateTime) && !nonempty(timeZone))
  )
    return invalidResponse();
  return { dateTime, ...zone };
}

function event(value: unknown): GoogleCalendarEvent {
  const input = object(value);
  if (!input || !nonempty(input.id)) return invalidResponse();
  const status = input.status ?? "confirmed";
  if (
    status !== "confirmed" &&
    status !== "tentative" &&
    status !== "cancelled"
  )
    return invalidResponse();
  const originalStartTime = dateTime(input.originalStartTime);
  const recurringEventId = opaqueToken(input.recurringEventId);
  if (Boolean(recurringEventId) !== Boolean(originalStartTime))
    return invalidResponse();
  if (status === "cancelled") {
    return {
      id: input.id,
      status,
      summary: null,
      start: null,
      end: null,
      recurringEventId,
      originalStartTime,
      recurrence: [],
    };
  }
  const start = dateTime(input.start);
  const end = dateTime(input.end);
  const recurrence: unknown = input.recurrence ?? [];
  if (
    !start ||
    !end ||
    "date" in start !== "date" in end ||
    !Array.isArray(recurrence) ||
    !recurrence.every(nonempty)
  )
    return invalidResponse();
  return {
    id: input.id,
    status,
    summary: optionalText(input.summary),
    start,
    end,
    recurringEventId,
    originalStartTime,
    recurrence,
  };
}

function page(value: unknown): GoogleCalendarPage {
  const input = object(value);
  if (!input) return invalidResponse();
  const nextPageToken = opaqueToken(input.nextPageToken);
  const nextSyncToken = opaqueToken(input.nextSyncToken);
  const items: unknown = input.items === undefined ? [] : input.items;
  if (
    !Array.isArray(items) ||
    Boolean(nextPageToken) === Boolean(nextSyncToken)
  )
    return invalidResponse();
  return { items: items.map(event), nextPageToken, nextSyncToken };
}

function tokenGrant(value: unknown): GoogleCalendarTokenGrant {
  const input = object(value);
  if (!input) return invalidResponse();
  const { access_token, refresh_token, token_type, expires_in, scope } = input;
  if (
    !nonempty(access_token) ||
    typeof token_type !== "string" ||
    token_type.toLowerCase() !== "bearer" ||
    typeof expires_in !== "number" ||
    !Number.isSafeInteger(expires_in) ||
    expires_in <= 0 ||
    (scope !== undefined && typeof scope !== "string")
  )
    return invalidResponse();
  const scopes =
    scope === undefined ? [GOOGLE_CALENDAR_SCOPE] : scope.trim().split(/\s+/);
  if (!scopes.includes(GOOGLE_CALENDAR_SCOPE))
    throw new GoogleCalendarError("REQUEST_REJECTED");
  return {
    accessToken: access_token,
    refreshToken: opaqueToken(refresh_token),
    expiresIn: expires_in,
    scopes,
  };
}

function retryAfter(headers: Headers): number | null {
  const value = headers.get("Retry-After");
  if (value === null) return null;
  if (/^\d+$/.test(value)) {
    const milliseconds = Number(value) * 1000;
    return Number.isSafeInteger(milliseconds) ? milliseconds : null;
  }
  const time = Date.parse(value);
  return Number.isFinite(time) ? Math.max(0, time - Date.now()) : null;
}

const quotaReasons = new Set([
  "rateLimitExceeded",
  "userRateLimitExceeded",
  "quotaExceeded",
  "dailyLimitExceeded",
]);

async function errorBody(response: Response) {
  return object(await response.json().catch(() => null));
}

async function checkResponse(
  response: Response,
  operation: "list" | "exchange" | "refresh" | "revoke",
) {
  if (response.ok) return;
  const { status, headers } = response;
  if (operation === "list") {
    if (status === 410) throw new GoogleCalendarError("CURSOR_EXPIRED");
    if (status === 401) throw new GoogleCalendarError("ACCESS_TOKEN_EXPIRED");
  }
  if (status === 429)
    throw new GoogleCalendarError("RATE_LIMITED", retryAfter(headers));
  if (status === 408 || status >= 500)
    throw new GoogleCalendarError("TEMPORARY", retryAfter(headers));

  const body = await errorBody(response);
  if (
    operation === "refresh" &&
    (body?.error === "invalid_grant" || body?.error === "invalid_token")
  )
    throw new GoogleCalendarError("GRANT_REVOKED");
  if (
    operation === "revoke" &&
    status === 400 &&
    body?.error === "invalid_token"
  )
    return;
  if (operation === "list" && status === 403) {
    const reasons = object(body?.error)?.errors;
    if (
      Array.isArray(reasons) &&
      reasons.some((entry) => {
        const reason = object(entry)?.reason;
        return typeof reason === "string" && quotaReasons.has(reason);
      })
    )
      throw new GoogleCalendarError("RATE_LIMITED", retryAfter(headers));
  }
  throw new GoogleCalendarError("REQUEST_REJECTED");
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch (error) {
    // Interrupted reads can be retried; an invalid JSON document cannot be applied.
    if (error instanceof SyntaxError) return invalidResponse();
    throw new GoogleCalendarError("TEMPORARY");
  }
}

function validateConfig(config: GoogleCalendarConfig): void {
  const uri = URL.parse(config.redirectUri);
  if (
    !nonempty(config.clientId) ||
    !nonempty(config.clientSecret) ||
    !uri ||
    uri.username ||
    uri.password ||
    uri.hash ||
    (uri.protocol !== "https:" &&
      !(
        uri.protocol === "http:" &&
        ["127.0.0.1", "[::1]", "localhost"].includes(uri.hostname)
      ))
  )
    throw new GoogleCalendarError("REQUEST_REJECTED");
}

export class GoogleCalendarProvider {
  constructor(
    private readonly config: GoogleCalendarConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    validateConfig(config);
  }

  authorizationUrl({
    state,
    codeChallenge,
  }: {
    state: string;
    codeChallenge: string;
  }): string {
    if (!nonempty(state) || !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge))
      throw new GoogleCalendarError("REQUEST_REJECTED");
    const url = new URL(AUTHORIZATION_URL);
    url.search = new URLSearchParams({
      client_id: this.config.clientId,
      redirect_uri: this.config.redirectUri,
      response_type: "code",
      scope: GOOGLE_CALENDAR_SCOPE,
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "false",
    }).toString();
    return url.href;
  }

  exchangeCode({ code, codeVerifier }: { code: string; codeVerifier: string }) {
    if (!nonempty(code) || !/^[A-Za-z0-9._~-]{43,128}$/.test(codeVerifier))
      throw new GoogleCalendarError("REQUEST_REJECTED");
    return this.token("exchange", {
      code,
      code_verifier: codeVerifier,
      redirect_uri: this.config.redirectUri,
      grant_type: "authorization_code",
    });
  }

  refresh(refreshToken: string) {
    return this.token("refresh", {
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    });
  }

  async revoke(token: string): Promise<void> {
    const response = await this.request(REVOKE_URL, {
      method: "POST",
      body: new URLSearchParams({ token }),
    });
    await checkResponse(response, "revoke");
  }

  async listPage({
    accessToken,
    syncToken,
    pageToken,
  }: {
    accessToken: string;
    syncToken?: string;
    pageToken?: string;
  }): Promise<GoogleCalendarPage> {
    const url = new URL(EVENTS_URL);
    url.search = new URLSearchParams({
      singleEvents: "false",
      showDeleted: "true",
      maxResults: "250",
      fields: EVENT_FIELDS,
    }).toString();
    if (syncToken !== undefined) url.searchParams.set("syncToken", syncToken);
    if (pageToken !== undefined) url.searchParams.set("pageToken", pageToken);
    const response = await this.request(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    await checkResponse(response, "list");
    return page(await readJson(response));
  }

  private async token(
    operation: "exchange" | "refresh",
    params: Record<string, string>,
  ): Promise<GoogleCalendarTokenGrant> {
    const response = await this.request(TOKEN_URL, {
      method: "POST",
      body: new URLSearchParams({
        ...params,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
      }),
    });
    await checkResponse(response, operation);
    return tokenGrant(await readJson(response));
  }

  private async request(
    url: string | URL,
    init: RequestInit,
  ): Promise<Response> {
    try {
      return await this.fetcher(url, {
        ...init,
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      // Fetch errors might include a URL or headers. Report only the normalized code.
      throw new GoogleCalendarError("TEMPORARY");
    }
  }
}
