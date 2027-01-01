// Type-checks every t('…') key against the English file, so a typo or a
// removed text fails the build instead of showing a raw key on screen.
import 'i18next';
import type en from './locales/en.json';

declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
