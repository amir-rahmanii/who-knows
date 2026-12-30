# Game engine transitions (GAME-001)

All transitions run in one transaction. Lock order is always room, then match, then round row. No client names the next phase.

| Edge                   | Caller                                      | Guard                                                                                         | Deadline           | Effect                                                                               | Replay result                                                             |
| ---------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| lobby to countdown     | host, `start_match`                         | host, 2-8 active seats all ready, fresh leases, 10 eligible questions, matching room revision | first countdown 3s | create match, freeze roster, sample 10 questions without replacement, room `playing` | same receipt for same request ID; second start returns the existing match |
| countdown to answering | any member, `advance_match`                 | database time past deadline, expected revision matches                                        | 15s answer window  | stamp round times, revision +1                                                       | stale revision or early call changes nothing                              |
| answering to reveal    | any member, `advance_match`                 | past deadline                                                                                 | 5s reveal          | write one award row per seat (missing answers score 0), update totals, then reveal   | `on conflict do nothing`: no double award                                 |
| reveal to countdown    | any member                                  | past deadline, round < 10                                                                     | 3s                 | next round                                                                           | as above                                                                  |
| reveal to finished     | any member                                  | past deadline, round 10                                                                       | none               | match `finished`, room `finished`                                                    | terminal, no further advance                                              |
| any to void            | content suspension or janitor (10 min idle) | suspended question in live round, or abandoned                                                | none               | everyone gets zero for the round, room `finished`                                    | terminal                                                                  |

Answers: first accepted selection per seat and round. Server samples time after locking. Update trigger blocks edits; no delete API exists. The receipt never says whether the choice was correct.

Scoring `mvp-v1`: correct under 6s 800, under 10s 600, up to 15s 400, otherwise 0. Exact 3s gives 800, exact 6s gives 600, exact 10s and 15s give 400. Ties share rank (`1 + count of strictly higher scores`).

Future Buzz extension point: add a claim table and a `buzz` phase edge between countdown and answering. The answer and award functions need no change.
