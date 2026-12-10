import { hydrateRoot } from 'react-dom/client';
import i18n from '../../i18n';
import { DocsSiteApp } from './DocsSiteApp';
import { createDocsSiteRouter, prepareDocsSiteHydration } from './router';
import { docsSite, siteBaseFromAssets, siteLanguageOf } from './site';
import '../../styles/index.css';

// The page's language is the one of its address, not the one the panel saved or the browser's (the
// panel's i18n already changed <html lang> to that one when it loaded).
const siteBase = siteBaseFromAssets(import.meta.env.BASE_URL);
const language = siteLanguageOf(window.location.pathname, siteBase);
const site = docsSite(language, siteBase);
const router = createDocsSiteRouter(site);

void (async () => {
  await i18n.changeLanguage(language);
  await prepareDocsSiteHydration(router);
  hydrateRoot(document.getElementById('root')!, <DocsSiteApp site={site} router={router} />);
})();
