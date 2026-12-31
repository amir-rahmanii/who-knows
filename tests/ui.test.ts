import { describe, expect, it } from "vitest";
import { cn } from "@/lib/ui";
import { buttonClasses } from "@/features/ui/Button";

describe("Tailwind game variants", () => {
  it("keeps the font family and color when adjusting weight and size", () => {
    expect(cn("font-display text-brand font-heavy text-gold", "text-round font-emphasis")).toBe(
      "font-display text-gold text-round font-emphasis",
    );
  });
  it("keeps primary action depth and text color with a larger label", () => {
    const classes = buttonClasses("primary", "text-action min-h-action rounded-action").split(" ");
    expect(classes).toEqual(
      expect.arrayContaining(["text-action", "text-ink", "shadow-button", "bg-golden", "min-h-action"]),
    );
    expect(classes).not.toContain("min-h-12");
    expect(classes).not.toContain("rounded-control");
  });
  it("keeps disabled answer feedback at full contrast", () => {
    const classes = buttonClasses("answer", "bg-success/15 border-success");
    expect(classes).not.toMatch(/disabled:opacity|bg-raised/);
    expect(classes).toContain("bg-success/15");
  });
});
