import { readdirSync, readFileSync } from "node:fs";
import { dlopen, FFIType } from "bun:ffi";

// Which processes belong to a run, and how they all end with it. A run's keeper (runKeeper.ts) calls adoptTree before it
// starts anything; from then on every process started beneath it, however indirectly, is its own to end.

/** Makes everything this process starts end with it. Throws when this system refuses: a run that can't be stopped must not start. */
export function adoptTree(): void {
  if (process.platform === "win32") adoptOnWindows();
  if (process.platform === "linux") adoptOnLinux();
}

/**
 * Ends everything this process started. On Windows that happens by itself as this process exits (see adoptOnWindows),
 * so there is nothing to do; elsewhere it kills every descendant, looking again until there are none.
 */
export async function endTree(): Promise<void> {
  if (process.platform === "win32") return;
  for (let pids = descendants(); pids.length > 0; pids = descendants()) {
    for (const pid of pids) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // It ended by itself first.
      }
    }
    await Bun.sleep(30);
  }
}

/**
 * Puts this process in a job object that kills its members when its last handle closes. Children join the job by
 * themselves and cannot leave it, and Windows closes the handle however this process ends, so it is never closed here.
 */
function adoptOnWindows(): void {
  const { symbols: kernel32 } = dlopen("kernel32.dll", {
    CreateJobObjectW: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.u64 },
    SetInformationJobObject: { args: [FFIType.u64, FFIType.i32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 },
    GetCurrentProcess: { args: [], returns: FFIType.u64 },
    AssignProcessToJobObject: { args: [FFIType.u64, FFIType.u64], returns: FFIType.i32 },
  });
  const EXTENDED_LIMIT_INFORMATION = 9;
  const KILL_ON_JOB_CLOSE = 0x2000;
  const limits = new Uint8Array(144); // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, with LimitFlags at byte 16
  new DataView(limits.buffer).setUint32(16, KILL_ON_JOB_CLOSE, true);

  const job = kernel32.CreateJobObjectW(null, null);
  if (!job) throw new Error("CreateJobObject failed");
  if (!kernel32.SetInformationJobObject(job, EXTENDED_LIMIT_INFORMATION, limits, limits.length)) throw new Error("SetInformationJobObject failed");
  if (!kernel32.AssignProcessToJobObject(job, kernel32.GetCurrentProcess())) throw new Error("AssignProcessToJobObject failed");
}

/** Makes this process a child subreaper: a descendant whose parent ends becomes its child, so none drops out of sight. */
function adoptOnLinux(): void {
  const { symbols: libc } = dlopen("libc.so.6", {
    prctl: { args: [FFIType.i32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64], returns: FFIType.i32 },
  });
  const PR_SET_CHILD_SUBREAPER = 36;
  if (libc.prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) !== 0) throw new Error("prctl failed");
}

/** The ids of every living process below this one. */
function descendants(): number[] {
  const childrenOf = new Map<number, number[]>();
  for (const { pid, ppid } of livingProcesses()) childrenOf.set(ppid, [...(childrenOf.get(ppid) ?? []), pid]);
  const found: number[] = [];
  const parents = [process.pid];
  for (let parent = parents.pop(); parent !== undefined; parent = parents.pop()) {
    const children = childrenOf.get(parent) ?? [];
    found.push(...children);
    parents.push(...children);
  }
  return found;
}

/** Every process that is not a zombie (state Z: already dead, not yet collected). */
function livingProcesses(): { pid: number; ppid: number }[] {
  const all = process.platform === "linux" ? fromProc() : fromPs();
  return all.filter((p) => !p.state.startsWith("Z"));
}

function fromProc(): { pid: number; ppid: number; state: string }[] {
  return readdirSync("/proc").flatMap((name) => {
    if (!/^\d+$/.test(name)) return [];
    try {
      // "pid (name) state ppid ...", and the name may itself hold spaces and brackets.
      const stat = readFileSync(`/proc/${name}/stat`, "utf8");
      const [state, ppid] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      return [{ pid: Number(name), ppid: Number(ppid), state: state! }];
    } catch {
      return []; // it ended while the list was being read
    }
  });
}

function fromPs(): { pid: number; ppid: number; state: string }[] {
  const ps = Bun.spawnSync(["ps", "-A", "-o", "pid=,ppid=,stat="]);
  return ps.stdout
    .toString()
    .split("\n")
    .flatMap((line) => {
      const [pid, ppid, state] = line.trim().split(/\s+/);
      // ps lists itself, a child of this process that has already ended.
      return state && Number(pid) !== ps.pid ? [{ pid: Number(pid), ppid: Number(ppid), state }] : [];
    });
}
