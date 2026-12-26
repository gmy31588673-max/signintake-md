# SignIntake MD (v1.4.1)

**First-10-Minute Bidirectional ASL-to-English & Signing-Avatar Urgent & ER Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Core Capabilities
- **Patient ASL Intake (Left Station)**:
  - **Public-Domain CDC ASL Samples (`17 U.S.C. § 105`)**: 3 clinical contrast benchmarks (Emergency Red-Flag Quartet, Home Isolation Guidance, and Zero-Symptom Handwashing Control) with server-side quota caching and one-click `iris.5.glimpse` vs. `iris.5.gaze` side-by-side comparison.
  - **Short ASL Clip Upload (`<= 25 MB`)**: Supports both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - **WebRTC Real-Time Streaming (`POST /v1/realtime/client_secrets` -> `POST /v1/realtime/calls`)**:
    - **Real Camera Stream (Beta)**: `640x480 @ 30 fps` webcam triage for native ASL signers.
    - **Multi-Source Zero-Camera Loopback Self-Test (`captureStream(30)`)**: Switch between Sample 1, Sample 2, Sample 3, or **any Local Unseen `.mp4`/`.webm` File** (browser-only `blob:` stream, never uploaded to server storage, guarded by `<= 60s` & `<= 25 MB` quota fuses and live credit estimator), waiting for `session.admitted` and finalizing on `slr.transcript.done`, explicitly labeled `Loopback Self-Test · CDC Public Domain · Not a live camera` or `Loopback Self-Test · Local Unseen File · Not a live camera`.
- **Nurse Triage Console (Right Station)**:
  - **Negation-Aware Literal Clinical Extraction (P0 / P1 / P2)**: Extracts emergency red flags (respiratory distress, chest pain, altered mental status, cyanosis, FAST stroke signs, seizure/syncope/concussion, airway anaphylaxis, severe bleeding), standard urgent-care complaints (GI, ENT, headache, body aches, fracture/sprain), and high-risk clinical context (pregnancy, diabetes, hypertension, cardiac, asthma) with clause-level coordinated negation and post-position ASL negation (`none / gone / resolved`).
  - **Deaf Patient Safety Read-Back Gate**: Requires patient confirmation before handoff; flagging an error warns the nurse to summon a Certified Deaf Interpreter (CDI).
  - **Nurse Audio Readout (`POST /v1/audio/speech`) & ASL Signing Avatar Replies (`POST /v1/sign/generations`)**: 4 concise ER triage quick prompts + live custom ASL generation.

## Public-Domain CDC Clip Preparation (`public/clips/`)
To protect your 10-hour rolling 30-day Sign-Speak input quota, place trimmed 15–28s CDC public-domain MP4 clips in `public/clips/`:

```bash
mkdir -p public/clips
ffmpeg -ss 00:01:00 -to 00:01:28 -i "https://upload.wikimedia.org/wikipedia/commons/0/03/ASL_Video_Series-_When_to_Get_Medical_Care_for_COVID-19.webm" -vf scale=640:-2 -c:v libx264 -an public/clips/cdc-emergency-redflags-28s.mp4
ffmpeg -ss 00:00:08 -to 00:00:26 -i "https://upload.wikimedia.org/wikipedia/commons/9/99/ASL_Video_Series-_Caring_for_Someone_at_Home_Who_May_Have_COVID-19.webm" -vf scale=640:-2 -c:v libx264 -an public/clips/cdc-symptom-care-18s.mp4
ffmpeg -ss 00:00:06 -to 00:00:21 -i "https://upload.wikimedia.org/wikipedia/commons/4/47/ASL_Video_Series-_What_You_Need_to_Know_About_Handwashing.webm" -vf scale=640:-2 -c:v libx264 -an public/clips/cdc-handwashing-15s.mp4
```

## Verification & Deployment (Vercel Free Hobby Tier)
1. Run syntax check and unit tests locally:
   ```bash
   npm run check && npm test
   ```
2. Push to GitHub (confirm `.env` is excluded by `.gitignore`).
3. In **Vercel Project Settings -> Environment Variables**, configure `SIGN_SPEAK_API_KEY` = `s8k_sk_...` (server-side only; never commit or expose in client code).
4. Keep the live prototype accessible without login through **January 5, 2027**.
