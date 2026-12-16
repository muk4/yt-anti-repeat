import englishMessages from "../../_locales/en/messages.json";

export type MessageKey = keyof typeof englishMessages;

const isMessageKey = (key: string): key is MessageKey => Object.hasOwn(englishMessages, key);

export const translate = (key: MessageKey): string => chrome.i18n.getMessage(key) || englishMessages[key].message;

export const translateDocument = (root: ParentNode): void => {
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((element) => {
    const key = element.dataset.i18n;

    if (!key || !isMessageKey(key)) {
      throw new Error(`Unknown message key: ${key}`);
    }

    element.textContent = translate(key);
  });
};
