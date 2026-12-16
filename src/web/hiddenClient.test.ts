import { expect, test } from "bun:test";
import { hideMatch, noteWhy, putBack } from "./hiddenClient";

const answering = (status: number, body: unknown) => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetchFn = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { calls, fetchFn };
};

test("hiding a match posts its id and reason, and answers the snapshot the server sent back", async () => {
  const answer = { source: "demo", snapshot: {}, staleAfter: { days: 14, invalid: null }, hidden: [] };
  const { calls, fetchFn } = answering(200, answer);
  expect(await hideMatch("j1", "marked_closed", fetchFn)).toEqual({ answer } as never);
  expect(calls).toEqual([{ url: "/api/hidden", init: { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"job":"j1","reason":"marked_closed"}' } }]);
});

test("putting a match back deletes it by id, and a refusal is the server's own reason", async () => {
  const { calls, fetchFn } = answering(404, { problem: "That job isn't hidden." });
  expect(await putBack("j/1", fetchFn)).toEqual({ problem: "That job isn't hidden." });
  expect(calls[0]).toEqual({ url: "/api/hidden/j%2F1", init: { method: "DELETE" } });
});

test("saving what didn't work puts it on the hidden job by id, and answers the snapshot the server sent back", async () => {
  const answer = { source: "demo", snapshot: {}, staleAfter: { days: 14, invalid: null }, hidden: [] };
  const { calls, fetchFn } = answering(200, answer);
  expect(await noteWhy("j/1", { choices: ["office_days", "pay_low"], words: "Five days." }, fetchFn)).toEqual({ answer } as never);
  expect(calls).toEqual([
    { url: "/api/hidden/j%2F1/why", init: { method: "PUT", headers: { "Content-Type": "application/json" }, body: '{"choices":["office_days","pay_low"],"words":"Five days."}' } },
  ]);
});

test("no answer says JobSleuth isn't answering", async () => {
  const down = async () => {
    throw new TypeError("Failed to fetch");
  };
  expect(await putBack("j1", down)).toEqual({ problem: "JobSleuth isn't answering. If it has closed, start it again." });
  expect(await hideMatch("j1", "marked_closed", answering(500, "not json").fetchFn)).toEqual({
    problem: "JobSleuth isn't answering. If it has closed, start it again.",
  });
});
