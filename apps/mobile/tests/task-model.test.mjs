import assert from "node:assert/strict";
import { test } from "node:test";
import {
  acknowledgeChange,
  append,
  discardBlockedChange,
  emptyWorkspace,
  visibleTasks,
} from "../src/task-model.ts";

const create = { kind: "create", id: "task-a", title: "Record offline task" };
const complete = {
  kind: "complete",
  id: create.id,
  title: create.title,
  projectId: null,
};
const confirmed = {
  id: create.id,
  title: create.title,
  projectId: null,
  status: "OPEN",
};

test("queue survives payload reload and keeps completion optimistic across create acknowledgement", () => {
  const state = JSON.parse(
    JSON.stringify({ ...emptyWorkspace(), queue: [create, complete] }),
  );
  assert.deepEqual(visibleTasks(state), [
    { ...confirmed, status: "COMPLETED" },
  ]);
  const first = acknowledgeChange(state, create, confirmed);
  assert.deepEqual(first.queue, [complete]);
  assert.deepEqual(visibleTasks(first), [
    { ...confirmed, status: "COMPLETED" },
  ]);
  const second = acknowledgeChange(first, complete, {
    ...confirmed,
    status: "COMPLETED",
  });
  assert.deepEqual(second.queue, []);
  assert.equal(acknowledgeChange(second, create, confirmed), second);
});

test("discarding a blocked create removes only that task and its dependent completion", () => {
  const later = { kind: "create", id: "task-b", title: "Keep" };
  const state = {
    ...emptyWorkspace(),
    queue: [{ ...create, blocked: true }, complete, later],
  };
  const next = discardBlockedChange(state);
  assert.deepEqual(next.queue, [later]);
  assert.deepEqual(
    visibleTasks(next).map(({ id }) => id),
    [later.id],
  );
});

test("a pending completion remains visible after refreshing a page that omits its task", () => {
  const state = { ...emptyWorkspace(), queue: [complete] };
  assert.equal(visibleTasks(state)[0].status, "COMPLETED");
});

test("a rejected completion shows the server state and cannot resurrect a deleted task", () => {
  const state = {
    ...emptyWorkspace(),
    queue: [{ ...complete, blocked: true }],
  };
  assert.deepEqual(visibleTasks(state), []);
  assert.deepEqual(
    visibleTasks({
      ...state,
      tasks: { items: [confirmed], nextCursor: null },
    }),
    [confirmed],
  );
});

test("a rejected create cannot project its dependent completion onto a conflicting server task", () => {
  const remote = { ...confirmed, title: "Unrelated server task" };
  const another = { ...create, id: "task-b", title: "Unrelated queued task" };
  const state = {
    ...emptyWorkspace(),
    tasks: { items: [remote], nextCursor: null },
    queue: [{ ...create, blocked: true }, complete, another],
  };
  assert.deepEqual(visibleTasks(state), [
    { ...confirmed, id: another.id, title: another.title },
    remote,
  ]);
});

test("overlapping pages update a cached task without duplicating it", () => {
  const cached = { items: [confirmed], nextCursor: "earlier" };
  const page = {
    items: [{ ...confirmed, status: "COMPLETED" }],
    nextCursor: "later",
  };
  assert.deepEqual(append(cached, page), page);
});
