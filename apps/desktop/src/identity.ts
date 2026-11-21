export type Account = {
  id: string;
  email: string;
  displayName: string | null;
  timezone: string | null;
  onboardingCompletedAt: string | null;
};

export type AuthMode = "login" | "register";

type ProfileUpdate =
  | { step: "name"; displayName: string }
  | { step: "timezone"; timezone: string };

type Invoke = <T>(
  command: string,
  args?: Record<string, unknown>,
) => Promise<T>;

declare global {
  interface Window {
    __TAURI__?: { core: { invoke: Invoke } };
  }
}

export async function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
) {
  const core = window.__TAURI__?.core;
  if (!core) throw "desktop_only";
  return core.invoke<T>(command, args);
}

export const restoreIdentity = () => invoke<Account | null>("restore_identity");

export const authenticate = (mode: AuthMode, email: string, password: string) =>
  invoke<Account>("authenticate_identity", { mode, email, password });

export const saveProfile = (update: ProfileUpdate) =>
  invoke<Account>("update_identity", { update });

export const signOut = () => invoke<void>("logout_identity");

export const googleAvailable = () =>
  invoke<boolean>("google_identity_available");

export const authenticateGoogle = () =>
  invoke<Account | null>("authenticate_google");

export const cancelGoogle = () => invoke<void>("cancel_google_identity");

export function identityNotice(
  error: unknown,
  action: "restore" | "login" | "register" | "profile" | "logout" | "google",
): string {
  switch (error) {
    case "desktop_only":
      return "Open almostflow. in the desktop app to continue.";
    case "configuration":
      return "This desktop build is missing its account server settings.";
    case "secure_storage":
      return "Your system credential store is unavailable. Unlock it and try again.";
    case "connection":
      return "We couldn’t connect. Check your connection and try again.";
    case "rate_limited":
      return "Too many attempts. Wait a minute and try again.";
    case "google_expired":
      return "Google sign-in expired. Try again.";
    case "invalid_input":
      return "Check the entered details and try again.";
    case "unauthorized":
      if (action === "login")
        return "Check your email and password and try again.";
      if (action === "profile")
        return "Your session expired. Sign in to continue.";
      break;
  }
  const fallback = {
    restore: "We couldn’t restore your session. Try again.",
    login: "Sign-in didn’t complete. Try again.",
    register:
      "We couldn’t create the account. Check your details and try again.",
    profile: "We couldn’t save your setup. Try again.",
    logout: "Sign-out didn’t complete. Try again.",
    google: "Google sign-in didn’t complete. Try again.",
  };
  return fallback[action];
}
