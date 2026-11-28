import path from "node:path";
import { describe, expect, it } from "vitest";
import { createServer } from "node:http";
import {
  isStaticUiAssetPath,
  listenViteHmrServer,
  resolveStaticUiCacheControl,
  resolveViteHmrHost,
  resolveViteHmrPort,
  resolveViteHmrProtocol,
} from "../app.ts";

describe("resolveStaticUiCacheControl", () => {
  const uiRoot = path.resolve("/tmp/ciutatis-ui");
  const indexHtmlPath = path.join(uiRoot, "index.html");

  it("marks index.html as no-cache", () => {
    expect(resolveStaticUiCacheControl(indexHtmlPath, indexHtmlPath)).toBe("no-cache");
  });

  it("marks hashed assets as immutable", () => {
    expect(
      resolveStaticUiCacheControl(path.join(uiRoot, "assets", "index-abc123.js"), indexHtmlPath),
    ).toBe("public, max-age=31536000, immutable");
  });

  it("uses a shorter cache window for non-asset static files", () => {
    expect(
      resolveStaticUiCacheControl(path.join(uiRoot, "site.webmanifest"), indexHtmlPath),
    ).toBe("public, max-age=3600");
  });
});

describe("isStaticUiAssetPath", () => {
  it("matches top-level asset paths", () => {
    expect(isStaticUiAssetPath("/assets")).toBe(true);
    expect(isStaticUiAssetPath("/assets/index-abc123.js")).toBe(true);
  });

  it("ignores non-asset routes", () => {
    expect(isStaticUiAssetPath("/api/assets/123/content")).toBe(false);
    expect(isStaticUiAssetPath("/en")).toBe(false);
  });
});

describe("resolveViteHmrHost", () => {
  it("omits wildcard bind hosts so Vite uses the browser hostname", () => {
    expect(resolveViteHmrHost("0.0.0.0")).toBeUndefined();
    expect(resolveViteHmrHost("::")).toBeUndefined();
  });

  it("uses the browser hostname for loopback while keeping non-loopback concrete hosts", () => {
    expect(resolveViteHmrHost("127.0.0.1")).toBeUndefined();
    expect(resolveViteHmrHost("localhost")).toBeUndefined();
    expect(resolveViteHmrHost("paperclip-dev")).toBe("paperclip-dev");
  });
});

describe("resolveViteHmrProtocol", () => {
  it("selects secure WebSockets for HTTPS branch runtimes", () => {
    expect(resolveViteHmrProtocol("wss")).toBe("wss");
    expect(resolveViteHmrProtocol(undefined)).toBeUndefined();
    expect(() => resolveViteHmrProtocol("https")).toThrow(/ws or wss/);
  });
});

describe("listenViteHmrServer", () => {
  it("binds the dedicated middleware-mode HMR listener to loopback", async () => {
    const server = createServer();
    await listenViteHmrServer(server, 0, "127.0.0.1");

    expect(server.address()).toMatchObject({ address: "127.0.0.1" });

    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });
});
