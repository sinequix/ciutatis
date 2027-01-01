// Where the account page may send someone back to, and what it reads from the links in the emails.
// Run: cd packages/economy && pnpm exec tsx --test ../../apps/landing/lib/account.test.ts
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { accountCopy, accountError } from "../app/account/copy";
import { accountHref, fetchDeletePreview, parseAccountLink, passwordRefused, postAccount, returnPathFrom, safeReturnPath, takeAccountLink } from "./account";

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

test("reads what an account leaves behind, and says nothing when the worker did not", async () => {
  const asked: string[] = [];
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return Response.json({ allowed: true, reason: null, requests: 3, openRequests: 2, contributions: 1 });
  };
  assert.deepEqual(await fetchDeletePreview(), { allowed: true, reason: null, requests: 3, openRequests: 2, contributions: 1 });
  assert.deepEqual(asked, ["/api/public/auth/delete-account"]);
  // An older worker, or one that answers something else: the counts are never a guess.
  globalThis.fetch = async () => Response.json({ allowed: false, reason: "operator", requests: "3", openRequests: -1 });
  assert.deepEqual(await fetchDeletePreview(), { allowed: false, reason: "operator", requests: 0, openRequests: 0, contributions: 0 });
  globalThis.fetch = async () => Response.json({ requests: 1 });
  assert.equal(await fetchDeletePreview(), null);
  globalThis.fetch = async () => Response.json({ code: "signed_out" }, { status: 401 });
  assert.equal(await fetchDeletePreview(), null);
});

test("only the answer that the password was wrong has it typed again", async () => {
  const answered = async (code: string, status: number) => {
    globalThis.fetch = async () => Response.json({ code }, { status });
    return postAccount("/delete-account", { password: "x" });
  };
  assert.equal(passwordRefused(await answered("invalid_credentials", 400)), true);
  // The password was right, or nobody looked at it: the person tries again with what they typed.
  for (const [code, status] of [
    ["rate_limited", 429],
    ["needs_admin", 409],
    ["subscription_open", 409],
    ["payment_confirming", 409],
    ["economy_unavailable", 503],
    ["storage_unavailable", 503],
    ["failed", 500],
  ] as const) {
    assert.equal(passwordRefused(await answered(code, status)), false, code);
  }
  assert.equal(passwordRefused({ ok: false, code: "generic", waitMinutes: 1 }), false);
  assert.equal(passwordRefused({ ok: true, data: {} }), false);
});

test("both languages explain the same errors, and an unknown one is generic", () => {
  assert.deepEqual(Object.keys(accountCopy.es.errors), Object.keys(accountCopy.en.errors));
  assert.deepEqual(Object.keys(accountCopy.es.deleteAccount.errors), Object.keys(accountCopy.en.deleteAccount.errors));
  assert.equal(accountError("es", "something_new"), accountCopy.es.errors.generic);
});
