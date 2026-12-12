import { relative, resolve } from "node:path";

// Claude Code's matching of a permission rule to a tool call, as the stand-in plays it and the rule tests check it. The
// real one can't be started from a test. `*` in a Bash rule is any text; in a path rule `**` is any folders and `*`
// any part of a name, and a path with no folder in it matches a file of that name at any depth.

const escaped = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
const anyText = (pattern: string) => new RegExp(`^${pattern.split("*").map(escaped).join(".*")}$`, "s");

function pathPattern(pattern: string): RegExp {
  const body = pattern
    .split("**")
    .map((part) => part.split("*").map(escaped).join("[^/]*"))
    .join(".*");
  return new RegExp(pattern.includes("/") ? `^${body}$` : `(^|/)${body}$`);
}

const FILE_TOOLS: Record<string, string[]> = { Edit: ["Edit", "Write", "NotebookEdit"], Write: ["Write"], Read: ["Read"] };

export function ruleMatches(rule: string, tool: string, input: Record<string, unknown>, cwd = process.cwd()): boolean {
  const [, name, pattern] = rule.match(/^([^(]+)(?:\((.*)\))?$/s) ?? [];
  if (!name) return false;
  if (pattern === undefined) return anyText(name).test(tool);
  if (name === "Bash") return tool === "Bash" && anyText(pattern).test(String(input.command ?? ""));
  if (!FILE_TOOLS[name]?.includes(tool)) return false;
  const path = String(input.file_path ?? input.notebook_path ?? "");
  return path !== "" && pathPattern(pattern).test(relative(cwd, resolve(cwd, path)).replaceAll("\\", "/"));
}
