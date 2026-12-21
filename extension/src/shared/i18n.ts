import englishMessages from "../../_locales/en/messages.json";

export type MessageKey = keyof typeof englishMessages;

function isMessageKey(key: string): key is MessageKey {
  return Object.hasOwn(englishMessages, key);
}

export function translate(key: MessageKey): string {
  return chrome.i18n.getMessage(key) || englishMessages[key].message;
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
