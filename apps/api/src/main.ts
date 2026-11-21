import "reflect-metadata";

import { Controller, Get, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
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
import { readAuthConfig } from "./auth/policy.js";
import { AuthStore } from "./auth/store.js";

@Controller()
class HealthController {
  @Get("health")
  getHealth(): { status: "ok" } {
    return { status: "ok" };
  }
}

async function bootstrap(): Promise<void> {
  const port = Number(process.env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const auth = readAuthConfig(process.env);
  const google = readGoogleWebConfig(process.env, auth);
  @Module({
    controllers: [HealthController, AuthController, GoogleWebController],
    providers: [
      { provide: AUTH_CONFIG, useValue: auth },
      { provide: AuthStore, useFactory: () => new AuthStore(auth.databaseUrl) },
      {
        provide: GOOGLE_WEB_FLOW,
        inject: [AuthStore],
        useFactory: (store: AuthStore) =>
          google
            ? new GoogleWebFlow(google, store, new GoogleOidcProvider(google))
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
