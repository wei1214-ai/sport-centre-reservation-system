import "server-only";

/**
 * Minimal Gemini client.
 *
 * Uses the REST endpoint directly (no SDK) and a single model, as requested.
 * Returns null instead of throwing: callers treat a null as "the assistant could
 * not answer" and hand the question to the trainer.
 */

const MODEL = "gemini-3.5-flash-lite";
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

type GeminiResponse = {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
  }>;
};

export async function askGemini(prompt: string): Promise<string | null> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return null;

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

    if (!response.ok) return null;

    const data = (await response.json()) as GeminiResponse;
    const text = (data.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text ?? "")
      .join("")
      .trim();

    return text.length > 0 ? text : null;
  } catch {
    return null;
  }
}
