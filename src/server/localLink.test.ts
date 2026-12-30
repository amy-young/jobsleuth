import { expect, test } from "bun:test";
import { isLocalAddress, LOCAL_LINK, localLink, type Lookup, setLookup, UNCLEAR_LINK } from "./localLink";

// Which posting links point at this computer or the home network. No test looks a name up for real: src/testSetup.ts
// puts in a stand-in that resolves none, and a test that needs a name to resolve puts in its own.

/** Runs `check` with names resolving as `lookup` says, then puts the previous resolver back. */
async function resolving<T>(lookup: Lookup, check: () => Promise<T>): Promise<T> {
  const previous = setLookup(lookup);
  try {
    return await check();
  } finally {
    setLookup(previous);
  }
}
const to = (...addresses: string[]): Lookup => async () => addresses;
const never: Lookup = async (host) => {
  throw new Error(`looked up ${host}`);
};

test("each local address range is local, and the addresses just outside it are not", () => {
  const local = [
    "0.0.0.0", "0.255.255.255", // 0/8
    "10.0.0.1", "10.255.255.255", // 10/8
    "100.64.0.1", "100.127.255.255", // 100.64/10, carrier and tailnet addresses
    "127.0.0.1", "127.255.255.254", // loopback
    "169.254.0.1", "169.254.169.254", // link-local
    "172.16.0.1", "172.31.255.255", // 172.16/12
    "192.168.0.1", "192.168.255.255", // 192.168/16
    "255.255.255.255",
    "::", "::1",
    "fc00::1", "fd12:3456:789a::1", // fc00::/7
    "fe80::1", "fe80::1%eth0", "febf::1", "fec0::1", // link-local, and the old site-local
    "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:192.168.1.20", "::ffff:a9fe:a9fe", // IPv4-mapped
  ];
  const outside = [
    "203.0.113.10", "9.255.255.255", "11.0.0.0",
    "100.63.255.255", "100.128.0.0",
    "126.255.255.255", "128.0.0.0",
    "169.253.255.255", "169.255.0.0",
    "172.15.255.255", "172.32.0.0",
    "192.167.255.255", "192.169.0.0",
    "255.255.255.254",
    "2001:4860:4860::8888", "::2", "fbff::1", "fe00::1", "fe7f::1", "ff02::1",
    "::ffff:8.8.8.8", "::ffff:cb00:710a",
    "localhost", "", "not an address",
  ];
  expect(local.filter((address) => !isLocalAddress(address))).toEqual([]);
  expect(outside.filter(isLocalAddress)).toEqual([]);
});

test("a link to this computer by its name, or to a local address however it is written, is refused without a lookup", async () => {
  const links = [
    "http://localhost:5173/",
    "http://LOCALHOST./",
    "http://app.localhost/",
    "http://nas.local/",
    "http://printer.home.arpa/",
    "http://127.0.0.1:8080/",
    "http://0x7f.1/", // the parser writes each of these as 127.0.0.1
    "http://2130706433/",
    "http://017700000001/",
    "http://127.1/",
    "http://10.0.0.5/jobs",
    "http://192.168.1.10/job",
    "http://169.254.169.254/latest/",
    "https://100.101.102.103/",
    "http://[::1]:8080/",
    "http://[::ffff:127.0.0.1]/",
    "http://[fe80::1]/",
    "http://[fd00::5]/",
  ];
  const refused = await resolving(never, () => Promise.all(links.map(localLink)));
  expect(refused).toEqual(links.map(() => LOCAL_LINK));
  expect(await resolving(never, () => localLink("https://203.0.113.10/jobs/1"))).toBeNull();
  expect(await resolving(never, () => localLink("https://[2001:4860:4860::8888]/jobs/1"))).toBeNull();
});

test("a name is judged by every address it resolves to: one local address is enough to refuse it", async () => {
  const link = "https://careers.example.com/fernhollow/jobs/4821";
  expect(await resolving(to("203.0.113.10"), () => localLink(link))).toBeNull();
  expect(await resolving(to("203.0.113.10", "2001:4860:4860::8888"), () => localLink(link))).toBeNull();
  expect(await resolving(to("192.168.1.20"), () => localLink(link))).toBe(LOCAL_LINK);
  expect(await resolving(to("100.101.102.103"), () => localLink("https://nas.tail1234.ts.net/"))).toBe(LOCAL_LINK); // a tailnet name
  expect(await resolving(to("203.0.113.10", "10.0.0.7"), () => localLink(link))).toBe(LOCAL_LINK);
  expect(await resolving(to("::1"), () => localLink(link))).toBe(LOCAL_LINK);
  expect(await resolving(to("::ffff:127.0.0.1"), () => localLink(link))).toBe(LOCAL_LINK);
  // The name is looked up as the reader would, without the trailing dot.
  const asked: string[] = [];
  await resolving(async (host) => (asked.push(host), ["203.0.113.10"]), () => localLink("https://Careers.Example.com./jobs"));
  expect(asked).toEqual(["careers.example.com"]);
});

test("a name that doesn't resolve is left to the reader, which fails on its own", async () => {
  expect(await localLink("https://careers.example.com/fernhollow/jobs/4821")).toBeNull(); // the stand-in resolves nothing
});

test("a link readers could split into another host, or one that doesn't parse, is refused as unclear", async () => {
  const links = ["http://user@jobs.example.com/", "http://user:secret@jobs.example.com/", "http://jobs.example.com\\@127.0.0.1/", "http://[::1/"];
  expect(await resolving(never, () => Promise.all(links.map(localLink)))).toEqual(links.map(() => UNCLEAR_LINK));
});
