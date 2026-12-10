"use client";

import { useEffect, useMemo, useState } from "react";
import type { SalesCube, SalesOrderDetail } from "@/lib/salesCube";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { getTrailingMonths, ym } from "../constants";
import { buildDataset, type Dataset, type DatasetOptions, type DateRange } from "./engine";
import { monthKeys, monthWindows, monthsApart } from "./periods";

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: await authHeader() });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || "Sales couldn't be loaded. Try again in a minute.");
  return body as T;
}

/* The three Sales pages read the same windows, so a window fetched on one is
   reused on the next for a few minutes. */
const KEEP_MS = 5 * 60_000;
const windows = new Map<string, { at: number; cube: Promise<SalesCube> }>();

function loadWindow(from: string, until: string): Promise<SalesCube> {
  const key = `${from}|${until}`;
  const hit = windows.get(key);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.cube;
  const cube = getJson<SalesCube>(`/api/sales/cube?from=${from}&until=${until}`);
  windows.set(key, { at: Date.now(), cube });
  cube.catch(() => windows.delete(key));
  return cube;
}

/** Chosen dates for the period and for what it is compared with (both inclusive). */
export type CustomSpan = { range: DateRange; compare: DateRange };

type Win = { from: string; until: string };
type Plan = { key: string; cur: Win[]; prior: Win[]; months: string[]; opts: DatasetOptions };

/**
 * Every sales line for a period and for the period it is compared with.
 *
 * Without `custom`: the twelve months ending at (year, month) against the
 * twelve before them; `month` is 1 to 12. With `custom`: exactly those dates
 * against exactly those. The comparison arrives second and the page fills in
 * its change figures when it lands. While a new period loads, the last one
 * stays on screen.
 */
export function useSalesCube(year: number, month: number, custom: CustomSpan | null = null) {
  const [current, setCurrent] = useState<{ plan: Plan; cubes: SalesCube[] } | null>(null);
  const [prior, setPrior] = useState<{ key: string; cubes: SalesCube[] } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);

  const customKey = custom ? [custom.range.from, custom.range.to, custom.compare.from, custom.compare.to].join("|") : "";
  const plan: Plan = useMemo(() => {
    if (customKey) {
      const [from, to, cFrom, cTo] = customKey.split("|");
      const range = { from, to };
      const compare = { from: cFrom, to: cTo };
      return { key: customKey, cur: monthWindows(range), prior: monthWindows(compare), months: monthKeys(range), opts: { range, compare, shift: monthsApart(cFrom, from) } };
    }
    const end = new Date(year, month, 1); // first of the month after the window
    const until = ym(end.getFullYear(), end.getMonth());
    const from = ym(end.getFullYear() - 1, end.getMonth());
    const priorFrom = ym(end.getFullYear() - 2, end.getMonth());
    return { key: `${from}|${until}`, cur: [{ from, until }], prior: [{ from: priorFrom, until: from }], months: getTrailingMonths(year, month), opts: {} };
  }, [year, month, customKey]);

  useEffect(() => {
    let cancelled = false;
    Promise.all(plan.cur.map((w) => loadWindow(w.from, w.until)))
      .then((cubes) => !cancelled && setCurrent({ plan, cubes }))
      .catch((e: Error) => !cancelled && setFailed({ key: plan.key, message: e.message }));
    Promise.all(plan.prior.map((w) => loadWindow(w.from, w.until)))
      .then((cubes) => !cancelled && setPrior({ key: plan.key, cubes }))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [plan]);

  // What is on screen is whatever period last arrived; its own months and dates go with it.
  const data: Dataset | null = useMemo(() => {
    if (!current) return null;
    return buildDataset(current.cubes, prior && prior.key === current.plan.key ? prior.cubes : null, current.plan.months, current.plan.opts);
  }, [current, prior]);

  const error = failed && failed.key === plan.key ? failed.message : null;
  const arrived = current?.plan.key === plan.key;
  return {
    data,
    loading: !arrived && !error,
    error,
    comparing: !!prior && !!current && prior.key === current.plan.key,
  };
}

export function useSalesOrder(id: number | null) {
  const [result, setResult] = useState<{ id: number; order: SalesOrderDetail | null; error: string | null } | null>(null);

  useEffect(() => {
    if (id === null) return;
    let cancelled = false;
    getJson<SalesOrderDetail>(`/api/sales/order?id=${id}`)
      .then((order) => !cancelled && setResult({ id, order, error: null }))
      .catch((e: Error) => !cancelled && setResult({ id, order: null, error: e.message }));
    return () => {
      cancelled = true;
    };
  }, [id]);

  const mine = result && result.id === id ? result : null;
  return { order: mine?.order ?? null, error: mine?.error ?? null };
}
