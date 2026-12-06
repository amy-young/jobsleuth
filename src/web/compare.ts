// Comparators for the lists' sorts. Missing values always sort last, and equal values compare as 0, so a stable sort
// keeps the order the list came in.

/** Highest first, missing last. */
export function descending<T extends number | string>(a: T | null, b: T | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a > b ? -1 : a < b ? 1 : 0;
}

/** Lowest first, missing last. */
export function ascending<T extends number | string>(a: T | null, b: T | null): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : a > b ? 1 : 0;
}
