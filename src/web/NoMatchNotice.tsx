import type { RefObject } from "react";

// What a list screen says when its search or filters leave nothing, with a button back to the full list. Shared by the
// matches and applications screens, so both offer the way back the same way. The text is React text.

/** Clears, then focuses the search box: the button that had focus goes away once the list comes back. */
export function clearAndFocus(clear: () => void, search: { focus(): void } | null): void {
  clear();
  search?.focus();
}

export function NoMatchNotice({
  text,
  label,
  onClear,
  searchRef,
}: {
  text: string;
  label: string;
  onClear: () => void;
  searchRef: RefObject<HTMLInputElement>;
}) {
  return (
    <div className="notice" role="status">
      <p>{text}</p>
      <button type="button" className="clear" onClick={() => clearAndFocus(onClear, searchRef.current)}>
        {label}
      </button>
    </div>
  );
}
