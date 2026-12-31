import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Register named theme values so variant overrides replace the right utilities.
const merge = extendTailwindMerge({
  extend: {
    theme: {
      spacing: ["action", "page", "panel"],
      radius: ["action", "panel", "control"],
      text: [
        "title",
        "heading",
        "round",
        "prompt",
        "caption",
        "countdown",
        "code",
        "logo",
        "brand",
        "action",
        "tagline",
      ],
      "font-weight": ["body", "emphasis", "heavy"],
      "text-shadow": ["scene", "code", "count", "action", "logo-top", "logo-bottom"],
      "inset-shadow": ["control"],
      shadow: ["panel", "button", "avatar"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return merge(clsx(inputs));
}
