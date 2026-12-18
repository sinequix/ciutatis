/**
 * Dated reference points for the timeline. Each one is a date of public
 * record: a change of president or a change of exchange regime. The panel
 * draws them as ticks and the guide accepts them as dates. They say when
 * something happened, not what it caused.
 */

export interface Milestone {
  id: string;
  date: string;
  kind: "term" | "fx";
  es: string;
  en: string;
}

export const MILESTONES: Milestone[] = [
  { id: "term.de-la-rua", date: "1999-12-10", kind: "term", es: "Asume De la Rúa", en: "De la Rúa takes office" },
  { id: "fx.convertibility-end", date: "2002-01-06", kind: "fx", es: "Fin de la convertibilidad", en: "End of convertibility" },
  { id: "term.kirchner", date: "2003-05-25", kind: "term", es: "Asume Kirchner", en: "Kirchner takes office" },
  { id: "term.cfk", date: "2007-12-10", kind: "term", es: "Asume Fernández de Kirchner", en: "Fernández de Kirchner takes office" },
  { id: "fx.controls-2011", date: "2011-10-31", kind: "fx", es: "Controles cambiarios", en: "Exchange controls" },
  { id: "term.macri", date: "2015-12-10", kind: "term", es: "Asume Macri", en: "Macri takes office" },
  { id: "fx.controls-lifted-2015", date: "2015-12-17", kind: "fx", es: "Salida de los controles", en: "Controls lifted" },
  { id: "fx.controls-2019", date: "2019-09-01", kind: "fx", es: "Vuelven los controles", en: "Controls return" },
  { id: "term.fernandez", date: "2019-12-10", kind: "term", es: "Asume Fernández", en: "Fernández takes office" },
  { id: "term.milei", date: "2023-12-10", kind: "term", es: "Asume Milei", en: "Milei takes office" },
  { id: "fx.devaluation-2023", date: "2023-12-13", kind: "fx", es: "Salto del tipo de cambio oficial", en: "Official exchange-rate jump" },
  { id: "fx.bands-2025", date: "2025-04-14", kind: "fx", es: "Bandas cambiarias", en: "Exchange-rate bands" },
];

/** Presidential terms the guide accepts by name. An open term ends at the last date the panel has. */
export const TERMS: Array<{ keys: string[]; from: string; to: string | null }> = [
  { keys: ["menem"], from: "1989-07-08", to: "1999-12-10" },
  { keys: ["de la rua"], from: "1999-12-10", to: "2001-12-21" },
  { keys: ["duhalde"], from: "2002-01-02", to: "2003-05-25" },
  { keys: ["nestor kirchner", "nestor", "kirchner"], from: "2003-05-25", to: "2007-12-10" },
  { keys: ["cristina fernandez de kirchner", "fernandez de kirchner", "cristina kirchner", "cristina", "cfk"], from: "2007-12-10", to: "2015-12-10" },
  { keys: ["macri"], from: "2015-12-10", to: "2019-12-10" },
  { keys: ["alberto fernandez", "alberto", "fernandez"], from: "2019-12-10", to: "2023-12-10" },
  { keys: ["milei"], from: "2023-12-10", to: null },
];
