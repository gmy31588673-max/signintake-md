# SignIntake MD (v1.4.9)

**First-10-Minute Bidirectional ASL-to-English & Signing-Avatar Urgent & ER Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Core Capabilities
- **Patient ASL Intake (Left Station)**:
  - **Public-Domain CDC ASL Samples (`17 U.S.C. § 105`)**: 3 clinical contrast benchmarks (Emergency Red-Flag Quartet, Home Isolation Guidance, and Zero-Symptom Handwashing Control) with server-side quota caching and one-click `iris.5.glimpse` vs. `iris.5.gaze` side-by-side comparison.
  - **Short ASL Clip Upload (`<= 25 MB`)**: Supports both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - **WebRTC Real-Time Streaming (`POST /v1/realtime/client_secrets` -> `POST /v1/realtime/calls`)**:
    - **High-BPP 15fps Single-Utterance Default (`v1.4.9`)**: Defaults to `iris.5.gaze` with `continuous: false` (full-clip global decoding without early low-bitrate phrase lock-in; optional checkbox available for multi-sentence mode), synchronizes `15 fps` across `captureStream(15)`, `session.slr.fps: 15`, and `RTCRtpSender` (`2×` bits-per-frame vs. 30fps, ~420 frames on 28s Sample 1), keeps native `kRealtimeVideo` encoding (`contentHint = ""`), grafts idempotent SDP video `a=fmtp` bitrate hints (`x-google-min-bitrate=300;x-google-start-bitrate=750;x-google-max-bitrate=900`), and adapts between `640×360` and `480×270` (`+78%` bits/pixel floor, blocking `320×180` collapse).
    - **Zero-Freeze `session.admitted` -> `0.0s` Sync & `35s` Finalization**: Resets playback cleanly to `0.0s` on `session.admitted`, verifies active playback advance, rebinds a fresh playing `captureStream(15)` track via `replaceTrack()`, and sends `slr.start` with `preroll_frames: 0` (draining `1.2s` after `ended` before single `slr.stop` and awaiting `slr.transcript.done` up to `35s` with high-water tail segment fallback).
    - **A/B Diagnostic Query Switches & 3-Layer Telemetry**: Append `?rtcStable=0` to revert transport stabilization back to unpinned browser defaults for same-network A/B testing (or `?rtcDegrade=adaptive|maintain-resolution|480p|balanced|maintain-framerate`). Logs `targetBitrate`, `availableOutgoingBitrate`, measured `kbps`, `avgQp` (`qpSum`), RTT, loss, jitter, CPU `encMs`, and ICE `host/srflx/relay` protocol path with zero tokens/keys logged.
- **Nurse Triage Console (Right Station)**:
  - **Clause-Scoped Negation & Full-Matrix Clinical Extraction (`v1.4.7` P0 / P1 / P2 — Untouched)**: Confines negation to its syntactic sub-clause and extracts independent P0 emergency red flags (respiratory distress, chest pain/pressure vs. site-unspecified persistent pressure or pain without fabricated anatomy, acute confusion / `not acting like self`, difficulty waking / staying awake, cyanosis, FAST stroke, seizure/syncope, anaphylaxis, severe bleeding).
  - **Deaf Patient Safety Read-Back Gate, Nurse TTS (`POST /v1/audio/speech`) & ASL Signing Avatar Replies (`POST /v1/sign/generations`)**.

## Verification, A/B Testing & Release Freeze Discipline
1. Run syntax check and unit tests locally:
   ```bash
   npm run check && npm test
   ```
2. **A/B Comparison URL Flags**:
   - Default (`https://signintake-md.vercel.app`): `rtcStable=1` (`15 fps`, `continuous=false`, SDP `300/750/900 kbps`, `admitted -> 0.0s` + `preroll_frames: 0`, adaptive `640×360 / 480×270` high-bpp floor).
   - Baseline A/B (`https://signintake-md.vercel.app/?rtcStable=0`): Disables SDP bitrate grafting, `maxBitrate`, `degradationPreference`, `15 fps` down-step, `admitted -> 0.0s` reset, and bandwidth self-rescue while preserving full passive telemetry and the `v1.4.7` extractor.
3. **2-Hour Stop-Loss & Freeze Rule**:
   - Deploy `v1.4.9` (preserving `public/clips/*.mp4`, excluding `.env`). Run **Gate 1 (`Sample 1` Red Flags) 3 consecutive times** (~400+ frames @ 15fps, 4 red flags on every run) + **Gate 2 (`Local Unseen` 0 false red flags)** + **Gate 3 (`Sample 3` Handwashing 0 symptoms / 0 red flags)**.
   - If all 3 consecutive Sample 1 runs + Gates 2 & 3 pass -> permanently freeze `v1.4.9` for demo recording and submission.
   - **Hard 2-Hour Stop-Loss**: If any run fails, stop parameter iteration immediately, lock the best verified single-utterance (`continuous: false`) build on Vercel Production, and proceed directly to screen recording & submission. Keep the live prototype accessible without login through **January 5, 2027**.
