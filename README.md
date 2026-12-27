# SignIntake MD (v1.4.9)

**First-10-Minute Bidirectional ASL-to-English & Signing-Avatar Urgent & ER Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Core Capabilities
- **Patient ASL Intake (Left Station)**:
  - **Public-Domain CDC ASL Samples (`17 U.S.C. § 105`)**: 3 clinical contrast benchmarks (Emergency Red-Flag Quartet, Home Isolation Guidance, and Zero-Symptom Handwashing Control) with server-side quota caching and one-click `iris.5.glimpse` vs. `iris.5.gaze` side-by-side comparison.
  - **Short ASL Clip Upload (`<= 25 MB`)**: Supports both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - **WebRTC Real-Time Streaming (`POST /v1/realtime/client_secrets` -> `POST /v1/realtime/calls`)**:
    - **640×360 @ 15fps High-Clarity Handshape Default & Bitrate Stabilization (`v1.4.8–v1.4.9`)**: Defaults to `fps: 15` (synchronized across Sign-Speak `slr.fps`, `captureStream(15)`, `maxFramerate: 15`, and proportional starvation threshold `8 fps`) to **2× bits/frame** under 300–500 kbps cross-border links (30 fps selectable in UI or `?rtcFps=30`), locks `contentHint = "detail"`, `degradationPreference: "maintain-resolution"`, `scaleResolutionDownBy: 1.0`, `maxBitrate: 900_000` (`900/720/750 kbps`), and applies conservative remote-answer SDP hints (`min=300 / start=750 / max=900 kbps`; `?rtcStable=0` A/B toggle).
    - **Single-Utterance ER Triage Default + Opt-In Multi-Sentence Continuous (`v1.4.9`)**: Defaults `continuous: false` on `iris.5.gaze` so full-context decoding avoids early red-flag mis-locking; toggling the checkbox enables `continuous: true` (`Sign-Speak-Beta: slr-continuous`, `$0` extra) for long multi-sentence clips.
    - **Zero-Drop `0.00s @ 1.0x` Admitted Alignment (`v1.4.9`)**: Preserves official `m=audio` #0 -> `m=video` #1 (`sendonly`) and `play()` before `captureStream()`. If handshake/waiting room drifts past `0.35s` (e.g. `t=1.83s` at `0.25x`), performs an in-place playing seek to `0.00s @ 1.0x` (zero `pause()`, zero `replaceTrack()`) BEFORE emitting `slr.start` (with `preroll_frames: 0` on loopback so zero slow-motion frames enter SLR), and drains `1.2s` after `ended` before a single idempotent `slr.stop`.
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
