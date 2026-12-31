# WhoKnows first-match UX map

## Scope

This map covers the MVP path from a guest landing on WhoKnows through a private room and a completed multimedia quiz. It is the reference flow for screen design and acceptance review.

## Flow

1. **Create** — The guest chooses `Create room` and enters a nickname. The form explains that registration is not required and preserves a visible error region for invalid input.
2. **Join** — Friends choose `Join room` and enter a six-digit code and nickname. Leading zeroes remain visible. A full, expired or unavailable room returns a specific recovery action without exposing room details.
3. **Lobby** — Everyone sees the room code, player roster, host marker, ready states and settings. The next action is always visible. The host can start only when the minimum roster and ready conditions are met.
4. **Answer** — The prompt, round number, server-synchronized remaining time and four stable answer targets are visible together. A submitted choice is locked and announced. The MVP has no Buzz control.
5. **Reveal** — The correct option, personal award, cumulative score and next-round countdown appear in a stable layout. A disconnected player sees recovery status without stale answer controls.
6. **Results** — Final ranks, ties and a leave action are shown. The result remains readable after refresh and at 320px width.

## Screen requirements

- Minimum tap target is 44px. Keyboard focus is visible at 200% zoom.
- Status changes use text and an `aria-live` region. Color is supplementary.
- Loading, empty, retry, offline and expired states retain the room context and a clear next action.
- Layouts are designed at 360px and 1280px widths. The answer grid never moves after the question becomes active.
- Reduced-motion users receive the same state changes without transitions.
