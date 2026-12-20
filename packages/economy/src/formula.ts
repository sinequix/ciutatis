import { leastSquares } from "./analysis.js";
import { combineLag, indexAtOrBefore, type Column, type Points } from "./transform.js";
import type { Frequency } from "./types.js";

/**
 * Arithmetic a reader writes over published series: `([a] - [b]) / [c] * 100`,
 * `ma([a], 12)`, `[a] / lag([a], 12)`. A series is its id between square
 * brackets. Nothing here is stored and nothing is evaluated as code: the text
 * is parsed into a small tree and the tree is walked.
 */

export const MAX_FORMULA_CHARS = 400;
export const MAX_FORMULA_SERIES = 6;
const MAX_NODES = 64;
/** Longest window a function takes, in periods: six years of sessions, so "su promedio de dos años" of a daily series can be written. */
export const MAX_PERIODS = 1500;

type Operator = "+" | "-" | "*" | "/" | "^";

export type FormulaNode =
  | { type: "number"; value: number }
  | { type: "series"; id: string }
  | { type: "negate"; of: FormulaNode }
  | { type: "binary"; op: Operator; left: FormulaNode; right: FormulaNode }
  | { type: "call"; name: FormulaFunction; args: FormulaNode[] };

/**
 * What each function reads. `periods` counts observations of the calendar the
 * formula is evaluated on: months for monthly series, sessions for daily ones.
 */
export const FORMULA_FUNCTIONS = {
  /** Mean of the last n periods. */
  ma: { args: 2, periods: true },
  /** Sum of the last n periods. */
  sum: { args: 2, periods: true },
  /** The value n periods back. */
  lag: { args: 2, periods: true },
  /** Percent change from n periods back. */
  change: { args: 2, periods: true },
  /** Percent change from a year back. */
  yoy: { args: 1, periods: false },
  /** Percent change from the period before. */
  pct: { args: 1, periods: false },
  /** Difference with the period before. */
  diff: { args: 1, periods: false },
  /** Running total from the first period. */
  cumsum: { args: 1, periods: false },
  /** The highest value from the first period to this one: the all-time high as it stood at each date. */
  cummax: { args: 1, periods: false },
  /** The lowest value from the first period to this one. */
  cummin: { args: 1, periods: false },
  /** 100 at the first period. */
  index: { args: 1, periods: false },
  log: { args: 1, periods: false },
  exp: { args: 1, periods: false },
  abs: { args: 1, periods: false },
  sqrt: { args: 1, periods: false },
  min: { args: 2, periods: false },
  max: { args: 2, periods: false },
  /** The highest value of the last n periods. */
  high: { args: 2, periods: true },
  /** The lowest value of the last n periods. */
  low: { args: 2, periods: true },
  /** Standard deviation of the last n periods. */
  std: { args: 2, periods: true },
  /** How many standard deviations the value is from the mean of the last n periods. */
  zscore: { args: 2, periods: true },
  /** Correlation of two series over the last n periods. */
  corr: { args: 3, periods: true },
  /** Slope of the first series on the second over the last n periods: beta(y, x, n). */
  beta: { args: 3, periods: true },
  /** The straight line that fits the series best over all its periods. */
  trend: { args: 1, periods: false },
  /** What least squares on a constant and the other series gives for the first: fit(y, x1, …). */
  fit: { args: 2, upTo: 5, periods: false },
  /** The first series minus its fit on the others: resid(y, x1, …). */
  resid: { args: 2, upTo: 5, periods: false },
} as const satisfies Record<string, FunctionSpec>;
export type FormulaFunction = keyof typeof FORMULA_FUNCTIONS;

/** `periods`: the last argument is a whole number of periods. `upTo`: the function takes from `args` to `upTo` arguments. */
interface FunctionSpec {
  args: number;
  upTo?: number;
  periods: boolean;
}

export type ParsedFormula = { ok: true; node: FormulaNode; ids: string[]; text: string } | { ok: false; error: string };

const SERIES_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

type Token = { kind: "number"; value: number } | { kind: "series"; id: string } | { kind: "name"; name: string } | { kind: "symbol"; symbol: string };

function tokenize(text: string): Token[] | string {
  const tokens: Token[] = [];
  let at = 0;
  while (at < text.length) {
    const char = text[at] ?? "";
    if (/\s/.test(char)) {
      at += 1;
    } else if (char === "[") {
      const close = text.indexOf("]", at);
      if (close < 0) return "a series id is not closed with ]";
      const id = text.slice(at + 1, close).trim();
      if (!SERIES_ID.test(id)) return `"${id.slice(0, 40)}" is not a series id`;
      tokens.push({ kind: "series", id });
      at = close + 1;
    } else if (/[0-9.]/.test(char)) {
      const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(at));
      if (!match) return "a number is not written right";
      tokens.push({ kind: "number", value: Number(match[0]) });
      at += match[0].length;
    } else if (/[a-zA-Z]/.test(char)) {
      const match = /^[a-zA-Z][a-zA-Z0-9]*/.exec(text.slice(at));
      tokens.push({ kind: "name", name: (match?.[0] ?? "").toLowerCase() });
      at += match?.[0].length ?? 1;
    } else if ("+-*/^(),".includes(char)) {
      tokens.push({ kind: "symbol", symbol: char });
      at += 1;
    } else if (char === "−" || char === "–") {
      tokens.push({ kind: "symbol", symbol: "-" });
      at += 1;
    } else if (char === "×" || char === "·") {
      tokens.push({ kind: "symbol", symbol: "*" });
      at += 1;
    } else if (char === "÷") {
      tokens.push({ kind: "symbol", symbol: "/" });
      at += 1;
    } else {
      return `"${char}" has no meaning in a formula`;
    }
  }
  return tokens;
}

/** Reads a formula. It never throws: text that is not a formula comes back with the reason. */
export function parseFormula(text: string): ParsedFormula {
  if (typeof text !== "string" || text.trim().length === 0) return { ok: false, error: "the formula is empty" };
  if (text.length > MAX_FORMULA_CHARS) return { ok: false, error: `the formula is longer than ${MAX_FORMULA_CHARS} characters` };
  const tokens = tokenize(text);
  if (typeof tokens === "string") return { ok: false, error: tokens };
  let at = 0;
  let nodes = 0;
  const fail = (message: string): never => {
    throw new Error(message);
  };
  const peek = () => tokens[at];
  const symbol = (value: string) => {
    const token = peek();
    return token?.kind === "symbol" && token.symbol === value;
  };
  const made = <T extends FormulaNode>(node: T): T => {
    nodes += 1;
    if (nodes > MAX_NODES) fail("the formula has too many parts");
    return node;
  };
  // Precedence, lowest first: + -, * /, unary minus, ^.
  const sum = (): FormulaNode => {
    let left = product();
    while (symbol("+") || symbol("-")) {
      const op = (tokens[at++] as { symbol: Operator }).symbol;
      left = made({ type: "binary", op, left, right: product() });
    }
    return left;
  };
  const product = (): FormulaNode => {
    let left = unary();
    while (symbol("*") || symbol("/")) {
      const op = (tokens[at++] as { symbol: Operator }).symbol;
      left = made({ type: "binary", op, left, right: unary() });
    }
    return left;
  };
  const unary = (): FormulaNode => {
    if (symbol("-")) {
      at += 1;
      return made({ type: "negate", of: unary() });
    }
    if (symbol("+")) {
      at += 1;
      return unary();
    }
    return power();
  };
  const power = (): FormulaNode => {
    const base = atom();
    if (!symbol("^")) return base;
    at += 1;
    return made({ type: "binary", op: "^", left: base, right: unary() });
  };
  const atom = (): FormulaNode => {
    const token = tokens[at++];
    if (!token) return fail("the formula ends too soon");
    if (token.kind === "number") return made({ type: "number", value: token.value });
    if (token.kind === "series") return made({ type: "series", id: token.id });
    if (token.kind === "symbol" && token.symbol === "(") {
      const inner = sum();
      if (!symbol(")")) fail("a parenthesis is not closed");
      at += 1;
      return inner;
    }
    if (token.kind === "name") {
      if (!Object.hasOwn(FORMULA_FUNCTIONS, token.name)) return fail(`"${token.name}" is not a function`);
      const name = token.name as FormulaFunction;
      if (!symbol("(")) fail(`${name} needs its arguments in parentheses`);
      at += 1;
      const args: FormulaNode[] = [sum()];
      while (symbol(",")) {
        at += 1;
        args.push(sum());
      }
      if (!symbol(")")) fail(`${name} is not closed`);
      at += 1;
      const spec: FunctionSpec = FORMULA_FUNCTIONS[name];
      const most = spec.upTo ?? spec.args;
      if (args.length < spec.args || args.length > most) {
        fail(most === spec.args ? `${name} takes ${spec.args} argument${spec.args === 1 ? "" : "s"}` : `${name} takes from ${spec.args} to ${most} arguments`);
      }
      if (spec.periods) {
        const periods = args[args.length - 1];
        if (periods?.type !== "number" || !Number.isInteger(periods.value) || periods.value < 1 || periods.value > MAX_PERIODS) {
          fail(`${name} takes a whole number of periods from 1 to ${MAX_PERIODS}`);
        }
      }
      return made({ type: "call", name, args });
    }
    return fail("an operator is out of place");
  };
  try {
    const node = sum();
    if (at < tokens.length) return { ok: false, error: "the formula has something left over at the end" };
    const ids = formulaIds(node);
    if (ids.length === 0) return { ok: false, error: "the formula names no series" };
    if (ids.length > MAX_FORMULA_SERIES) return { ok: false, error: `the formula names more than ${MAX_FORMULA_SERIES} series` };
    return { ok: true, node, ids, text: formatFormula(node) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "the formula could not be read" };
  }
}

/** The series a formula reads, in the order it names them, each once. */
export function formulaIds(node: FormulaNode): string[] {
  const ids: string[] = [];
  const walk = (item: FormulaNode): void => {
    if (item.type === "series") {
      if (!ids.includes(item.id)) ids.push(item.id);
    } else if (item.type === "negate") walk(item.of);
    else if (item.type === "binary") {
      walk(item.left);
      walk(item.right);
    } else if (item.type === "call") item.args.forEach(walk);
  };
  walk(node);
  return ids;
}

const RANK: Record<Operator, number> = { "+": 1, "-": 1, "*": 2, "/": 2, "^": 4 };

/**
 * One way to write a formula, so two spellings of the same tree are the same
 * text. `name` turns an id into what is shown for it: the id in brackets when
 * the text is stored, a title when it is read by a person.
 */
export function formatFormula(node: FormulaNode, name: (id: string) => string = (id) => `[${id}]`): string {
  const write = (item: FormulaNode, parent: number, right: boolean): string => {
    if (item.type === "number") return String(item.value);
    if (item.type === "series") return name(item.id);
    if (item.type === "negate") {
      const text = `-${write(item.of, 3, false)}`;
      return parent > 3 ? `(${text})` : text;
    }
    if (item.type === "call") return `${item.name}(${item.args.map((arg) => write(arg, 0, false)).join(", ")})`;
    const rank = RANK[item.op];
    const text = `${write(item.left, rank, false)} ${item.op} ${write(item.right, rank, true)}`;
    // a - (b - c) and a / (b * c) keep their parentheses: the right side of - and / does not regroup.
    const needs = rank < parent || (rank === parent && right);
    return needs ? `(${text})` : text;
  };
  return write(node, 0, false);
}

const PERIODS_IN_YEAR: Record<Frequency, number> = { D: 0, M: 12, Q: 4, S: 2, A: 1 };
const ORDER: Record<Frequency, number> = { D: 0, M: 1, Q: 2, S: 3, A: 4 };

export interface FormulaResult extends Points {
  /** The calendar the formula was evaluated on: the least frequent of its series. */
  frequency: Frequency;
}

/**
 * Evaluates a formula on the days of its least frequent series. Each other
 * series is read at that day, or at its last observation before it, and never
 * one older than a period: a day where any series is missing gives no value.
 * Windows count observations of that calendar. A division by zero, the
 * logarithm of a negative number and the like give no value for that day.
 */
export function evaluateFormula(
  node: FormulaNode,
  column: (id: string) => Column | undefined | null,
  frequencyOf: (id: string) => Frequency | undefined,
): FormulaResult | null {
  const ids = formulaIds(node);
  if (ids.length === 0) return null;
  const columns = new Map<string, Column>();
  let base = ids[0] as string;
  for (const id of ids) {
    const found = column(id);
    const frequency = frequencyOf(id);
    if (!found || !frequency) return null;
    columns.set(id, found);
    if (ORDER[frequency] > ORDER[frequencyOf(base) as Frequency]) base = id;
  }
  const frequency = frequencyOf(base) as Frequency;
  const calendar = columns.get(base) as Column;
  const length = calendar.days.length;
  const days = Array.from({ length }, (_, position) => calendar.days[position] ?? 0);
  const aligned = new Map<string, Float64Array>();
  for (const id of ids) {
    const source = columns.get(id) as Column;
    const values = new Float64Array(length).fill(Number.NaN);
    const limit = id === base ? 0 : combineLag(frequencyOf(id) as Frequency);
    for (let position = 0; position < length; position += 1) {
      const day = days[position] as number;
      const found = indexAtOrBefore(source.days, day);
      if (found < 0 || day - (source.days[found] ?? 0) > limit) continue;
      values[position] = source.values[found] ?? Number.NaN;
    }
    aligned.set(id, values);
  }

  const constant = (value: number) => new Float64Array(length).fill(value);
  const yearBack = (position: number): number => {
    if (frequency !== "D") return position - PERIODS_IN_YEAR[frequency];
    const day = (days[position] as number) - 365;
    const found = indexAtOrBefore(days, day);
    return found >= 0 && day - (days[found] as number) <= 7 ? found : -1;
  };
  const walk = (item: FormulaNode): Float64Array => {
    if (item.type === "number") return constant(item.value);
    if (item.type === "series") return aligned.get(item.id) as Float64Array;
    if (item.type === "negate") return walk(item.of).map((value) => -value);
    if (item.type === "binary") {
      const left = walk(item.left);
      const right = walk(item.right);
      const out = new Float64Array(length);
      for (let position = 0; position < length; position += 1) {
        const a = left[position] as number;
        const b = right[position] as number;
        out[position] = item.op === "+" ? a + b : item.op === "-" ? a - b : item.op === "*" ? a * b : item.op === "/" ? (b === 0 ? Number.NaN : a / b) : a ** b;
      }
      return out;
    }
    const input = walk(item.args[0] as FormulaNode);
    const out = new Float64Array(length).fill(Number.NaN);
    const second = item.args[1];
    const last = item.args[item.args.length - 1];
    const periods = last?.type === "number" ? last.value : 0;
    switch (item.name) {
      case "std":
      case "zscore":
        // Like a moving average: a window with a missing period gives no value.
        if (periods < 2) return out;
        for (let position = periods - 1; position < length; position += 1) {
          let total = 0;
          let complete = true;
          for (let back = 0; back < periods; back += 1) {
            const value = input[position - back] as number;
            if (!Number.isFinite(value)) {
              complete = false;
              break;
            }
            total += value;
          }
          if (!complete) continue;
          const mean = total / periods;
          let squares = 0;
          for (let back = 0; back < periods; back += 1) squares += ((input[position - back] as number) - mean) ** 2;
          const deviation = Math.sqrt(squares / (periods - 1));
          if (item.name === "std") out[position] = deviation;
          else if (deviation > 0) out[position] = ((input[position] as number) - mean) / deviation;
        }
        return out;
      case "corr":
      case "beta": {
        const other = walk(second as FormulaNode);
        if (periods < 3) return out;
        for (let position = periods - 1; position < length; position += 1) {
          let sumA = 0;
          let sumB = 0;
          let complete = true;
          for (let back = 0; back < periods; back += 1) {
            const a = input[position - back] as number;
            const b = other[position - back] as number;
            if (!Number.isFinite(a) || !Number.isFinite(b)) {
              complete = false;
              break;
            }
            sumA += a;
            sumB += b;
          }
          if (!complete) continue;
          const meanA = sumA / periods;
          const meanB = sumB / periods;
          let saa = 0;
          let sbb = 0;
          let sab = 0;
          for (let back = 0; back < periods; back += 1) {
            const da = (input[position - back] as number) - meanA;
            const db = (other[position - back] as number) - meanB;
            saa += da * da;
            sbb += db * db;
            sab += da * db;
          }
          if (item.name === "corr") {
            if (saa > 0 && sbb > 0) out[position] = Math.max(-1, Math.min(1, sab / Math.sqrt(saa * sbb)));
          } else if (sbb > 0) out[position] = sab / sbb;
        }
        return out;
      }
      case "trend":
      case "fit":
      case "resid": {
        // The explaining columns: the position in the calendar for a trend, the other arguments for a fit.
        const others = item.name === "trend" ? [Float64Array.from({ length }, (_, position) => position)] : item.args.slice(1).map(walk);
        const rows: number[] = [];
        for (let position = 0; position < length; position += 1) {
          if (Number.isFinite(input[position] as number) && others.every((column) => Number.isFinite(column[position] as number))) rows.push(position);
        }
        const regression = leastSquares(
          rows.map((position) => input[position] as number),
          others.map((column) => rows.map((position) => column[position] as number)),
        );
        if (!regression) return out;
        rows.forEach((position, row) => {
          out[position] = (item.name === "resid" ? regression.residuals[row] : regression.fitted[row]) as number;
        });
        return out;
      }
      case "ma":
      case "sum": {
        // A window with a missing period gives no value: a mean of eleven months is not a twelve-month mean.
        let total = 0;
        let missing = 0;
        for (let position = 0; position < length; position += 1) {
          const entering = input[position] as number;
          if (Number.isFinite(entering)) total += entering;
          else missing += 1;
          if (position >= periods) {
            const leaving = input[position - periods] as number;
            if (Number.isFinite(leaving)) total -= leaving;
            else missing -= 1;
          }
          if (position >= periods - 1 && missing === 0) out[position] = item.name === "ma" ? total / periods : total;
        }
        return out;
      }
      case "high":
      case "low":
        // Like a moving average: a window with a missing period gives no value.
        if (periods < 1) return out;
        for (let position = periods - 1; position < length; position += 1) {
          let extreme = input[position] as number;
          for (let back = 1; back < periods && Number.isFinite(extreme); back += 1) {
            const value = input[position - back] as number;
            extreme = !Number.isFinite(value) ? Number.NaN : item.name === "high" ? Math.max(extreme, value) : Math.min(extreme, value);
          }
          out[position] = extreme;
        }
        return out;
      case "lag":
        for (let position = periods; position < length; position += 1) out[position] = input[position - periods] as number;
        return out;
      case "change":
      case "pct":
      case "yoy":
        for (let position = 0; position < length; position += 1) {
          const back = item.name === "yoy" ? yearBack(position) : position - (item.name === "pct" ? 1 : periods);
          const before = back >= 0 ? (input[back] as number) : Number.NaN;
          if (before !== 0) out[position] = ((input[position] as number) / before - 1) * 100;
        }
        return out;
      case "diff":
        for (let position = 1; position < length; position += 1) out[position] = (input[position] as number) - (input[position - 1] as number);
        return out;
      case "cumsum": {
        let total = 0;
        for (let position = 0; position < length; position += 1) {
          const value = input[position] as number;
          if (!Number.isFinite(value)) continue;
          total += value;
          out[position] = total;
        }
        return out;
      }
      case "cummax":
      case "cummin": {
        let extreme = Number.NaN;
        for (let position = 0; position < length; position += 1) {
          const value = input[position] as number;
          if (!Number.isFinite(value)) continue;
          extreme = !Number.isFinite(extreme) ? value : item.name === "cummax" ? Math.max(extreme, value) : Math.min(extreme, value);
          out[position] = extreme;
        }
        return out;
      }
      case "index": {
        const first = input.find((value) => Number.isFinite(value) && value !== 0);
        if (first === undefined) return out;
        return input.map((value) => (value / first) * 100);
      }
      case "log":
        return input.map((value) => (value > 0 ? Math.log(value) : Number.NaN));
      case "exp":
        return input.map((value) => Math.exp(value));
      case "abs":
        return input.map((value) => Math.abs(value));
      case "sqrt":
        return input.map((value) => (value >= 0 ? Math.sqrt(value) : Number.NaN));
      case "min":
      case "max": {
        const other = walk(second as FormulaNode);
        for (let position = 0; position < length; position += 1) {
          const a = input[position] as number;
          const b = other[position] as number;
          out[position] = Number.isFinite(a) && Number.isFinite(b) ? (item.name === "min" ? Math.min(a, b) : Math.max(a, b)) : Number.NaN;
        }
        return out;
      }
    }
  };
  const values = walk(node);
  const result: FormulaResult = { days: [], values: [], frequency };
  for (let position = 0; position < length; position += 1) {
    const value = values[position] as number;
    if (!Number.isFinite(value)) continue;
    result.days.push(days[position] as number);
    result.values.push(value);
  }
  return result;
}
