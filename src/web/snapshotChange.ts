import { createContext, useContext } from "react";
import type { LoadedSnapshot } from "../shared/snapshot";

/**
 * Shows the snapshot the server answered a change with (hiding a match or putting it back), the same way a fetched one
 * is shown. The page provides it; without a provider, as in a test that renders a screen alone, it does nothing.
 */
export const SnapshotChange = createContext<(answer: LoadedSnapshot) => void>(() => {});

export const useSnapshotChange = () => useContext(SnapshotChange);
