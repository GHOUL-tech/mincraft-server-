export async function parseJsonResponse<T = Record<string, unknown>>(res: Response): Promise<T> {
  const text = await res.text();
  if (!text) {
    return {} as T;
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    const snippet = text.replace(/\s+/g, ' ').trim().slice(0, 160);
    throw new Error(
      res.ok
        ? `Unexpected server response (${res.status}): ${snippet || 'Invalid JSON'}`
        : `Server error (${res.status}): ${snippet || res.statusText || 'Request failed'}`
    );
  }
}
