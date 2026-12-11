import "server-only";

/**
 * Minimal Gemini client.
 *
 * Uses the REST endpoint directly (no SDK) and a single model, as requested.
 * `failed` distinguishes a model/network failure (caller should show
 * "assistant unavailable") from a successful response whose text is "UNKNOWN"
 * (caller escalates the question to the trainer).
 */

export type GeminiResult = { text: string | null; failed: boolean };

const MODEL = "gemini-3.5-flash-lite";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

type GeminiResponse = {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
};

export async function askGemini(prompt: string): Promise<GeminiResult> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { text: null, failed: true };

  try {
    const response = await fetch(`${ENDPOINT}/${MODEL}:generateContent?key=${key}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // The free tier is fast when warm but occasionally slow; give it 20s.
      signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 220,
          // Low thinking keeps replies around one second instead of ~8s.
          thinkingConfig: { thinkingLevel: "low" },
        },
      }),
    });

    if (!response.ok) return { text: null, failed: true };

    const data = (await response.json()) as GeminiResponse;
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join("")
      .trim();

    return { text: text.length > 0 ? text : null, failed: false };
  } catch {
    return { text: null, failed: true };
  }
}
