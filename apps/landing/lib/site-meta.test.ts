import assert from "node:assert/strict";
import { test } from "node:test";
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH } from "./og-image";
import { buildMetadata, geoMetadata, requestMetadata, SITE_URL } from "./site-meta";

function imageUrl(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "url" in value) return String((value as { url: unknown }).url);
  return "";
}

function firstImage(images: unknown): { url: string; width?: number; height?: number } {
  const list = Array.isArray(images) ? images : images ? [images] : [];
  const first = list[0];
  if (typeof first === "string") return { url: first };
  if (first && typeof first === "object") {
    const item = first as { url?: unknown; width?: number; height?: number };
    return { url: String(item.url ?? ""), width: item.width, height: item.height };
  }
  return { url: "" };
}

test("main routes emit a 1200x630 og:image and twitter:image with a route-specific title", () => {
  const pages = [
    ["es", "home", "/", /GovOps|Argentina|código abierto/i],
    ["en", "home", "/en", /GovOps|Argentina|Open source/i],
    ["en", "economy", "/economy", /Economy/i],
    ["es", "economy", "/es/economia", /Economía/i],
    ["es", "argentina", "/ar", /Argentina/i],
  ] as const;
  for (const [locale, route, path, title] of pages) {
    const meta = buildMetadata(locale, route);
    const og = firstImage(meta.openGraph?.images);
    const twitter = firstImage(meta.twitter && "images" in meta.twitter ? meta.twitter.images : undefined);
    assert.equal(og.width, OG_IMAGE_WIDTH, path);
    assert.equal(og.height, OG_IMAGE_HEIGHT, path);
    assert.match(og.url, new RegExp(`^${SITE_URL}/og\\?`), path);
    assert.match(og.url, /[?&]title=/, path);
    assert.match(new URL(og.url).searchParams.get("title") ?? "", title, path);
    assert.match(twitter.url, new RegExp(`^${SITE_URL}/og\\?`), path);
    const fallback = Array.isArray(meta.openGraph?.images) ? imageUrl(meta.openGraph.images[1]) : "";
    assert.equal(fallback, `${SITE_URL}/og.png`, path);
  }
});

test("a province and a municipio get their own card title", () => {
  const province = geoMetadata(
    "es",
    "/ar/provincia/buenos-aires",
    {
      name: "Buenos Aires",
      jurisdictionType: "provincia",
      pathPrefix: "/ar/provincia/buenos-aires",
      parents: [{ name: "Argentina" }],
      childCount: 135,
    },
    "provincia",
  );
  const municipio = geoMetadata(
    "en",
    "/ar/municipio/7000-tandil",
    {
      name: "Tandil",
      jurisdictionType: "municipio",
      pathPrefix: "/ar/municipio/7000-tandil",
      parents: [{ name: "Buenos Aires" }, { name: "Argentina" }],
      childCount: 0,
    },
    "municipio",
  );
  const provinceImage = firstImage(province.openGraph?.images);
  const municipioImage = firstImage(municipio.openGraph?.images);
  assert.equal(provinceImage.width, 1200);
  assert.equal(provinceImage.height, 630);
  assert.match(new URL(provinceImage.url).searchParams.get("title") ?? "", /Buenos Aires/);
  assert.match(new URL(municipioImage.url).searchParams.get("title") ?? "", /Tandil/);
  assert.match(String(firstImage(province.twitter && "images" in province.twitter ? province.twitter.images : undefined).url), /\/og\?/);
  assert.equal(province.alternates?.canonical, "/ar/provincia/buenos-aires");
  assert.equal(municipio.alternates?.canonical, "/en/ar/municipio/7000-tandil");
});

test("the tracking page of a request names the request, and a missing one is kept out of the index", () => {
  const found = requestMetadata("es", "ciu-ciutatis", "tan-1", {
    status: "found",
    request: { publicTitle: "Bache en la esquina", publicSummary: "Hay un bache.", institutionName: "Ciutatis" },
  });
  assert.equal(found.alternates?.canonical, "/es/portal/ciu-ciutatis/r/tan-1");
  assert.match(String(found.title), /Bache en la esquina/);
  const missing = requestMetadata("en", "ciu-ciutatis", "tan-1", { status: "missing" });
  assert.equal(missing.alternates?.canonical, "/portal/ciu-ciutatis/r/tan-1");
  assert.deepEqual(missing.robots, { index: false, follow: false });
});
