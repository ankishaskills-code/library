import "server-only";
import { env } from "../../env";

/**
 * Provider-independent LLM adapter. Switch providers purely through environment variables:
 *  - openai_compatible: Groq (https://api.groq.com/openai/v1), Ollama (http://localhost:11434/v1),
 *                       OpenRouter, Together, vLLM, LM Studio, OpenAI ...
 *  - gemini:            Google Gemini API (free tier where eligible)
 *  - none:              AI features are disabled and clearly reported as such.
 */
export class AiDisabledError extends Error { constructor() { super("AI provider not configured (AI_PROVIDER=none)"); } }

export interface AiProvider { name: string; model: string; complete(system: string, user: string, opts?: { json?: boolean; temperature?: number; maxTokens?: number }): Promise<string> }

function openAiCompatible(): AiProvider {
  const e = env();
  if (!e.AI_BASE_URL || !e.AI_MODEL) throw new Error("AI_BASE_URL and AI_MODEL are required for openai_compatible");
  return {
    name: "openai_compatible", model: e.AI_MODEL,
    async complete(system, user, opts = {}) {
      const res = await fetch(`${e.AI_BASE_URL!.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(e.AI_API_KEY ? { authorization: `Bearer ${e.AI_API_KEY}` } : {}) },
        body: JSON.stringify({
          model: e.AI_MODEL, temperature: opts.temperature ?? 0.2, max_tokens: opts.maxTokens ?? 1500,
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
          ...(opts.json ? { response_format: { type: "json_object" } } : {}),
        }),
        signal: AbortSignal.timeout(90_000),
      });
      const j = (await res.json()) as { choices?: { message: { content: string } }[]; error?: { message: string } };
      if (!res.ok) throw new Error(`AI error ${res.status}: ${j.error?.message ?? "unknown"}`);
      return j.choices?.[0]?.message.content ?? "";
    },
  };
}

function gemini(): AiProvider {
  const e = env();
  if (!e.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is required for gemini");
  return {
    name: "gemini", model: e.GEMINI_MODEL,
    async complete(system, user, opts = {}) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${e.GEMINI_MODEL}:generateContent`, {
        method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": e.GEMINI_API_KEY! },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { temperature: opts.temperature ?? 0.2, maxOutputTokens: opts.maxTokens ?? 1500, ...(opts.json ? { responseMimeType: "application/json" } : {}) },
        }),
        signal: AbortSignal.timeout(90_000),
      });
      const j = (await res.json()) as { candidates?: { content: { parts: { text: string }[] } }[]; error?: { message: string } };
      if (!res.ok) throw new Error(`Gemini error ${res.status}: ${j.error?.message ?? "unknown"}`);
      return j.candidates?.[0]?.content.parts.map((p) => p.text).join("") ?? "";
    },
  };
}

export function aiProvider(): AiProvider {
  switch (env().AI_PROVIDER) {
    case "openai_compatible": return openAiCompatible();
    case "gemini": return gemini();
    default: throw new AiDisabledError();
  }
}
export const aiEnabled = () => env().AI_PROVIDER !== "none";

/** Parses JSON from model output, tolerating ```json fences. */
export function parseJsonLoose<T>(s: string): T {
  const cleaned = s.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  const start = cleaned.search(/[[{]/);
  return JSON.parse(start > 0 ? cleaned.slice(start) : cleaned) as T;
}
