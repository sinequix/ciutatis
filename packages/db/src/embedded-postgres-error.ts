export function formatEmbeddedPostgresError(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message;
  if (typeof error === "string" && error.length > 0) return error;
  return "embedded Postgres startup failed";
}

export function createEmbeddedPostgresLogBuffer() {
  const lines: string[] = [];
  return {
    push(message: unknown) {
      const text = typeof message === "string" ? message : formatEmbeddedPostgresError(message);
      lines.push(text);
      if (lines.length > 200) lines.shift();
    },
    text() {
      return lines.join("\n");
    },
  };
}
