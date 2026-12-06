import type { Application, Id } from "../shared/snapshot";

/**
 * The application an applicationId names, or null when none has it. When two applications share an id (a malformed
 * snapshot), the first in snapshot order is the one named. Every part of the screen that names an application joins
 * through here, so they all agree.
 */
export function findApplication(applications: Application[], id: Id | null): Application | null {
  return id === null ? null : (applications.find((app) => app.id === id) ?? null);
}
