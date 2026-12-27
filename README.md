# SignIntake MD (v1.4.8)

**First-10-Minute Bidirectional ASL-to-English & Signing-Avatar Urgent & ER Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Core Capabilities
- **Patient ASL Intake (Left Station)**:
  - **Public-Domain CDC ASL Samples (`17 U.S.C. § 105`)**: 3 clinical contrast benchmarks (Emergency Red-Flag Quartet, Home Isolation Guidance, and Zero-Symptom Handwashing Control) with server-side quota caching and one-click `iris.5.glimpse` vs. `iris.5.gaze` side-by-side comparison.
  - **Short ASL Clip Upload (`<= 25 MB`)**: Supports both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - **WebRTC Real-Time Streaming (`POST /v1/realtime/client_secrets` -> `POST /v1/realtime/calls`)**:
    - **Multi-Sentence Continuous Mode (`continuous: true` + `Sign-Speak-Beta: slr-continuous`, Default ON with `iris.5.gaze`)**: Locks phrases sequentially across sentence pauses (`$0` extra charge, `0.0%` BLEURT loss on `iris.5.gaze`), sends `{ event_id, type: "slr.start", preroll_frames: 30 }` on `session.admitted`, and drains final frames for `1.2s` (`1200 ms`) after clip `ended` before sending a single idempotent `slr.stop`.
    - **Official Sign-Speak SDP Media Ordering (`m=audio` #0 -> `m=video` #1)**: Prepends `pc.addTransceiver("audio")` before attaching the video track (`direction: "sendonly"`, verified active `RTCRtpSender` encodings, and logged Offer/Answer `m=` lines & codecs).
    - **Play-Then-Capture Direct `video.captureStream(30)`**: Verifies visible non-zero `<video>` geometry, executes `await video.play()` + first-frame advance before `video.captureStream(30)` (zero canvas bridging, zero paused pre-capture), enumerates all `outbound-rtp` entries individually, and awaits `slr.transcript.done` up to 20s.
    - **v1.4.8 Stable 640px Video Profile (anti 320x180 bandwidth-ramp)**: Chrome starts each PeerConnection at ~300 kbps estimated bandwidth, so the encoder may send a 640x360 signer clip at 320x180 until BWE ramps up — which can outlast a 28s clip. v1.4.8 adds `x-google-start/min/max-bitrate=1200/600/2500` fmtp hints to the remote answer (falls back to the untouched answer if rejected), pins the video sender to `maxBitrate=2.5 Mbps`, `scaleResolutionDownBy=1`, `degradationPreference="maintain-resolution"` (+ `track.contentHint="detail"`), and logs a per-session resolution histogram (`rtp.resolution_ok` / `rtp.resolution_degraded`). When >20% of polls were below 480px, the UI discloses the degradation and asks to verify via the file-upload path. A/B baseline: append `?rtcStable=0` to the URL.
- **Nurse Triage Console (Right Station)**:
  - **Clause-Scoped Negation & Full-Matrix Clinical Extraction (`v1.4.7` P0 / P1 / P2)**: Confines negation to its syntactic sub-clause (stripping parentheticals & relative comparison clauses such as `(which is not like before)`, excluding all `not like before / usual / normal / oneself / yourself / normal self` comparative idioms, and resetting across `, or have / feel / are` boundaries while preserving true negations), and extracts independent P0 emergency red flags (respiratory distress, chest pain/pressure vs. site-unspecified persistent pressure or pain without fabricated anatomy, acute confusion / `not acting like self`, difficulty waking / staying awake, cyanosis, FAST stroke, seizure/syncope, anaphylaxis, severe bleeding).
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
