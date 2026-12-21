import { IntlMessageFormat } from "intl-messageformat";
import { describe, expect, it } from "vitest";
import englishMessages from "../_locales/en/messages.json";
import polishMessages from "../_locales/pl/messages.json";
import manifest from "../manifest.json";

const locales = [
  { language: "en", messages: englishMessages },
  { language: "pl", messages: polishMessages },
];

function messageKeyFrom(placeholder: string) {
  return placeholder.slice("__MSG_".length, -"__".length);
}

describe("locale messages", () => {
  it.each(locales)("$language defines the same keys as English", ({ messages }) => {
    expect(Object.keys(messages).sort()).toEqual(Object.keys(englishMessages).sort());
  });

  it.each(locales)("$language has non-empty text under every key", ({ messages }) => {
    const emptyKeys = Object.entries(messages)
      .filter(([, entry]) => entry.message.trim() === "")
      .map(([key]) => key);

    expect(emptyKeys).toEqual([]);
  });

  it.each(locales)("$language messages parse as ICU MessageFormat", ({ language, messages }) => {
    for (const [key, entry] of Object.entries(messages)) {
      expect(() => new IntlMessageFormat(entry.message, language), key).not.toThrow();
    }
  });

  it("the manifest localizes its name, description and action title", () => {
    const placeholders = [manifest.name, manifest.description, manifest.action.default_title];

    for (const placeholder of placeholders) {
      expect(placeholder).toMatch(/^__MSG_[A-Za-z0-9_]+__$/);
      expect(englishMessages).toHaveProperty(messageKeyFrom(placeholder));
    }
  });

  it("declares English as the default locale", () => {
    expect(manifest.default_locale).toBe("en");
  });
});
