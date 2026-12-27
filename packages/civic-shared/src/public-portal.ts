export const PUBLIC_PORTAL_LOCALES = ["en", "es"] as const;
export type PublicPortalLocale = (typeof PUBLIC_PORTAL_LOCALES)[number];

export const PUBLIC_SUBMISSION_MODES = ["account", "guest", "anonymous"] as const;
export type PublicSubmissionMode = (typeof PUBLIC_SUBMISSION_MODES)[number];

export const PUBLIC_REQUEST_CATEGORIES = [
  "infrastructure",
  "sanitation",
  "mobility",
  "safety",
  "permits",
  "housing",
  "environment",
  "corruption",
  "other",
] as const;
export type PublicRequestCategory = (typeof PUBLIC_REQUEST_CATEGORIES)[number];

export const PUBLIC_REQUEST_STATUSES = [
  "received",
  "triage",
  "routed",
  "in_progress",
  "waiting_on_city",
  "resolved",
  "closed",
] as const;
export type PublicRequestStatus = (typeof PUBLIC_REQUEST_STATUSES)[number];

export const PUBLIC_REQUEST_UPDATE_KINDS = ["system", "citizen_follow_up", "status_change"] as const;
export type PublicRequestUpdateKind = (typeof PUBLIC_REQUEST_UPDATE_KINDS)[number];

/** How an institution takes a public request: an agent that the worker can wake, or a person. */
export const PUBLIC_INTAKE_MODES = ["agent", "human_triage"] as const;
export type PublicIntakeMode = (typeof PUBLIC_INTAKE_MODES)[number];

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const PHONE_RE = /(?:(?:\+|00)\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?){2,5}\d{3,4}\b/g;
const URL_RE = /\bhttps?:\/\/[^\s]+/gi;
const LONG_NUMBER_RE = /\b\d{7,}\b/g;
// The words that introduce a name may open a sentence ("Me llamo…"); the name itself has to be capitalised,
// so "soy vecino del barrio" stays.
const SELF_IDENTIFICATION_RE =
  /\b(?:[Mm]y name is|[Ii] am|[Ii]'m|[Mm]e llamo|[Ss]oy)\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ'-]+(?:\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ'-]+){0,2}/g;
// Number first, as in English: "742 Evergreen Avenue". The Spanish street words are not here: any words may sit
// between the number and the street word, and "desde 2024 y la avenida está rota" is not an address.
const ADDRESS_RE =
  /\b(?:\d{1,5}\s+(?:[A-Za-zÁÉÍÓÚÑáéíóúñ.'-]+\s){0,4}(?:street|st|avenue|ave|road|rd|boulevard|blvd|lane|ln|drive|dr))\b/gi;
const STREET_WORD = "(?:[Cc]alle|CALLE|[Aa]venida|AVENIDA|[Aa]vda|[Aa]v|AV|[Pp]asaje|[Pp]je|[Bb]ulevar|[Bb]oulevard|[Bb]v|[Dd]iagonal)\\.?";
const STREET_NUMBER = "(?:[Nn](?:[°ºo]|ro)\\.?\\s*)?\\d{1,5}\\b";
// Number first in Spanish: "450 de la calle Mitre". Only "de", "de la" or "del" may come between.
const ADDRESS_NUMBER_FIRST_ES_RE = new RegExp(
  `\\b\\d{1,5}\\s+(?:de\\s+la\\s+|de\\s+|del\\s+)?${STREET_WORD}(?:\\s+[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ'-]*){0,3}`,
  "g",
);
// Street first, as in Spanish: "Calle Mitre 450", "Av. 9 de Julio 1234", "Mitre al 400" after the street word.
// A name of up to five words that are capitalised, numbers or connectors.
const ADDRESS_STREET_FIRST_RE = new RegExp(
  `\\b${STREET_WORD}\\s+(?:(?:[A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñ.'-]*|\\d{1,4}|de|del|la|las|los|y|al)\\s+){1,5}${STREET_NUMBER}`,
  "g",
);
// Written without capitals, "calle mitre 450": one or two words and a number of three digits or more, and none of
// the words one that only joins a sentence. So "la calle lleva 3 meses rota" and "la avenida está rota desde 2024"
// stay, and "calle mitre 45" is missed: nothing tells a street name from a verb here.
const ADDRESS_STREET_FIRST_LOWERCASE_RE = new RegExp(
  `\\b${STREET_WORD}\\s+(?:(?!(?:desde|hace|hasta|en|por|para|con|sin|a|el|está|esta|son|tiene|tienen|hay|no|o|que|del|año)\\s)[a-záéíóúñ.'-]+\\s+){1,2}(?:[Nn](?:[°ºo]|ro)\\.?\\s*)?\\d{3,5}\\b`,
  "g",
);

function collapseWhitespace(input: string) {
  return input.replace(/\s+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
}

export function slugifyPublicText(input: string) {
  const normalized = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  return normalized || "city";
}

export function buildInstitutionPortalSlug(name: string, issuePrefix?: string | null) {
  const prefix = issuePrefix?.trim().toLowerCase();
  const base = slugifyPublicText(name);
  return prefix ? `${prefix}-${base}` : base;
}

type Replacement = [RegExp, string];

/** Ways to reach a person. No field of a public request has a use for them. */
const CONTACT_REPLACEMENTS: Replacement[] = [
  [EMAIL_RE, "[email removed]"],
  [PHONE_RE, "[phone removed]"],
  [URL_RE, "[link removed]"],
];

const TEXT_REPLACEMENTS: Replacement[] = [
  ...CONTACT_REPLACEMENTS,
  [ADDRESS_RE, "[address removed]"],
  [ADDRESS_NUMBER_FIRST_ES_RE, "[address removed]"],
  [ADDRESS_STREET_FIRST_RE, "[address removed]"],
  [ADDRESS_STREET_FIRST_LOWERCASE_RE, "[address removed]"],
  [SELF_IDENTIFICATION_RE, "[identity removed]"],
  [LONG_NUMBER_RE, "[number removed]"],
];

/** The copy of a title, a description or a follow-up that the portal shows. */
export function redactPublicText(input: string): { text: string; piiDetected: boolean } {
  return redact(input, TEXT_REPLACEMENTS);
}

/**
 * The copy of the place of a request that the portal shows. The place says where the problem is,
 * so a street address stays. An email, a phone number and a link go.
 */
export function redactPublicPlace(input: string): { text: string; piiDetected: boolean } {
  return redact(input, CONTACT_REPLACEMENTS);
}

function redact(input: string, replacements: Replacement[]): { text: string; piiDetected: boolean } {
  if (!input.trim()) {
    return { text: "", piiDetected: false };
  }

  let result = input;
  let piiDetected = false;

  for (const [pattern, replacement] of replacements) {
    const next = result.replace(pattern, replacement);
    if (next !== result) {
      piiDetected = true;
      result = next;
    }
  }

  return {
    text: collapseWhitespace(result),
    piiDetected,
  };
}

export function buildPublicSummary(input: string, maxLength = 220) {
  const clean = collapseWhitespace(input).replace(/\n+/g, " ");
  if (clean.length <= maxLength) return clean;
  return `${clean.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function derivePublicRequestStatus(issueStatus: string): PublicRequestStatus {
  switch (issueStatus) {
    case "backlog":
      return "received";
    case "todo":
      return "triage";
    case "in_progress":
      return "in_progress";
    case "in_review":
      return "routed";
    case "blocked":
      return "waiting_on_city";
    case "done":
      return "resolved";
    case "cancelled":
      return "closed";
    default:
      return "triage";
  }
}

export function createPublicRequestId(identifier: string | null | undefined, fallbackId: string) {
  if (identifier?.trim()) {
    return identifier.trim().toLowerCase();
  }
  return fallbackId.toLowerCase();
}
