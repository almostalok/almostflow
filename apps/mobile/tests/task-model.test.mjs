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

test("a completion remains visible after refreshing a page that omits its task", () => {
  const state = {
    ...emptyWorkspace(),
    queue: [{ ...complete, blocked: true }],
  };
  assert.equal(visibleTasks(state)[0].status, "COMPLETED");
  assert.deepEqual(visibleTasks(discardBlockedChange(state)), []);
});

test("overlapping pages update a cached task without duplicating it", () => {
  const cached = { items: [confirmed], nextCursor: "earlier" };
  const page = {
    items: [{ ...confirmed, status: "COMPLETED" }],
    nextCursor: "later",
  };
  assert.deepEqual(append(cached, page), page);
});
