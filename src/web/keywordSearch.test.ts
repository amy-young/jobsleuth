import { expect, test } from "bun:test";
import type { Snapshot } from "../shared/snapshot";
import { keywordSearch, type SearchGroup } from "./keywordSearch";
import { rankJobs } from "./rankJobs";
import { absentWord, fixture, sharedWord } from "./testHelpers";

const fixtures = [
  ["demo", fixture("demo-snapshot.json")],
  ["hostile", fixture("hostile-snapshot.json")],
] as const;

/** Every string anywhere in a record, so a hit's fields can be checked to be the record's own text. */
const strings = (v: unknown): string[] =>
  typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : [];

const group = (groups: SearchGroup[], kind: SearchGroup["kind"]) => groups.find((g) => g.kind === kind);

for (const [label, s] of fixtures) {
  test(`with the ${label} fixture, a word in research, a job and an application finds each, grouped in order`, () => {
    const needle = sharedWord(s);
    const groups = keywordSearch(s, `  ${needle.toUpperCase()} `);
    expect(groups.map((g) => g.kind)).toEqual(["research", "jobs", "applications"]);
    expect(groups.map((g) => g.heading)).toEqual(["Research", "Job matches", "Applications"]);

    // Every record whose company holds the word is a hit: jobs in fit order, research and applications in snapshot order.
    const has = (text: string) => text.toLowerCase().includes(needle);
    const research = s.research.filter((c) => has(c.company));
    const jobs = rankJobs(s.jobs).filter((j) => has(j.company));
    const apps = s.applications.filter((a) => has(a.company));
    const labels = (kind: SearchGroup["kind"]) => group(groups, kind)!.hits.map((h) => h.label);
    expect(labels("research").filter((l) => has(l))).toEqual(research.map((c) => c.company));
    expect(labels("jobs").filter((l) => jobs.some((j) => l === `${j.title} · ${j.company}`))).toEqual(
      jobs.map((j) => `${j.title} · ${j.company}`),
    );
    expect(labels("applications").filter((l) => apps.some((a) => l === `${a.role} · ${a.company}`))).toEqual(
      apps.map((a) => `${a.role} · ${a.company}`),
    );

    // Each hit lists only fields that hold the word, and each is the snapshot's own text.
    const all = strings(s);
    for (const g of groups)
      for (const hit of g.hits) {
        expect(hit.fields.length).toBeGreaterThan(0);
        for (const f of hit.fields) {
          expect(has(f.text)).toBe(true);
          expect(all).toContain(f.text);
        }
      }
  });

  test(`with the ${label} fixture, a blank question or a word in no data finds nothing`, () => {
    for (const query of ["", "   ", absentWord(s)]) expect(keywordSearch(s, query)).toEqual([]);
  });
}

test("matching is a plain substring that ignores case, and a hit keeps only its matched fields", () => {
  const s = fixtures[0][1];
  const app = s.applications.find((a) => a.notes.length > 12)!;
  const slice = app.notes.slice(3, 11);
  const hits = group(keywordSearch(s, slice.toUpperCase()), "applications")!.hits;
  const hit = hits.find((h) => h.label === `${app.role} · ${app.company}`)!;
  expect(hit.fields).toContainEqual({ label: "Notes", text: app.notes });
  expect(app.role.toLowerCase()).not.toContain(slice.toLowerCase());
  expect(hit.fields.map((f) => f.label)).not.toContain("Role");
});

test("research is searched by its source names and notes and its benefit notes, not only the company", () => {
  const tried = new Set<string>();
  for (const [, s] of fixtures)
    for (const c of s.research) {
      const fields = [
        ...c.sources.flatMap((src) => [
          { label: "Source", text: src.name },
          { label: "Source notes", text: src.notes },
        ]),
        ...(c.benefits ? [{ label: "Benefit notes", text: c.benefits.notes }] : []),
      ].filter((f) => f.text.trim() !== "" && !c.company.toLowerCase().includes(f.text.trim().toLowerCase()));
      for (const f of fields) {
        const hit = group(keywordSearch(s, f.text), "research")?.hits.find((h) => h.label === c.company);
        expect(hit?.fields).toContainEqual(f);
        tried.add(f.label);
      }
    }
  expect([...tried].sort()).toEqual(["Benefit notes", "Source", "Source notes"]);
});
