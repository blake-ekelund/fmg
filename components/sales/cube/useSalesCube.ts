"use client";

import { useEffect, useMemo, useState } from "react";
import type { SalesCube, SalesOrderDetail } from "@/lib/salesCube";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { getTrailingMonths, ym } from "../constants";
import { buildDataset, type Dataset } from "./engine";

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

/**
 * Every sales line for the twelve months ending at (year, month), and for the
 * twelve before them. `month` is 1 to 12. The comparison year arrives second
 * and the page fills in its year-over-year figures when it lands. While a new
 * period loads, the last one stays on screen.
 */
export function useSalesCube(year: number, month: number) {
  const [current, setCurrent] = useState<SalesCube | null>(null);
  const [prior, setPrior] = useState<SalesCube | null>(null);
  const [failed, setFailed] = useState<{ from: string; message: string } | null>(null);

  const span = useMemo(() => {
    const end = new Date(year, month, 1); // first of the month after the window
    return {
      until: ym(end.getFullYear(), end.getMonth()),
      from: ym(end.getFullYear() - 1, end.getMonth()),
      priorFrom: ym(end.getFullYear() - 2, end.getMonth()),
      months: getTrailingMonths(year, month),
    };
  }, [year, month]);

  useEffect(() => {
    let cancelled = false;
    loadWindow(span.from, span.until)
      .then((cube) => !cancelled && setCurrent(cube))
      .catch((e: Error) => !cancelled && setFailed({ from: span.from, message: e.message }));
    loadWindow(span.priorFrom, span.from)
      .then((cube) => !cancelled && setPrior(cube))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [span]);

  // What is on screen is whatever window last arrived; its own months go with it.
  const data: Dataset | null = useMemo(() => {
    if (!current) return null;
    const end = new Date(Number(current.until.slice(0, 4)), Number(current.until.slice(5, 7)) - 1, 1);
    end.setMonth(end.getMonth() - 1);
    const months = current.from === span.from ? span.months : getTrailingMonths(end.getFullYear(), end.getMonth() + 1);
    return buildDataset(current, prior && prior.until === current.from ? prior : null, months);
  }, [current, prior, span]);

  const error = failed && failed.from === span.from ? failed.message : null;
  const arrived = current?.from === span.from;
  return {
    data,
    loading: !arrived && !error,
    error,
    comparing: !!prior && !!current && prior.until === current.from,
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
