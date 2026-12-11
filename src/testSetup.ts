import { join } from "node:path";

// Preloaded before every test file (bunfig.toml): whatever the machine has set, a test that starts a run starts the
// stand-in, and only in a folder that test names.
process.env.CLAUDE_PATH = join(import.meta.dir, "../fixtures/stand-in-claude.ts");
delete process.env.JOB_SEARCH_DIR;
