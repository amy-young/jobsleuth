import { safeLink } from "../shared/safeLink";
import type { Application, Id, Job } from "../shared/snapshot";
import { descending } from "./compare";

/**
 * The application an applicationId names, or null when none has it. When two applications share an id (a malformed
 * snapshot), the first in snapshot order is the one named. Every part of the screen that names an application joins
 * through here, so they all agree.
 */
export function findApplication(applications: Application[], id: Id | null): Application | null {
  return id === null ? null : (applications.find((app) => app.id === id) ?? null);
}

/**
 * A posting's address as it is compared: the URL parser's form of an http or https address, with its #fragment and one
 * trailing slash dropped and its query string kept, so different queries are different postings. Null for anything
 * safeLink refuses (empty, unparseable, or not http or https), which then matches nothing.
 */
export function postingAddress(url: string | null | undefined): string | null {
  const safe = safeLink(url);
  if (safe === null) return null;
  const address = new URL(safe);
  address.hash = "";
  address.pathname = address.pathname.replace(/\/$/, "");
  return address.href;
}

/**
 * The application for a job: one whose `source` is the same posting address as the job's `url` (postingAddress), the one
 * join between jobs and applications, which jobForApplication reads from the other side; of
 * several, the latest date, then the first in snapshot order (a missing date goes last). Null when none is. The
 * exporter's `tracked` is not read here: it compares names, not addresses, and doesn't say which application it means,
 * so `tracked: "role"` with no address match gives null.
 */
export function applicationForJob(job: Pick<Job, "url">, applications: readonly Application[]): Application | null {
  const address = postingAddress(job.url);
  if (address === null) return null;
  const same = applications.filter((app) => postingAddress(app.source) === address);
  return same.sort((a, b) => descending(a.date, b.date))[0] ?? null;
}

/**
 * The job for an application: the first, in snapshot order, whose `url` is the same posting address as the application's
 * `source` (postingAddress), the join applicationForJob reads from the job's side. Null when none is.
 */
export function jobForApplication(app: Pick<Application, "source">, jobs: readonly Job[]): Job | null {
  const address = postingAddress(app.source);
  return address === null ? null : (jobs.find((job) => postingAddress(job.url) === address) ?? null);
}
