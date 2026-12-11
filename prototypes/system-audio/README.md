# BPMsparring — system-audio workout mode (local prototype)

Built 2026-12-11 as a separate, static prototype of the new mode for Gwen's existing `evecount/BPMsparring` product. It is not a replacement product and contains no copied files from the cloned repo.

## Run
Camera/display capture require a secure context; localhost counts.

```bash
cd ~/workspace/bpmsparring-system-audio-prototype
python3 -m http.server 8765
```
Open http://localhost:8765 in Chrome. Start camera, then share the tab playing music and tick **Also share tab audio**. Microphone/audio-file fallbacks are included; mouse can test scoring without a camera.

## What it does
- `getDisplayMedia` tab/system audio where the OS/browser exposes it; video track from the share is stopped immediately.
- Web Audio bass-onset beat detection, rolling median BPM, smoothed energy.
- Public MediaPipe HandLandmarker, two hands, mirrored overlay.
- BPMsparring's verified move vocabulary reimplemented (jab/cross/hooks, plus reach/block), targets on detected beats, denser cues at high energy, REST at low energy, timing-weighted scoring.
- Low-impact/seated mode: cues every 4 beats, smaller reach, larger/longer targets.
- No recording, upload, analytics or backend. MediaPipe model/WASM are fetched from public CDNs.

## Clean-room / inspiration note
The instant-feedback hand-movement game idea was inspired at a high level by VibeMakers' Sign Off, seen as a HackRift 2026 finalist. No student code, assets, model or training data was fetched or reused, and no affiliation or permission is implied. Implementation uses public MediaPipe and Gwen's own pre-existing BPMsparring concept.

## Honest limitations
Onset detection is a prototype, not a mastered beat tracker: sparse/acoustic music, talking, and half/double-time can fool it. Targets are generated when a beat is heard, so there is no look-ahead choreography yet. Camera/system-audio permission flows need a real Chrome test by Gwen.
