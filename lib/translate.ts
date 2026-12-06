// Translation adapter. The provider is chosen by TRANSLATOR on the server:
//   none (default) – not configured: every request fails honestly, so entries
//                    go to "language check needed" instead of being guessed.
//   mock           – development/tests only: tags text with the target language
//                    and keeps numbers, so flows can be exercised end to end.
// A paid provider is added here behind the same interface once approved; its
// key stays on the server.
import type { Lang } from "./i18n";

export type Translation = { ok: true; text: string; provider: string } | { ok: false; reason: "not_configured" | "failed" };
export type Translator = { name: string; translate(text: string, from: Lang, to: Lang): Promise<Translation> };

const none: Translator = {
  name: "none",
  async translate() {
    return { ok: false, reason: "not_configured" };
  },
};

const mock: Translator = {
  name: "mock",
  async translate(text, from, to) {
    if (from === to) return { ok: true, text, provider: "mock" };
    if (text.includes("#fail")) return { ok: false, reason: "failed" };
    return { ok: true, text: `[${to}] ${text.replace(/^\[[a-z]{2}\] /, "")}`, provider: "mock" };
  },
};

export function getTranslator(): Translator {
  if (process.env.TRANSLATOR === "mock") {
    if (process.env.VERCEL_ENV === "production") return none;
    return mock;
  }
  return none;
}

export async function translate(text: string, from: Lang, to: Lang): Promise<Translation> {
  const clean = text.trim();
  if (!clean) return { ok: false, reason: "failed" };
  if (from === to) return { ok: true, text: clean, provider: "identity" };
  try {
    return await getTranslator().translate(clean, from, to);
  } catch {
    return { ok: false, reason: "failed" };
  }
}
