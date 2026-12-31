# WhoKnows design system

The title screen pairs an illustrated twilight skyline with a headphone-wearing cat. The same skyline sits under a dark overlay during play. Keep the question and player choices in the foreground.

| Foundation | Usage                                                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Color      | Midnight canvas, violet surfaces, white text and lavender supporting copy. Gold marks the primary action, selected choice and winning score. |
| Feedback   | Mint for correct and ready, rose for missed answers and errors, amber for warnings. Pair colors with text or icons.                          |
| Type       | Locally hosted Titan One for titles and room codes. Nunito Sans for controls, names and questions. Timers and scores use tabular numbers.    |
| Spacing    | 4px base, 8–16px control gaps, 24px section gaps, 18–32px fluid panel padding.                                                               |
| Shape      | 15px controls, 24px panels, circular initials. Minimum 44px touch targets.                                                                   |
| Depth      | A solid lower edge distinguishes primary actions. Panels have a subtle inset highlight. Dialogs dim and blur the scene.                      |
| Motion     | 150ms interactions, 200–320ms entrances, 440ms score changes. Reduced motion skips transitions and counts.                                   |
| Focus      | Cyan outlines for keyboard navigation. Dialogs contain focus and restore it on dismissal.                                                    |

## Tailwind CSS 4

Define design tokens in the `@theme` blocks in `app/globals.css`. The inline theme connects local font variables and button edges to the generated utilities. When adding a custom size, weight, radius or shadow, register its name in `lib/ui.ts` so `cn()` can resolve overrides correctly.

Use utility classes in components. Shared patterns for panels, room layouts and player rows use `@utility`. The `choices` and `arena` breakpoints introduce the two-column answer grid and desktop standings. The `compact`, `short`, `tall`, `square-screen` and `ultrawide` variants handle viewport proportions.

The timer reads the server clock. SVG attributes carry elapsed time and waveform geometry. Tailwind controls their appearance and motion. Animations never advance play.
