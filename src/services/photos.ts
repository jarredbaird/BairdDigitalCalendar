const PLACEHOLDERS = [
  "https://picsum.photos/1600/900?random=1",
  "https://picsum.photos/1600/900?random=2",
  "https://picsum.photos/1600/900?random=3",
  "https://picsum.photos/1600/900?random=4",
];

export async function createPickerSession(): Promise<{
  id: string;
  pickerUri: string;
}> {
  const r = await fetch("/api/google/picker/session", { method: "POST" });
  if (!r.ok) {
    let detail = "failed to create picker session";
    try {
      const json = await r.json();
      detail = json?.message || json?.error || detail;
    } catch {
      // ignore json parse failures
    }
    if (r.status === 401) {
      detail = "Not signed in on server. Click Sign in with Google first.";
    }
    throw new Error(detail);
  }
  return r.json();
}

export async function getPickerSession(
  sessionId: string,
): Promise<{ mediaItemsSet?: boolean }> {
  const r = await fetch(
    `/api/google/picker/session/${encodeURIComponent(sessionId)}`,
  );
  if (!r.ok) throw new Error("failed to get picker session");
  return r.json();
}

export async function fetchPhotos(sessionId?: string): Promise<string[]> {
  try {
    const query =
      sessionId ? `?sessionId=${encodeURIComponent(sessionId)}` : "";
    const r = await fetch(`/api/google/photos${query}`);
    if (!r.ok) {
      console.warn(`[Photos] API returned ${r.status}, using placeholders`);
      throw new Error("not available");
    }
    const urls = await r.json();
    if (Array.isArray(urls) && urls.length > 0) {
      console.log(`[Photos] Loaded ${urls.length} photos from session`);
      // Convert direct Google URLs to proxy URLs for auth. The wall calendar
      // already answers with its own copies, which need no change.
      const proxiedUrls = urls.map((url) => {
        if (url.startsWith("/")) return url;
        const encoded = btoa(url);
        return `/api/proxy/photo?url=${encodeURIComponent(encoded)}`;
      });
      return proxiedUrls;
    }
    console.warn("[Photos] No photos returned, using placeholders");
    return PLACEHOLDERS;
  } catch (err) {
    console.warn("[Photos] Fetch failed, using placeholders:", err);
    return PLACEHOLDERS;
  }
}
