import englishMessages from "../../_locales/en/messages.json";

export type MessageKey = keyof typeof englishMessages;

function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(englishMessages, key);
}

function toSubstitutions(substitutions: string | string[] | undefined): string[] {
  if (substitutions === undefined) {
    return [];
  }

  if (typeof substitutions === "string") {
    return [substitutions];
  }

  return substitutions;
}

function applySubstitutions(template: string, substitutions: string[]): string {
  return substitutions.reduce((message, substitution, index) => message.replaceAll(`$${index + 1}`, substitution), template);
}

export function translate(key: MessageKey, substitutions?: string | string[]): string {
  const fallbackMessage = applySubstitutions(englishMessages[key].message, toSubstitutions(substitutions));

  return chrome.i18n.getMessage(key, substitutions) || fallbackMessage;
}

function requireMessageKey(key: string | undefined): MessageKey {
  if (!key || !isMessageKey(key)) {
    throw new Error(`Unknown message key: ${key}`);
  }

  return key;
}

export function translateDocument(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((element) => {
    element.textContent = translate(requireMessageKey(element.dataset.i18n));
  });

  root.querySelectorAll<HTMLElement>("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", translate(requireMessageKey(element.dataset.i18nAria)));
  });
}
