import { androidFontFamily } from "./typography";
import { palette } from "@almostflow/design-tokens";
import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Action } from "./Action";
import {
  apiOrigin,
  authenticated,
  IdentityConnectionError,
  IdentityError,
} from "./identity";
import {
  acknowledgeChange,
  append,
  discardBlockedChange,
  MAX_PENDING_TASKS,
  projectPreviews,
  taskPreviews,
  visibleTasks,
  type Page,
  type Project,
  type Task,
  type TaskChange,
  type WorkspaceState,
} from "./task-model";
import { changeWorkspace, readWorkspace, workspaceScope } from "./task-store";

function list<T>(
  owner: string,
  collection: "tasks" | "projects",
  signal: AbortSignal,
  cursor?: string,
) {
  const suffix = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
  return authenticated<Page<T>>(
    `/${collection}${suffix}`,
    "GET",
    undefined,
    signal,
    owner,
  );
}

function syncUnavailable(error: unknown) {
  return (
    error instanceof IdentityConnectionError ||
    (error instanceof IdentityError &&
      (error.status >= 500 || error.status === 429))
  );
}

async function submit(owner: string, entry: TaskChange, signal: AbortSignal) {
  if (entry.kind === "create") {
    const { id, title } = entry;
    return authenticated<Task>("/tasks", "POST", { id, title }, signal, owner);
  }
  return authenticated<Task>(
    `/tasks/${encodeURIComponent(entry.id)}/complete`,
    "POST",
    undefined,
    signal,
    owner,
  );
}

export function Workspace({
  owner,
  refreshVersion,
  onBack,
  onExpired,
}: {
  owner: string;
  refreshVersion: number;
  onBack: () => void;
  onExpired: () => void;
}) {
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const operation = useRef<AbortController | null>(null);
  const draft = useRef<{ id: string; title: string } | null>(null);

  const run = useCallback(
    async (
      action: (scope: string, signal: AbortSignal) => Promise<void>,
      failure: string,
    ) => {
      if (operation.current) return;
      const controller = new AbortController();
      operation.current = controller;
      setBusy(true);
      setNotice(undefined);
      const timer = setTimeout(() => {
        if (operation.current !== controller) return;
        operation.current = null;
        controller.abort();
        setBusy(false);
        setNotice({ text: failure, error: true });
      }, 15_000);
      try {
        const scope = await workspaceScope(apiOrigin(), owner);
        if (!controller.signal.aborted) await action(scope, controller.signal);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (
          error instanceof IdentityError &&
          (error.status === 401 || error.code === "ACCOUNT_CHANGED")
        ) {
          setWorkspace(null);
          onExpired();
        } else {
          setNotice({ text: failure, error: true });
        }
      } finally {
        clearTimeout(timer);
        controller.abort();
        if (operation.current === controller) {
          operation.current = null;
          setBusy(false);
        }
      }
    },
    [onExpired, owner],
  );

  const syncQueue = useCallback(
    async (scope: string, signal: AbortSignal) => {
      let state = await readWorkspace(scope);
      while (!signal.aborted) {
        const entry = state.queue[0];
        if (!entry || entry.blocked) return;
        let task: Task;
        try {
          task = await submit(owner, entry, signal);
        } catch (error) {
          if (signal.aborted) return;
          if (syncUnavailable(error)) {
            setNotice({
              text: "Task changes are saved on this device. Sync will retry when a connection is available.",
              error: false,
            });
            return;
          }
          if (
            !(error instanceof IdentityError) ||
            error.code === "ACCOUNT_CHANGED" ||
            ![400, 403, 404, 409, 422].includes(error.status)
          )
            throw error;
          state = await changeWorkspace(scope, (current) => ({
            ...current,
            queue: current.queue.map((candidate) =>
              candidate.kind === entry.kind && candidate.id === entry.id
                ? { ...candidate, blocked: true }
                : candidate,
            ),
          }));
          if (!signal.aborted) setWorkspace(state);
          return;
        }
        // Record the acknowledgement even if the screen closed while this request was in flight.
        state = await changeWorkspace(scope, (current) =>
          acknowledgeChange(current, entry, task),
        );
        if (!signal.aborted) setWorkspace(state);
      }
    },
    [owner],
  );

  const loadWorkspace = useCallback(
    () =>
      run(async (scope, signal) => {
        const cached = await readWorkspace(scope);
        if (signal.aborted) return;
        setWorkspace(cached);
        try {
          const [tasks, projects] = await Promise.all([
            list<Task>(owner, "tasks", signal),
            list<Project>(owner, "projects", signal),
          ]);
          if (signal.aborted) return;
          const current = await changeWorkspace(scope, (state) => ({
            ...state,
            tasks: taskPreviews(tasks),
            projects: projectPreviews(projects),
          }));
          if (!signal.aborted) setWorkspace(current);
          await syncQueue(scope, signal);
        } catch (error) {
          if (signal.aborted) return;
          if (!syncUnavailable(error)) throw error;
          setNotice({
            text: "You’re offline. Showing workspace data saved on this device.",
            error: false,
          });
        }
      }, "Couldn’t load your workspace. Check your connection and try again."),
    [owner, run, syncQueue],
  );

  useEffect(() => {
    void loadWorkspace();
    return () => {
      operation.current?.abort();
      operation.current = null;
    };
  }, [loadWorkspace, refreshVersion]);

  const queuedCount = workspace?.queue.length ?? 0;
  const blocked = workspace?.queue[0]?.blocked ?? false;
  useEffect(() => {
    if (!queuedCount || blocked) return;
    const retry = () => {
      if (AppState.currentState === "active") {
        void run(
          syncQueue,
          "Couldn’t sync your task changes. They’re still saved on this device.",
        );
      }
    };
    const subscription = AppState.addEventListener("change", retry);
    const timer = setInterval(retry, 30_000);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [queuedCount, blocked, run, syncQueue]);

  function queueChange(entry: TaskChange) {
    void run(async (scope, signal) => {
      let full = false;
      const next = await changeWorkspace(scope, (state) => {
        if (
          signal.aborted ||
          state.queue.some(
            (candidate) =>
              candidate.kind === entry.kind && candidate.id === entry.id,
          )
        ) {
          return state;
        }
        if (state.queue.length >= MAX_PENDING_TASKS) {
          full = true;
          return state;
        }
        return { ...state, queue: [...state.queue, entry] };
      });
      if (signal.aborted) return;
      setWorkspace(next);
      if (full) {
        setNotice({
          text: "Sync existing task changes before adding more.",
          error: true,
        });
        return;
      }
      if (entry.kind === "create") {
        draft.current = null;
        setTaskTitle("");
      }
      await syncQueue(scope, signal);
    }, "Couldn’t finish this change. Check the saved task list before trying again.");
  }

  function createTask() {
    const title = taskTitle.trim();
    if (!title) return;
    if (draft.current?.title !== title)
      draft.current = { id: randomUUID(), title };
    queueChange({ kind: "create", ...draft.current });
  }

  function completeTask(task: Task) {
    queueChange({
      kind: "complete",
      id: task.id,
      title: task.title,
      projectId: task.projectId,
    });
  }

  function confirmDiscard() {
    Alert.alert(
      "Discard blocked change?",
      "If it created a task, any queued completion for that task will also be removed.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Discard",
          style: "destructive",
          onPress: () =>
            void run(async (scope, signal) => {
              const next = await changeWorkspace(scope, discardBlockedChange);
              if (signal.aborted) return;
              setWorkspace(next);
              await syncQueue(scope, signal);
            }, "Couldn’t discard this change. Try again."),
        },
      ],
    );
  }

  function loadMoreTasks(cursor: string) {
    void run(async (scope, signal) => {
      const page = await list<Task>(owner, "tasks", signal, cursor);
      if (signal.aborted) return;
      const next = await changeWorkspace(scope, (state) => ({
        ...state,
        tasks: append(state.tasks, taskPreviews(page)),
      }));
      if (!signal.aborted) setWorkspace(next);
    }, "Couldn’t load more tasks. Try again.");
  }

  function loadMoreProjects(cursor: string) {
    void run(async (scope, signal) => {
      const page = await list<Project>(owner, "projects", signal, cursor);
      if (signal.aborted) return;
      const next = await changeWorkspace(scope, (state) => ({
        ...state,
        projects: append(state.projects, projectPreviews(page)),
      }));
      if (!signal.aborted) setWorkspace(next);
    }, "Couldn’t load more projects. Try again.");
  }

  const tasks = workspace ? visibleTasks(workspace) : [];
  const taskCursor = workspace?.tasks.nextCursor;
  const projectCursor = workspace?.projects.nextCursor;
  const projects = new Map(
    workspace?.projects.items.map((project) => [project.id, project.title]),
  );

  return (
    <>
      <Text accessibilityRole="header" style={styles.title}>
        Workspace
      </Text>
      <Action
        label="Back to profile"
        disabled={false}
        secondary
        onPress={onBack}
      />
      {busy && (
        <ActivityIndicator
          accessibilityLabel="Loading workspace"
          color={palette.accent}
        />
      )}
      {notice && (
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={notice.error ? "alert" : undefined}
          style={notice.error ? styles.error : styles.muted}
        >
          {notice.text}
        </Text>
      )}
      {!workspace && !busy && (
        <Action
          label="Retry loading workspace"
          disabled={false}
          onPress={() => void loadWorkspace()}
        />
      )}
      {workspace && (
        <>
          <Action
            label="Refresh and sync"
            disabled={busy}
            secondary
            onPress={() => void loadWorkspace()}
          />
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Tasks
            </Text>
            <Text style={styles.label}>Task title</Text>
            <TextInput
              accessibilityLabel="Task title"
              style={styles.input}
              value={taskTitle}
              onChangeText={setTaskTitle}
              maxLength={200}
              returnKeyType="done"
              onSubmitEditing={createTask}
              editable={!busy}
            />
            <Action
              label="Create task"
              disabled={busy || !taskTitle.trim()}
              onPress={createTask}
            />
            {queuedCount > 0 && (
              <Text accessibilityLiveRegion="polite" style={styles.muted}>
                {queuedCount === 1
                  ? "1 task change waiting to sync."
                  : `${queuedCount} task changes waiting to sync.`}
              </Text>
            )}
            {blocked && (
              <>
                <Text accessibilityRole="alert" style={styles.error}>
                  A queued task change conflicts with the server. Discard it to
                  continue syncing.
                </Text>
                <Action
                  label="Discard blocked change"
                  disabled={busy}
                  secondary
                  onPress={confirmDiscard}
                />
              </>
            )}
            {tasks.length === 0 && (
              <Text style={styles.muted}>No tasks yet.</Text>
            )}
            {tasks.map((task) => {
              const project = task.projectId && projects.get(task.projectId);
              return (
                <View key={task.id} style={styles.record}>
                  <Text style={styles.label}>{task.title}</Text>
                  {project && <Text style={styles.muted}>{project}</Text>}
                  {task.status === "COMPLETED" ? (
                    <Text style={styles.muted}>Completed</Text>
                  ) : (
                    <Action
                      label="Mark complete"
                      accessibilityLabel={`Mark ${task.title} complete`}
                      disabled={busy}
                      secondary
                      onPress={() => completeTask(task)}
                    />
                  )}
                </View>
              );
            })}
            {taskCursor && (
              <Action
                label="Load more tasks"
                disabled={busy}
                secondary
                onPress={() => loadMoreTasks(taskCursor)}
              />
            )}
          </View>
          <View style={styles.section}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              Projects
            </Text>
            {workspace.projects.items.length === 0 && (
              <Text style={styles.muted}>No projects yet.</Text>
            )}
            {workspace.projects.items.map((project) => (
              <View key={project.id} style={styles.record}>
                <Text style={styles.label}>{project.title}</Text>
                {project.description && (
                  <Text style={styles.muted}>{project.description}</Text>
                )}
              </View>
            ))}
            {projectCursor && (
              <Action
                label="Load more projects"
                disabled={busy}
                secondary
                onPress={() => loadMoreProjects(projectCursor)}
              />
            )}
          </View>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  title: {
    fontFamily: androidFontFamily,
    fontSize: 36,
    lineHeight: 42,
    fontWeight: "600",
    color: palette.text,
    marginBottom: 8,
  },
  section: { gap: 10, marginTop: 16 },
  sectionTitle: {
    fontFamily: androidFontFamily,
    fontSize: 23,
    fontWeight: "600",
    color: palette.text,
  },
  label: {
    fontFamily: androidFontFamily,
    fontSize: 16,
    fontWeight: "600",
    color: palette.text,
  },
  muted: { fontFamily: androidFontFamily, fontSize: 15, color: palette.muted },
  record: {
    padding: 12,
    gap: 4,
    borderRadius: 8,
    backgroundColor: palette.field,
    borderWidth: 1,
    borderColor: palette.controlBorder,
  },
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
  error: {
    fontFamily: androidFontFamily,
    padding: 12,
    borderRadius: 8,
    backgroundColor: palette.alert,
    color: palette.accentText,
  },
});
