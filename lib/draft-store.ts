// Browser-only draft storage. Each draft is keyed by user + entry id so
// accounts on the same device never see each other's work.
import type { Translation } from "./entry-sync";

/** takenAt: from the original file's EXIF, when known (compression strips it). */
export type LocalPhoto = { id: string; blob: Blob; type: string; takenAt?: string | null };
/**
 * Where a local entry stands:
 *   editing   – being written (default)
 *   queued    – confirmed by the author; sent automatically when online
 *   translate – confirmed offline in another language; once online it must be
 *               translated and the author confirms the Thai before sending
 */
export type DraftStage = "editing" | "queued" | "translate";
export type LocalDraft = {
  key: string;
  entryId: string;
  phaseId: string;
  description: string;
  location: string;
  workers: string;
  materials: string;
  nextPlan: string;
  sourceLang?: string;
  photos: LocalPhoto[];
  /** Photos the author removed that an earlier, failed send may have left on the server. */
  removed?: string[];
  updatedAt: number;
  stage?: DraftStage;
  siteId?: string;
  siteName?: string;
  date?: string;
  translation?: Translation;
  help?: { id: string; title: string };
  lastError?: string;
  /**
   * The server version (updated_at) this device started from: null for a new
   * entry, undefined for drafts saved before versions were tracked (no check).
   */
  base?: string | null;
};

const DB = "doonasite", STORE = "drafts";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export const draftKey = (userId: string, entryId: string) => userId + ":" + entryId;
export const loadDraft = (key: string) => run<LocalDraft | undefined>("readonly", (s) => s.get(key));
export const saveDraft = (draft: LocalDraft) => run("readwrite", (s) => s.put({ ...draft, updatedAt: Date.now() }));
export const deleteDraft = (key: string) => run("readwrite", (s) => s.delete(key));
/** This account's local entries only: other accounts on the device never see them. */
export async function listDrafts(userId: string) {
  const all = await run<LocalDraft[]>("readonly", (s) => s.getAll());
  return all.filter((d) => d.key.startsWith(userId + ":"));
}
export const isQuotaError = (e: unknown) => (e as { name?: string })?.name === "QuotaExceededError";

// Mirrors the limits of the photo bucket and the attachments table. A file that
// breaks them (usually one the browser could not downscale) can never be sent.
export const isUploadable = (photo: { blob: Blob; type: string }) =>
  photo.blob.size > 0 && photo.blob.size <= 15 * 1024 * 1024 && /^image\/(jpeg|png|webp|heic|heif)$/.test(photo.type);

// Downscale large phone photos before upload; keeps the original if the browser
// cannot decode it (for example HEIC outside Safari).
export async function compress(file: File): Promise<{ blob: Blob; type: string }> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    if (blob) return { blob, type: "image/jpeg" };
  } catch {
    // fall through to the original file
  }
  return { blob: file, type: file.type || "image/jpeg" };
}
