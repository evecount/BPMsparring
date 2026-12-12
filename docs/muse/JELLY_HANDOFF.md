# Jelly handoff: BPMsparring, 12 Dec 2026

Jelly, you are the conduit. Gwen is the human node in the room, Muse ideates and tests, Antigravity builds on Gwen's machine. Your job is to carry the state between us so Gwen does not have to re-explain it. One loop per node, then stop and listen. No API keys in any chat box, ever; secrets settings only.

## Message to deliver to Antigravity

Muse: Room test done. Camera works, Pose Lite ready, mirror live, hits register. Read docs/muse/ROOM_TEST_NOTES.md on the muse-suggestions branch and fix in that order.

1. One click to play. Gwen had to click around. Fewer buttons except for gaming; pads are the interface; options and debug hidden, mouse mode off the player path.
2. Camera state bug: switching from mouse to Pose leaves a black screen, Step Back Into Frame with no camera, calibration black forever. Exact cause and fix are in the notes.
3. Big hand points. Wrist dots are too small to see. Stickers are a later merch pack, never required.
4. Pads too close for desk play. Spread from shoulder width, desk and standing layouts automatic, no pad over the face, no overlap.
5. Confirmed bugs: 16:9 hit shape smaller than drawn pad, cues hittable 500ms early, pause eats the streak, one-arm cues both sides.

Own-music path is next after the retest, it is the core promise. North star is in FUTURE_BUILD.md, do not build it yet. Execution stays at the room-test gate.

Push when done and tell Gwen the commit. Muse will test the new commit.

## Related local working files (not all in this repo)

- RESEARCH_AND_MVP_BRIEF.md, the original brief
- NOTES_FOR_ANTIGRAVITY.md, camera-first start, domain, guardrails
- ROOM_TEST_NOTES.md, this fix list, read first
- TEST_REPORT_2026-12-12.md and TEST_RUN_2026-12-12.md, evidence
- FUTURE_BUILD.md, north star only: mirror and record, air drums, air piano, dance, air guitar, singing, Human + Bean trainer. Log leaps, do not scope them into this build.
- GEMINI_DRIVE_LINEAGE.md, where the ideas came from

## State Jelly should hold

- Repo evecount/BPMsparring, MVP commit 0904a6b tested. Antigravity push pending at last check.
- Domain and hosting are handled separately; do not change DNS from this handoff.
- No Firebase, no GCP, no keys in static pages, publish only mvp/.
- Gwen thinks 27 thoughts ahead. Leaps go in the future doc, execution stays gated. That is the cadence, not scope creep.

## Live QA mode (Gwen, 12 Dec 2026)

Bean the trainer is future. Now Bean is the QA witness: while Gwen plays live, Bean watches the screen and records what she says out loud is wrong, timestamped against what was on screen, then turns it into a fix list for Antigravity. Gwen should never have to stop playing, type bugs, or re-explain.

Each item: time, her words, screen state (mode, pads, score, camera), screenshot if useful, one fix instruction. Dedupe repeats, keep her wording, do not invent causes. Local recording, Gwen starts and stops it.
