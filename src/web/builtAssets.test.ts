import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";

// The page is local: fonts and stylesheets come from the app itself, never from another host.
// This builds the real UI, as `bun run build` does, and reads what it would serve.
const ROOT = join(import.meta.dir, "../..");
let outDir: string;

beforeAll(async () => {
  outDir = mkdtempSync(join(tmpdir(), "jobsleuth-build-test-"));
  await build({ root: ROOT, configFile: join(ROOT, "vite.config.ts"), logLevel: "silent", build: { outDir, emptyOutDir: true } });
}, 60_000);
afterAll(() => rmSync(outDir, { recursive: true, force: true }));

const EXTERNAL = [
  /url\(\s*["']?https?:[^)]*/gi,
  /@import\s*(?:url\()?\s*["']?https?:[^;]*/gi,
  /<link\b[^>]*\bhref\s*=\s*["']?https?:[^>]*/gi,
];

/** Every font or stylesheet in CSS or HTML text that would be fetched over http(s). */
export function externalRequests(text: string): string[] {
  return EXTERNAL.flatMap((re) => text.match(re) ?? []);
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  );
}
const read = (path: string) => readFileSync(path, "utf8");

test("the guard catches a font, an @import and a <link> from another host", () => {
  expect(externalRequests('@font-face{src:url("https://fonts.example/inter.woff2")}')).not.toEqual([]);
  expect(externalRequests("@import url(http://cdn.example/x.css);")).not.toEqual([]);
  expect(externalRequests("@import 'https://cdn.example/x.css';")).not.toEqual([]);
  expect(externalRequests('@import"https://cdn.example/x.css";')).not.toEqual([]); // as Vite minifies it
  expect(externalRequests('<link rel="stylesheet" HREF="https://cdn.example/x.css">')).not.toEqual([]);
  expect(externalRequests('src:url("/assets/InterVariable.woff2");<link href="/assets/x.css">')).toEqual([]);
});

test("neither index.html nor any built CSS or HTML loads a font or stylesheet from another host", () => {
  const served = files(outDir).filter((f) => /\.(css|html)$/.test(f));
  expect(served.some((f) => f.endsWith(".css"))).toBe(true);
  for (const path of [join(ROOT, "index.html"), ...served]) expect({ path, found: externalRequests(read(path)) }).toEqual({ path, found: [] });
});

test("the built CSS loads Inter from a woff2 file in the build", () => {
  const css = files(outDir).filter((f) => f.endsWith(".css")).map(read).join("\n");
  expect(css).toMatch(/@font-face\{font-family:Inter;/);
  const font = css.match(/url\(["']?\/([^"')]+\.woff2)/);
  expect(font?.[1]).toBeDefined();
  expect(existsSync(join(outDir, font![1]!))).toBe(true);
});

test("the built page is titled JobSleuth and nothing built says Rolefield", () => {
  expect(read(join(outDir, "index.html"))).toContain("<title>JobSleuth</title>");
  const text = files(outDir).filter((f) => /\.(css|html|js)$/.test(f)).map(read);
  expect(text.some((t) => t.includes("Rolefield"))).toBe(false);
});
