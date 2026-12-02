/**
 * Tells the server the page was opened. Called once per page load. A failure is logged and never
 * thrown: the page works whether or not the open was recorded.
 */
export async function recordOpen(
  fetchFn: (url: string, init?: RequestInit) => Promise<Response> = fetch,
): Promise<void> {
  try {
    const res = await fetchFn("/api/opened", { method: "POST" });
    if (!res.ok) console.error(`POST /api/opened answered ${res.status}`);
  } catch (err) {
    console.error("Could not record the open:", err);
  }
}
