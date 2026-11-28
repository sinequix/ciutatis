// Telemetry stays off in this Ciutatis build. The type matches the shared
// client so routine and skill events typecheck, and every getter returns
// undefined so those call sites no-op.

import type { TelemetryClient as SharedTelemetryClient } from "@paperclipai/shared/telemetry";

export type TelemetryClient = SharedTelemetryClient;

export function getTelemetryClient(): TelemetryClient | undefined {
  return undefined;
}

export function createTelemetryClient(): TelemetryClient | undefined {
  return undefined;
}

export function initTelemetry(_options: { enabled?: boolean } | undefined): void {
  // Ciutatis: telemetry intentionally disabled; upstream callers no-op here.
}

export function shutdownTelemetry(): Promise<void> {
  return Promise.resolve();
}
