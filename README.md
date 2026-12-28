# YapUp

Speak a 30 second idea in any Indian language, Tamil, Hindi, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi, Odia or English, mixed the way you actually speak. Get ready X, LinkedIn and Instagram drafts, and hear them read back before you post.

Built for the Sarvam Year-End Hackathon, Post More Online track.

Live demo: https://yapup.thangavel1652.workers.dev

## Why

People get ideas on bike rides and between gym sets, not at a desk. By the time they sit down to type, the energy is gone. YapUp captures the idea as a voice note and turns it into platform-ready drafts in one flow, so posting more online stops depending on sitting down to write.

## How it works

1. Record up to 30 seconds in the browser, or upload an audio clip.
2. Saaras v4 transcribes in translit mode, so Tanglish stays Tanglish.
3. The transcript is editable, so a wrong word can be fixed before generating.
4. Sarvam 105B writes three drafts in one structured call. X stays within 280 characters, LinkedIn is short professional English, Instagram gets a caption plus a 20 second reel script. Drafts stay in your own language mix, or switch to English.
5. Bulbul reads any draft back as a voice preview.

## Sarvam products used

- Saaras v4, speech to text, translit mode, any Indian language
- Sarvam 105B, draft generation with structured JSON output
- Bulbul, text to speech voice preview

All calls run on the server. The API key never reaches the browser.

## Run locally

```bash
npm install
cp .env.example .env   # add your SARVAM_API_KEY
npm start
```

Open http://localhost:3000 on your phone or computer. It is a mobile-first web app, so the phone browser is the main experience and no install is needed.

Without `SARVAM_API_KEY` the app runs in clearly labelled demo mode with sample data, so the full flow can be reviewed before credits are set up.

Get a key from Indus: https://indus.sarvam.ai/key-management

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `SARVAM_API_KEY` | none, demo mode | Sarvam API subscription key |
| `SARVAM_TTS_MODEL` | `bulbul:v4-flash` | Text to speech model |
| `SARVAM_TTS_SPEAKER_TA` | `gokul_ta_narration` | Tamil voice |
| `SARVAM_TTS_SPEAKER_EN` | `simran_en_customer` | English voice |
| `PORT` | `3000` | Server port |

## Tests

```bash
npm test
```

## Roadmap

- Direct share buttons for X, LinkedIn and Instagram
- More Indian languages beyond Tamil
- Saved drafts and a daily posting streak

## Stranger test

A first-time user tried YapUp with no instructions, recorded an idea, got all three drafts and listened back. The fix from that test: drafts now scroll into view after generation.
