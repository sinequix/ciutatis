"use client";

import { useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileText,
  Scale,
  UploadCloud,
} from "lucide-react";
import type { Locale } from "../../lib/routes";
import { CollaborateCountryNotice } from "../components/CountryCoverage";
import { countryFromSearch, type Country } from "../../lib/countries";
import { copy } from "./copy";
import { Hero } from "./shared";

type CollaborateExtraction = { type: string; text: string; attributes?: Record<string, unknown> };
type CollaborateDocument = {
  id: string;
  title: string;
  classification?: { label: string; confidence: number } | null;
  extractions?: CollaborateExtraction[];
};
type CollaboratePossibleDuplicate = { documentId: string; title: string; score: number };
type CollaborateResult = {
  status?: "duplicate" | "ingested" | "failed" | "pending_review";
  mode?: "manual_review";
  submissionId?: string;
  contentHash?: string;
  document?: CollaborateDocument | null;
  possibleDuplicates?: CollaboratePossibleDuplicate[];
  error?: string;
};

const COLLABORATE_MAX_BYTES = 10 * 1024 * 1024;

export default function CollaborateView({ locale }: { locale: Locale }) {
  const t = copy[locale].collaborate;
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CollaborateResult | null>(null);
  const [proposedCountry, setProposedCountry] = useState<Country | null>(null);

  useEffect(() => {
    setProposedCountry(countryFromSearch(window.location.search));
  }, []);

  async function upload(file: File) {
    setError(null);
    setResult(null);
    if (file.size === 0) {
      setError(t.errors.empty);
      return;
    }
    if (file.size > COLLABORATE_MAX_BYTES) {
      setError(t.errors.tooLarge);
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file, file.name);
      const response = await fetch("/api/public/collaborate", { method: "POST", body: form });
      const payload = (await response.json().catch(() => null)) as (CollaborateResult & { error?: string }) | null;
      if (!response.ok) {
        if (response.status === 503) setError(t.errors.unconfigured);
        else if (response.status === 429) setError(t.errors.rateLimited);
        else if (response.status === 413) setError(t.errors.tooLarge);
        else if (response.status === 415) setError(t.errors.type);
        else setError(payload?.error ?? t.errors.generic);
        return;
      }
      if (!payload || payload.status === "failed") {
        setError(payload?.error ?? t.errors.generic);
        return;
      }
      if (response.status === 202 || payload.mode === "manual_review") {
        setResult({ ...payload, status: "pending_review", mode: "manual_review" });
        return;
      }
      setResult(payload);
    } catch {
      setError(t.errors.generic);
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="space-y-12">
      <Hero
        eyebrow={t.eyebrow}
        title={t.title}
        subtitle={t.subtitle}
        icon={<UploadCloud className="h-3.5 w-3.5 text-[var(--accent)]" />}
      />

      {proposedCountry ? <CollaborateCountryNotice locale={locale} country={proposedCountry} /> : null}

      <div className="grid gap-8 lg:grid-cols-3">
        {t.steps.map((step, index) => (
          <article key={step.title} className="service-card">
            <p className="mb-6 text-xs font-semibold uppercase tracking-[0.15em] text-[var(--muted)]">{`0${index + 1}`}</p>
            {index === 0 ? <UploadCloud className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            {index === 1 ? <Scale className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            {index === 2 ? <FileText className="mb-4 h-6 w-6 text-[var(--ink)] opacity-80" /> : null}
            <h2 className="text-xl font-medium text-[var(--ink)] font-serif">{step.title}</h2>
            <p className="mt-3 text-sm leading-relaxed text-[var(--muted-strong)]">{step.body}</p>
          </article>
        ))}
      </div>

      {result ? (
        <CollaborateResultView locale={locale} result={result} onReset={() => setResult(null)} />
      ) : (
        <div className="mx-auto w-full max-w-2xl">
          <label
            onDragOver={(event) => {
              event.preventDefault();
              if (!uploading) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              const file = event.dataTransfer.files?.[0];
              if (file && !uploading) void upload(file);
            }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 py-16 text-center transition-colors ${
              dragging
                ? "border-[var(--accent)] bg-[var(--accent)]/5"
                : "border-[var(--border-strong)] bg-white/40 hover:border-[var(--accent)]"
            } ${uploading ? "pointer-events-none opacity-70" : ""}`}
          >
            <input
              type="file"
              className="sr-only"
              accept=".pdf,.csv,.xlsx,.xls,.txt,.md,.json,application/pdf,text/csv,text/plain"
              disabled={uploading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
                event.target.value = "";
              }}
            />
            <UploadCloud className="h-10 w-10 text-[var(--accent)]" />
            {uploading ? (
              <p className="text-sm font-medium text-[var(--muted-strong)]">{t.uploading}</p>
            ) : (
              <>
                <p className="text-base font-medium text-[var(--ink)] font-serif">{t.dropTitle}</p>
                <p className="text-sm text-[var(--muted-strong)]">{t.dropBody}</p>
                <span className="hero-button-solid mt-2">{t.choose}</span>
                <p className="mt-2 text-xs uppercase tracking-[0.12em] text-[var(--muted)]">{t.dropHint}</p>
              </>
            )}
          </label>

          {error ? (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-[var(--border-strong)] bg-white/60 px-4 py-3 text-sm text-[var(--ink)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" />
              <span>{error}</span>
            </div>
          ) : null}

          <p className="mt-6 text-center text-xs leading-relaxed text-[var(--muted-strong)]">{t.bucketNote}</p>
        </div>
      )}
    </section>
  );
}

function CollaborateResultView({
  locale,
  result,
  onReset,
}: {
  locale: Locale;
  result: CollaborateResult;
  onReset: () => void;
}) {
  const t = copy[locale].collaborate.result;
  const isDuplicate = result.status === "duplicate";
  const isPending = result.mode === "manual_review" || result.status === "pending_review";
  const document = result.document ?? null;
  const extractions = (document?.extractions ?? []).slice(0, 12);
  const duplicates = result.possibleDuplicates ?? [];

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6">
      <div className="rounded-2xl border border-[var(--border-strong)] bg-white/60 p-6">
        <div className="mb-3 flex items-center gap-2">
          {isDuplicate ? (
            <Scale className="h-5 w-5 text-[var(--accent)]" />
          ) : (
            <CheckCircle2 className="h-5 w-5 text-[var(--success)]" />
          )}
          <h2 className="text-lg font-medium text-[var(--ink)] font-serif">
            {isPending ? t.pendingTitle : isDuplicate ? t.duplicateTitle : t.newTitle}
          </h2>
        </div>
        <p className="text-sm leading-relaxed text-[var(--muted-strong)]">
          {isPending ? t.pendingBody : isDuplicate ? t.duplicateBody : t.newBody}
        </p>

        {document ? (
          <div className="mt-5 space-y-4 border-t border-[var(--border)] pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--muted-strong)]" />
              <span className="text-sm font-medium text-[var(--ink)]">{document.title}</span>
              {document.classification ? (
                <span className="rounded-full border border-[var(--border-strong)] bg-white/70 px-3 py-0.5 text-xs text-[var(--muted-strong)]">
                  {t.classificationLabel}: {document.classification.label}
                </span>
              ) : null}
            </div>

            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">{t.extractionsLabel}</p>
              {extractions.length ? (
                <ul className="flex flex-wrap gap-2">
                  {extractions.map((item, index) => (
                    <li
                      key={`${item.type}-${index}`}
                      className="rounded-lg border border-[var(--border)] bg-white/50 px-3 py-1 text-xs text-[var(--ink)]"
                    >
                      <span className="text-[var(--muted-strong)]">{item.type}:</span> {item.text}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--muted-strong)]">{t.noExtractions}</p>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {duplicates.length ? (
        <div className="rounded-2xl border border-[var(--border)] bg-white/40 p-6">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-[var(--muted)]">{t.possibleDuplicatesLabel}</p>
          <ul className="space-y-2">
            {duplicates.map((item) => (
              <li key={item.documentId} className="flex items-center justify-between gap-3 text-sm text-[var(--ink)]">
                <span className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-[var(--muted-strong)]" />
                  {item.title}
                </span>
                <span className="text-xs text-[var(--muted)]">{Math.round(item.score * 100)}%</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="flex justify-center">
        <button type="button" className="ghost-button" onClick={onReset}>
          {t.another}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
