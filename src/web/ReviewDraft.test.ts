import { expect, test } from "bun:test";
import { ReviewDraft } from "./ReviewDraft";
import { applicationHref, routeFromHash } from "./screens";
import { fixture } from "./testHelpers";

test("Review draft sets the route that opens Applications at its application", () => {
  const draft = fixture("demo-snapshot.json").applications.find(({ bucket }) => bucket === "Drafted")!;
  const g = globalThis as { location?: unknown };
  const saved = Object.getOwnPropertyDescriptor(g, "location");
  Object.defineProperty(g, "location", { value: { hash: "#jobs" }, configurable: true, writable: true });
  try {
    ReviewDraft({ app: draft }).props.onClick();
    const { hash } = g.location as { hash: string };
    expect(hash).toBe(applicationHref(draft.id));
    expect(routeFromHash(hash)).toEqual({ screen: "applications", application: draft.id, run: null, job: null });
  } finally {
    if (saved) Object.defineProperty(g, "location", saved);
    else delete g.location;
  }
});
