import "reflect-metadata";

import { Controller, Get, Header, Inject, Module, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { NestFactory } from "@nestjs/core";
import { DailyPlanProposalController } from "./copilot/proposals.js";
import { FollowUpReminderController } from "./communications/follow-ups.js";
import {
  SIMULATED_DELIVERY,
  SimulatedEmailDeliveryController,
  createDeliveryFixture,
} from "./communications/delivery.js";
import { EmailDraftController } from "./communications/drafts.js";
import { GmailMetadataController } from "./communications/gmail.js";
import {
  GMAIL_METADATA_ADAPTER,
  createGmailMetadataAdapter,
} from "./communications/gmail-fixture.js";
import { CopilotController } from "./copilot/controller.js";
import { COPILOT_PROVIDER, createCopilotProvider } from "./copilot/provider.js";
import { AnalyticsController } from "./analytics/controller.js";
import { PlannerInsightsController } from "./analytics/planner-insights.js";
import { AnalyticsStore } from "./analytics/store.js";
import {
  AUTH_CONFIG,
  AuthController,
  AuthErrorFilter,
} from "./auth/controller.js";
import {
  GOOGLE_WEB_FLOW,
  GoogleWebController,
} from "./auth/google-controller.js";
import {
  GoogleOidcProvider,
  GoogleWebFlow,
  readGoogleWebConfig,
} from "./auth/google.js";
import {
  GOOGLE_NATIVE_FLOW,
  GoogleNativeController,
} from "./auth/google-native-controller.js";
import {
  GoogleNativeFlow,
  readNativeGoogleReturns,
} from "./auth/google-native.js";
import { readAuthConfig } from "./auth/policy.js";
import { AuthStore } from "./auth/store.js";
import { createDatabasePool, DATABASE_POOL } from "./database.js";
import { ProjectController, TaskController } from "./execution/controller.js";
import { DailyPlanController } from "./execution/plans.js";
import { TodayController } from "./execution/today.js";
import { FocusController } from "./execution/focus.js";
import { HabitController } from "./execution/habits.js";
import { TaskSyncController } from "./execution/sync.js";
import { TimeBlockController } from "./execution/time-blocks.js";
import { ExecutionStore } from "./execution/store.js";
import { GoalController } from "./goals/controller.js";
import { WorkoutController } from "./health/workouts.js";
import { NutritionController } from "./health/nutrition.js";
import { HealthLogsController } from "./health/logs.js";
import {
  HEALTH_PROVIDER_FIXTURES,
  HealthProviderController,
  readHealthProviderFixtures,
} from "./health/providers.js";
import { BodyMeasurementController } from "./health/body-measurements.js";
import { GoalLinkStore } from "./goals/link-store.js";
import { GoalStore } from "./goals/store.js";
import {
  GOOGLE_CALENDAR_RUNTIME,
  GoogleCalendarController,
} from "./integrations/google-calendar-controller.js";
import {
  GoogleCalendarService,
  readGoogleCalendarConfig,
} from "./integrations/google-calendar-service.js";
import { GoogleCalendarStore } from "./integrations/google-calendar-store.js";
import { GoogleCalendarProvider } from "./integrations/google-calendar.js";
import type { Pool } from "pg";
import {
  ATTACHMENT_FIXTURE_ENABLED,
  attachmentFixtureEnabled,
} from "./knowledge/attachment-fixture.js";
import { AttachmentController } from "./knowledge/attachments.js";
import { CollectionController } from "./knowledge/collections.js";
import { NoteController } from "./knowledge/notes.js";

@Controller()
class HealthController {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  @Get("health")
  @Header("Cache-Control", "no-store")
  getHealth(): { status: "ok" } {
    return { status: "ok" };
  }
  @Get("ready")
  @Header("Cache-Control", "no-store")
  async getReady(@Res({ passthrough: true }) response: ServerResponse) {
    try {
      const probe = { text: "SELECT 1", query_timeout: 2000 };
      await this.pool.query(probe);
      return { status: "ready" };
    } catch {
      response.statusCode = 503;
      return { status: "unavailable" };
    }
  }
}

async function bootstrap(): Promise<void> {
  const port = Number(process.env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const auth = readAuthConfig(process.env);
  const google = readGoogleWebConfig(process.env, auth);
  const calendar = readGoogleCalendarConfig(process.env, auth);
  const nativeReturns = readNativeGoogleReturns(
    process.env,
    google !== undefined,
  );
  const googleProvider = google && new GoogleOidcProvider(google);
  @Module({
    controllers: [
      HealthController,
      AnalyticsController,
      PlannerInsightsController,
      AuthController,
      GoogleWebController,
      GoogleNativeController,
      ProjectController,
      TaskController,
      TaskSyncController,
      HabitController,
      FocusController,
      DailyPlanController,
      TodayController,
      TimeBlockController,
      GoalController,
      WorkoutController,
      NutritionController,
      HealthLogsController,
      HealthProviderController,
      NoteController,
      AttachmentController,
      CollectionController,
      CopilotController,
      GmailMetadataController,
      EmailDraftController,
      SimulatedEmailDeliveryController,
      FollowUpReminderController,
      DailyPlanProposalController,
      BodyMeasurementController,
      GoogleCalendarController,
    ],
    providers: [
      AnalyticsStore,
      GoalStore,
      GoalLinkStore,
      { provide: AUTH_CONFIG, useValue: auth },
      {
        provide: SIMULATED_DELIVERY,
        useValue: createDeliveryFixture(process.env),
      },
      {
        provide: GMAIL_METADATA_ADAPTER,
        useValue: createGmailMetadataAdapter(process.env),
      },
      {
        provide: COPILOT_PROVIDER,
        useValue: createCopilotProvider(process.env),
      },
      {
        provide: ATTACHMENT_FIXTURE_ENABLED,
        useValue: attachmentFixtureEnabled(process.env),
      },
      {
        provide: HEALTH_PROVIDER_FIXTURES,
        useValue: readHealthProviderFixtures(process.env),
      },
      {
        provide: DATABASE_POOL,
        useFactory: () => createDatabasePool(auth.databaseUrl),
      },
      {
        provide: AuthStore,
        inject: [DATABASE_POOL],
        useFactory: (pool: Pool) => new AuthStore(pool),
      },
      {
        provide: ExecutionStore,
        inject: [DATABASE_POOL],
        useFactory: (pool: Pool) => new ExecutionStore(pool),
      },
      {
        provide: GOOGLE_CALENDAR_RUNTIME,
        inject: [DATABASE_POOL],
        useFactory: (pool: Pool) => {
          if (!calendar) return null;
          const store = new GoogleCalendarStore(pool);
          const provider = new GoogleCalendarProvider(calendar);
          return {
            store,
            service: new GoogleCalendarService(
              store,
              provider,
              calendar.encryptionKey,
            ),
            webOrigin: calendar.webOrigin,
          };
        },
      },
      {
        provide: GOOGLE_WEB_FLOW,
        inject: [AuthStore],
        useFactory: (store: AuthStore) =>
          google && googleProvider
            ? new GoogleWebFlow(google, store, googleProvider)
            : null,
      },
      {
        provide: GOOGLE_NATIVE_FLOW,
        inject: [AuthStore],
        useFactory: (store: AuthStore) =>
          google && googleProvider && Object.keys(nativeReturns).length
            ? new GoogleNativeFlow(
                nativeReturns,
                google.clientId,
                store,
                googleProvider,
              )
            : null,
      },
    ],
  })
  class AppModule {}

  const app = await NestFactory.create(AppModule, { abortOnError: false });
  app.enableCors({ origin: auth.webOrigins, credentials: true });
  app.useGlobalFilters(new AuthErrorFilter());
  try {
    app.enableShutdownHooks();
    await app.listen(port, process.env.HOST ?? "127.0.0.1");
  } catch (error) {
    await app.close();
    throw error;
  }
}

void bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
