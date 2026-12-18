import { afterEach, expect, test } from "bun:test";
import { Hono } from "hono";
import { allowedHostnames, ownPageOnly } from "./ownPage";
import { setEnv } from "./runTestHelpers";

const app = new Hono();
app.use("/api/*", ownPageOnly);
app.get("/api/x", (c) => c.json({ ok: true }));
app.post("/api/x", (c) => c.json({ ok: true }));

let restore = () => {};
afterEach(() => restore());
const allow = (value: string | undefined) => {
  restore = setEnv({ JOBSLEUTH_ALLOWED_HOSTS: value });
};

const get = async (url: string) => (await app.request(url, { headers: { "Sec-Fetch-Site": "same-origin" } })).status;
const post = async (url: string, origin: string, site = "same-origin") =>
  (await app.request(url, { method: "POST", headers: { Origin: origin, "Sec-Fetch-Site": site } })).status;

test("a name in JOBSLEUTH_ALLOWED_HOSTS is answered, for a read and for a change from its own page", async () => {
  allow(" Tailnet-Box.example.ts.net , other.example ");
  expect(await get("http://tailnet-box.example.ts.net/api/x")).toBe(200);
  expect(await post("http://tailnet-box.example.ts.net/api/x", "http://tailnet-box.example.ts.net")).toBe(200);
  expect(await get("https://tailnet-box.example.ts.net/api/x")).toBe(200);
  expect(await post("https://tailnet-box.example.ts.net/api/x", "https://tailnet-box.example.ts.net")).toBe(200);
  expect(await get("http://localhost/api/x")).toBe(200);
});

test("at an allowed name, a change from another page or started by another site is still refused", async () => {
  allow("tailnet-box.example.ts.net, other.example");
  const url = "http://tailnet-box.example.ts.net/api/x";
  for (const origin of ["http://localhost", "https://evil.example", "http://other.example"]) {
    expect(await post(url, origin)).toBe(403);
  }
  expect(await post(url, "http://tailnet-box.example.ts.net", "cross-site")).toBe(403);
});

test("a name not listed is refused", async () => {
  allow("tailnet-box.example.ts.net");
  expect(await get("http://unlisted.example.ts.net/api/x")).toBe(403);
});

test("unset or empty, only this computer's addresses are answered", async () => {
  for (const value of [undefined, "", " , "]) {
    allow(value);
    expect(await get("http://tailnet-box.example.ts.net/api/x")).toBe(403);
    expect(await get("http://localhost/api/x")).toBe(200);
    restore();
  }
});

test("only bare hostnames are taken; one with a port, scheme, path, user or * is ignored and never matches", async () => {
  const entries = ["b.ts.net:443", "https://c.ts.net", "d.ts.net/x", "*", "*.ts.net", "user@e.ts.net"];
  expect(allowedHostnames(["a.ts.net", ...entries].join(", "))).toEqual({ names: ["a.ts.net"], ignored: entries });
  expect(allowedHostnames(undefined)).toEqual({ names: [], ignored: [] });
  allow("b.ts.net:443");
  expect(await get("http://b.ts.net/api/x")).toBe(403);
});
