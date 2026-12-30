# WhoKnows UX design tokens

The MVP uses a light, high-contrast interface with indigo as the action color. Tokens are defined in `app/globals.css` and reused by shared UI primitives.

| Token group | Decision                                                                  |
| ----------- | ------------------------------------------------------------------------- |
| Surface     | Warm white page, white cards, muted lavender status surfaces              |
| Text        | Ink for headings, slate for supporting copy, white on primary actions     |
| Action      | Indigo primary action with a visible focus ring                           |
| Status      | Green success, amber notice, red error, each paired with text or an icon  |
| Shape       | 12px cards, 8px controls, 4px badges                                      |
| Spacing     | 4px base unit, 16px form rhythm, 24px card padding on desktop             |
| Motion      | Short opacity and transform feedback. Reduced motion disables transitions |

The first release favors native controls and a small shared primitive set. A component library can be introduced when a second interaction pattern needs it.
