import englishMessages from "../../_locales/en/messages.json";

export type MessageKey = keyof typeof englishMessages;

export const translate = (key: MessageKey): string => chrome.i18n.getMessage(key) || englishMessages[key].message;
