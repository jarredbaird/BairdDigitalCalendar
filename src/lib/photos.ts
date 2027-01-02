import { api } from "./api";

export type PickerSession = { id: string; pickerUri: string };

export function createPickerSession(account: string): Promise<PickerSession> {
  return api("/api/google/picker/session", { method: "POST", account });
}

export async function isPickingDone(account: string, sessionId: string) {
  const session = await api(
    `/api/google/picker/session/${encodeURIComponent(sessionId)}`,
    { account },
  );
  return Boolean(session.mediaItemsSet);
}

/** Every account's photos. */
export function listPhotos(): Promise<string[]> {
  return api("/api/google/photos");
}

/** Shows the photos picked in a session in place of that account's others. */
export function showPicked(account: string, sessionId: string): Promise<string[]> {
  const query = `?sessionId=${encodeURIComponent(sessionId)}`;
  return api(`/api/google/photos${query}`, { account });
}

/** Stops showing an account's photos. Answers with the ones left. */
export function clearPhotos(account: string): Promise<string[]> {
  return api("/api/google/photos", { method: "DELETE", account });
}
