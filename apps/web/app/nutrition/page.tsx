"use client";

import type {
  FoodRecord,
  MealRecord,
  NutritionDayRecord,
  Nutrients,
} from "@almostflow/contracts/health";
import Link from "next/link";
import { WorkspaceHeader } from "../workspace-header";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { calendarDay } from "../calendar/local-time";
import { readAll } from "../execution-pages";
import { api, session } from "../identity-api";
import styles from "../tasks/workspace.module.css";

const nutrients = [
  ["energyKcal", "Energy", "kcal", 10000],
  ["proteinGrams", "Protein", "g", 1000],
  ["carbsGrams", "Carbohydrates", "g", 1000],
  ["fatGrams", "Fat", "g", 1000],
  ["fiberGrams", "Fiber", "g", 1000],
] as const;

const meals: Record<MealRecord["mealType"], string> = {
  BREAKFAST: "Breakfast",
  LUNCH: "Lunch",
  DINNER: "Dinner",
  SNACK: "Snack",
};

type Ready = {
  status: "ready";
  owner: string;
  foods: FoodRecord[];
  daily: NutritionDayRecord;
};
type View = Ready | { status: "loading" | "signedOut" | "error" };
type FoodDraft = Pick<FoodRecord, "title" | "servingDescription" | "nutrients">;

function FoodEditor({
  food,
  busy,
  save,
  cancel,
}: {
  food?: FoodRecord;
  busy: boolean;
  save: (draft: FoodDraft) => void;
  cancel: () => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    save({
      title: String(fields.get("title") ?? "").trim(),
      servingDescription: String(fields.get("servingDescription") ?? "").trim(),
      nutrients: Object.fromEntries(
        nutrients.map(([key]) => [key, Number(fields.get(key) || 0)]),
      ) as Nutrients,
    });
  }
  return (
    <form
      className={styles.form}
      aria-label={food ? "Edit food" : "Add food"}
      onSubmit={submit}
    >
      <label htmlFor="food-title">Food name</label>
      <input
        id="food-title"
        name="title"
        defaultValue={food?.title}
        maxLength={120}
        required
        disabled={busy}
      />
      <label htmlFor="food-serving">Serving description</label>
      <input
        id="food-serving"
        name="servingDescription"
        defaultValue={food?.servingDescription}
        maxLength={120}
        required
        disabled={busy}
      />
      {nutrients.map(([key, label, unit, maximum]) => (
        <div className={styles.heading} key={key}>
          <label htmlFor={"food-" + key}>
            {label} ({unit}) per serving
          </label>
          <input
            id={"food-" + key}
            name={key}
            type="number"
            min="0"
            max={maximum}
            step="0.001"
            defaultValue={food?.nutrients[key] ?? 0}
            required
            disabled={busy}
          />
        </div>
      ))}
      <div className={styles.controls}>
        <button type="submit" className={styles.primary} disabled={busy}>
          {food ? "Save food" : "Add food"}
        </button>
        {food && (
          <button type="button" onClick={cancel} disabled={busy}>
            Cancel edit
          </button>
        )}
      </div>
    </form>
  );
}

function NutritionWorkspace({
  view,
  onSaved,
  onDateChange,
}: {
  view: Ready;
  onSaved: (message: string) => void;
  onDateChange: (day: string) => void;
}) {
  const [editing, setEditing] = useState<FoodRecord>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const foodDraft = useRef<{ body: string; id: string }>(undefined);
  const mealDraft = useRef<{ body: string; id: string }>(undefined);
  const { daily, foods, owner } = view;

  async function write(
    endpoint: string,
    method: "POST" | "PATCH" | "DELETE",
    success: string,
    input?: object,
    version?: string,
  ) {
    setBusy(true);
    setError("");
    try {
      const response = await api("/nutrition" + endpoint, {
        method,
        headers: {
          "X-Almostflow-Account": owner,
          ...(input && { "Content-Type": "application/json" }),
          ...(version && { "If-Match": `"${version}"` }),
        },
        body: input && JSON.stringify(input),
      });
      if (response.status === 409 || response.status === 404) {
        onSaved("This record changed. Review the updated nutrition log.");
        return;
      }
      if (!response.ok) throw new Error("Could not save the entry");
      onSaved(success);
    } catch {
      setError("Couldn’t save this change. Check the details and try again.");
    } finally {
      setBusy(false);
    }
  }

  function saveFood(food: FoodDraft) {
    if (!food.title || !food.servingDescription) {
      setError("Enter a food name and serving description.");
      return;
    }
    if (editing) {
      void write(
        "/foods/" + editing.id,
        "PATCH",
        "Food updated.",
        food,
        editing.version,
      );
      return;
    }
    const body = JSON.stringify(food);
    if (foodDraft.current?.body !== body)
      foodDraft.current = { body, id: crypto.randomUUID() };
    void write("/foods", "POST", "Food added.", {
      id: foodDraft.current.id,
      ...food,
    });
  }

  function logMeal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const meal = {
      day: daily.day,
      foodId: String(fields.get("foodId") ?? ""),
      mealType: String(fields.get("mealType") ?? ""),
      servings: Number(fields.get("servings") ?? 0),
    };
    const body = JSON.stringify(meal);
    if (mealDraft.current?.body !== body)
      mealDraft.current = { body, id: crypto.randomUUID() };
    void write("/meals", "POST", "Portion logged.", {
      id: mealDraft.current.id,
      ...meal,
    });
  }

  return (
    <>
      <p className={styles.controls}>
        <label htmlFor="nutrition-day">Log date</label>
        <input
          id="nutrition-day"
          type="date"
          disabled={busy}
          value={daily.day}
          onChange={(event) => {
            if (event.target.value && event.target.value !== daily.day)
              onDateChange(event.target.value);
          }}
        />
      </p>
      {error && (
        <p role="alert" className={styles.notice}>
          {error}
        </p>
      )}
      <div className={styles.grid} aria-busy={busy}>
        <section className={styles.card} aria-labelledby="nutrition-log">
          <h2 id="nutrition-log">Daily log</h2>
          <dl className={styles.list}>
            {nutrients.map(([key, label, unit]) => (
              <div className={styles.heading} key={key}>
                <dt>{label}</dt>
                <dd>
                  {daily.totals[key].toLocaleString(undefined, {
                    maximumFractionDigits: 3,
                  })}{" "}
                  {unit}
                </dd>
              </div>
            ))}
          </dl>
          {foods.length ? (
            <form
              className={styles.form}
              aria-label="Log a portion"
              onSubmit={logMeal}
            >
              <label htmlFor="meal-food">Food</label>
              <select id="meal-food" name="foodId" required disabled={busy}>
                <option value="">Choose a food</option>
                {foods.map(({ id, title }) => (
                  <option key={id} value={id}>
                    {title}
                  </option>
                ))}
              </select>
              <label htmlFor="meal-type">Meal</label>
              <select
                id="meal-type"
                name="mealType"
                defaultValue="BREAKFAST"
                disabled={busy}
              >
                {Object.entries(meals).map(([type, label]) => (
                  <option key={type} value={type}>
                    {label}
                  </option>
                ))}
              </select>
              <label htmlFor="meal-servings">Servings</label>
              <input
                id="meal-servings"
                type="number"
                name="servings"
                min="0.001"
                max="1000"
                step="0.001"
                defaultValue="1"
                required
                disabled={busy}
              />
              <button type="submit" className={styles.primary} disabled={busy}>
                Log portion
              </button>
            </form>
          ) : (
            <p>Add a food to log a portion.</p>
          )}
          {daily.items.length ? (
            <ul className={styles.list}>
              {daily.items.map((entry) => (
                <li key={entry.id}>
                  <div>
                    <strong>{entry.snapshot.title}</strong>
                    <div className={styles.muted}>
                      {meals[entry.mealType]} · {entry.servings} ×{" "}
                      {entry.snapshot.servingDescription}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={"Remove " + entry.snapshot.title}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Remove this portion from the daily log?",
                        )
                      )
                        void write(
                          "/meals/" + entry.id,
                          "DELETE",
                          "Portion removed.",
                          undefined,
                          entry.version,
                        );
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No portions logged for this date.</p>
          )}
        </section>

        <section className={styles.card} aria-labelledby="nutrition-foods">
          <h2 id="nutrition-foods">Foods</h2>
          <FoodEditor
            key={editing?.id ?? "new"}
            food={editing}
            busy={busy}
            save={saveFood}
            cancel={() => setEditing(undefined)}
          />
          {foods.length ? (
            <ul className={styles.list}>
              {foods.map((food) => (
                <li key={food.id}>
                  <div>
                    <strong>{food.title}</strong>{" "}
                    <span className={styles.muted}>
                      {food.servingDescription}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={"Edit " + food.title}
                    onClick={() => setEditing(food)}
                  >
                    Edit
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>No foods yet.</p>
          )}
        </section>
      </div>
    </>
  );
}

export default function Nutrition() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [day, setDay] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void (async () => {
      try {
        const account = await session();
        if (signal.aborted) return;
        if (!account) {
          setView({ status: "signedOut" });
          return;
        }
        const selected =
          day || calendarDay(new Date(), account.timezone ?? "UTC");
        const [response, foods] = await Promise.all([
          api("/nutrition/meals?" + new URLSearchParams({ day: selected }), {
            signal,
            headers: { "X-Almostflow-Account": account.id },
          }),
          readAll<FoodRecord>("/nutrition/foods", account.id, signal),
        ]);
        if (!response.ok) throw new Error("Daily nutrition unavailable");
        const { data }: { data: NutritionDayRecord } = await response.json();
        if (!signal.aborted)
          setView({ status: "ready", owner: account.id, daily: data, foods });
      } catch {
        if (!signal.aborted) setView({ status: "error" });
      }
    })();
    return () => controller.abort();
  }, [day, attempt]);

  function refresh(message = "", selected = day) {
    setNotice(message);
    setDay(selected);
    setView({ status: "loading" });
    setAttempt((current) => current + 1);
  }

  return (
    <main className={styles.shell}>
      <WorkspaceHeader>
        <nav className={styles.controls} aria-label="Related pages">
          <Link href="/today">Today</Link>
          <Link href="/workouts">Workouts</Link>
          <Link href="/health">Health logs</Link>
          <Link href="/signin">Account</Link>
        </nav>
      </WorkspaceHeader>
      <div className={styles.content} id="workspace-content" tabIndex={-1}>
        <h1>Nutrition</h1>
        {notice && <p role="status">{notice}</p>}
        {view.status === "loading" && <p role="status">Loading nutrition…</p>}
        {view.status === "signedOut" && (
          <p>
            <Link href="/signin">Sign in</Link> to log nutrition.
          </p>
        )}
        {view.status === "error" && (
          <div className={styles.notice}>
            <p role="alert">Couldn’t load nutrition.</p>
            <button type="button" onClick={() => refresh()}>
              Try again
            </button>
          </div>
        )}
        {view.status === "ready" && (
          <NutritionWorkspace
            view={view}
            onSaved={(message) => refresh(message, view.daily.day)}
            onDateChange={(selected) => refresh("", selected)}
          />
        )}
      </div>
    </main>
  );
}
