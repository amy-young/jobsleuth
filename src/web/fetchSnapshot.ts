import type { SnapshotAnswer } from "../shared/snapshot";

/**
 * Asks the server for the snapshot. A snapshot the server cannot use comes back as its problem and path;
 * any other non-ok answer is an error, never an empty screen.
 */
export async function fetchSnapshot(fetchFn: (url: string) => Promise<Response> = fetch): Promise<SnapshotAnswer> {
  const res = await fetchFn("/api/snapshot");
  if (res.ok) return (await res.json()) as SnapshotAnswer;
  const body = (await res.json().catch(() => null)) as { problem?: unknown; path?: unknown } | null;
  if (typeof body?.problem === "string" && typeof body.path === "string") return { problem: body.problem, path: body.path };
  throw new Error(`GET /api/snapshot answered ${res.status}`);
}
