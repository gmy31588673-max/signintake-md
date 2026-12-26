# SignIntake MD (v1.4.4)

**First-10-Minute Bidirectional ASL-to-English & Signing-Avatar Urgent & ER Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Core Capabilities
- **Patient ASL Intake (Left Station)**:
  - **Public-Domain CDC ASL Samples (`17 U.S.C. § 105`)**: 3 clinical contrast benchmarks (Emergency Red-Flag Quartet, Home Isolation Guidance, and Zero-Symptom Handwashing Control) with server-side quota caching and one-click `iris.5.glimpse` vs. `iris.5.gaze` side-by-side comparison.
  - **Short ASL Clip Upload (`<= 25 MB`)**: Supports both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - **WebRTC Real-Time Streaming (`POST /v1/realtime/client_secrets` -> `POST /v1/realtime/calls`)**:
    - **Official Sign-Speak SDP Media Ordering (`m=audio` #0 -> `m=video` #1)**: Prepends `pc.addTransceiver("audio")` before attaching the video track (`direction: "sendonly"`, verified active `RTCRtpSender` encodings, and logged Offer/Answer `m=` lines & codecs) as required by Sign-Speak `/v1/realtime/calls`.
    - **Play-Then-Capture Direct `video.captureStream(30)`**: Verifies visible non-zero `<video>` geometry, starts `video.play()` before invoking `video.captureStream(30)` (preventing muted/dormant capture tracks), crawls at `0.25x` during handshake (`<= 0.6s` cap) and restores `1.0x` on `session.admitted` with zero `currentTime` seeking across Sample 1–3 and browser-only `blob:` Local Unseen Files.
    - **Per-Entry `outbound-rtp` & Media Pipeline Diagnostics**: Logs every `outbound-rtp` report individually, monitors `<video>` `readyState` / `videoWidth` / `paused` / `currentTime` delta / `track.muted` / `sender.track.id`, and retains unique top-level `event_id`, 3s `replaceTrack()` self-rescue, and 20s `slr.transcript.done` finalization grace.
- **Nurse Triage Console (Right Station)**:
  - **Negation-Aware Literal Clinical Extraction (P0 / P1 / P2)**: Extracts emergency red flags, standard urgent-care complaints, and high-risk clinical context with clause-level coordinated negation and post-position ASL negation (`none / gone / resolved`).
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
