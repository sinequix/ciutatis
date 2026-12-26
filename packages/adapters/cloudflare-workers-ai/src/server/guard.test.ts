import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { execute } from "./execute.js";
import { testEnvironment } from "./test.js";

describe("Workers AI kill switch", () => {
  it("does not call ai/run from execute while the flag is off", async () => {
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response("{}", { status: 500 });
    }) as typeof fetch;
    try {
      const result = await execute({
        runId: "run_1",
        agent: {
          id: "agent_1",
          companyId: "company_1",
          name: "Agent",
          adapterType: "cloudflare_workers_ai",
          adapterConfig: {},
        },
        runtime: {
          sessionId: null,
          sessionParams: null,
          sessionDisplayId: null,
          taskKey: null,
        },
        config: {
          model: "@cf/openai/gpt-oss-20b",
          env: {
            CLOUDFLARE_ACCOUNT_ID: "acct",
            CLOUDFLARE_API_TOKEN: "token",
          },
        },
        context: {},
        onLog: async () => {},
      });
      assert.equal(result.errorCode, "cloudflare_workers_ai_disabled");
      assert.deepEqual(calls, []);
    } finally {
      globalThis.fetch = original;
    }
  });

  it("does not call ai/run from the environment probe while the flag is off", async () => {
    const calls: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response("{}", { status: 500 });
    }) as typeof fetch;
    try {
      const result = await testEnvironment({
        companyId: "company_1",
        adapterType: "cloudflare_workers_ai",
        config: {
          env: {
            CLOUDFLARE_ACCOUNT_ID: "acct",
            CLOUDFLARE_API_TOKEN: "token",
            CLOUDFLARE_WORKERS_AI_ENABLED: "false",
          },
        },
      });
      assert.equal(result.status, "fail");
      assert.equal(result.checks[0]?.code, "cloudflare_workers_ai_disabled");
      assert.deepEqual(calls, []);
    } finally {
      globalThis.fetch = original;
    }
  });
});
