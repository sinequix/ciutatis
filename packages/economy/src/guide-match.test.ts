import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { assist, assistWithModel, assistantSuggestions, type AssistantContext, type AssistantLocale, type AssistantReply, type GuideModel } from "./assistant.js";
import { SERIES, seriesRefIds, type DashboardAction, type DashboardState, type WidgetDraft } from "./dashboard.js";
import { SeriesIndex } from "./pack.js";

/**
 * The published guide reads with the fixed vocabulary. Workers AI stays off:
 * these cases never call a model, and a silent model must leave the same reply.
 */

const packed = JSON.parse(readFileSync(new URL("../snapshots/panel.json", import.meta.url), "utf8"));
const index = new SeriesIndex(packed);
const TODAY = "2026-12-21";
const blank: DashboardState = { version: 1, range: { from: "2023-01-01", to: TODAY }, compare: null, widgets: [] };
const contextOf = (locale: AssistantLocale): AssistantContext => ({
  index,
  state: blank,
  locale,
  today: TODAY,
  extent: { from: "2003-01-02", to: TODAY },
});

const added = (actions: DashboardAction[]): WidgetDraft[] =>
  actions.flatMap((action) => (action.type === "addWidget" ? [action.widget] : action.type === "replaceWidgets" ? action.widgets : []));

function idsOf(reply: AssistantReply): string[] {
  return [...new Set([...added(reply.actions).flatMap((widget) => (widget.series ?? []).flatMap(seriesRefIds)), ...reply.citations.map((item) => item.seriesId)])];
}

function ask(message: string, locale: AssistantLocale = "es"): AssistantReply {
  return assist(contextOf(locale), message);
}

function assertDrew(message: string, locale: AssistantLocale, ids: string[]): AssistantReply {
  const reply = ask(message, locale);
  assert.equal(reply.understood, true, `${locale}: ${message} → ${reply.text}`);
  assert.doesNotMatch(reply.text, /503|modelo está apagado|model is off|Workers AI/i, message);
  const drawn = idsOf(reply);
  for (const id of ids) assert.ok(drawn.includes(id), `${locale}: ${message} drew ${drawn.join(", ") || "(none)"}`);
  return reply;
}

function rangeOf(reply: AssistantReply): { from: string; to: string } | undefined {
  const set = reply.actions.find((action) => action.type === "setRange");
  if (set && set.type === "setRange") return { from: set.from, to: set.to };
  const widget = added(reply.actions).find((item) => item.period);
  if (!widget?.period) return undefined;
  if (typeof widget.period === "string") return { from: widget.period, to: widget.period };
  return widget.period;
}

describe("deterministic guide matching", () => {
  it("reads the headline series in Spanish and English, with a source on the citation", () => {
    const cases: Array<{ es: string; en: string; ids: string[] }> = [
      { es: "¿Cómo está la inflación?", en: "How is inflation?", ids: [SERIES.cpiMonthly] },
      { es: "IPC", en: "CPI", ids: [SERIES.cpi] },
      { es: "¿Cuánto está el dólar?", en: "How much is the dollar?", ids: [SERIES.wholesale] },
      { es: "dólar MEP", en: "MEP dollar", ids: [SERIES.mep] },
      { es: "dólar CCL", en: "CCL dollar", ids: [SERIES.ccl] },
      { es: "brecha", en: "FX gap", ids: [SERIES.retail, SERIES.wholesale] },
      { es: "reservas", en: "reserves", ids: [SERIES.reserves] },
      { es: "BCRA", en: "central bank", ids: [SERIES.reserves] },
      { es: "Banco Central", en: "BCRA", ids: [SERIES.reserves] },
      { es: "riesgo país", en: "country risk", ids: [SERIES.risk] },
      { es: "base monetaria", en: "monetary base", ids: [SERIES.base] },
      { es: "superávit fiscal", en: "fiscal surplus", ids: [SERIES.financial] },
      { es: "déficit", en: "deficit", ids: [SERIES.financial] },
      { es: "superávit", en: "surplus", ids: [SERIES.financial] },
    ];
    for (const item of cases) {
      for (const [locale, message] of [
        ["es", item.es],
        ["en", item.en],
      ] as const) {
        const reply = assertDrew(message, locale, item.ids);
        if (reply.citations.length > 0) {
          for (const citation of reply.citations) {
            assert.ok(citation.publisher.length > 0, `${message}: citation without publisher`);
            assert.equal(typeof citation.value, "number");
            assert.match(citation.period, /^\d{4}-\d{2}-\d{2}$/);
          }
        } else {
          assert.ok(reply.actions.length > 0 || reply.suggestions.length > 0, `${message}: no action and no next step`);
        }
      }
    }
  });

  it("treats bare prices as a choice, in Spanish and in English", () => {
    for (const [locale, message] of [
      ["es", "precios"],
      ["en", "prices"],
    ] as const) {
      const reply = ask(message, locale);
      assert.equal(reply.understood, true, `${locale}: ${message} → ${reply.text}`);
      assert.ok(reply.suggestions.length >= 2, `${message}: ${reply.suggestions.join(" | ")}`);
      assert.equal(added(reply.actions).length, 0, message);
    }
  });

  it("keeps a more specific name ahead of a short synonym", () => {
    assertDrew("compras del BCRA", "es", [SERIES.purchases]);
    assertDrew("BCRA purchases", "en", [SERIES.purchases]);
    assertDrew("trade surplus", "en", [SERIES.exports, SERIES.imports]);
    assertDrew("primary surplus", "en", [SERIES.primary]);
    assertDrew("consumer prices", "en", [SERIES.cpi]);
  });

  it("reads natural date ranges in Spanish and English", () => {
    const lastYear = ask("último año");
    assert.equal(lastYear.understood, true, lastYear.text);
    assert.deepEqual(rangeOf(lastYear), { from: "2025-12-21", to: TODAY });

    const pastYear = ask("el año pasado");
    assert.equal(pastYear.understood, true, pastYear.text);
    assert.deepEqual(rangeOf(pastYear), { from: "2025-01-01", to: "2025-12-31" });

    const year = ask("2024");
    assert.equal(year.understood, true, year.text);
    assert.deepEqual(rangeOf(year), { from: "2024-01-01", to: "2024-12-31" });

    const six = ask("últimos 6 meses");
    assert.equal(six.understood, true, six.text);
    const sixRange = rangeOf(six);
    assert.ok(sixRange, six.text);
    assert.equal(sixRange.to, TODAY);
    assert.ok(sixRange.from >= "2026-06-01" && sixRange.from <= "2026-07-01", sixRange.from);

    const enLast = ask("last year", "en");
    assert.equal(enLast.understood, true, enLast.text);
    assert.deepEqual(rangeOf(enLast), { from: "2025-12-21", to: TODAY });

    const enSix = ask("last 6 months", "en");
    assert.equal(enSix.understood, true, enSix.text);
    assert.equal(rangeOf(enSix)?.to, TODAY);

    const risk = assertDrew("Riesgo país en el último año", "es", [SERIES.risk]);
    const period = added(risk.actions)[0]?.period;
    assert.ok(period === "12m" || (typeof period === "object" && period.from <= "2025-12-22"), JSON.stringify(period));

    const base = assertDrew("Base monetaria en 2024", "es", [SERIES.base]);
    const basePeriod = added(base.actions)[0]?.period;
    assert.ok(
      (typeof basePeriod === "object" && basePeriod.from.startsWith("2024")) || rangeOf(base)?.from === "2024-01-01",
      JSON.stringify({ period: basePeriod, range: rangeOf(base), text: base.text }),
    );
  });

  it("understands every published series title and offers a next step", () => {
    const missing: string[] = [];
    for (const meta of index.list()) {
      if (!index.has(meta.id)) continue;
      const reply = ask(`Agregá ${meta.title}`);
      if (!reply.understood || (idsOf(reply).length === 0 && reply.suggestions.length === 0 && reply.actions.length === 0)) {
        missing.push(meta.title);
      }
    }
    assert.deepEqual(missing, []);
  });

  it("offers headline chips that the vocabulary can answer", () => {
    const es = assistantSuggestions("es");
    const en = assistantSuggestions("en");
    assert.ok(es.some((item) => /inflaci[oó]n/i.test(item)));
    assert.ok(es.some((item) => /d[oó]lar/i.test(item)));
    assert.ok(es.some((item) => /BCRA|reservas/i.test(item)));
    assert.ok(en.some((item) => /inflation/i.test(item)));
    assert.ok(en.some((item) => /dollar/i.test(item)));
    assert.ok(en.some((item) => /BCRA|reserves/i.test(item)));
    for (const item of es) assert.equal(ask(item, "es").understood, true, item);
    for (const item of en) assert.equal(ask(item, "en").understood, true, item);
  });

  it("loads the prices view from the chip", () => {
    const reply = ask("Cargá la vista precios");
    assert.equal(reply.understood, true, reply.text);
    assert.ok(reply.actions.some((action) => action.type === "replaceWidgets"), reply.text);
  });

  it("falls back to the vocabulary when the decision model does not answer", async () => {
    const silent: GuideModel = { decide: async () => null, shape: async () => null };
    const messages: Array<[string, AssistantLocale]> = [
      ["¿Cómo está la inflación?", "es"],
      ["BCRA", "es"],
      ["el año pasado", "es"],
      ["How is inflation?", "en"],
      ["FX gap", "en"],
      ["prices", "en"],
    ];
    for (const [message, locale] of messages) {
      const words = ask(message, locale);
      const { reply, answered } = await assistWithModel(contextOf(locale), message, silent);
      assert.equal(answered, false, message);
      assert.equal(reply.read, "words", message);
      assert.equal(reply.understood, words.understood, message);
      assert.deepEqual(idsOf(reply), idsOf(words), message);
      assert.doesNotMatch(reply.text, /503|modelo está apagado|model is off/i, message);
    }
  });

  it("does not act on text it does not recognise, and still offers chips", () => {
    const reply = ask("contame un chiste");
    assert.equal(reply.understood, false);
    assert.deepEqual(reply.actions, []);
    assert.ok(reply.suggestions.length > 0);
    assert.doesNotMatch(reply.text, /503|modelo está apagado/i);
  });
});
