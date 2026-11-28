import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    name: "paperclipai",
    environment: "node",
    exclude: ["**/node_modules/**", "**/dist/**", "src/__tests__/worktree.test.ts"],
    hookTimeout: 30_000,
    teardownTimeout: 30_000,
  },
});
