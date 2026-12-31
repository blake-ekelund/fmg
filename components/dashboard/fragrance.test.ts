import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HUES, useFragrance } from "./DashboardHero";

// Exercise the client snapshots and subscriptions with a local clock, without
// rendering any dashboard components or requiring a browser in the test suite.
const changed = vi.fn();
const unsubscribe: Array<() => void> = [];
vi.mock("react", () => ({
  useSyncExternalStore(subscribe: (cb: () => void) => () => void, snapshot: () => unknown) {
    unsubscribe.push(subscribe(changed));
    return snapshot();
  },
}));

function unmount() {
  while (unsubscribe.length) unsubscribe.pop()?.();
}

function read() {
  unmount();
  // eslint-disable-next-line react-hooks/rules-of-hooks -- useSyncExternalStore is mocked above to capture both subscriptions.
  return useFragrance();
}

describe("workspace fragrance", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2027, 0, 4, 23, 59, 59)); // Monday, local time
    const store = new Map<string, string>();
    vi.stubGlobal("window", Object.assign(new EventTarget(), {
      setTimeout, clearTimeout,
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
      },
    }));
    vi.stubGlobal("document", new EventTarget());
    changed.mockClear();
  });
  afterEach(() => {
    unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("updates after each local midnight and removes the timer on unmount", () => {
    expect(read().hue).toBe(HUES[1]);
    vi.advanceTimersByTime(1200);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(read().hue).toBe(HUES[2]);
    vi.advanceTimersByTime(86400000);
    expect(changed).toHaveBeenCalledTimes(2);
    expect(read().hue).toBe(HUES[3]);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    window.dispatchEvent(new Event("pageshow"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("honors manual selections overnight and returns to today's fragrance on reset", () => {
    for (const hue of HUES) {
      read().pick(hue.name);
      expect(read().hue).toBe(hue);
    }
    expect(changed).toHaveBeenCalledTimes(HUES.length);
    vi.advanceTimersByTime(1200);
    expect(read().hue).toBe(HUES[HUES.length - 1]);
    read().pick(null);
    expect(read().hue).toBe(HUES[2]);
  });

  it("refreshes on another tab's change and after sleep, even with unavailable storage", () => {
    read();
    window.localStorage.setItem("fmg.dashboard.fragrance", "Orange");
    window.dispatchEvent(new Event("storage"));
    expect(changed).toHaveBeenCalledOnce();
    expect(read().hue.name).toBe("Orange");
    vi.setSystemTime(new Date(2027, 0, 7, 9));
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(changed).toHaveBeenCalledTimes(2);
    expect(read().hue).toBe(HUES[4]);
    window.dispatchEvent(new Event("pageshow"));
    expect(changed).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(1);
  });
});
