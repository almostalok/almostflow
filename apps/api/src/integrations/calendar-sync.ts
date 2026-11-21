import {
  GoogleCalendarError,
  type GoogleCalendarEvent,
  type GoogleCalendarProvider,
} from "./google-calendar.js";

const MAX_PAGES = 100;

export type CalendarSyncSnapshot = {
  userId: string;
  generation: string;
  revision: string;
  cursor: string | null;
};

export type CalendarSyncUpdate = {
  cursor: string;
  replace: boolean;
  events: GoogleCalendarEvent[];
};

export interface CalendarSyncStore {
  commit(
    before: CalendarSyncSnapshot,
    update: CalendarSyncUpdate,
  ): Promise<boolean>;
  revoke(userId: string, generation: string): Promise<boolean>;
}

async function readCompletePull(
  provider: Pick<GoogleCalendarProvider, "listPage">,
  accessToken: string,
  cursor: string | null,
): Promise<CalendarSyncUpdate> {
  const events = new Map<string, GoogleCalendarEvent>();
  const seenTokens = new Set<string>();
  let pageToken: string | undefined;

  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await provider.listPage({
      accessToken,
      syncToken: cursor ?? undefined,
      pageToken,
    });
    for (const event of result.items) events.set(event.id, event);
    if (!result.nextPageToken && result.nextSyncToken) {
      return {
        cursor: result.nextSyncToken,
        replace: cursor === null,
        events: [...events.values()],
      };
    }
    if (!result.nextPageToken || seenTokens.has(result.nextPageToken))
      throw new GoogleCalendarError("INVALID_RESPONSE");
    seenTokens.add(result.nextPageToken);
    pageToken = result.nextPageToken;
  }
  throw new GoogleCalendarError("INVALID_RESPONSE");
}

async function recoverExpiredCursor(
  provider: Pick<GoogleCalendarProvider, "listPage">,
  accessToken: string,
  cursor: string | null,
) {
  try {
    return await readCompletePull(provider, accessToken, cursor);
  } catch (error) {
    if (
      cursor === null ||
      !(error instanceof GoogleCalendarError) ||
      error.code !== "CURSOR_EXPIRED"
    )
      throw error;
    return readCompletePull(provider, accessToken, null);
  }
}

export async function synchronizeGoogleCalendar(
  snapshot: CalendarSyncSnapshot,
  accessToken: string,
  provider: Pick<GoogleCalendarProvider, "listPage">,
  store: CalendarSyncStore,
): Promise<"applied" | "stale" | "revoked"> {
  try {
    const update = await recoverExpiredCursor(
      provider,
      accessToken,
      snapshot.cursor,
    );
    return (await store.commit(snapshot, update)) ? "applied" : "stale";
  } catch (error) {
    if (
      !(error instanceof GoogleCalendarError) ||
      error.code !== "GRANT_REVOKED"
    )
      throw error;
    return (await store.revoke(snapshot.userId, snapshot.generation))
      ? "revoked"
      : "stale";
  }
}
