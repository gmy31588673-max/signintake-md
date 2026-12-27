# SignIntake MD (v1.5.1)

**First-10-Minute Bidirectional ASL-to-English & Signing-Avatar Urgent & ER Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Core Capabilities
- **Patient ASL Intake (Left Station)**:
  - **Public-Domain CDC ASL Samples (`17 U.S.C. § 105`)**: 3 clinical contrast benchmarks (Emergency Red-Flag Quartet, Home Isolation Guidance, and Zero-Symptom Handwashing Control) with server-side quota caching and one-click `iris.5.glimpse` vs. `iris.5.gaze` side-by-side comparison.
  - **Short ASL Clip Upload (`<= 25 MB`)**: Supports both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - **WebRTC Real-Time Streaming (`POST /v1/realtime/client_secrets` -> `POST /v1/realtime/calls`)**:
    - **Verified `30 fps` Multi-Sentence High-Bitrate Default (`v1.5.0`)**: Defaults to `iris.5.gaze` with `continuous: true` (`Sign-Speak-Beta: slr-continuous`, `$0` extra fee, `0.0%` BLEURT loss on `gaze`) and synchronized `30 fps` across `captureStream(30)`, `session.slr.fps: 30`, and `RTCRtpSender` (`maxFramerate: 30`). Preserves native `kRealtimeVideo` encoding (`contentHint = ""`), grafts idempotent Offer + Answer SDP video `a=fmtp` bitrate hints (`x-google-min-bitrate=300;x-google-start-bitrate=750;x-google-max-bitrate=900`), and adapts between `640×360` and `480×270` (`+78%` bits/pixel floor under transient RTT spikes, blocking `320×180` collapse).
    - **Zero-Freeze `session.admitted` -> `0.0s` Sync & `35s` Finalization**: Resets playback cleanly to `0.0s` on `session.admitted`, verifies active playback advance, rebinds a fresh playing `captureStream(30)` track via `replaceTrack()`, and sends `slr.start` with `preroll_frames: 0` (draining `1.2s` after `ended` before single `slr.stop` and awaiting `slr.transcript.done` up to `35s` with high-water tail segment fallback).
    - **Hardware `H.264` Codec Priority, `lim=cpu` Temporal Guard & Main-Thread Throttling (`v1.5.1`)**: Prioritizes GPU hardware-accelerated `video/H264` (`packetization-mode=1` Baseline first, `encMs ~2–6ms`) ahead of CPU-heavy `libvpx` `video/VP8` via `videoTransceiver.setCodecPreferences()` while preserving all `VP8/rtx/red/ulpfec` entries for seamless fallback (`?rtcCodec=h264|vp8|auto`). If software encoding ever hits `lim=cpu` (`encMs >= 29ms` dropping `30fps -> 17–21fps`), steps immediately to `480×270` (`-44%` macroblocks) to restore smooth `30fps` ASL sign cadence, and throttles interim `3 Hz` triage DOM/regex updates (`900ms`) + coalesces diagnostic log writes via `requestAnimationFrame`.
    - **A/B Diagnostic Query Switches & 3-Layer Telemetry**: Supports `?rtcStable=0` (unpinned baseline), `?rtcCodec=h264|vp8|auto`, `?rtcContinuous=0|1`, `?rtcFps=15|30`, and `?rtcDegrade=adaptive|maintain-resolution|480p|balanced|maintain-framerate`. Logs `targetBitrate`, `availableOutgoingBitrate`, measured `kbps`, `avgQp` (`qpSum`), RTT, loss, jitter, CPU `encMs`, and ICE `host/srflx/relay` protocol path with zero tokens/keys logged.
- **Nurse Triage Console (Right Station)**:
  - **Clause-Scoped Negation & Full-Matrix Clinical Extraction (`v1.4.7` P0 / P1 / P2 — Untouched)**: Confines negation to its syntactic sub-clause and extracts independent P0 emergency red flags (respiratory distress, chest pain/pressure vs. site-unspecified persistent pressure or pain without fabricated anatomy, acute confusion / `not acting like self`, difficulty waking / staying awake, cyanosis, FAST stroke, seizure/syncope, anaphylaxis, severe bleeding).
  - **Deaf Patient Safety Read-Back Gate, Nurse TTS (`POST /v1/audio/speech`) & ASL Signing Avatar Replies (`POST /v1/sign/generations`)**.

## Verification, A/B Switches & Final Freeze Discipline
1. Run syntax check and unit tests locally:
   ```bash
   npm run check && npm test
   ```
2. **Optional Query Switches**:
   - Default (`https://signintake-md.vercel.app`): `v1.5.0` (`continuous=true`, `fps=30`, `rtcStable=1`, SDP `300/750/900 kbps`, `admitted -> 0.0s` + `preroll_frames: 0`, adaptive `640×360 / 480×270` high-BPP floor).
   - Override switches: `?rtcStable=0` (reverts stabilization to unpinned defaults), `?rtcContinuous=0|1`, `?rtcFps=15|30`, `?rtcDegrade=480p|maintain-resolution|balanced`.
3. **Final Freeze Discipline**:
   - Deploy `v1.5.0` (preserving `public/clips/*.mp4`, excluding `.env`). Run **Sample 1 Red Flags 3 consecutive rounds** (`>= 4` red flags on every round) + **Local Unseen (`0` false red flags)** + **Sample 3 Handwashing (`0` symptoms / `0` red flags)**.
   - If all pass -> permanently freeze `v1.5.0` for demo video recording and submission through **January 5, 2027**; if any round fails -> immediately Promote `v1.4.4` (`3241ea9`) on Vercel Production with zero further code changes.
