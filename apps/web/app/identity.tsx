"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Brand } from "./brand";
import { api, readAccount, session, type Account } from "./identity-api";
import { SetupProgress, StarterSetup } from "./starter-setup";
import styles from "./identity.module.css";

type Mode = "login" | "register";

type DeviceSession = {
  id: string;
  deviceName: string | null;
  platform: "WEB" | "DESKTOP" | "MOBILE";
  current: boolean;
};

const platformNames = {
  WEB: "Web browser",
  DESKTOP: "Desktop",
  MOBILE: "Mobile",
};
const starterKey = (owner: string) => "almostflow.starter." + owner;
function resumeStarter(account: Account | null) {
  if (!account?.onboardingCompletedAt) return;
  try {
    if (sessionStorage.getItem(starterKey(account.id))) return account.id;
  } catch {}
}

function DeviceSessions() {
  const [devices, setDevices] = useState<DeviceSession[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  async function load() {
    setBusy(true);
    setStatus("");
    try {
      if (!(await session())) throw new Error("Session expired");
      const response = await api("/auth/sessions");
      if (!response.ok) throw new Error("Device list unavailable");
      const { data } = await response.json();
      setDevices(data);
    } catch {
      setStatus("Couldn’t load your devices. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke(device: DeviceSession) {
    setBusy(true);
    setStatus("");
    try {
      if (!(await session())) throw new Error("Session expired");
      const response = await api(
        `/auth/sessions/${encodeURIComponent(device.id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) throw new Error("Device revocation failed");
      setDevices(
        (current) => current?.filter(({ id }) => id !== device.id) ?? null,
      );
      setStatus(
        `Signed out ${device.deviceName || platformNames[device.platform]}.`,
      );
    } catch {
      setStatus("Couldn’t sign out that device. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className={styles.devices}
      aria-label="Signed-in devices"
      aria-busy={busy}
    >
      {devices === null ? (
        <button
          className={styles.secondary}
          type="button"
          disabled={busy}
          onClick={load}
        >
          Manage signed-in devices
        </button>
      ) : (
        <>
          <h3>Signed-in devices</h3>
          <ul>
            {devices.map((device) => (
              <li key={device.id}>
                <span>
                  {device.deviceName || platformNames[device.platform]}
                  {device.current ? " · This device" : ""}
                </span>
                {!device.current && (
                  <button
                    className={styles.toggle}
                    type="button"
                    disabled={busy}
                    onClick={() => void revoke(device)}
                  >
                    Sign out device
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {status && (
        <p role="status" className={styles.hint}>
          {status}
        </p>
      )}
    </section>
  );
}

export default function Identity() {
  const [mode, setMode] = useState<Mode>("login");
  const [account, setAccount] = useState<Account | null>(null);
  const [pending, setPending] = useState(true);
  const [editing, setEditing] = useState<"name" | "timezone" | null>(null);
  const editName = editing ? editing === "name" : !account?.displayName;
  const [notice, setNotice] = useState("");
  const [starterOwner, setStarterOwner] = useState<string>();
  const showingStarter = !!account && starterOwner === account.id && !editing;
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const step =
    account && !account.onboardingCompletedAt
      ? editName
        ? 1
        : 2
      : showingStarter
        ? 3
        : undefined;
  useEffect(() => {
    if (step) heading.current?.focus({ preventScroll: true });
  }, [step]);
  const googleEnabled =
    process.env.NEXT_PUBLIC_ALMOSTFLOW_GOOGLE_SIGN_IN === "true";

  useEffect(() => {
    let active = true;
    const failedGoogle =
      new URLSearchParams(window.location.search).get("google") === "failed";
    void session()
      .then((user) => {
        if (!active) return;
        setAccount(user);
        setStarterOwner(resumeStarter(user));
        if (failedGoogle)
          setNotice("Google sign-in didn’t complete. You can try again.");
      })
      .catch(() => {
        if (active) setNotice("We couldn’t connect. Try signing in again.");
      })
      .finally(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setNotice("");
    setPending(true);
    try {
      const response = await api(`/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: fields.get("email"),
          password: fields.get("password"),
          device: { platform: "WEB", name: "Web browser" },
        }),
      });
      if (response.ok) {
        const user = await readAccount(response);
        setAccount(user);
        setStarterOwner(resumeStarter(user));
      } else if (response.status === 429)
        setNotice("Too many attempts. Wait a minute and try again.");
      else
        setNotice(
          mode === "login"
            ? "Check your email and password and try again."
            : "We couldn’t create the account. Check your details and try again.",
        );
    } catch {
      setNotice("We couldn’t connect. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account) return;
    const fields = new FormData(event.currentTarget);
    const payload = !editName
      ? { step: "timezone", timezone: fields.get("timezone") }
      : { step: "name", displayName: fields.get("displayName") };
    setNotice("");
    setPending(true);
    try {
      const current = await session();
      if (current?.id !== account.id) {
        setEditing(null);
        setAccount(current);
        setNotice("Your session changed. Sign in to continue.");
        return;
      }
      const response = await api("/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (response.ok) {
        const updated = await readAccount(response);
        setAccount(updated);
        setEditing(null);
        if (!account.onboardingCompletedAt && updated.onboardingCompletedAt) {
          setStarterOwner(updated.id);
          try {
            sessionStorage.setItem(starterKey(updated.id), "pending");
          } catch {}
        }
      } else if (response.status === 401) {
        setEditing(null);
        setAccount(null);
        setNotice("Your session expired. Sign in to continue.");
      } else setNotice("Check the entered value and try again.");
    } catch {
      setNotice("We couldn’t save your setup. Please try again.");
    } finally {
      setPending(false);
    }
  }

  function leaveStarter(destination = "/today") {
    if (starterOwner) {
      try {
        sessionStorage.removeItem(starterKey(starterOwner));
      } catch {}
    }
    setStarterOwner(undefined);
    router.replace(destination);
  }

  async function signOut() {
    setPending(true);
    setNotice("");
    try {
      await session();
      const response = await api("/auth/logout", { method: "POST" });
      if (!response.ok && response.status !== 401)
        throw new Error("Sign-out failed");
      setAccount(null);
    } catch {
      setNotice("Sign-out didn’t complete. Please try again.");
    } finally {
      setPending(false);
    }
  }

  async function googleSignIn() {
    setPending(true);
    setNotice("");
    try {
      const response = await api("/auth/google/start", { method: "POST" });
      if (!response.ok) throw new Error("Google sign-in unavailable");
      const { data } = await response.json();
      const destination = new URL(data.authorizationUrl);
      if (destination.origin !== "https://accounts.google.com")
        throw new Error("Invalid destination");
      window.location.assign(destination);
    } catch {
      setNotice(
        "Google sign-in is unavailable. Try again or use your password.",
      );
      setPending(false);
    }
  }

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Brand />
      </header>
      <main className={styles.layout} data-setup={!!step}>
        {!step && (
          <aside className={styles.brand}>
            <p>Give your best hours to your best work.</p>
          </aside>
        )}
        <section
          className={styles.panel}
          aria-labelledby="identity-title"
          aria-busy={pending}
        >
          {showingStarter && account ? (
            <>
              <SetupProgress step={3} />
              <h1 id="identity-title" ref={heading} tabIndex={-1}>
                Start your planner
              </h1>
              <p className={styles.description}>
                Add one thing you want to get done or repeat.
              </p>
              <StarterSetup
                key={account.id}
                owner={account.id}
                timezone={account.timezone ?? "UTC"}
                onDone={leaveStarter}
                onExpired={() => {
                  setAccount(null);
                  setNotice("Your session expired. Sign in to continue.");
                }}
              />
            </>
          ) : account && (!account.onboardingCompletedAt || editing) ? (
            <>
              {step && <SetupProgress step={step} />}
              <h1 id="identity-title" ref={heading} tabIndex={-1}>
                {!editName ? "Set your time zone" : "What should we call you?"}
              </h1>
              <p className={styles.description}>
                {!editName
                  ? "Your time zone keeps dates and reminders aligned with your day."
                  : "This name appears in your workspace."}
              </p>
              <form
                key={editName ? "name" : "timezone"}
                className={styles.form}
                onSubmit={saveProfile}
              >
                {!editName ? (
                  <>
                    <label htmlFor="timezone">Time zone</label>
                    <input
                      id="timezone"
                      name="timezone"
                      defaultValue={
                        account.timezone ??
                        Intl.DateTimeFormat().resolvedOptions().timeZone
                      }
                      maxLength={100}
                      list="setup-time-zones"
                      aria-describedby="timezone-help"
                      disabled={pending}
                      required
                    />
                    <datalist id="setup-time-zones">
                      {[
                        "UTC",
                        ...(Intl.supportedValuesOf?.("timeZone") ?? [
                          "Asia/Kolkata",
                          "Europe/London",
                          "America/New_York",
                          "America/Los_Angeles",
                        ]),
                      ].map((zone) => (
                        <option value={zone} key={zone} />
                      ))}
                    </datalist>
                    <p id="timezone-help" className={styles.hint}>
                      Use a time zone such as Asia/Kolkata or UTC.
                    </p>
                  </>
                ) : (
                  <>
                    <label htmlFor="displayName">Display name</label>
                    <input
                      id="displayName"
                      name="displayName"
                      defaultValue={account.displayName ?? ""}
                      autoComplete="nickname"
                      maxLength={80}
                      disabled={pending}
                      required
                    />
                  </>
                )}
                <button
                  type="submit"
                  className={styles.primary}
                  disabled={pending}
                >
                  {editing && !step ? "Save changes" : "Continue"}
                </button>
              </form>
              {step === 2 && !editing && (
                <button
                  className={styles.toggle}
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setEditing("name");
                    setNotice("");
                  }}
                >
                  Back
                </button>
              )}
              <button
                type="button"
                className={styles.toggle}
                disabled={pending}
                onClick={
                  editing
                    ? () => {
                        setEditing(null);
                        setNotice("");
                      }
                    : signOut
                }
              >
                {editing ? "Cancel" : "Sign out"}
              </button>
            </>
          ) : account ? (
            <>
              <h1 id="identity-title">
                {account.displayName
                  ? `Welcome, ${account.displayName}`
                  : "You’re signed in"}
              </h1>
              <p className={styles.description}>{account.email}</p>
              <button
                type="button"
                className={styles.toggle}
                disabled={pending}
                onClick={() => setEditing("name")}
              >
                Edit display name
              </button>
              <button
                type="button"
                className={styles.toggle}
                disabled={pending}
                onClick={() => setEditing("timezone")}
              >
                Edit time zone
              </button>
              <Link className={styles.toggle} href="/today">
                Open workspace
              </Link>
              <DeviceSessions />
              <button
                className={styles.primary}
                type="button"
                onClick={signOut}
                disabled={pending}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <h1 id="identity-title">
                {mode === "login" ? "Sign in" : "Create your account"}
              </h1>
              <p className={styles.description}>
                {mode === "login"
                  ? "Use your email to access your workspace."
                  : "Use your email to get started."}
              </p>
              <form key={mode} className={styles.form} onSubmit={submit}>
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
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  minLength={mode === "register" ? 12 : 1}
                  maxLength={128}
                  aria-describedby={
                    mode === "register" ? "password-help" : undefined
                  }
                  required
                />
                {mode === "register" && (
                  <span id="password-help" className={styles.hint}>
                    Use at least 12 characters.
                  </span>
                )}
                <button
                  className={styles.primary}
                  type="submit"
                  disabled={pending}
                >
                  {pending
                    ? "Please wait…"
                    : mode === "login"
                      ? "Sign in"
                      : "Create account"}
                </button>
              </form>
              {googleEnabled && (
                <button
                  className={styles.secondary}
                  type="button"
                  onClick={googleSignIn}
                  disabled={pending}
                >
                  Continue with Google
                </button>
              )}
              <button
                className={styles.toggle}
                type="button"
                disabled={pending}
                onClick={() => {
                  setMode(mode === "login" ? "register" : "login");
                  setNotice("");
                }}
              >
                {mode === "login" ? "Create an account" : "Back to sign in"}
              </button>
            </>
          )}
          {notice && (
            <p className={styles.notice} role="alert">
              {notice}
            </p>
          )}
        </section>
      </main>
    </div>
  );
}
