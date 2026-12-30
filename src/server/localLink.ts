import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

// The one owner of which links point at this computer or the home network, so a posting read never fetches them: a
// run's read that the policy allows (runs.ts's judge), JobSleuth's own reads (postingReader.ts) and the link pasted
// into Add a job (app.ts). It is a check before the read, not a guarantee: the reader looks the name up again and
// follows redirects itself, which JobSleuth doesn't see.

export const LOCAL_LINK = "That link points to this computer or your home network, so it wasn't read.";
export const UNCLEAR_LINK = "JobSleuth couldn't tell which website that link is on, so it wasn't read.";

/** Names that are this computer or the home network whatever they resolve to. */
const LOCAL_NAME = /(^|\.)(localhost|local|home\.arpa)$/;
/** How long a lookup may take before the link is let through to the reader, which looks it up again. */
const LOOKUP_MS = 5_000;

/** Every address a host name resolves to. */
export type Lookup = (host: string) => Promise<string[]>;

let resolve: Lookup = async (host) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("lookup timed out")), LOOKUP_MS);
  });
  try {
    return (await Promise.race([lookup(host, { all: true, verbatim: true }), late])).map(({ address }) => address);
  } finally {
    clearTimeout(timer);
  }
};

/** Puts in the resolver localLink uses, and gives back the one it replaced: for tests, which reach no network. */
export function setLookup(next: Lookup): Lookup {
  const previous = resolve;
  resolve = next;
  return previous;
}

/**
 * Whether an IP address is this computer or the home network: IPv4 0/8, 10/8, 100.64/10 (carrier and tailnet
 * addresses), 127/8, 169.254/16, 172.16/12, 192.168/16 and 255.255.255.255; IPv6 `::`, `::1`, fc00::/7 and fe80::/9
 * (link-local and the old site-local); and an IPv4-mapped IPv6 address by its IPv4 one. Anything that isn't an IP
 * address is not.
 */
export function isLocalAddress(address: string): boolean {
  const ip = address.replace(/%.*$/, ""); // a zone, as in fe80::1%eth0
  const v4 = ip.includes(":") ? mappedV4(ip) : isIP(ip) === 4 ? ip.split(".").map(Number) : null;
  if (v4) {
    const [a, b] = v4 as [number, number];
    return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || v4.every((part) => part === 255);
  }
  const bytes = v6Bytes(ip);
  if (!bytes) return false;
  const zeroBefore = (end: number) => bytes.slice(0, end).every((byte) => byte === 0);
  return (zeroBefore(15) && bytes[15]! <= 1) || (bytes[0]! & 0xfe) === 0xfc || (bytes[0] === 0xfe && bytes[1]! >= 0x80);
}

/** The IPv4 address inside an IPv4-mapped IPv6 one (`::ffff:a.b.c.d`, or `::ffff:7f00:1`), as four numbers; else null. */
function mappedV4(ip: string): number[] | null {
  const bytes = v6Bytes(ip);
  return bytes && bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff ? bytes.slice(12) : null;
}

/** An IPv6 address as its 16 bytes, its `::` expanded and a dotted IPv4 tail read as two groups; null if it isn't one. */
function v6Bytes(ip: string): number[] | null {
  if (isIP(ip) !== 6) return null;
  const tail = ip.match(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  const text = tail ? ip.slice(0, -tail[0].length) + [0, 2].map((i) => ((Number(tail[i + 1]) << 8) | Number(tail[i + 2])).toString(16)).join(":") : ip;
  const [head, rest] = text.split("::") as [string, string | undefined];
  const groups = (part: string | undefined) => (part ? part.split(":") : []);
  const missing = 8 - groups(head).length - groups(rest).length;
  const all = rest === undefined ? groups(head) : [...groups(head), ...Array<string>(missing).fill("0"), ...groups(rest)];
  return all.flatMap((group) => {
    const value = parseInt(group, 16);
    return [value >> 8, value & 0xff];
  });
}

/**
 * Why a posting at this link isn't read, or null when it may be: LOCAL_LINK for a host that is this computer or the
 * home network, by its name (localhost, .local, .home.arpa), as an address, or by any address the name resolves to;
 * UNCLEAR_LINK for a link that doesn't parse, or has a backslash or a user name or password in it, which readers can
 * split into a different host from the one this check sees. A name that doesn't resolve is let through: the reader
 * looks it up on the same computer and fails on its own.
 */
export async function localLink(url: string): Promise<string | null> {
  if (url.includes("\\") || !URL.canParse(url)) return UNCLEAR_LINK;
  const parsed = new URL(url);
  if (parsed.username || parsed.password) return UNCLEAR_LINK;
  // The parser already writes 0x7f.1, 2130706433 and 017700000001 as 127.0.0.1, and IPv6 compressed in brackets.
  const host = parsed.hostname.replace(/^\[(.*)\]$/, "$1").replace(/\.$/, "");
  if (LOCAL_NAME.test(host)) return LOCAL_LINK;
  if (isIP(host)) return isLocalAddress(host) ? LOCAL_LINK : null;
  let addresses: string[];
  try {
    addresses = await resolve(host);
  } catch {
    return null;
  }
  return addresses.some(isLocalAddress) ? LOCAL_LINK : null;
}
