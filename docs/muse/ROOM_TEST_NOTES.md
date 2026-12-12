# BPMsparring room-test notes for Antigravity

Gwen's real room test, 12 Dec 2026, local build at 127.0.0.1:8765, commit 0904a6b tested by Muse. Camera works, Pose Lite Ready (GPU), mirror live, hits register (score 360, 6 hits in screenshot). Fixes below in priority order.

## 1. Fewer buttons, one click to play (Gwen)

"I had to click around so it needs to be more intuitive, less buttons except for gaming."

- One button: allow camera, see yourself, round starts. Calibration folded into the first seconds or offered after, never a gate with its own navigation.
- The pads are the interface. Anything needed during play is a pad the player can hit, not a small button they walk to the laptop for.
- Options, debug, tracker A/B, tempo, accessibility hidden behind one quiet corner control, closed by default, remembered.
- No mouse mode on the player path. Debug only. It caused the black-camera state in the real test.
- Acceptance: a stranger is punching within 30 seconds, one click total before the mirror.

## 2. Camera state bug (confirmed in code and in the room)

Mouse mode, then switching to Pose: top bar still Mouse Test Mode, black background, INFER 0ms, "Step Back Into Frame", calibration black forever.

Cause: mode flips to pose before startCamera resolves; badge changes only after; debug catch is console.error only; tracking-lost fires after 1.2s with no camera/model; renderer will not draw video until first inference changes frame.mode, so a slow model looks like a dead webcam; calibration only ensures camera if mode is mouse and swallows errors, so it never retries.

Fix: transactional switch, loading status first, render video by stream not frame.mode, surface and revert on error, tracking-lost only after stream + model + first inference, calibrate ensures camera whenever there is no stream.

## 3. Hand points, stickers later (Gwen)

"We need to set a point on the persons hands, might have to use stickers."

- Big fist markers, not wrist dots. Extrapolate wrist toward fingers, colour-matched to pads, trails, scale with distance, clear lost state. The marker is the cursor; if it is not visible at 2.5 metres, the game is broken.
- Player touches a pad before starting, so they learn their points by doing.
- Optional sticker mode later: bright stickers or wristbands, left/right different colours, colour detection fallback in bad light. Fun merch pack with QR to the game. Never required to play.

## 4. Pad spacing and desk play (Gwen)

"Pads are too close for normal desk play." Six pads clustered over face and chest, overlapping.

- Spread to frame edges from shoulder width and measured reach, not fixed centre coordinates. No pad over the face.
- Detect distance from shoulder width; desk and standing layouts automatic. Desk play is a real mode, most people first try seated.
- Pads never overlap. If reach is small, shrink pads before clustering them.

## 5. Confirmed gameplay bugs (Muse run, commit 0904a6b)

1. 16:9 hit geometry: drawn radius 89.6px, vertical tolerance 50.4px. A point inside the pad above centre does not hit. Hit shape must match drawn shape.
2. Cues hittable about 500ms early, at spawn. Add earliest hit window.
3. Pause: open cue expires on resume, streak lost. Shift cue times by pause duration, keep beat phasing.
4. One-arm mode still cues both sides.
5. No player's-own-music path yet, only synthesized beats. SFX defaults on; must default off when own music lands. This is the core promise, not a later extra.
6. serve.mjs should not be in the Pages artifact.

Full evidence: TEST_REPORT_2026-12-12.md and TEST_RUN_2026-12-12.md.

## Gate

Fix 1 to 4, then Gwen room-tests again: one click, see hands, pads spread, left hand hits left pads, fun for a full song. Own-music path next. North star stays in FUTURE_BUILD.md; execution stays here.

## Proximity punch (Gwen, 12 Dec 2026 18:06 SGT)

"The closer the hand the more accurate the punch." This solves the 2D jab problem: a punch toward camera barely moves in x/y, but the fist gets bigger.

- Estimate depth from fist/hand apparent size against shoulder width baseline from calibration. MediaPipe z alone is too noisy; size ratio plus growth rate is the signal.
- Pad hit = hand point in pad AND fist growing toward camera. Closer/bigger at impact = better grade and bigger emoji explosion. Marker scales with proximity so the player sees it.
- Bonus, not a hard gate at first. Cap the reward well before the screen and say punch the air, not the laptop. Desk mode especially: nobody should be encouraged to actually hit their screen.
- Test after spacing and hand points. If pose wrists cannot give size, this is the reason to run HandLandmarker for fists.
