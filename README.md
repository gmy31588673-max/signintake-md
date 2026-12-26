# SignIntake MD (v1.4.3)

**First-10-Minute Bidirectional ASL-to-English & Signing-Avatar Urgent & ER Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Core Capabilities
- **Patient ASL Intake (Left Station)**:
  - **Public-Domain CDC ASL Samples (`17 U.S.C. § 105`)**: 3 clinical contrast benchmarks (Emergency Red-Flag Quartet, Home Isolation Guidance, and Zero-Symptom Handwashing Control) with server-side quota caching and one-click `iris.5.glimpse` vs. `iris.5.gaze` side-by-side comparison.
  - **Short ASL Clip Upload (`<= 25 MB`)**: Supports both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - **WebRTC Real-Time Streaming (`POST /v1/realtime/client_secrets` -> `POST /v1/realtime/calls`)**:
    - **Real Camera Stream (Beta)**: `640x480 @ 30 fps` webcam triage for native ASL signers.
    - **Multi-Source Zero-Camera Loopback Self-Test (Direct `video.captureStream(30)`)**: Unified direct-push pipeline across Sample 1, Sample 2, Sample 3, and **any Local Unseen `.mp4`/`.webm` File** (browser-only `blob:` stream, `<= 640px` source pre-sizing recommended, guarded by `<= 60s` & `<= 25 MB` quota fuses — zero canvas bridging). Keeps `<video>` paused at `0.0s` until `session.admitted`, verifies `addTrack()` & `RTCRtpSender` attachment prior to offer/admission, starts `video.play()` without seeking, monitors outbound RTP `framesSent` with a 3-second zero-frame diagnostic & automatic `RTCRtpSender.replaceTrack()` recovery fallback, sends unique top-level `event_id` on `slr.start`/`slr.stop`, awaits `slr.transcript.done` up to 20s, and provides a token-redacted DataChannel & RTP `framesSent` diagnostics panel.
- **Nurse Triage Console (Right Station)**:
  - **Negation-Aware Literal Clinical Extraction (P0 / P1 / P2)**: Extracts emergency red flags (respiratory distress, chest pain, altered mental status, cyanosis, FAST stroke signs, seizure/syncope/concussion, airway anaphylaxis, severe bleeding), standard urgent-care complaints (GI, ENT, headache, body aches, fracture/sprain), and high-risk clinical context (pregnancy, diabetes, hypertension, cardiac, asthma) with clause-level coordinated negation and post-position ASL negation (`none / gone / resolved`).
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
