import { describe, expect, it, vi } from "vitest";
import { trapTabKey } from "./focusable";

describe("trapTabKey", () => {
  it("ignores non-Tab keys", () => {
    const root = { querySelectorAll: () => [] } as unknown as HTMLElement;
    const event = { key: "Escape", preventDefault: vi.fn() } as unknown as KeyboardEvent;
    expect(trapTabKey(event, root)).toBe(false);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });
});
