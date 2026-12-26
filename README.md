# SignIntake MD

**Bidirectional ASL-to-English & Signing-Avatar Urgent Care Triage Workstation**  
Built for **The IRIS 5 Hackathon: Build with Sign-Speak** (`https://www.sign-speak.com/hackathon`).

## Features
- **Patient ASL Intake (Left Station)**:
  - Instant one-click U.S. CDC Public-Domain ASL medical samples (17 U.S.C. § 105) with server-side quota caching.
  - Short ASL clip upload (`<= 25 MB`) supporting both inline Base64 and two-step `POST /v1/files` (`purpose=input` before `file`).
  - Live browser WebRTC streaming (`640x480 @ 30 fps`) over `POST /v1/realtime/calls` using a 60-second single-use `s8k_cs_...` token minted by `/api/realtime-token`.
- **Nurse Triage Console (Right Station)**:
  - Zero-hallucination structured clinical intake fields extracted strictly from verbatim English recognition text + optional 0–10 visual pain scale.
  - Click-to-seek timestamped segments (`segments[]`) and `.vtt` caption export.
  - Nurse audio readout (`POST /v1/audio/speech`) and ASL Signing Avatar follow-up replies (`POST /v1/sign/generations`).
- **Transparent Demo Mode**:
  - Opens cleanly even before `SIGN_SPEAK_API_KEY` is configured, clearly labeling preset sample transcripts as **DEMO DATA** without ever faking live API calls.

## Recommended Quota-Saving Step: Trim 15s Public-Domain Clips
The default Wikimedia Commons URLs point to full 2–3 minute CDC public-domain videos. To ensure live `POST /v1/sign/translations` runs consume only ~15 seconds of your 10-hour rolling 30-day input quota, place 15–18s trimmed MP4 clips in `public/clips/`:

```bash
mkdir -p public/clips
ffmpeg -ss 00:00:08 -to 00:00:26 -i "https://upload.wikimedia.org/wikipedia/commons/9/99/ASL_Video_Series-_Caring_for_Someone_at_Home_Who_May_Have_COVID-19.webm" -vf scale=640:-2 -c:v libx264 -an public/clips/cdc-symptom-care-18s.mp4
ffmpeg -ss 00:00:06 -to 00:00:21 -i "https://upload.wikimedia.org/wikipedia/commons/4/47/ASL_Video_Series-_What_You_Need_to_Know_About_Handwashing.webm" -vf scale=640:-2 -c:v libx264 -an public/clips/cdc-handwashing-15s.mp4
ffmpeg -ss 00:00:05 -to 00:00:21 -i "https://upload.wikimedia.org/wikipedia/commons/e/e5/Protective_Actions_for_Radiation_Emergencies_-_Get_Inside,_Stay_Inside,_Stay_Tuned_(ASL).webm" -vf scale=640:-2 -c:v libx264 -an public/clips/cdc-emergency-16s.mp4
```

`public/app.js` automatically detects `/clips/*.mp4` when present and uses them for live API translation!

## Deploy on Vercel (Free Hobby Tier)
1. Push this repository to GitHub (confirm `.env` is excluded by `.gitignore`).
2. Import the repository in Vercel (`Framework Preset: Other`).
3. In **Vercel Project Settings -> Environment Variables**, add:
   - `SIGN_SPEAK_API_KEY` = `s8k_sk_...` (your server secret key from `https://client.sign-speak.com`)
4. Deploy and keep the deployment live through **January 5, 2027**.
