// Stub telemetry module - telemetry feature intentionally removed from Ciutatis
// This file exists only to satisfy upstream imports

export interface TelemetryClient {
  capture(): void;
  track(_event: string, _properties?: Record<string, unknown>): void;
}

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

