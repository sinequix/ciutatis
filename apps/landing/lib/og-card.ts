import { createElement } from "react";
import { ImageResponse } from "next/og";
import {
  OG_IMAGE_CACHE_CONTROL,
  OG_IMAGE_HEIGHT,
  OG_IMAGE_WIDTH,
  ogCardFromSearch,
  ogFallbackRedirect,
  ogSvgResponse,
  wrapOgLines,
  type OgCard,
} from "./og-image";

function ogCardElement(card: OgCard) {
  const titleLines = wrapOgLines(card.title, 28, 3);
  const subtitleLines = wrapOgLines(card.subtitle, 52, 3);
  return createElement(
    "div",
    {
      style: {
        display: "flex",
        width: "100%",
        height: "100%",
        background: "#fdfcfb",
        color: "#1c1917",
        position: "relative",
      },
    },
    createElement("div", {
      style: { position: "absolute", left: 0, top: 0, width: 18, height: "100%", background: "#b39b56" },
    }),
    createElement("div", {
      style: { position: "absolute", left: 18, top: 0, right: 0, height: 10, background: "#e2dabc" },
    }),
    createElement(
      "div",
      {
        style: {
          display: "flex",
          flexDirection: "column",
          padding: "72px 88px 56px",
          width: "100%",
          height: "100%",
        },
      },
      createElement(
        "div",
        { style: { color: "#b39b56", fontSize: 22, fontWeight: 600, letterSpacing: 3 } },
        "CIUTATIS",
      ),
      createElement("div", { style: { color: "#78716c", fontSize: 22, marginTop: 18 } }, card.kicker),
      createElement(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            marginTop: 48,
            fontSize: 56,
            lineHeight: 1.15,
            fontFamily: "Georgia, Times New Roman, serif",
          },
        },
        ...titleLines.map((line) => createElement("div", { key: line }, line)),
      ),
      createElement(
        "div",
        {
          style: {
            display: "flex",
            flexDirection: "column",
            marginTop: 28,
            color: "#57534e",
            fontSize: 26,
            lineHeight: 1.35,
          },
        },
        ...subtitleLines.map((line) => createElement("div", { key: line }, line)),
      ),
      createElement(
        "div",
        {
          style: {
            display: "flex",
            justifyContent: "space-between",
            marginTop: "auto",
            color: "#78716c",
            fontSize: 22,
          },
        },
        createElement("div", null, card.path),
        createElement("div", null, "ciutatis.com"),
      ),
    ),
  );
}

export async function ogPngResponse(card: OgCard): Promise<Response> {
  const image = new ImageResponse(ogCardElement(card), {
    width: OG_IMAGE_WIDTH,
    height: OG_IMAGE_HEIGHT,
  });
  const body = await image.arrayBuffer();
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": OG_IMAGE_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function handleOgRequest(url: URL): Promise<Response> {
  if (url.searchParams.get("format") === "svg") return ogSvgResponse(url);
  try {
    return await ogPngResponse(ogCardFromSearch(url.searchParams));
  } catch {
    return ogFallbackRedirect();
  }
}
