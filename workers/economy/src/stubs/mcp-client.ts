/**
 * Stands in for `@modelcontextprotocol/client`, which `agents` 0.37.1 imports
 * as a required peer and this workspace does not install. This worker connects
 * to no MCP server, so nothing here is ever called: the names only have to
 * exist for the bundle to build. Each one throws if it is used.
 * The Durable Object `EconomyGuide` extends the `Agent` class of that package,
 * and no route of the worker reaches it.
 *
 * `wrangler.toml` points the two import paths at this file. Remove the alias
 * and this file when the peer is added to the workspace.
 */
const unused = (name: string): never => {
  throw new Error(`${name} is not available: this worker ships without an MCP client`);
};

export class Client {
  constructor() {
    unused("Client");
  }
}
export class SSEClientTransport {
  constructor() {
    unused("SSEClientTransport");
  }
}
export class StreamableHTTPClientTransport {
  constructor() {
    unused("StreamableHTTPClientTransport");
  }
}
// `agents` builds one of these when its module loads, so the constructor does nothing.
export class CfWorkerJsonSchemaValidator {
  getValidator(): never {
    return unused("CfWorkerJsonSchemaValidator");
  }
}
export class OAuthError extends Error {}
export class RegistrationRejectedError extends Error {}
export class SdkHttpError extends Error {}
export class UnauthorizedError extends Error {}
export function validateClientMetadataUrl(): never {
  return unused("validateClientMetadataUrl");
}
