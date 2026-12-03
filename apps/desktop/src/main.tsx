import {
  StrictMode,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import {
  authenticate,
  authenticateGoogle,
  cancelGoogle,
  googleAvailable,
  identityNotice,
  restoreIdentity,
  saveProfile,
  signOut,
  type Account,
  type AuthMode,
} from "./identity";
import "@almostflow/design-tokens/theme.css";
import "./identity.css";
import { Workspace } from "./workspace";

type LoadState = "loading" | "failed" | "ready";

function Identity() {
  const [mode, setMode] = useState<AuthMode>("login");
  const [account, setAccount] = useState<Account | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [restoreAttempt, setRestoreAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [googlePending, setGooglePending] = useState(false);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<"name" | "timezone" | null>(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let current = true;
    void restoreIdentity().then(
      (user) => {
        if (!current) return;
        setAccount(user);
        setLoadState("ready");
      },
      (error: unknown) => {
        if (!current) return;
        setNotice(identityNotice(error, "restore"));
        setLoadState("failed");
      },
    );
    return () => {
      current = false;
    };
  }, [restoreAttempt]);

  useEffect(() => {
    let current = true;
    void googleAvailable().then(
      (enabled) => {
        if (current) setGoogleEnabled(enabled);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, []);

  const step =
    editing ??
    (account?.onboardingCompletedAt
      ? "complete"
      : account?.displayName
        ? "timezone"
        : "name");
  const registering = mode === "register";
  const title =
    loadState === "ready"
      ? account
        ? step === "complete"
          ? `Welcome, ${account.displayName ?? account.email}.`
          : step === "timezone"
            ? "Set your time zone"
            : "What should we call you?"
        : registering
          ? "Create your account"
          : "Welcome back"
      : "Open your workspace";

  useEffect(() => {
    heading.current?.focus();
  }, [title, workspaceOpen]);

  const expireWorkspace = useCallback(() => {
    setWorkspaceOpen(false);
    setAccount(null);
    setMode("login");
    setNotice("Your session expired. Sign in to continue.");
  }, []);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (googlePending || pending) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const email = String(fields.get("email") ?? "");
    const password = String(fields.get("password") ?? "");
    const passwordField = form.elements.namedItem("password");
    if (passwordField instanceof HTMLInputElement) passwordField.value = "";
    setNotice("");
    setPending(true);
    try {
      setAccount(await authenticate(mode, email, password));
    } catch (error) {
      setNotice(identityNotice(error, mode));
    } finally {
      setPending(false);
    }
  }

  async function startGoogle() {
    setNotice("");
    setGooglePending(true);
    try {
      const user = await authenticateGoogle();
      if (user) setAccount(user);
    } catch (error) {
      setNotice(identityNotice(error, "google"));
    } finally {
      setGooglePending(false);
    }
  }

  async function stopGoogle() {
    try {
      await cancelGoogle();
    } catch (error) {
      setNotice(identityNotice(error, "google"));
    }
  }

  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const update =
      step === "name"
        ? {
            step: "name" as const,
            displayName: String(fields.get("displayName") ?? ""),
          }
        : {
            step: "timezone" as const,
            timezone: String(fields.get("timezone") ?? ""),
          };
    setNotice("");
    setPending(true);
    try {
      setAccount(await saveProfile(update));
      setEditing(null);
    } catch (error) {
      if (error === "unauthorized") {
        setEditing(null);
        setAccount(null);
      }
      setNotice(identityNotice(error, "profile"));
    } finally {
      setPending(false);
    }
  }

  async function endSession() {
    setNotice("");
    setPending(true);
    try {
      await signOut();
      setAccount(null);
      setMode("login");
    } catch (error) {
      setNotice(identityNotice(error, "logout"));
    } finally {
      setPending(false);
    }
  }

  function retryRestore() {
    setNotice("");
    setLoadState("loading");
    setRestoreAttempt((attempt) => attempt + 1);
  }

  if (workspaceOpen && account?.onboardingCompletedAt) {
    return (
      <Workspace
        owner={account.id}
        onAccount={() => setWorkspaceOpen(false)}
        onExpired={expireWorkspace}
      />
    );
  }

  return (
    <main className="identity">
      <aside className="brand" aria-label="almostflow. desktop">
        <p className="wordmark">almostflow.</p>
      </aside>
      <section className="panel" aria-labelledby="identity-title">
        <h1 id="identity-title" ref={heading} tabIndex={-1}>
          {title}
        </h1>
        {loadState === "loading" && <p role="status">Checking your session…</p>}
        {loadState === "failed" && (
          <button className="primary" type="button" onClick={retryRestore}>
            Try again
          </button>
        )}
        {loadState === "ready" && !account && (
          <>
            <form className="form" key={mode} onSubmit={submitAuth}>
              <label htmlFor="email">Email</label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                maxLength={254}
                required
              />
              <label htmlFor="password">Password</label>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete={registering ? "new-password" : "current-password"}
                minLength={registering ? 12 : 1}
                maxLength={128}
                aria-describedby={registering ? "password-hint" : undefined}
                required
              />
              {registering && (
                <span id="password-hint">Use at least 12 characters.</span>
              )}
              <button
                className="primary"
                type="submit"
                disabled={pending || googlePending}
              >
                {pending
                  ? "Please wait…"
                  : registering
                    ? "Create account"
                    : "Sign in"}
              </button>
            </form>
            <button
              type="button"
              className="secondary"
              disabled={pending || googlePending}
              onClick={() => {
                setMode(registering ? "login" : "register");
                setNotice("");
              }}
            >
              {registering ? "Back to sign in" : "Create an account"}
            </button>
            {googleEnabled &&
              (googlePending ? (
                <div>
                  <p role="status">Continue with Google in your browser.</p>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => void stopGoogle()}
                  >
                    Cancel Google sign-in
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="secondary"
                  disabled={pending}
                  onClick={() => void startGoogle()}
                >
                  Continue with Google
                </button>
              ))}
          </>
        )}
        {loadState === "ready" && account && (
          <>
            {step === "complete" ? (
              <>
                <p>{account.email}</p>
                <button
                  className="primary"
                  type="button"
                  disabled={pending}
                  onClick={() => setWorkspaceOpen(true)}
                >
                  Open workspace
                </button>
                <button
                  className="secondary"
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setNotice("");
                    setEditing("name");
                  }}
                >
                  Edit display name
                </button>
                <button
                  className="secondary"
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setNotice("");
                    setEditing("timezone");
                  }}
                >
                  Edit time zone
                </button>
              </>
            ) : (
              <form className="form" key={step} onSubmit={submitProfile}>
                {step === "name" ? (
                  <>
                    <label htmlFor="displayName">Display name</label>
                    <input
                      id="displayName"
                      name="displayName"
                      defaultValue={account.displayName ?? ""}
                      autoComplete="name"
                      maxLength={80}
                      required
                    />
                  </>
                ) : (
                  <>
                    <label htmlFor="timezone">Time zone</label>
                    <input
                      id="timezone"
                      name="timezone"
                      autoComplete="off"
                      spellCheck={false}
                      defaultValue={
                        account.timezone ??
                        Intl.DateTimeFormat().resolvedOptions().timeZone
                      }
                      aria-describedby="timezone-hint"
                      maxLength={100}
                      required
                    />
                    <span id="timezone-hint">
                      Enter a city-based time zone such as Asia/Kolkata, or UTC.
                    </span>
                  </>
                )}
                <button className="primary" type="submit" disabled={pending}>
                  {pending
                    ? "Please wait…"
                    : editing
                      ? "Save changes"
                      : step === "name"
                        ? "Continue"
                        : "Finish setup"}
                </button>
              </form>
            )}
            <button
              className="secondary"
              type="button"
              disabled={pending}
              onClick={
                editing
                  ? () => {
                      setEditing(null);
                      setNotice("");
                    }
                  : () => void endSession()
              }
            >
              {editing ? "Cancel" : "Sign out"}
            </button>
          </>
        )}
        {notice && (
          <p className="notice" role="alert">
            {notice}
          </p>
        )}
      </section>
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing desktop application root.");

createRoot(root).render(
  <StrictMode>
    <Identity />
  </StrictMode>,
);
