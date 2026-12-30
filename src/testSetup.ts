import { join } from "node:path";
import { standInLookup } from "../fixtures/stand-in-lookup";
import { setLookup } from "./server/localLink";

// Preloaded before every test file (bunfig.toml): whatever the machine has set, a test that starts a run starts the
// stand-ins for Claude Code and the exporter, and only in a folder that test names; and a posting link's host name is
// looked up by the stand-in, which resolves none, so no test reaches the network.
process.env.CLAUDE_PATH = join(import.meta.dir, "../fixtures/stand-in-claude.ts");
process.env.PYTHON_PATH = join(import.meta.dir, "../fixtures/stand-in-exporter.ts");
delete process.env.JOB_SEARCH_DIR;
setLookup(standInLookup);
