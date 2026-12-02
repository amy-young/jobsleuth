import type { LoadedSnapshot } from "../shared/snapshot";

/** Asks the server for the snapshot. A non-ok answer is an error, never an empty screen. */
export async function fetchSnapshot(fetchFn: (url: string) => Promise<Response> = fetch): Promise<LoadedSnapshot> {
  const res = await fetchFn("/api/snapshot");
  if (!res.ok) throw new Error(`GET /api/snapshot answered ${res.status}`);
  return (await res.json()) as LoadedSnapshot;
}
