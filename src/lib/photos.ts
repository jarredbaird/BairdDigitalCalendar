import { api } from "./api";

export type PickerSession = { id: string; pickerUri: string };

export function createPickerSession(): Promise<PickerSession> {
  return api("/api/google/picker/session", { method: "POST" });
}

export async function isPickingDone(sessionId: string): Promise<boolean> {
  const session = await api(
    `/api/google/picker/session/${encodeURIComponent(sessionId)}`,
  );
  return Boolean(session.mediaItemsSet);
}

/** The photos to show. A session's photos are fetched the first time it's named. */
export async function listPhotos(sessionId?: string): Promise<string[]> {
  const query = sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
  const urls: string[] = await api(`/api/google/photos${query}`);
  // The wall calendar answers with its own copies. server/index.js answers with
  // Google's addresses, which need the sign-in it adds.
  return urls.map((url) =>
    url.startsWith("/") ? url : (
      `/api/proxy/photo?url=${encodeURIComponent(btoa(url))}`
    ),
  );
}
