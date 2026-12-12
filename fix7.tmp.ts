let f = "src/server/permissionPrompt.ts";
let s = await Bun.file(f).text();
const rep = (a: string, b: string) => { if (!s.includes(a)) throw new Error("missing: " + a); s = s.replace(a, b); };
rep(`const RELAY = join(import.meta.dir, "permissionRelay.ts");
/** JobSleuth's own, so Bun doesn't read one out of the job-search folder the relay starts in. */
const BUNFIG = join(import.meta.dir, "../../bunfig.toml");`, `const RELAY = join(import.meta.dir, "permissionRelay.ts");
/**
 * How JobSleuth starts Bun in the job-search folder: with no .env and JobSleuth's own bunfig.toml, since Bun reads both
 * from where it starts, and that folder could otherwise hand a run an API key or have Bun run its code.
 */
export const BUN_IN_FOLDER = ["--no-env-file", \`--config=\${join(import.meta.dir, "../../bunfig.toml")}\`];`);
rep(`/** The relay, started without a shell: no \`.env\` and only JobSleuth's own bunfig.toml. */
function relayCommand(mode: "hook" | "prompt", relay: Relay) {
  return { command: process.execPath, args: ["--no-env-file", \`--config=\${BUNFIG}\`, RELAY, mode, String(relay.port), relay.token] };`, `/** The relay, started without a shell. */
function relayCommand(mode: "hook" | "prompt", relay: Relay) {
  return { command: process.execPath, args: [...BUN_IN_FOLDER, RELAY, mode, String(relay.port), relay.token] };`);
await Bun.write(f, s);
f = "src/server/claudeCommand.ts";
s = await Bun.file(f).text();
rep(`import { promptArgs, type Relay } from "./permissionPrompt";`, `import { BUN_IN_FOLDER, promptArgs, type Relay } from "./permissionPrompt";`);
rep(`  // The stand-in. Bun would otherwise read a .env file out of the job-search folder.
  if (/\.(ts|js|mjs)$/i.test(path)) return [process.execPath, "--no-env-file", path];`, `  // The stand-in, which Bun runs in the job-search folder.
  if (/\.(ts|js|mjs)$/i.test(path)) return [process.execPath, ...BUN_IN_FOLDER, path];`);
await Bun.write(f, s);
