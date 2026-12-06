import { expect, test } from "bun:test";
import { SCREENS, screenFromHash, screenName } from "./screens";

test("each screen's hash opens it, and an empty, unknown or bare hash opens the match list", () => {
  expect(screenFromHash("#jobs")).toBe("jobs");
  expect(screenFromHash("#applications")).toBe("applications");
  for (const hash of ["", "#", "#research", "applications"]) expect(screenFromHash(hash)).toBe("jobs");
});

test("each screen's name is its entry in the one list of screens", () => {
  for (const s of SCREENS) expect(screenName(s.key)).toBe(s.name);
});
