// Where the account page may send someone back to, and what it reads from the links in the emails.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/lib/account.test.ts
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { accountCopy, accountError } from "../app/account/copy";
import { accountHref, parseAccountLink, postAccount, returnPathFrom, safeReturnPath, takeAccountLink } from "./account";

const origin = "https://ciutatis.com";
const token = "a".repeat(43);

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  delete (globalThis as { window?: unknown }).window;
});

test("returns to a page of this site, with its query and hash", () => {
  assert.equal(safeReturnPath("/es/economia?vista=deuda#p=1", origin), "/es/economia?vista=deuda#p=1");
  assert.equal(safeReturnPath("/ar/x/../y", origin), "/ar/y");
});

test("never returns to another site, to the API or to the account page itself", () => {
  for (const value of [
    null,
    "",
    "es/economia",
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "/..//evil.example",
    "/.//evil.example",
    "/\t/evil.example",
    "/\n/evil.example",
    "javascript:alert(1)",
    "/api/public/auth/sign-out",
    "/x/../api/health",
    "/account",
    "/es/cuenta/?volver=/x",
    "/en/account",
  ]) {
    assert.equal(safeReturnPath(value, origin), null, JSON.stringify(value));
  }
});

test("the account link carries the page it was clicked on, and the account page reads it back", () => {
  const from = { origin, pathname: "/es/economia", search: "?vista=deuda&a=1", hash: "#p=ñ" };
  const href = accountHref("/es/cuenta", from);
  const url = new URL(href, origin);
  assert.equal(url.pathname, "/es/cuenta");
  assert.equal(returnPathFrom({ origin, search: url.search }), "/es/economia?vista=deuda&a=1#p=%C3%B1");
});

test("the account link stays plain from the home and from itself, and drops a very long hash", () => {
  const at = (pathname: string, hash = "") => accountHref("/es/cuenta", { origin, pathname, search: "", hash });
  assert.equal(at("/"), "/es/cuenta");
  assert.equal(at("/es"), "/es/cuenta");
  assert.equal(at("/es/cuenta"), "/es/cuenta");
  assert.equal(at("/es/economia", `#p=${"x".repeat(5_000)}`), "/es/cuenta?volver=%2Fes%2Feconomia");
});

test("reads the two kinds of link and nothing else", () => {
  assert.deepEqual(parseAccountLink(`#verify=${token}`), { kind: "verify", token });
  assert.deepEqual(parseAccountLink(`#reset=${token}`), { kind: "reset", token });
  for (const hash of ["", "#", "#reset=", "#reset=short", `#other=${token}`, `#reset=${token}&x=1`, `#reset=${token}<`]) {
    assert.equal(parseAccountLink(hash), null, hash);
  }
});

function fakeWindow(pathname: string, hash: string) {
  const location = { pathname, search: "?volver=%2Fexplore", hash };
  const replaced: string[] = [];
  const history = {
    state: null,
    replaceState: (_state: unknown, _title: string, url: string) => {
      replaced.push(url);
      location.hash = "";
    },
  };
  (globalThis as { window?: unknown }).window = { location, history };
  return replaced;
}

test("takes the token out of the address bar and hands it over once", () => {
  const replaced = fakeWindow("/es/cuenta", `#reset=${token}`);
  assert.deepEqual(takeAccountLink(), { kind: "reset", token });
  assert.deepEqual(replaced, ["/es/cuenta?volver=%2Fexplore"]);
  assert.equal(takeAccountLink(), null);
});

test("leaves the hash of the other pages alone", () => {
  const replaced = fakeWindow("/es/economia", `#reset=${token}`);
  assert.equal(takeAccountLink(), null);
  assert.deepEqual(replaced, []);
});

test("an answer that is not ours, and no connection, are a generic error", async () => {
  globalThis.fetch = async () => new Response("<html>", { status: 502 });
  assert.deepEqual(await postAccount("/sign-in", {}), { ok: false, code: "generic", waitMinutes: 1 });
  globalThis.fetch = async () => {
    throw new TypeError("offline");
  };
  assert.deepEqual(await postAccount("/sign-in", {}), { ok: false, code: "generic", waitMinutes: 1 });
});

test("says how long to wait after too many attempts", async () => {
  globalThis.fetch = async () => Response.json({ code: "rate_limited" }, { status: 429, headers: { "retry-after": "601" } });
  const answer = await postAccount("/sign-in", {});
  assert.deepEqual(answer, { ok: false, code: "rate_limited", waitMinutes: 11 });
  assert.match(accountError("es", "rate_limited", 11), /11 minutos/);
  assert.match(accountError("en", "rate_limited", 1), /1 minute\./);
});

test("both languages explain the same errors, and an unknown one is generic", () => {
  assert.deepEqual(Object.keys(accountCopy.es.errors), Object.keys(accountCopy.en.errors));
  assert.equal(accountError("es", "something_new"), accountCopy.es.errors.generic);
});
