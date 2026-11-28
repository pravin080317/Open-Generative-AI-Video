// Direct official Google Gemini REST API adapter for storyboard planning.
// Uses official Google AI Studio endpoints (e.g. gemini-1.5-flash).

const BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

function getApiKey(env = process.env) {
  return env.GEMINI_API_KEY || '';
}

function getModel(env = process.env) {
  return env.GEMINI_MODEL || 'gemini-3.5-flash';
}

function systemInstruction() {
  return [
    'You are an expert film director and viral video creator for YouTube Shorts and Instagram Reels.',
    'Write an original 6-scene video storyboard as JSON.',
    'Preserve the project schema: topic, recipe, language, format, character identity and scene count.',
    'Write a complete short-form arc with a high-retention hook in scene 1, escalation in scenes 2-4, and payoff in scene 6.',
    'Each scene requires: direction, visual prompt, spoken dialogue, and caption (must exactly match dialogue).',
    'Target 12-16 spoken words per 8-second scene. Use one recurring narrator/host.',
    'Ensure strong visual and costume continuity across all prompts.',
    'Return ONLY the valid project JSON object. No markdown fences, no explanatory text.'
  ].join(' ');
}

async function plan(project, { apiKey, model, fetchImpl = fetch } = {}) {
  const key = apiKey || getApiKey();
  if (!key) throw new Error('GEMINI_API_KEY is not set. Add it to .env.local or pass it in.');

  const targetModel = model || getModel();
  const url = `${BASE_URL}/${encodeURIComponent(targetModel)}:generateContent?key=${encodeURIComponent(key)}`;

  const promptText = `${systemInstruction()}\n\nProject blueprint:\n${JSON.stringify(project, null, 2)}`;

  const payload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: promptText }]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      temperature: 0.7,
      maxOutputTokens: 4096
    }
  };

  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const errorBody = await response.text();
    let msg = `Gemini API HTTP ${response.status}`;
    try {
      const parsed = JSON.parse(errorBody);
      if (parsed.error?.message) msg += `: ${parsed.error.message}`;
    } catch {}
    throw new Error(msg);
  }

  const result = await response.json();
  const text = result.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text || typeof text !== 'string') {
    throw new Error('Gemini API returned an empty storyboard response.');
  }

  let cleaned = text.trim();
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  let parsedJson;
  try {
    parsedJson = JSON.parse(cleaned);
  } catch (err) {
    throw new Error(`Failed to parse Gemini storyboard JSON: ${err.message}`);
  }

  if (!parsedJson || !Array.isArray(parsedJson.scenes)) {
    throw new Error('Gemini returned JSON without a valid scenes array.');
  }

  return parsedJson;
}

module.exports = {
  plan,
  getApiKey,
  getModel
};
