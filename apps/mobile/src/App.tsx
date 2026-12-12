import { androidFontFamily } from "./typography";
import { palette } from "@almostflow/design-tokens";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  IdentityError,
  googleSignInEnabled,
  signInWithGoogle,
  restoreAtLaunch,
  saveSetup,
  signIn,
  signOut,
  type LoginMode,
  type Profile,
} from "./identity";
import { Action } from "./Action";
import { Dashboard } from "./Dashboard";
import { MobileBrand } from "./PlannerUI";
import { MobileStarterSetup } from "./StarterSetup";

export default function App() {
  const [mode, setMode] = useState<LoginMode>("login");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
  );
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<"name" | "timezone" | null>(null);
  const [starterOwner, setStarterOwner] = useState<string>();
  const [openTomorrow, setOpenTomorrow] = useState(false);

  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const expireWorkspaceSession = useCallback(() => {
    setWorkspaceOpen(false);
    setProfile(null);
    setNotice("Your session expired. Sign in to continue.");
  }, []);

  useEffect(() => {
    let current = true;
    void restoreAtLaunch()
      .then((user) => {
        if (current) setProfile(user);
      })
      .catch(() => {
        if (current)
          setNotice("Couldn’t restore your session. You can sign in again.");
      })
      .finally(() => {
        if (current) setRestoring(false);
      });
    return () => {
      current = false;
    };
  }, []);

  async function run(
    action: () => Promise<Profile | null>,
    failure: string,
    expire = false,
  ) {
    setBusy(true);
    setNotice("");
    try {
      setProfile(await action());
      setPassword("");
    } catch (error) {
      if (error instanceof IdentityError && error.status === 429) {
        setNotice("Too many attempts. Wait a minute and try again.");
      } else if (
        expire &&
        error instanceof IdentityError &&
        error.status === 401
      ) {
        setEditing(null);
        setProfile(null);
        setNotice("Your session expired. Sign in to continue.");
      } else {
        setNotice(failure);
      }
    } finally {
      setBusy(false);
    }
  }

  const settingUp = profile && (!profile.onboardingCompletedAt || editing);
  const needsName = editing ? editing === "name" : !profile?.displayName;
  const showingStarter = !!profile && starterOwner === profile.id && !editing;
  const step =
    profile && !profile.onboardingCompletedAt
      ? needsName
        ? 1
        : 2
      : showingStarter
        ? 3
        : undefined;
  const title = restoring
    ? "Restoring session…"
    : settingUp
      ? needsName
        ? "What should we call you?"
        : "Set your time zone"
      : showingStarter
        ? "Start your planner"
        : profile
          ? `Welcome, ${profile.displayName ?? profile.email}`
          : mode === "login"
            ? "Sign in"
            : "Create your account";

  if (profile?.onboardingCompletedAt && workspaceOpen) {
    return (
      <Dashboard
        key={profile.id}
        profile={profile}
        openUpcoming={openTomorrow}
        onBack={() => {
          setOpenTomorrow(false);
          setWorkspaceOpen(false);
        }}
        onExpired={expireWorkspaceSession}
      />
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
      >
        <View style={styles.brand}>
          <MobileBrand />
        </View>
        <View style={styles.panel}>
          <>
            {step && (
              <>
                <Text style={styles.muted}>Step {step} of 3</Text>
                <View style={styles.progress} accessible={false}>
                  {[1, 2, 3].map((value) => (
                    <View
                      key={value}
                      style={[
                        styles.progressSegment,
                        value <= step && styles.progressFilled,
                      ]}
                    />
                  ))}
                </View>
              </>
            )}
            <Text
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              style={styles.title}
            >
              {title}
            </Text>
            {restoring ? <ActivityIndicator color={palette.accent} /> : null}
            {!restoring && !profile && (
              <>
                <Text style={styles.label}>Email</Text>
                <TextInput
                  accessibilityLabel="Email"
                  style={styles.input}
                  keyboardType="email-address"
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={254}
                  value={email}
                  onChangeText={setEmail}
                  editable={!busy}
                />
                <Text style={styles.label}>Password</Text>
                <TextInput
                  accessibilityLabel="Password"
                  style={styles.input}
                  secureTextEntry
                  autoComplete={
                    mode === "register" ? "new-password" : "current-password"
                  }
                  maxLength={128}
                  value={password}
                  onChangeText={setPassword}
                  editable={!busy}
                />
                {mode === "register" && (
                  <Text style={styles.muted}>Use at least 12 characters.</Text>
                )}
                <Action
                  label={mode === "login" ? "Sign in" : "Create account"}
                  disabled={
                    busy ||
                    !email.trim() ||
                    password.length < (mode === "register" ? 12 : 1)
                  }
                  onPress={() =>
                    void run(
                      () => signIn(mode, email, password),
                      "We couldn’t sign you in. Check your details and connection.",
                    )
                  }
                />
                {googleSignInEnabled && (
                  <Action
                    secondary
                    label="Continue with Google"
                    disabled={busy}
                    onPress={() =>
                      void run(
                        signInWithGoogle,
                        "Google sign-in didn’t complete. Try again or use your password.",
                      )
                    }
                  />
                )}
                <Action
                  secondary
                  label={
                    mode === "login" ? "Create an account" : "Back to sign in"
                  }
                  disabled={busy}
                  onPress={() => {
                    setMode(mode === "login" ? "register" : "login");
                    setPassword("");
                    setNotice("");
                  }}
                />
              </>
            )}
            {showingStarter && profile && (
              <MobileStarterSetup
                key={profile.id}
                owner={profile.id}
                timezone={profile.timezone ?? "UTC"}
                onDone={(tomorrow) => {
                  setStarterOwner(undefined);
                  setOpenTomorrow(!!tomorrow);
                  setWorkspaceOpen(true);
                }}
                onExpired={expireWorkspaceSession}
              />
            )}
            {settingUp && (
              <>
                <Text style={styles.label}>
                  {needsName ? "Display name" : "Time zone"}
                </Text>
                <TextInput
                  key={needsName ? "name" : "timezone"}
                  accessibilityLabel={needsName ? "Display name" : "Time zone"}
                  style={styles.input}
                  autoCapitalize={needsName ? "words" : "none"}
                  autoCorrect={false}
                  maxLength={needsName ? 80 : 100}
                  value={needsName ? name : timezone}
                  onChangeText={needsName ? setName : setTimezone}
                  editable={!busy}
                />
                {!needsName && (
                  <Text style={styles.muted}>
                    Use a time zone such as Asia/Kolkata or UTC.
                  </Text>
                )}
                <Action
                  label={editing && !step ? "Save changes" : "Continue"}
                  disabled={busy || !(needsName ? name : timezone).trim()}
                  onPress={() =>
                    void run(
                      async () => {
                        const updated = await saveSetup(
                          needsName
                            ? { step: "name", displayName: name }
                            : { step: "timezone", timezone },
                        );
                        setEditing(null);
                        if (
                          !profile.onboardingCompletedAt &&
                          updated.onboardingCompletedAt
                        )
                          setStarterOwner(updated.id);
                        return updated;
                      },
                      "Check the entered value and try again.",
                      true,
                    )
                  }
                />
                {step === 2 && !editing && (
                  <Action
                    label="Back"
                    secondary
                    disabled={busy}
                    onPress={() => {
                      setName(profile.displayName ?? "");
                      setEditing("name");
                      setNotice("");
                    }}
                  />
                )}
              </>
            )}
            {profile && !showingStarter && (
              <>
                {profile.onboardingCompletedAt && !editing && (
                  <>
                    <Text style={styles.muted}>{profile.email}</Text>
                    <Action
                      label="Open workspace"
                      disabled={busy}
                      onPress={() => {
                        setNotice("");
                        setWorkspaceOpen(true);
                      }}
                    />
                    <Action
                      secondary
                      label="Edit display name"
                      disabled={busy}
                      onPress={() => {
                        setName(profile.displayName ?? "");
                        setNotice("");
                        setEditing("name");
                      }}
                    />
                    <Action
                      secondary
                      label="Edit time zone"
                      disabled={busy}
                      onPress={() => {
                        setTimezone(profile.timezone ?? "UTC");
                        setNotice("");
                        setEditing("timezone");
                      }}
                    />
                  </>
                )}
                <Action
                  secondary
                  label={editing ? "Cancel" : "Sign out"}
                  disabled={busy}
                  onPress={() =>
                    editing
                      ? (setEditing(null), setNotice(""))
                      : void run(async () => {
                          await signOut();
                          return null;
                        }, "Couldn’t sign out. Check your connection and try again.")
                  }
                />
              </>
            )}
            {notice && (
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={styles.notice}
              >
                {notice}
              </Text>
            )}
          </>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: palette.background },
  content: { flexGrow: 1, paddingBottom: 24 },
  brand: {
    width: "92%",
    maxWidth: 520,
    alignSelf: "center",
    paddingTop: 52,
    paddingBottom: 16,
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: palette.border,
  },
  panel: {
    alignSelf: "center",
    width: "92%",
    maxWidth: 520,
    padding: 18,
    gap: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: palette.border,
    backgroundColor: palette.panel,
  },
  title: {
    fontFamily: androidFontFamily,
    fontWeight: "700",
    fontSize: 36,
    lineHeight: 42,
    color: palette.text,
    marginBottom: 8,
  },
  label: {
    fontFamily: androidFontFamily,
    fontSize: 16,
    fontWeight: "600",
    color: palette.text,
  },
  muted: { fontFamily: androidFontFamily, fontSize: 15, color: palette.muted },
  progress: { flexDirection: "row", gap: 6 },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.border,
  },
  progressFilled: { backgroundColor: palette.coral },
  input: {
    fontFamily: androidFontFamily,
    fontSize: 16,
    minHeight: 48,
    padding: 12,
    color: palette.text,
    backgroundColor: palette.field,
    borderWidth: 1,
    borderColor: palette.controlBorder,
    borderRadius: 8,
  },
  notice: {
    fontFamily: androidFontFamily,
    padding: 12,
    borderRadius: 8,
    backgroundColor: palette.alert,
    color: palette.accentText,
  },
});
