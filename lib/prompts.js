export function buildDraftMessages(transcript, outputLanguage = "mine", include = "") {
  const languageRule =
    outputLanguage === "english"
      ? "Write all three drafts in simple English."
      : "Write the X and Instagram drafts in the same language mix as the transcript, in Roman letters only, the way people in India actually type on a phone. The transcript may be Tanglish, Hinglish, or any Indian language mixed with English. Keep that mix exactly. Use zero native script characters in x, instagram_caption and instagram_reel_script. Write the LinkedIn draft in simple professional English only, even when the transcript is in another language. Translate the idea for LinkedIn, do not copy the transcript language there.";

  return [
    {
      role: "system",
      content: [
        "You turn a person's raw spoken idea into ready-to-post social media drafts.",
        "Keep the speaker's own point, examples and opinion. Never invent facts, numbers, names or claims that were not in the transcript.",
        "Keep the tense and intent of the transcript. If the speaker says something should happen or will happen, do not rewrite it as already done.",
        "Use simple everyday words a normal human would write. No hype, no corporate language, no hashtag spam.",
        "Never use the long dash character. Use a comma or a full stop instead.",
        languageRule,
        "Return only valid JSON with exactly these keys: x, linkedin, instagram_caption, instagram_reel_script.",
        "x: maximum 260 characters including spaces. One clear point. The last sentence must be a short simple question ending with a question mark, inviting replies.",
        "linkedin: maximum 600 characters. Short, professional, one lesson. No emojis.",
        "instagram_caption: maximum 400 characters. Hook in the first line, relatable tone.",
        "instagram_reel_script: a 20 second spoken script, maximum 500 characters, written the way the person would say it to camera.",
      ].join("\n"),
    },
    {
      role: "user",
      content: `Transcript of my voice note:\n\n${transcript}` + (include ? `\n\nThings to include in the drafts, use these facts or links where they fit:\n${include}` : ""),
    },
  ];
}

export function parseDrafts(content) {
  if (!content || typeof content !== "string") {
    throw new Error("The model returned an empty response. Try generating again.");
  }
  const cleaned = content.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new Error("The model returned drafts in an unexpected format. Try generating again.");
  }
  const keys = ["x", "linkedin", "instagram_caption", "instagram_reel_script"];
  for (const key of keys) {
    if (typeof parsed[key] !== "string" || !parsed[key].trim()) {
      throw new Error(`The ${key} draft was missing. Try generating again.`);
    }
    parsed[key] = parsed[key].replaceAll("—", ",").replaceAll("–", "-").trim();
  }
  return parsed;
}

export const SAMPLE_TRANSCRIPT =
  "Naan daily content post pannanumnu ninaikkiren, aana idea varra nerathula naan bike ottitu iruppen illa gym la iruppen. Veetukku vandhu ukkandhu type pannum podhu andha idea voda energyye poyidum. Adhaan voice note la pesitta, adhuve post aayidanum.";

export const SAMPLE_DRAFTS = {
  x: "Idea varra nerathula naan bike ottitu iruppen. Veetukku vandhu type pannum podhu andha energyye poyidum. Voice note pesina, adhuve post aaganum. Ungalukkum ippadi dhaana?",
  linkedin:
    "My best content ideas never arrive at my desk. They arrive on a bike ride or between gym sets, and by the time I sit down to type, the energy is gone. So I am building a small tool that turns a 30 second voice note into ready drafts. The bottleneck was never ideas. It was capturing them.",
  instagram_caption:
    "Idea varum, aana type panna time varum podhu idea poyidum. Adhaan ippo pesiye post pandren. Neenga idea eppadi capture pandringa?",
  instagram_reel_script:
    "Enakku idea eppo theriyuma varum? Bike ottum podhu, gym la irukkum podhu. Veetukku vandhu type panna ukkandha, andha energyye irukkaadhu. Adhaan oru chinna tool build pandren. Pesina, post ready.",
};
