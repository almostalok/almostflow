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
import { Workspace } from "./Workspace";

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
  const title = restoring
    ? "Restoring session…"
    : settingUp
      ? needsName
        ? "What should we call you?"
        : "Set your time zone"
      : profile
        ? `Welcome, ${profile.displayName ?? profile.email}`
        : mode === "login"
          ? "Sign in"
          : "Create your account";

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
          <Text style={styles.wordmark}>almostflow.</Text>
        </View>
        <View style={styles.panel}>
          {profile?.onboardingCompletedAt && workspaceOpen ? (
            <Workspace
              key={profile.id}
              owner={profile.id}
              onBack={() => setWorkspaceOpen(false)}
              onExpired={expireWorkspaceSession}
            />
          ) : (
            <>
              {settingUp && !editing && (
                <Text style={styles.muted}>Step {needsName ? 1 : 2} of 2</Text>
              )}
              <Text accessibilityRole="header" style={styles.title}>
                {title}
              </Text>
              {restoring ? <ActivityIndicator color="#284638" /> : null}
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
                    <Text style={styles.muted}>
                      Use at least 12 characters.
                    </Text>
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
              {settingUp && (
                <>
                  <Text style={styles.label}>
                    {needsName ? "Display name" : "Time zone"}
                  </Text>
                  <TextInput
                    key={needsName ? "name" : "timezone"}
                    accessibilityLabel={
                      needsName ? "Display name" : "Time zone"
                    }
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
                    label={
                      editing
                        ? "Save changes"
                        : needsName
                          ? "Continue"
                          : "Finish setup"
                    }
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
                          return updated;
                        },
                        "Check the entered value and try again.",
                        true,
                      )
                    }
                  />
                </>
              )}
              {profile && (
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
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#f9f7f2" },
  content: { flexGrow: 1 },
  brand: {
    backgroundColor: "#182d27",
    paddingHorizontal: 28,
    paddingTop: 62,
    paddingBottom: 30,
  },
  wordmark: {
    fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
    fontSize: 54,
    letterSpacing: -3,
    color: "#f3f0e6",
  },
  panel: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 520,
    padding: 28,
    gap: 12,
  },
  title: {
    fontFamily: Platform.OS === "ios" ? "Georgia" : "serif",
    fontSize: 36,
    lineHeight: 42,
    color: "#1c2220",
    marginBottom: 8,
  },
  label: { fontSize: 16, fontWeight: "600", color: "#1c2220" },
  muted: { fontSize: 15, color: "#535f55" },
  input: {
    fontSize: 16,
    minHeight: 48,
    padding: 12,
    color: "#1c2220",
    backgroundColor: "#fffefa",
    borderWidth: 1,
    borderColor: "#879388",
    borderRadius: 8,
  },
  notice: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: "#f9e8e2",
    color: "#702c22",
  },
});
