import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GOOGLE_CALENDAR_SCOPE,
  GoogleCalendarError,
  GoogleCalendarProvider,
} from "../dist/integrations/google-calendar.js";

const config = {
  clientId: "fixture-client",
  clientSecret: "fixture-secret",
  redirectUri: "http://127.0.0.1:3001/v1/integrations/google-calendar/callback",
};
const json = (body, init) => Response.json(body, init);
const authorization = (overrides = {}) => ({
  token_type: "Bearer",
  access_token: "fixture-access",
  expires_in: 3600,
  scope: GOOGLE_CALENDAR_SCOPE,
  ...overrides,
});

function fixture(...responses) {
  const requests = [];
  const provider = new GoogleCalendarProvider(config, async (url, init) => {
    requests.push({ request: new Request(url, init), init });
    const response = responses.shift();
    assert.ok(response, "Unexpected provider request");
    return response;
  });
  return { provider, requests };
}

function failure(code, retryAfterMs = null) {
  return (error) =>
    error instanceof GoogleCalendarError &&
    error.code === code &&
    error.retryAfterMs === retryAfterMs;
}

test("Calendar consent is separate, read-only, PKCE-bound, and requests offline access", () => {
  const { provider, requests } = fixture();
  const state = "fixture/state+=&";
  const codeChallenge = "Y".repeat(43);
  const url = new URL(provider.authorizationUrl({ state, codeChallenge }));
  assert.equal(
    url.origin + url.pathname,
    "https://accounts.google.com/o/oauth2/v2/auth",
  );
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: GOOGLE_CALENDAR_SCOPE,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "false",
  });
  assert.equal(requests.length, 0);
  assert.throws(
    () => provider.authorizationUrl({ state, codeChallenge: "plain" }),
    failure("REQUEST_REJECTED"),
  );
  assert.throws(
    () =>
      new GoogleCalendarProvider({
        ...config,
        redirectUri: "http://app.example.test/callback",
      }),
    failure("REQUEST_REJECTED"),
  );
});

test("exchange and refresh send credentials through POST bodies and disconnect can be retried", async () => {
  const { provider, requests } = fixture(
    json(authorization({ refresh_token: "refresh+/&" })),
    json(authorization({ access_token: "rotated-access" })),
    new Response(null, { status: 200 }),
    json({ error: "invalid_token" }, { status: 400 }),
  );
  const codeVerifier = "~_".repeat(23);
  assert.deepEqual(
    await provider.exchangeCode({ code: "code+/&", codeVerifier }),
    {
      accessToken: "fixture-access",
      refreshToken: "refresh+/&",
      expiresIn: 3600,
      scopes: [GOOGLE_CALENDAR_SCOPE],
    },
  );
  assert.deepEqual(await provider.refresh("refresh+/&"), {
    accessToken: "rotated-access",
    refreshToken: null,
    expiresIn: 3600,
    scopes: [GOOGLE_CALENDAR_SCOPE],
  });
  await provider.revoke("refresh+/&");
  await provider.revoke("refresh+/&");

  const forms = [];
  for (const { request, init } of requests) {
    assert.equal(request.method, "POST");
    assert.equal(init.redirect, "error");
    assert.equal(init.cache, "no-store");
    assert.ok(init.signal instanceof AbortSignal);
    assert.match(
      request.headers.get("Content-Type"),
      /^application\/x-www-form-urlencoded/,
    );
    assert.equal(new URL(request.url).search, "");
    forms.push(Object.fromEntries(await request.formData()));
  }
  assert.deepEqual(
    requests.map(({ request }) => request.url),
    [
      "https://oauth2.googleapis.com/token",
      "https://oauth2.googleapis.com/token",
      "https://oauth2.googleapis.com/revoke",
      "https://oauth2.googleapis.com/revoke",
    ],
  );
  assert.deepEqual(forms, [
    {
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code: "code+/&",
      code_verifier: codeVerifier,
      redirect_uri: config.redirectUri,
      grant_type: "authorization_code",
    },
    {
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: "refresh+/&",
      grant_type: "refresh_token",
    },
    { token: "refresh+/&" },
    { token: "refresh+/&" },
  ]);
});

test("pagination keeps cursor filters stable and returns only the selected event data", async () => {
  const originalStartTime = {
    dateTime: "2026-03-08T07:00:00-04:00",
    timeZone: "America/New_York",
  };
  const recurringEvent = {
    id: "series-id",
    status: "confirmed",
    summary: "Daily meeting",
    start: {
      dateTime: "2026-03-01T07:00:00-05:00",
      timeZone: "America/New_York",
    },
    end: {
      dateTime: "2026-03-01T07:30:00-05:00",
      timeZone: "America/New_York",
    },
    recurrence: ["RRULE:FREQ=DAILY", "EXDATE:20260322T110000Z"],
    description: "Private data outside the mask",
    attendees: [{ email: "secret@example.test" }],
  };
  const exception = {
    id: "moved-id",
    status: "tentative",
    summary: "Moved meeting",
    start: { dateTime: "2026-03-08T10:00:00", timeZone: "America/New_York" },
    end: { dateTime: "2026-03-08T10:30:00", timeZone: "America/New_York" },
    recurringEventId: recurringEvent.id,
    originalStartTime,
  };
  const { provider, requests } = fixture(
    json({ nextPageToken: "full-page", items: [recurringEvent] }),
    json({ nextSyncToken: "initial-sync" }),
    json({
      nextPageToken: "partial+/&",
      items: [
        exception,
        {
          id: "canceled-instance",
          status: "cancelled",
          recurringEventId: recurringEvent.id,
          originalStartTime,
          start: {},
        },
      ],
    }),
    json({
      nextSyncToken: "changed-sync",
      items: [
        { id: "deleted", status: "cancelled" },
        {
          id: "all-day",
          summary: "Holiday",
          start: { date: "2026-03-10" },
          end: { date: "2026-03-11" },
        },
      ],
    }),
  );
  const accessToken = "fixture-access";
  const first = await provider.listPage({ accessToken });
  assert.deepEqual(first, {
    nextPageToken: "full-page",
    nextSyncToken: null,
    items: [
      {
        id: recurringEvent.id,
        status: "confirmed",
        summary: recurringEvent.summary,
        start: recurringEvent.start,
        end: recurringEvent.end,
        recurringEventId: null,
        originalStartTime: null,
        recurrence: recurringEvent.recurrence,
      },
    ],
  });
  const last = await provider.listPage({
    accessToken,
    pageToken: first.nextPageToken,
  });
  assert.deepEqual(last, {
    nextPageToken: null,
    nextSyncToken: "initial-sync",
    items: [],
  });
  const changed = await provider.listPage({
    accessToken,
    syncToken: last.nextSyncToken,
  });
  assert.deepEqual(changed.items[0], { ...exception, recurrence: [] });
  assert.deepEqual(changed.items[1], {
    id: "canceled-instance",
    status: "cancelled",
    summary: null,
    start: null,
    end: null,
    recurringEventId: recurringEvent.id,
    originalStartTime,
    recurrence: [],
  });
  const finished = await provider.listPage({
    accessToken,
    syncToken: last.nextSyncToken,
    pageToken: changed.nextPageToken,
  });
  assert.deepEqual(finished.items, [
    {
      id: "deleted",
      status: "cancelled",
      summary: null,
      start: null,
      end: null,
      recurringEventId: null,
      originalStartTime: null,
      recurrence: [],
    },
    {
      id: "all-day",
      status: "confirmed",
      summary: "Holiday",
      start: { date: "2026-03-10" },
      end: { date: "2026-03-11" },
      recurringEventId: null,
      originalStartTime: null,
      recurrence: [],
    },
  ]);
  assert.equal(finished.nextSyncToken, "changed-sync");

  const query = requests.map(({ request }) => {
    const url = new URL(request.url);
    assert.equal(
      url.origin + url.pathname,
      "https://www.googleapis.com/calendar/v3/calendars/primary/events",
    );
    assert.equal(request.method, "GET");
    assert.equal(request.headers.get("Authorization"), "Bearer fixture-access");
    assert.equal(url.searchParams.get("singleEvents"), "false");
    assert.equal(url.searchParams.get("showDeleted"), "true");
    assert.equal(url.searchParams.has("timeMin"), false);
    assert.equal(url.searchParams.has("timeMax"), false);
    assert.doesNotMatch(
      url.searchParams.get("fields"),
      /attendees|description|location/,
    );
    return [
      url.searchParams.get("syncToken"),
      url.searchParams.get("pageToken"),
    ];
  });
  assert.deepEqual(query, [
    [null, null],
    [null, "full-page"],
    ["initial-sync", null],
    ["initial-sync", "partial+/&"],
  ]);
});

test("provider errors distinguish cursor expiry, refresh revocation, access expiry, and backoff", async () => {
  const { provider } = fixture(
    new Response(null, { status: 410 }),
    new Response(null, { status: 401 }),
    json(
      { error: { errors: [{ reason: "userRateLimitExceeded" }] } },
      { status: 403, headers: { "Retry-After": "3" } },
    ),
    new Response(null, { status: 429, headers: { "Retry-After": "7" } }),
    new Response(null, { status: 503, headers: { "Retry-After": "2" } }),
    json({ error: "invalid_grant" }, { status: 400 }),
    json({ error: "invalid_grant" }, { status: 400 }),
  );
  const list = () =>
    provider.listPage({ accessToken: "fixture", syncToken: "old" });
  await assert.rejects(list, failure("CURSOR_EXPIRED"));
  await assert.rejects(list, failure("ACCESS_TOKEN_EXPIRED"));
  await assert.rejects(list, failure("RATE_LIMITED", 3000));
  await assert.rejects(list, failure("RATE_LIMITED", 7000));
  await assert.rejects(list, failure("TEMPORARY", 2000));
  await assert.rejects(
    () => provider.refresh("fixture"),
    failure("GRANT_REVOKED"),
  );
  await assert.rejects(
    () =>
      provider.exchangeCode({ code: "expired", codeVerifier: "v".repeat(43) }),
    failure("REQUEST_REJECTED"),
  );
});

test("a malformed change page never looks like a successful new cursor", async () => {
  const { provider } = fixture(
    json({
      nextSyncToken: "new",
      items: [{ id: "missing-time", status: "confirmed" }],
    }),
    json({ nextSyncToken: "new", nextPageToken: "partial", items: [] }),
    json({ items: [] }),
    new Response("not JSON", { status: 200 }),
    json(authorization({ scope: "openid profile" })),
  );
  for (let i = 0; i < 4; i += 1) {
    await assert.rejects(
      () => provider.listPage({ accessToken: "fixture" }),
      failure("INVALID_RESPONSE"),
    );
  }
  await assert.rejects(
    () => provider.refresh("fixture"),
    failure("REQUEST_REJECTED"),
  );
  const disconnected = new GoogleCalendarProvider(config, async () => {
    throw new Error("Broken connection with fixture-secret");
  });
  await assert.rejects(
    () => disconnected.listPage({ accessToken: "fixture" }),
    (error) =>
      failure("TEMPORARY")(error) && !error.message.includes("fixture-secret"),
  );
});
