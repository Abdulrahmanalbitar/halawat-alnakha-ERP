import { useSyncExternalStore } from 'react';

/** What Chrome and the like hand over when the system can be put on the home screen as an app. */
interface Offer extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
const inBrowser = typeof window !== 'undefined';
let offer: Offer | undefined,
  installed =
    inBrowser &&
    (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
const heard = new Set<() => void>(),
  tell = () => heard.forEach(f => f());
if (inBrowser) {
  // It comes once, soon after the page has opened, so it is caught here and kept for the button
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    offer = e as Offer;
    tell();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    offer = undefined;
    tell();
  });
}
export type Way = 'offer' | 'share' | 'menu';
/** How this phone puts the app on its home screen: by a button of ours, by the share button of an iPhone, or by the browser's menu. */
const way = (): Way | undefined => {
  if (!inBrowser || installed || window.self !== window.top || location.protocol !== 'https:') return;
  if (offer) return 'offer';
  const apple = /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return apple ? 'share' : /Android/.test(navigator.userAgent) ? 'menu' : undefined;
};
export const useWay = () =>
  useSyncExternalStore(
    f => {
      heard.add(f);
      return () => heard.delete(f);
    },
    way,
    () => undefined,
  );
export async function install() {
  const x = offer;
  if (!x) return;
  await x.prompt();
  if ((await x.userChoice).outcome === 'accepted') offer = undefined;
  tell();
}
