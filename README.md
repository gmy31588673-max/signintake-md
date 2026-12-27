# SignIntake MD (v1.4.8)

**First-10-Minute Bidirectional ASL-to-English & Signing-Avatar Urgent & ER Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Core Capabilities
- **Patient ASL Intake (Left Station)**:
  - **Public-Domain CDC ASL Samples (`17 U.S.C. § 105`)**: 3 clinical contrast benchmarks (Emergency Red-Flag Quartet, Home Isolation Guidance, and Zero-Symptom Handwashing Control) with server-side quota caching and one-click `iris.5.glimpse` vs. `iris.5.gaze` side-by-side comparison.
  - **Short ASL Clip Upload (`<= 25 MB`)**: Supports both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - **WebRTC Real-Time Streaming (`POST /v1/realtime/client_secrets` -> `POST /v1/realtime/calls`)**:
    - **640×360 Resolution & Bitrate Stabilization (`v1.4.8`)**: Sets `videoTrack.contentHint = "detail"`, `degradationPreference: "maintain-resolution"`, `scaleResolutionDownBy: 1.0`, and `maxBitrate: 900_000` (`900 kbps` primary / `720 kbps` Stage-1 in-place clamp / `750 kbps` Stage-2 conservative retry) so Chromium's GCC congestion estimator absorbs jitter via slight framerate flex instead of collapsing ASL handshapes to `320×180`, with bounded `1/1` auto-reopen (`DELETE` call hangup + honest UI degradation banner) and full codec/BWE/RTT/jitter/loss/CPU-encode telemetry.
    - **Multi-Sentence Continuous Mode (`continuous: true` + `Sign-Speak-Beta: slr-continuous`, Default ON with `iris.5.gaze`)**: Locks phrases sequentially across sentence pauses (`$0` extra charge, `0.0%` BLEURT loss on `iris.5.gaze`), sends `{ event_id, type: "slr.start", preroll_frames: 30 }` on `session.admitted`, and drains final frames for `1.2s` (`1200 ms`) after clip `ended` before sending a single idempotent `slr.stop`.
    - **Official Sign-Speak SDP Media Ordering (`m=audio` #0 -> `m=video` #1) & Play-Then-Capture Direct `video.captureStream(30)`**: Prepends `pc.addTransceiver("audio")` before `m=video` (`sendonly`), executes `await video.play()` before `video.captureStream(30)` with `0.25x` pre-admission crawl -> `1.0x` on `session.admitted` (zero seek, zero canvas bridge), and awaits `slr.transcript.done` up to 20s.
- **Nurse Triage Console (Right Station)**:
  - **Clause-Scoped Negation & Full-Matrix Clinical Extraction (`v1.4.7–v1.4.8` P0 / P1 / P2)**: Confines negation to its syntactic sub-clause (stripping parentheticals & relative comparison clauses such as `(which is not like before)`, excluding all `not like before / usual / normal / oneself / yourself / normal self` comparative idioms, and resetting across `, or have / feel / are` boundaries while preserving true negations), and extracts independent P0 emergency red flags (respiratory distress, chest pain/pressure vs. site-unspecified persistent pressure or pain without fabricated anatomy, acute confusion / `not acting like self`, difficulty waking / staying awake, cyanosis, FAST stroke, seizure/syncope, anaphylaxis, severe bleeding).
  - **Deaf Patient Safety Read-Back Gate**: Requires patient confirmation before handoff; flagging an error warns the nurse to summon a Certified Deaf Interpreter (CDI).
  - **Nurse Audio Readout (`POST /v1/audio/speech`) & ASL Signing Avatar Replies (`POST /v1/sign/generations`)**: 4 concise ER triage quick prompts + live custom ASL generation.

## Verification & Deployment (Vercel Free Hobby Tier)
1. Run syntax check and unit tests locally:
   ```bash
   npm run check && npm test
   ```
2. Push to GitHub (confirm `.env` is excluded by `.gitignore` and keep `public/clips/*.mp4` intact).
3. In **Vercel Project Settings -> Environment Variables**, configure `SIGN_SPEAK_API_KEY` = `s8k_sk_...` (server-side only; never commit or expose in client code).
4. Keep the live prototype accessible without login through **January 5, 2027**.
