import type { RefObject } from "react";

// What a list screen says when its search or filters leave nothing, with a button back to the full list. Shared by the
// matches, applications and Activity screens, so each offers the way back the same way. The text is React text. Clearing
// puts focus back in the search box (on Activity, the All button), since the button that had focus goes away once the
// list comes back.
export function NoMatchNotice({
  text,
  label,
  onClear,
  searchRef,
}: {
  text: string;
  label: string;
  onClear: () => void;
  searchRef: RefObject<HTMLElement>;
}) {
  return (
    <div className="notice" role="status">
      <p>{text}</p>
      <button
        type="button"
        className="clear"
        onClick={() => {
          onClear();
          searchRef.current?.focus();
        }}
      >
        {label}
      </button>
    </div>
  );
}
