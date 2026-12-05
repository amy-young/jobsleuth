import type { LoadedSnapshot } from "../shared/snapshot";
import { snapshotNotices } from "./staleness";

/** Says when the snapshot may be out of date, and when STALE_AFTER_DAYS was invalid. Nothing when neither. */
export function SnapshotNotices({ now, ...loaded }: LoadedSnapshot & { now: Date }) {
  const { stale, invalid } = snapshotNotices(loaded, now);
  return (
    <>
      {stale && (
        <p className="notice">
          This snapshot is from <time dateTime={loaded.snapshot.today}>{stale.date}</time> ({stale.ageDays} days ago). The
          data may be out of date.
        </p>
      )}
      {invalid && (
        <p className="notice">
          <code>STALE_AFTER_DAYS</code> is “{invalid.raw}”, which is not a whole number of days of 1 or more, so{" "}
          {invalid.days} is used.
        </p>
      )}
    </>
  );
}
