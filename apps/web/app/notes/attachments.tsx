import {
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MAX_PER_NOTE,
  attachmentMediaTypeSchema,
  type AttachmentRecord,
} from "@almostflow/contracts/knowledge";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../identity-api";
import styles from "../tasks/workspace.module.css";

export function Attachments({
  owner,
  noteId,
}: {
  owner: string;
  noteId: string;
}) {
  const path = "/notes/" + noteId + "/attachments";
  const headers = { "X-Almostflow-Account": owner };
  const [files, setFiles] = useState<AttachmentRecord[]>();
  const [unavailable, setUnavailable] = useState(false);
  const [input, setInput] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const pending = useRef<{ file: File; id: string }>(undefined);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await api(path, {
          headers: { "X-Almostflow-Account": owner },
          signal: controller.signal,
        });
        if (response.status === 503) {
          setUnavailable(true);
          return;
        }
        if (!response.ok) throw new Error();
        const { data }: { data: { items: AttachmentRecord[] } } =
          await response.json();
        setFiles(data.items);
      } catch {
        if (!controller.signal.aborted) setError("Couldn’t load attachments.");
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt, owner, path]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!input || busy) return;
    if (pending.current?.file !== input)
      pending.current = { file: input, id: crypto.randomUUID() };
    if (input.size === 0 || input.size > ATTACHMENT_MAX_BYTES) {
      setError("Choose a nonempty file up to 5 MiB.");
      return;
    }
    if (!attachmentMediaTypeSchema.safeParse(input.type).success) {
      setError("Choose a PNG, JPEG, or PDF file.");
      return;
    }
    setNotice("");
    setError("");
    setBusy(true);
    try {
      const response = await api(path + "/" + pending.current.id, {
        method: "PUT",
        headers: {
          ...headers,
          "Content-Type": input.type,
          "X-File-Name": encodeURIComponent(input.name),
        },
        body: input,
      });
      if ([400, 413, 415].includes(response.status)) {
        setError("This file is empty, too large, or an unsupported type.");
        return;
      }
      if (response.status === 409) {
        const problem: { error?: { code?: string } } = await response.json();
        if (problem.error?.code === "ATTACHMENT_LIMIT") {
          setError("Remove an attachment before uploading another.");
          return;
        }
      }
      if (!response.ok) throw new Error();
      const { data }: { data: AttachmentRecord } = await response.json();
      setFiles((current) => [
        data,
        ...(current ?? []).filter(({ id }) => id !== data.id),
      ]);
      setInput(undefined);
      pending.current = undefined;
      if (picker.current) picker.current.value = "";
      setNotice("Attachment uploaded.");
    } catch {
      setError("Couldn’t upload the attachment. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function fileAction(file: AttachmentRecord, method: "GET" | "DELETE") {
    if (method === "DELETE" && !window.confirm("Remove this attachment?"))
      return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api(path + "/" + file.id, { method, headers });
      if (!response.ok) throw new Error();
      if (method === "DELETE") {
        setFiles((current) => current?.filter(({ id }) => id !== file.id));
        setNotice("Attachment removed.");
      } else {
        const url = URL.createObjectURL(await response.blob());
        const link = document.createElement("a");
        link.href = url;
        link.download = file.fileName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      setError(
        method === "DELETE"
          ? "Couldn’t remove the attachment."
          : "Couldn’t download the attachment.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.card} aria-labelledby="note-attachments">
      <h2 id="note-attachments">Attachments</h2>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {unavailable ? (
        <p className={styles.muted}>Attachment storage is unavailable.</p>
      ) : files === undefined ? (
        error ? (
          <button
            type="button"
            onClick={() => {
              setError("");
              setAttempt((value) => value + 1);
            }}
          >
            Retry
          </button>
        ) : (
          <p role="status">Loading attachments…</p>
        )
      ) : (
        <>
          {files.length > 0 ? (
            <ul className={styles.list}>
              {files.map((file) => (
                <li key={file.id}>
                  <span>
                    {file.fileName} ·{" "}
                    {new Intl.NumberFormat().format(file.sizeBytes)} bytes
                  </span>
                  <div className={styles.controls}>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void fileAction(file, "GET")}
                      aria-label={"Download " + file.fileName}
                    >
                      Download
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void fileAction(file, "DELETE")}
                      aria-label={"Remove " + file.fileName}
                    >
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.muted}>No attachments yet.</p>
          )}
          <form
            className={styles.form}
            onSubmit={(event) => void upload(event)}
          >
            <label htmlFor="attachment-file">Choose a file</label>
            <input
              ref={picker}
              type="file"
              id="attachment-file"
              accept={attachmentMediaTypeSchema.options.join(",")}
              aria-describedby="attachment-types"
              disabled={busy}
              onChange={(event) => setInput(event.currentTarget.files?.[0])}
            />
            <p id="attachment-types" className={styles.muted}>
              PNG, JPEG, or PDF up to 5 MiB. Up to {ATTACHMENT_MAX_PER_NOTE}{" "}
              files per note.
            </p>
            <button type="submit" disabled={busy || !input}>
              Upload attachment
            </button>
          </form>
        </>
      )}
    </section>
  );
}
