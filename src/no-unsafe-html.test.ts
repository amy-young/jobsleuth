import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Snapshot text is untrusted and is rendered as React text only. This fails if any source file
// in src/ uses one of the ways to turn a string into markup or code. The shell's eval is let through where it names a
// program or option the run policy refuses (src/server/runPolicy.ts): in quotes, as `--eval` or in a rule such as
// `Bash(eval *)`, it could not be a call.
const UNSAFE = /dangerouslySetInnerHTML|innerHTML|outerHTML|(?<!["'-])\beval\b(?!["'=]| \*)/;
const SELF = join(import.meta.dir, "no-unsafe-html.test.ts");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(e.name) && path !== SELF ? [path] : [];
  });
}

test("no unsafe HTML or eval anywhere in src/", () => {
  const files = sourceFiles(import.meta.dir);
  expect(files.length).toBeGreaterThan(0);
  expect(files.filter((f) => UNSAFE.test(readFileSync(f, "utf8")))).toEqual([]);
});
