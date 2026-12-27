import { handleOgRequest } from "../../../lib/og-card";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return handleOgRequest(new URL(request.url));
}
