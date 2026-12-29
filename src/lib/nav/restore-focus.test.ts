import { afterEach, describe, expect, it, vi } from "vitest";
import { restoreFocusTo } from "./restore-focus";

describe("restoreFocusTo (Safari-safe hamburger restore)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("focuses the hamburger element immediately", () => {
    const focus = vi.fn();
    const el = { focus } as unknown as HTMLElement;
    restoreFocusTo(el);
    expect(focus).toHaveBeenCalled();
  });

  it("retries focus on animation frames when the first focus does not stick", () => {
    const callbacks: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      callbacks.push(cb);
      return callbacks.length;
    });
    vi.stubGlobal("document", { activeElement: null });

    const focus = vi.fn();
    const el = { focus } as unknown as HTMLElement;

    restoreFocusTo(el);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(callbacks).toHaveLength(1);

    callbacks[0]?.(0);
    expect(focus).toHaveBeenCalledTimes(2);
    expect(callbacks).toHaveLength(2);

    callbacks[1]?.(0);
    expect(focus).toHaveBeenCalledTimes(3);
  });

  it("no-ops when the element is null", () => {
    expect(() => restoreFocusTo(null)).not.toThrow();
  });
});
