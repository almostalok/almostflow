import { randomUUID } from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Action } from "./Action";
import { authenticated, IdentityError } from "./identity";

type Project = { id: string; title: string; description: string | null };
type Task = {
  id: string;
  title: string;
  status: "OPEN" | "COMPLETED";
  projectId: string | null;
};
type Page<T> = { items: T[]; nextCursor: string | null };
type WorkspaceData = { tasks: Page<Task>; projects: Page<Project> };

function list<T>(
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
  );
}

function append<T extends { id: string }>(
  existing: Page<T>,
  incoming: Page<T>,
): Page<T> {
  const items = new Map(existing.items.map((item) => [item.id, item]));
  for (const item of incoming.items) items.set(item.id, item);
  return { items: [...items.values()], nextCursor: incoming.nextCursor };
}

export function Workspace({
  onBack,
  onExpired,
}: {
  onBack: () => void;
  onExpired: () => void;
}) {
  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [taskTitle, setTaskTitle] = useState("");
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState<{ text: string; error: boolean }>();
  const operation = useRef<AbortController | null>(null);
  const draft = useRef<{ id: string; title: string } | null>(null);

  const run = useCallback(
    async (action: (signal: AbortSignal) => Promise<void>, failure: string) => {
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
        await action(controller.signal);
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof IdentityError && error.status === 401) onExpired();
        else setNotice({ text: failure, error: true });
      } finally {
        clearTimeout(timer);
        controller.abort();
        if (operation.current === controller) {
          operation.current = null;
          setBusy(false);
        }
      }
    },
    [onExpired],
  );

  const loadWorkspace = useCallback(
    () =>
      run(async (signal) => {
        const [tasks, projects] = await Promise.all([
          list<Task>("tasks", signal),
          list<Project>("projects", signal),
        ]);
        if (!signal.aborted) setWorkspace({ tasks, projects });
      }, "Couldn’t load your workspace. Check your connection and try again."),
    [run],
  );

  useEffect(() => {
    void loadWorkspace();
    return () => {
      operation.current?.abort();
      operation.current = null;
    };
  }, [loadWorkspace]);

  function createTask() {
    const title = taskTitle.trim();
    if (!title) return;
    void run(async (signal) => {
      const body =
        draft.current?.title === title
          ? draft.current
          : { id: randomUUID(), title };
      draft.current = body;
      const task = await authenticated<Task>("/tasks", "POST", body, signal);
      if (signal.aborted) return;
      draft.current = null;
      setTaskTitle("");
      setWorkspace(
        (previous) =>
          previous && {
            ...previous,
            tasks: {
              ...previous.tasks,
              items: [
                task,
                ...previous.tasks.items.filter((item) => item.id !== task.id),
              ],
            },
          },
      );
      setNotice({ text: "Task created.", error: false });
    }, "Couldn’t create the task. Try again.");
  }

  function completeTask(task: Task) {
    void run(async (signal) => {
      const completed = await authenticated<Task>(
        `/tasks/${encodeURIComponent(task.id)}/complete`,
        "POST",
        undefined,
        signal,
      );
      if (signal.aborted) return;
      setWorkspace(
        (previous) =>
          previous && {
            ...previous,
            tasks: {
              ...previous.tasks,
              items: previous.tasks.items.map((item) =>
                item.id === task.id ? completed : item,
              ),
            },
          },
      );
      setNotice({ text: "Task completed.", error: false });
    }, "Couldn’t complete the task. Try again.");
  }

  function loadMoreTasks(cursor: string) {
    void run(async (signal) => {
      const page = await list<Task>("tasks", signal, cursor);
      if (!signal.aborted)
        setWorkspace(
          (previous) =>
            previous && {
              ...previous,
              tasks: append(previous.tasks, page),
            },
        );
    }, "Couldn’t load more tasks. Try again.");
  }

  function loadMoreProjects(cursor: string) {
    void run(async (signal) => {
      const page = await list<Project>("projects", signal, cursor);
      if (!signal.aborted)
        setWorkspace(
          (previous) =>
            previous && {
              ...previous,
              projects: append(previous.projects, page),
            },
        );
    }, "Couldn’t load more projects. Try again.");
  }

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
          color="#284638"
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
            label="Refresh workspace"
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
            {workspace.tasks.items.length === 0 && (
              <Text style={styles.muted}>No tasks yet.</Text>
            )}
            {workspace.tasks.items.map((task) => {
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
    fontSize: 36,
    lineHeight: 42,
    fontWeight: "600",
    color: "#1c2220",
    marginBottom: 8,
  },
  section: { gap: 10, marginTop: 16 },
  sectionTitle: { fontSize: 23, fontWeight: "600", color: "#1c2220" },
  label: { fontSize: 16, fontWeight: "600", color: "#1c2220" },
  muted: { fontSize: 15, color: "#535f55" },
  record: {
    padding: 12,
    gap: 4,
    borderRadius: 8,
    backgroundColor: "#fffefa",
    borderWidth: 1,
    borderColor: "#879388",
  },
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
  error: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: "#f9e8e2",
    color: "#702c22",
  },
});
