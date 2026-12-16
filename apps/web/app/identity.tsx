"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ZonePicker, localClock } from "./zone-picker";
import { Icon } from "./ui-icon";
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
  const [checking, check] = useState(true);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [zone, setZone] = useState("");
  const [reveal, setReveal] = useState(false);
  const [passwordLength, setPasswordLength] = useState(0);
  function changeMode(next: Mode) {
    setMode(next);
    setNotice("");
    setReveal(false);
    setPasswordLength(0);
    window.history.replaceState(
      null,
      "",
      next === "register" ? "/signin?start=1" : "/signin",
    );
  }
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [starterOwner, setStarterOwner] = useState<string>();
  const router = useRouter();
  const heading = useRef<HTMLHeadingElement>(null);
  const starter = account && starterOwner === account.id;
  const profile = account && (!account.onboardingCompletedAt || editing);
  const step =
    account && (!account.onboardingCompletedAt || starter)
      ? profile
        ? 1
        : 2
      : undefined;
  const settings = account && !step;
  function populate(user: Account | null) {
    setAccount(user);
    setEditing(false);
    setStarterOwner(resumeStarter(user));
    setName(user?.displayName ?? "");
    setZone(
      (
        user?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
      ).replace("Asia/Calcutta", "Asia/Kolkata"),
    );
  }
  useEffect(() => {
    if (!checking) {
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [checking, step, editing, mode, account?.id]);
  const googleEnabled =
    process.env.NEXT_PUBLIC_ALMOSTFLOW_GOOGLE_SIGN_IN === "true";

  useEffect(() => {
    let active = true;
    if (new URLSearchParams(window.location.search).get("start") === "1")
      setMode("register");
    const failedGoogle =
      new URLSearchParams(window.location.search).get("google") === "failed";
    void session()
      .then((user) => {
        if (!active) return;
        populate(user);
        if (failedGoogle)
          setNotice("Google sign-in didn’t complete. You can try again.");
      })
      .catch(() => {
        if (active) setNotice("We couldn’t connect. Try signing in again.");
      })
      .finally(() => {
        if (active) {
          setPending(false);
          check(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    setNotice("");
    setPending(true);
    try {
      const response = await api(`/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          password: fields.get("password"),
          device: { platform: "WEB", name: "Web browser" },
        }),
      });
      if (response.ok) {
        const user = await readAccount(response);
        setReveal(false);
        setPasswordLength(0);
        if (user.onboardingCompletedAt && !resumeStarter(user)) {
          check(true);
          router.replace("/today");
          return;
        }
        populate(user);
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
    if (!account || pending) return;
    const displayName = name.trim(),
      timezone = zone.trim();
    if (!displayName) {
      setNotice("Enter a name to use in your workspace.");
      return;
    }
    if (!localClock(timezone)) {
      setNotice("Select a time zone from the list.");
      return;
    }
    setPending(true);
    setNotice("");
    try {
      const current = await session();
      if (current?.id !== account.id) {
        populate(current);
        setNotice("Your session changed. Check your details and try again.");
        return;
      }
      let updated = current;
      const changes = [];
      if (displayName !== current.displayName)
        changes.push({ step: "name", displayName });
      if (!current.onboardingCompletedAt || timezone !== current.timezone)
        changes.push({ step: "timezone", timezone });
      for (const change of changes) {
        const response = await api("/me", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-Almostflow-Account": account.id,
          },
          body: JSON.stringify(change),
        });
        if (response.status === 401) {
          populate(null);
          setNotice("Your session expired. Sign in again.");
          return;
        }
        if (!response.ok) {
          setAccount(updated);
          setNotice(
            change.step === "timezone"
              ? "Check your time zone and try again."
              : "Check your display name and try again.",
          );
          return;
        }
        updated = await readAccount(response);
      }
      setAccount(updated);
      setEditing(false);
      if (!account.onboardingCompletedAt && updated.onboardingCompletedAt) {
        setStarterOwner(updated.id);
        try {
          sessionStorage.setItem(starterKey(updated.id), "pending");
        } catch {}
      }
    } catch {
      setNotice(
        "Couldn’t save your profile. Check your connection and try again.",
      );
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
    check(true);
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
      populate(null);
      changeMode("login");
      setEmail("");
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
        <Brand
          href={account?.onboardingCompletedAt ? "/today" : "/"}
          label={
            account?.onboardingCompletedAt
              ? "Almostflow today"
              : "Almostflow home"
          }
        />
        {!checking &&
          (account ? (
            settings ? (
              <Link href="/today">
                Open workspace <Icon name="arrow" size={16} />
              </Link>
            ) : (
              <button type="button" onClick={signOut} disabled={pending}>
                Sign out
              </button>
            )
          ) : (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                changeMode(mode === "login" ? "register" : "login")
              }
            >
              {mode === "login" ? "Create an account" : "Back to sign in"}{" "}
              <Icon name="arrow" size={16} />
            </button>
          ))}
      </header>
      {checking ? (
        <main className={styles.loading} role="status">
          Opening your workspace…
        </main>
      ) : (
        <main className={styles.layout} data-account={!!settings}>
          {!settings && (
            <aside className={styles.brand} aria-label="Workspace preview">
              <div className={styles.tag}>
                <Icon name={step ? "today" : "timer"} size={15} />
                {step
                  ? "Your workspace"
                  : mode === "login"
                    ? "Welcome back"
                    : "Personal workspace"}
              </div>
              {step ? (
                <>
                  <p>
                    {name.trim()
                      ? "Hi, " + name.trim().split(/\s+/)[0]
                      : "Your day"}
                    <em>!</em>
                  </p>
                  <div className={styles.preview}>
                    <span>
                      <Icon name="clock" size={16} />
                      {localClock(zone) || "––:––"}
                    </span>
                    <span>{zone.replaceAll("_", " ")}</span>
                  </div>
                </>
              ) : (
                <p>
                  One day.
                  <br />
                  One clear <em>focus.</em>
                </p>
              )}
            </aside>
          )}
          <section
            className={styles.panel}
            aria-labelledby="identity-title"
            aria-busy={pending}
          >
            {step && <SetupProgress step={step} />}
            <h1 id="identity-title" tabIndex={-1} ref={heading}>
              {step === 1
                ? "Make it yours"
                : step === 2
                  ? "Start your planner"
                  : account
                    ? editing
                      ? "Edit profile"
                      : "Account settings"
                    : mode === "login"
                      ? "Sign in"
                      : "Create your account"}
            </h1>
            {profile && account ? (
              <>
                <p className={styles.description}>
                  Choose your greeting and check the local time for your
                  schedule and reminders.
                </p>
                <form className={styles.form} onSubmit={saveProfile}>
                  <label htmlFor="displayName">Display name</label>
                  <input
                    id="displayName"
                    name="displayName"
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNotice("");
                    }}
                    placeholder="How should we greet you?"
                    autoComplete="nickname"
                    maxLength={80}
                    disabled={pending}
                    required
                  />
                  <ZonePicker
                    zone={zone}
                    change={(value) => {
                      setZone(value);
                      setNotice("");
                    }}
                    disabled={pending}
                  />
                  <button
                    type="submit"
                    className={styles.primary}
                    disabled={pending}
                  >
                    {pending ? "Saving…" : step ? "Continue" : "Save changes"}
                    <Icon name="arrow" size={17} />
                  </button>
                  {editing && (
                    <button
                      type="button"
                      className={styles.toggle}
                      disabled={pending}
                      onClick={() => {
                        setEditing(false);
                        setName(account.displayName ?? "");
                        setZone(account.timezone ?? "UTC");
                        setNotice("");
                      }}
                    >
                      Cancel
                    </button>
                  )}
                </form>
              </>
            ) : null}
            {starter && account && (
              <div hidden={!!profile}>
                <p className={styles.description}>
                  Start with one task or a daily habit. You can change it later.
                </p>
                <StarterSetup
                  key={account.id}
                  owner={account.id}
                  timezone={account.timezone ?? "UTC"}
                  onDone={leaveStarter}
                  onBack={() => {
                    setEditing(true);
                    setNotice("");
                  }}
                  onExpired={() => {
                    populate(null);
                    setNotice("Your session expired. Sign in to continue.");
                  }}
                />
              </div>
            )}
            {account && !profile && !starter && (
              <>
                <div className={styles.person}>
                  <b>
                    {(account.displayName || account.email)
                      .slice(0, 1)
                      .toUpperCase()}
                  </b>
                  <div>
                    <strong>{account.displayName}</strong>
                    <span>{account.email}</span>
                    <span>{account.timezone}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => {
                    setEditing(true);
                    setNotice("");
                  }}
                >
                  Edit profile <Icon name="customize" size={17} />
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  onClick={() => {
                    setStarterOwner(account.id);
                    setNotice("");
                  }}
                >
                  Add a starter task or habit <Icon name="add" size={16} />
                </button>
                <DeviceSessions />
                <button
                  type="button"
                  className={styles.toggle}
                  onClick={signOut}
                  disabled={pending}
                >
                  Sign out
                </button>
              </>
            )}
            {!account && (
              <>
                <p className={styles.description}>
                  {mode === "login"
                    ? "Pick up where you left off."
                    : "Start with your email, then plan your first day."}
                </p>
                <form key={mode} className={styles.form} onSubmit={submit}>
                  <label htmlFor="email">Email</label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setNotice("");
                    }}
                    placeholder="you@example.com"
                    maxLength={254}
                    required
                    disabled={pending}
                  />
                  <label htmlFor="password">Password</label>
                  <div className={styles.zoneBox}>
                    <input
                      id="password"
                      name="password"
                      onChange={(e) => {
                        setPasswordLength(e.currentTarget.value.length);
                        setNotice("");
                      }}
                      type={reveal ? "text" : "password"}
                      autoComplete={
                        mode === "login" ? "current-password" : "new-password"
                      }
                      minLength={mode === "register" ? 12 : 1}
                      maxLength={128}
                      required
                      disabled={pending}
                      aria-describedby={
                        mode === "register" ? "password-help" : undefined
                      }
                    />
                    <button
                      type="button"
                      aria-label={reveal ? "Hide password" : "Show password"}
                      disabled={pending}
                      onClick={() => setReveal(!reveal)}
                    >
                      <Icon name={reveal ? "hidden" : "eye"} size={18} />
                    </button>
                  </div>
                  {mode === "register" && (
                    <span
                      id="password-help"
                      data-ready={passwordLength >= 12}
                      className={styles.hint}
                    >
                      {passwordLength >= 12
                        ? "✓ Minimum length reached"
                        : passwordLength
                          ? 12 -
                            passwordLength +
                            " more character" +
                            (passwordLength === 11 ? "" : "s") +
                            " needed"
                          : "Use at least 12 characters."}
                    </span>
                  )}
                  <button
                    type="submit"
                    className={styles.primary}
                    disabled={pending}
                  >
                    {pending
                      ? "Please wait…"
                      : mode === "login"
                        ? "Sign in"
                        : "Create account"}{" "}
                    <Icon name="arrow" size={17} />
                  </button>
                </form>
                {googleEnabled && (
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={googleSignIn}
                    disabled={pending}
                  >
                    Continue with Google
                  </button>
                )}
              </>
            )}
            {notice && (
              <p role="alert" className={styles.notice}>
                {notice}
              </p>
            )}
          </section>
        </main>
      )}
    </div>
  );
}
