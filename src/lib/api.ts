/** An answer from the server that wasn't a success. */
export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    /** Which signed-in Google account to use. */
    account?: string;
  } = {},
): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        "X-Calendar": "1",
        ...(options.account && { "X-Account": options.account }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new ApiError(0, "The calendar's server isn't answering.");
  }
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    const detail = json?.error?.message || json?.err || json?.error;
    throw new ApiError(
      r.status,
      typeof detail === "string" ? detail : `Error ${r.status}`,
    );
  }
  return json;
}

/** Says what went wrong in words for the wall. */
export function problemText(err: unknown, service: string): string {
  const status = err instanceof ApiError ? err.status : 0;
  if (status === 401) return `Sign in to ${service} in Settings.`;
  if (status === 403) return `${service} doesn't allow that with this sign-in.`;
  if (status === 429) return `${service} is busy. Trying again soon.`;
  return `Can't reach ${service} right now.`;
}
