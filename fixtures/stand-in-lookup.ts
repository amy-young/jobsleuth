import type { Lookup } from "../src/server/localLink";

// The stand-in for looking up a host name, which src/testSetup.ts puts in for every test: no name resolves, so no test
// reaches the network, and a posting link on a name (all the fixtures' *.example.com ones) is read as before. A test
// that needs a name to resolve puts in its own with setLookup, and puts this one back after.
export const standInLookup: Lookup = async (host) => {
  throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: "ENOTFOUND" });
};
