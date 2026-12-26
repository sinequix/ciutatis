// When the worker can run an agent. The wake-up and the public portal both ask this rule.
// Run: cd workers/api && pnpm exec vitest run src/lib/hosted-heartbeats.test.ts
import { describe, expect, it } from "vitest";
import { canWakeHostedAgent } from "./hosted-heartbeats.js";

const wakeable = {
  companyStatus: "active",
  agentStatus: "idle",
  adapterType: "cloudflare_workers_ai",
  workersAiEnabled: true,
};

describe("whether the worker can wake an agent", () => {
  it("wakes an agent on Workers AI of an active institution while Workers AI is on", () => {
    expect(canWakeHostedAgent(wakeable)).toBe(true);
    expect(canWakeHostedAgent({ ...wakeable, agentStatus: "running" })).toBe(true);
  });

  it.each([
    ["Workers AI is off", { workersAiEnabled: false }],
    ["the agent runs on another adapter", { adapterType: "process" }],
    ["the agent has no adapter", { adapterType: null }],
    ["the agent is paused", { agentStatus: "paused" }],
    ["the agent is terminated", { agentStatus: "terminated" }],
    ["the agent waits for approval", { agentStatus: "pending_approval" }],
    ["the institution is paused", { companyStatus: "paused" }],
  ])("does not when %s", (_case, change) => {
    expect(canWakeHostedAgent({ ...wakeable, ...change })).toBe(false);
  });
});
