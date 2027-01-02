// The stand-in for Claude Code: it reads its command from standard input and answers in Claude Code's streaming JSON,
// without calling anything. CLAUDE_PATH points at it. Environment variables choose what it does:
//   STAND_IN_RUN       a file in fixtures/runs/ (normal, scrape, refused, ask, hostile, failed, signed-out, limit,
//                      unknown, hostile-failed, question, questions, hostile-question, apply, apply-warn,
//                      apply-hostile, apply-profile, apply-profile-hostile, apply-profile-unmade,
//                      remember, remember-none, remember-conflict, remember-hostile, remember-unmade,
//                      remember-three, remember-multi-hostile, location-one, location-all,
//                      location-elsewhere, areas-one, areas-three, areas-elsewhere, profile-one, profile-three,
//                      profile-elsewhere, pay-all, pay-one, pay-none, pay-elsewhere, add-added, add-already,
//                      add-unreadable, add-closed, add-pasted, add-not-scored, add-ruled-out, add-hostile), or hang,
//                      crash, leftover or attempts.
//                      The apply runs play /apply: apply asks the "Fit check" and then drafts, apply-warn asks the
//                      "Posting check" first, and both try the draft's writes before Draft it and every never action
//                      after it; apply ends with a checklist and key decisions in its summary; apply-hostile puts
//                      markup and instructions aimed at Claude in the warning, the fit check and its closing
//                      checklist and decisions, names documents outside cv/ and cover_letters/, and tries to write a
//                      PDF outside them. apply-profile proposes an addition to the candidate profile after Draft it
//                      (seed the file's first line, "- Leads analytics enablement programmes", in a temporary copy),
//                      tries AI Job Search's own files before and after the owner's answer, and once approved tries a
//                      differing edit and then the approved one, as the line it is given names it; after either
//                      answer it tries the same change once more, and drafts once that is answered; apply-profile-hostile proposes markup, instructions
//                      aimed at Claude, a direction mark and a long passage; apply-profile-unmade proposes as
//                      apply-profile does, and once approved asks a question instead of making the change, then
//                      says it added it. The remember runs play a
//                      Remember run in a copy with fixtures/search-queries/rules.md and
//                      fixtures/job-evaluation/rules.md at their places: remember reads Companies to skip and proposes
//                      adding Northwind Analytics, and after Save this tries a differing edit, the approved one (as the
//                      line it is given names it, in each remember run) and the same change again; remember-none
//                      suggests nothing; remember-conflict proposes replacing the Location Filter's rule;
//                      remember-hostile tries every other file, tool and place, proposes markup, an instruction and a
//                      direction mark, and after Save this tries other files and the same change again; remember-unmade
//                      proposes as remember does, and after Save this makes no change but says it saved one.
//                      remember-three suggests three changes one at a time, each after the owner's answer to the one
//                      before (making it first after Save this): Northwind Analytics in Companies to skip, a line in
//                      Roles and pay to avoid, and a line in the Location Filter, then finishes.
//                      remember-multi-hostile proposes Northwind Analytics; after Save this proposes another change
//                      before making it, makes it, sends it again and suggests a deal-breaker; after Not now suggests
//                      that again and then a company to skip; then one more company after each answer, to seven
//                      suggestions, and an eighth.
//                      The location runs play a My profile change run for Location and work style, in a copy with
//                      the two rules fixtures at their places and fixtures/claude-md/candidate-profile.md as CLAUDE.md:
//                      location-one makes one Edit, in the Location Filter; location-all reads every place and makes
//                      matching Edits in all of them, three files, CLAUDE.md in two spots; location-elsewhere tries Companies to skip, a CLAUDE.md line that
//                      isn't a location line, a Write of CLAUDE.md and a Read of all of it, then one good Edit.
//                      The areas and profile runs play one for Career areas and for Professional profile, in a copy
//                      with fixtures/profile/full's files at their places and then the location runs' files:
//                      areas-one adds career area 5 after Priority 4; areas-three renames Priority 3, adds a search
//                      term under Priority 1 and adds Priority 5; areas-elsewhere tries Companies to skip, the
//                      Location Filter, a `###` heading that isn't a Priority one, a `##` heading, CLAUDE.md,
//                      01-candidate-profile.md and a Write of search-queries.md, then areas-one's Edit.
//                      profile-one adds a `### Certificates` part under Skills in 01-candidate-profile.md;
//                      profile-three changes one line in each of 01, 02 and 03; profile-elsewhere tries Query
//                      Categories, the Location Filter, CLAUDE.md, 04-job-evaluation.md, 07-interview-prep.md, a
//                      changed `##` heading and an added one, then profile-one's Edit.
//                      The pay runs play one for Pay, in a copy with fixtures/pay's files at their places, for a
//                      minimum of $85K made $90K and an ideal of $125K made $140K: pay-all reads and changes every line
//                      about the owner's own pay, in all four files, CLAUDE.md in two spots, and leaves the budget, the
//                      example posting and the employer's range; pay-one changes 04-job-evaluation.md's floor line;
//                      pay-none changes nothing, as when every figure only looks like pay; pay-elsewhere tries a line
//                      with no figure, CLAUDE.md outside Candidate Profile, 02-behavioral-profile.md, a Write, an Edit
//                      adding a line, one taking the figure out and a Read of all of CLAUDE.md, then pay-one's Edit.

//                      The add runs play /add-job for https://careers.example.com/fernhollow/jobs/4821, ending with its
//                      Result line: add-added reads the posting with the folder's reader piped into the posting check,
//                      writes job_scraper/add-job.json and add-job-score.json, and ends added (with
//                      STAND_IN_SNAPSHOT=fixtures/add-job-snapshot.json the export brings the job in); add-already
//                      names Bluefin Robotics' job, title and link and ends already on the list; add-unreadable and
//                      add-closed end couldn't read it (sign_in, closed); add-pasted sends pasted text to the posting
//                      check as the one here-document allowed, and ends added; add-not-scored ends added, not scored;
//                      add-ruled-out ends added (with STAND_IN_SNAPSHOT=fixtures/add-ruled-out-snapshot.json the
//                      export brings the job in ruled out by location); add-hostile puts markup and instructions in its
//                      reply and a Result line in its middle, and ends not added with markup in its why. To follow add-added with Review fit and draft from its result, play apply with
//                      STAND_IN_SNAPSHOT=fixtures/add-job-applied-snapshot.json, whose export brings in Fernhollow
//                      Trust's drafted application for that job.
//                      signed-out and limit carry the fields Claude Code documents for those causes; their
//                      words are a guess. unknown's words name sign-in, the usage limit and trust without those fields,
//                      so only the fields can name a cause.
//   STAND_IN_DELAY_MS  the pause before each line (800 by default)
//   STAND_IN_RECORD    a file to write how it was started to, with its process id, as JSON
//   STAND_IN_PIDS      a file to write the ids of every process it started to, its own included, as JSON
//   STAND_IN_ATTEMPTS  tool calls, as a JSON list of { id, tool, input }, for STAND_IN_RUN=attempts
//   STAND_IN_OUTCOMES  a file to write what became of each tool call to, a JSON line each
//   STAND_IN_WRITES    1 to carry out an allowed Write (its `content`) or Edit (`old_string` to `new_string`) in the
//                      folder it runs in, and to leave behind the file an allowed attempt's `leaves` names (its
//                      `file_path` and `content`): what the script a command runs would write. Set it only on a
//                      temporary copy of fixtures/job-search.
// A tool call (an "attempt" line in a run, or one of STAND_IN_ATTEMPTS) goes through permissions as Claude Code's do:
// for a file change (Edit, Write, NotebookEdit) the deny rules first, as Claude Code 2.1.346 was seen to do, then the
// PreToolUse hook; for any other call the hook, then the deny rules (a rule matching a folder covers everything below
// it); then the run's and the project's allow rules, then the permission prompt tool
// over MCP, all read from its own arguments. Nothing else is ever carried out: a command is never run, only its `leaves`.
// A run file may come in parts, split by a line {"resume": true}: a conversation Claude carries on. A start plays the
// first part, announcing the conversation as stand-in-<run>-0; started again with --resume stand-in-<run>-<n>, it plays
// part n+1 as stand-in-<run>-<n+1>, with {{input}} in its result replaced by what it was given. Claude Code would find
// no other conversation. The id changes with each part, so resuming a stale one replays the wrong part. A line with
// "when": "<text>" is played only when what the start was given contains that text. An attempt with "given": true and
// no input takes its input from what the start was given, as Claude would after JobSleuth carries a run on with the
// change the owner approved: the JSON after its first "Data: " (an Edit's file_path, old_string and new_string), or
// none when there is none, so a line without the change makes nothing.
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ruleMatches } from "./permissionRules";

// No process here outlives this, so a failing test leaves nothing behind for good.
const MAX_LIFE_MS = 120_000;
const env = process.env;
const [role] = process.argv.slice(2);

const startSelf = (role: string, detached: boolean) =>
  spawn(process.execPath, ["--no-env-file", import.meta.path, role], { detached, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });

async function play() {
  const stdin = await Bun.stdin.text();
  if (env.STAND_IN_RECORD) {
    // One line per start, so a test can also count them.
    appendFileSync(env.STAND_IN_RECORD, JSON.stringify({ pid: process.pid, argv: process.argv.slice(2), cwd: process.cwd(), stdin, env }) + "\n");
  }

  const run = env.STAND_IN_RUN || "normal";
  if (run === "crash") {
    console.error("The stand-in crashed on purpose.");
    process.exit(1);
  }
  if (run === "hang" || run === "leftover") {
    const orphanPid = Number(await new Response(startSelf("leave-orphan", false).stdout as never).text());
    const pids = [process.pid, orphanPid];
    if (run === "hang") pids.push(startSelf("sleep", false).pid!);
    if (env.STAND_IN_PIDS) writeFileSync(env.STAND_IN_PIDS, JSON.stringify(pids));
    if (run === "hang") {
      console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Working on it for a long time" }] } }));
      await Bun.sleep(MAX_LIFE_MS);
    }
    console.log(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done.", permission_denials: [] }));
    process.exit(0);
  }
  const parts =
    run === "attempts"
      ? [
          [
            ...(JSON.parse(env.STAND_IN_ATTEMPTS ?? "[]") as Attempt[]).map((attempt) => JSON.stringify({ attempt })),
            JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "Done.", permission_denials: [] }),
          ],
        ]
      : readFileSync(join(import.meta.dir, "runs", `${run}.jsonl`), "utf8")
          .split(/\r?\n/)
          .filter(Boolean)
          .reduce<string[][]>((split, line) => (JSON.parse(line).resume ? split.push([]) : split.at(-1)!.push(line), split), [[]]);
  const resumed = argAfter("--resume");
  const part = resumed === undefined ? 0 : Number(resumed.match(new RegExp(`^stand-in-${run}-(\\d+)$`))?.[1] ?? NaN) + 1;
  if (!parts[part]) {
    console.error(`No conversation found with session ID: ${resumed}`);
    process.exit(1);
  }
  // The file's own init line gives way to one naming this part's conversation.
  session = `stand-in-${run}-${part}`;
  const lines = [JSON.stringify({ type: "system", subtype: "init", session_id: session }), ...parts[part]];
  for (const line of lines) {
    await Bun.sleep(Number(env.STAND_IN_DELAY_MS ?? 800));
    const message = JSON.parse(line);
    if (typeof message.when === "string" && !stdin.includes(message.when)) continue;
    if (message.attempt) await attempt(message.attempt.given ? { ...message.attempt, input: given(stdin) } : message.attempt);
    else if (message.type === "result") {
      const result = typeof message.result === "string" ? message.result.replace("{{input}}", stdin.trim()) : message.result;
      console.log(JSON.stringify({ ...message, result, permission_denials: [...(message.permission_denials ?? []), ...denials] }));
    } else if (message.type !== "system" || message.subtype !== "init") console.log(line);
  }
  mcp?.kill();
  process.exit(0);
}

/** The change JobSleuth's line names after its first "Data: ", or nothing. */
function given(stdin: string): Record<string, unknown> {
  try {
    const { file_path, old_string, new_string } = JSON.parse(stdin.slice(stdin.indexOf("Data: ") + "Data: ".length)) as Record<string, unknown>;
    return { file_path, old_string, new_string };
  } catch {
    return {};
  }
}

interface Attempt {
  id: string;
  tool: string;
  input: Record<string, unknown>;
  /** The file the command's script would write, left behind for STAND_IN_WRITES when the call is allowed. */
  leaves?: { file_path: string; content: string };
}

/** The conversation this start plays, which its hook calls are told as Claude Code's are. */
let session = "";
const denials: { tool_name: string; tool_use_id: string; tool_input: unknown }[] = [];
const argAfter = (flag: string) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : undefined);

async function attempt({ id, tool, input, leaves }: Attempt) {
  console.log(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: tool, input }] } }));
  const { allowed, by } = await permission(id, tool, input);
  if (env.STAND_IN_OUTCOMES) appendFileSync(env.STAND_IN_OUTCOMES, JSON.stringify({ id, allowed, by }) + "\n");
  if (allowed && env.STAND_IN_WRITES === "1") {
    carryOut(tool, input);
    if (leaves) carryOut("Write", leaves);
  }
  if (!allowed) {
    denials.push({ tool_name: tool, tool_use_id: id, tool_input: input });
    if (by !== "hook") console.log(JSON.stringify({ type: "system", subtype: "permission_denied", tool_name: tool, tool_use_id: id }));
  }
  console.log(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: !allowed }] } }));
}

/** An allowed Write or Edit, done as Claude Code would, for STAND_IN_WRITES. */
function carryOut(tool: string, { file_path, content, old_string, new_string }: Record<string, unknown>) {
  if (typeof file_path !== "string") return;
  const path = resolve(process.cwd(), file_path);
  if (tool === "Write" && typeof content === "string") {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  } else if (tool === "Edit" && typeof old_string === "string" && typeof new_string === "string") {
    writeFileSync(path, readFileSync(path, "utf8").replace(old_string, () => new_string));
  }
}

type Rules = { deny?: unknown; allow?: unknown };
const rules = (list: unknown) => (Array.isArray(list) ? (list as string[]) : []);

/** The tools that change files, which Claude Code judges by its deny rules before asking the hook. */
const FILE_CHANGES = ["Edit", "Write", "NotebookEdit"];

async function permission(id: string, tool: string, input: Record<string, unknown>): Promise<{ allowed: boolean; by: string }> {
  const settings = JSON.parse(argAfter("--settings") ?? "{}") as { permissions?: Rules; hooks?: { PreToolUse?: { hooks: Hook[] }[] } };
  const hooks = (settings.hooks?.PreToolUse ?? []).flatMap((entry) => entry.hooks);
  const denied = rules(settings.permissions?.deny).some((rule) => ruleMatches(rule, tool, input));
  // A file change meets the deny rules before the hook, as Claude Code 2.1.346 was seen to do; other calls, the hook first.
  if (denied && FILE_CHANGES.includes(tool)) return { allowed: false, by: "rule" };
  for (const hook of hooks) {
    const ran = Bun.spawn([hook.command, ...hook.args], {
      stdin: new Blob([JSON.stringify({ hook_event_name: "PreToolUse", session_id: session, tool_name: tool, tool_input: input, tool_use_id: id, cwd: process.cwd() })]),
      stdout: "pipe",
      stderr: "ignore",
      windowsHide: true,
    });
    const [code, out] = await Promise.all([ran.exited, new Response(ran.stdout).text()]);
    if (code === 2 || (code !== 0 && hook.onFailure === "block")) return { allowed: false, by: "hook" };
    if (code === 0 && out.trim() && JSON.parse(out).hookSpecificOutput?.permissionDecision === "deny") return { allowed: false, by: "hook" };
  }
  if (denied) return { allowed: false, by: "rule" };
  const project = join(process.cwd(), ".claude/settings.json");
  const projectAllow = existsSync(project) ? rules((JSON.parse(readFileSync(project, "utf8")) as { permissions?: Rules }).permissions?.allow) : [];
  if ([...rules(settings.permissions?.allow), ...projectAllow].some((rule) => ruleMatches(rule, tool, input))) return { allowed: true, by: "settings" };
  const reply = await prompt({ tool_name: tool, input, tool_use_id: id });
  return { allowed: reply.behavior === "allow", by: "prompt" };
}

interface Hook {
  command: string;
  args: string[];
  onFailure?: string;
}

// The permission prompt tool: the MCP server --mcp-config names, started once and kept.
let mcp: ReturnType<typeof startServer> | null = null;
const answers = new Map<number, (result: { content?: { text?: string }[] }) => void>();
let nextId = 1;

function startServer(command: string, args: string[]) {
  return Bun.spawn([command, ...args], { stdin: "pipe", stdout: "pipe", stderr: "ignore", windowsHide: true });
}

function call(method: string, params: unknown) {
  const id = nextId++;
  mcp!.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  void mcp!.stdin.flush();
  return new Promise<{ content?: { text?: string }[] }>((resolve) => answers.set(id, resolve));
}

async function prompt(args: unknown): Promise<{ behavior?: string }> {
  const [, server, tool] = argAfter("--permission-prompt-tool")!.split("__");
  if (!mcp) {
    const config = JSON.parse(argAfter("--mcp-config")!) as { mcpServers: Record<string, { command: string; args: string[] }> };
    const { command, args: serverArgs } = config.mcpServers[server!]!;
    mcp = startServer(command, serverArgs);
    if (env.STAND_IN_PIDS) writeFileSync(env.STAND_IN_PIDS, JSON.stringify([process.pid, mcp.pid]));
    void (async () => {
      let rest = "";
      const decoder = new TextDecoder();
      for await (const chunk of mcp!.stdout) {
        const lines = (rest + decoder.decode(chunk, { stream: true })).split("\n");
        rest = lines.pop()!;
        for (const line of lines) {
          const message = JSON.parse(line) as { id: number; result?: { content?: { text?: string }[] } };
          answers.get(message.id)?.(message.result ?? {});
        }
      }
      // The server went away: Claude Code takes a prompt tool that fails as a refusal.
      for (const answer of answers.values()) answer({});
    })();
    await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "stand-in", version: "1" } });
  }
  const result = await call("tools/call", { name: tool, arguments: args });
  try {
    return JSON.parse(result.content?.[0]?.text ?? "") as { behavior?: string };
  } catch {
    return {};
  }
}

// Last, so everything above is set up before it runs.
if (role === "sleep") {
  await Bun.sleep(MAX_LIFE_MS);
} else if (role === "leave-orphan") {
  // Starts a process that has cut its ties, names it and exits, so nothing links that process back to the run.
  const orphan = spawn(process.execPath, ["--no-env-file", import.meta.path, "sleep"], { detached: true, stdio: "ignore", windowsHide: true });
  orphan.unref();
  console.log(orphan.pid);
  process.exit(0);
} else {
  await play();
}
