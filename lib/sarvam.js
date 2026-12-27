import { SarvamAIClient } from "sarvamai";
import { buildDraftMessages, parseDrafts, SAMPLE_DRAFTS, SAMPLE_TRANSCRIPT } from "./prompts.js";

// Get your Sarvam AI API subscription key here: https://indus.sarvam.ai/key-management?ref=docs
const apiKey = process.env.SARVAM_API_KEY;
export const demoMode = !apiKey;

const client = apiKey ? new SarvamAIClient({ apiSubscriptionKey: apiKey }) : null;

const TTS_MODEL = process.env.SARVAM_TTS_MODEL || "bulbul:v4-flash";
const TTS_SPEAKER_TA = process.env.SARVAM_TTS_SPEAKER_TA || "gokul_ta_narration";
const TTS_SPEAKER_EN = process.env.SARVAM_TTS_SPEAKER_EN || "simran_en_customer";

function friendlyError(error, fallback) {
  const status = error?.statusCode || error?.status;
  if (status === 403) return new Error("Sarvam rejected the API key. Check the key and credits on Indus.");
  if (status === 429) return new Error("Too many requests right now. Wait a few seconds and try again.");
  if (status === 402) return new Error("Sarvam credits look exhausted. Check the balance on Indus.");
  return new Error(fallback);
}

export async function transcribeAudio(buffer, filename, contentType, languageCode) {
  if (demoMode) {
    return { transcript: SAMPLE_TRANSCRIPT, language_code: "ta-IN", demo: true };
  }
  try {
    const file = new File([buffer], filename || "voice-note.webm", {
      type: contentType || "audio/webm",
    });
    const response = await client.speechToText.transcribe({
      file,
      model: "saaras:v4",
      mode: "translit",
      language_code: languageCode || "unknown",
    });
    if (!response.transcript?.trim()) {
      throw new Error("Could not hear anything clear in that clip. Try again a little louder.");
    }
    return { transcript: response.transcript.trim(), language_code: response.language_code || "ta-IN" };
  } catch (error) {
    if (error.message?.startsWith("Could not hear")) throw error;
    throw friendlyError(error, "Transcription failed. Check the clip is under 30 seconds and try again.");
  }
}

async function callDraftModel(messages) {
  const response = await client.chat.completions({
    model: "sarvam-105b",
    messages,
    reasoning_effort: null,
    temperature: 0.6,
    max_tokens: 1200,
    response_format: { type: "json_object" },
  });
  return parseDrafts(response.choices?.[0]?.message?.content);
}

export async function generateDrafts(transcript, outputLanguage) {
  if (demoMode) return { ...SAMPLE_DRAFTS, demo: true };
  try {
    let drafts = await callDraftModel(buildDraftMessages(transcript, outputLanguage));
    if (drafts.x.length > 280) {
      const retry = await callDraftModel([
        ...buildDraftMessages(transcript, outputLanguage),
        {
          role: "user",
          content: `Your previous X draft was ${drafts.x.length} characters, over the limit. Rewrite all drafts, and keep x under 240 characters this time: ${drafts.x}`,
        },
      ]);
      if (retry.x.length < drafts.x.length) drafts = retry;
    }
    return drafts;
  } catch (error) {
    if (error.message?.includes("draft") || error.message?.includes("model returned")) throw error;
    throw friendlyError(error, "Draft generation failed. Try again in a few seconds.");
  }
}

export async function synthesizeSpeech(text, languageCode) {
  if (demoMode) return null;
  const lang = languageCode || "en-IN";
  const speakers = { "ta-IN": TTS_SPEAKER_TA, "en-IN": TTS_SPEAKER_EN, "hi-IN": "ishita_hi_devotional", "te-IN": "kavitha_te_conversation" };
  try {
    const response = await client.textToSpeech.convert({
      text: text.slice(0, 2400),
      language_code: lang,
      model: TTS_MODEL,
      ...(speakers[lang] ? { speaker: speakers[lang] } : {}),
      output_audio_codec: "mp3",
      speech_sample_rate: 24000,
    });
    const base64 = (response.audios || []).join("");
    if (!base64) throw new Error("Voice preview came back empty. Try again.");
    return Buffer.from(base64, "base64");
  } catch (error) {
    if (error.message?.startsWith("Voice preview")) throw error;
    throw friendlyError(error, "Voice preview failed. The draft text is still ready to copy.");
  }
}
