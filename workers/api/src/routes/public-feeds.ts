import { Hono } from "hono";
import type { AppContext, AppEnv } from "../lib/types.js";
import { publicPortalService } from "../lib/public-portal.js";
import { publicSite } from "../lib/site-url.js";

const FEED_LIMIT = 50;

export const PUBLIC_FEED_HEADERS = {
  "content-type": "application/atom+xml; charset=utf-8",
  "cache-control": "public, max-age=300",
  "access-control-allow-origin": "*",
} as const;

type FeedRequest = {
  publicId: string;
  publicTitle: string;
  publicSummary: string;
  institutionName: string;
  institutionSlug: string;
  category: string;
  publicStatus: string;
  createdAt: string;
  updatedAt: string;
};

export function escapeXml(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function atomDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
}

function latestUpdated(requests: FeedRequest[], fallback: string) {
  return requests[0]?.updatedAt ?? fallback;
}

function requestUrl(site: URL, request: FeedRequest) {
  return new URL(
    `/es/portal/${encodeURIComponent(request.institutionSlug)}/r/${encodeURIComponent(request.publicId.toLowerCase())}`,
    site,
  ).toString();
}

function renderEntry(site: URL, request: FeedRequest) {
  const href = requestUrl(site, request);
  return [
    "  <entry>",
    `    <title>${escapeXml(request.publicTitle)}</title>`,
    `    <id>${escapeXml(href)}</id>`,
    `    <updated>${escapeXml(atomDate(request.updatedAt))}</updated>`,
    `    <published>${escapeXml(atomDate(request.createdAt))}</published>`,
    `    <link rel="alternate" type="text/html" href="${escapeXml(href)}" />`,
    `    <summary>${escapeXml(request.publicSummary)}</summary>`,
    `    <category term="${escapeXml(request.category)}" />`,
    `    <author><name>${escapeXml(request.institutionName)}</name></author>`,
    "  </entry>",
  ].join("\n");
}

export function renderAtomFeed(input: {
  site: URL;
  id: string;
  title: string;
  selfUrl: string;
  alternateUrl: string;
  updated: string;
  requests: FeedRequest[];
}) {
  const entries = input.requests.map((request) => renderEntry(input.site, request)).join("\n");
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<feed xmlns="http://www.w3.org/2005/Atom">',
    `  <title>${escapeXml(input.title)}</title>`,
    `  <id>${escapeXml(input.id)}</id>`,
    `  <updated>${escapeXml(atomDate(input.updated))}</updated>`,
    `  <link rel="self" type="application/atom+xml" href="${escapeXml(input.selfUrl)}" />`,
    `  <link rel="alternate" type="text/html" href="${escapeXml(input.alternateUrl)}" />`,
    ...(entries ? [entries] : []),
    "</feed>",
    "",
  ].join("\n");
}

function atomResponse(c: AppContext, xml: string) {
  return c.body(xml, 200, PUBLIC_FEED_HEADERS);
}

export function publicFeedRoutes() {
  const app = new Hono<AppEnv>();

  app.get("/feeds/requests.xml", async (c) => {
    const portal = publicPortalService(c.get("db"));
    const requests = (await portal.listPublicRequests()).slice(0, FEED_LIMIT) as FeedRequest[];
    const site = publicSite(c.env);
    const selfUrl = new URL("/api/public/feeds/requests.xml", site).toString();
    const xml = renderAtomFeed({
      site,
      id: selfUrl,
      title: "Ciutatis public requests",
      selfUrl,
      alternateUrl: new URL("/es/portal", site).toString(),
      updated: latestUpdated(requests, new Date().toISOString()),
      requests,
    });
    return atomResponse(c, xml);
  });

  app.get("/institutions/:slug/feed.xml", async (c) => {
    const portal = publicPortalService(c.get("db"));
    const slug = c.req.param("slug");
    const institution = await portal.getInstitutionBySlug(slug);
    if (!institution) {
      return c.json({ error: "Institution not found" }, 404, {
        "access-control-allow-origin": "*",
      });
    }
    const requests = (await portal.listPublicRequests({ institutionSlug: slug })).slice(0, FEED_LIMIT) as FeedRequest[];
    const site = publicSite(c.env);
    const selfUrl = new URL(`/api/public/institutions/${encodeURIComponent(slug)}/feed.xml`, site).toString();
    const xml = renderAtomFeed({
      site,
      id: selfUrl,
      title: `${institution.name} public requests`,
      selfUrl,
      alternateUrl: new URL(`/es/portal/${encodeURIComponent(slug)}`, site).toString(),
      updated: latestUpdated(requests, new Date().toISOString()),
      requests,
    });
    return atomResponse(c, xml);
  });

  return app;
}
