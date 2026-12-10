import { BrowserLauncher } from '@xpm/core';
import { chromeLauncher } from './launcher';
import { data } from './storageServices';
import { embeddedLauncher } from './embedded/embeddedLauncher';

/** Lanzador que usa un navegador externo (Chromium/Gecko instalado): se controla por CDP o por proceso. */
const externalLauncher: BrowserLauncher = {
  launch: (profileId, url) => chromeLauncher.launchProfile(profileId, url),
  close: (profileId) => chromeLauncher.closeProfile(profileId),
  isActive: (profileId) => chromeLauncher.getProfileStatus(profileId),
  getActive: () => chromeLauncher.getActiveProfiles(),
  focusWindow: (profileId) => chromeLauncher.focusWindow(profileId),
  autoLogin: (profileId, username, password) => chromeLauncher.autoLogin(profileId, username, password),
  isLoggedIn: (profileId) => chromeLauncher.isLoggedIn(profileId),
  isOnHomeUrl: (profileId) => chromeLauncher.isOnHomeUrl(profileId),
  fillPinRecovery: (profileId, pin) => chromeLauncher.fillPinRecovery(profileId, pin),
  openChat: (profileId) => chromeLauncher.openChat(profileId),
  openUrl: (profileId, url) => chromeLauncher.openUrl(profileId, url),
  openThread: (profileId, texts, images) => chromeLauncher.openThread(profileId, texts, images),
  openQuote: (profileId, tweetId, text, images) => chromeLauncher.openQuote(profileId, tweetId, text, images),
  openReply: (profileId, tweetId, text, images) => chromeLauncher.openReply(profileId, tweetId, text, images),

  profileSaved: (profile) => chromeLauncher.updateProfileMetadata(profile.id, profile),
  profileDeleted: (profileId) => chromeLauncher.deleteProfileMetadata(profileId),
  afterLaunch: (profile, settings) => chromeLauncher.openExtensionsIfNeeded(profile, settings),
};

const embedded = () => data.settings.get().browserMode === 'embedded';

/**
 * Conecta el core con el navegador elegido en los ajustes (`browserMode`): el integrado (Chromium dentro de la app,
 * como GeckoView en Android) o el externo. Los perfiles ya abiertos siguen con el que los abrió.
 */
export const desktopLauncher: BrowserLauncher = {
  launch: (profileId, url) => (embedded() ? embeddedLauncher : externalLauncher).launch(profileId, url),
  close: (profileId) => {
    const closedEmbedded = embeddedLauncher.close(profileId);
    return externalLauncher.close(profileId) || closedEmbedded;
  },
  isActive: (profileId) => embeddedLauncher.isActive(profileId) || externalLauncher.isActive(profileId),
  getActive: () => [...new Set([...embeddedLauncher.getActive(), ...externalLauncher.getActive()])],
  focusWindow: (profileId) => (embeddedLauncher.isActive(profileId) ? embeddedLauncher : externalLauncher).focusWindow(profileId),
  autoLogin: (profileId, ...args) => pick(profileId).autoLogin(profileId, ...args),
  isLoggedIn: (profileId) => pick(profileId).isLoggedIn(profileId),
  isOnHomeUrl: (profileId) => pick(profileId).isOnHomeUrl(profileId),
  fillPinRecovery: (profileId, pin) => pick(profileId).fillPinRecovery(profileId, pin),
  openChat: (profileId) => pick(profileId).openChat(profileId),
  openUrl: (profileId, url) => pick(profileId).openUrl(profileId, url),
  openThread: (profileId, texts, images) => pick(profileId).openThread(profileId, texts, images),
  openQuote: (profileId, tweetId, text, images) => pick(profileId).openQuote(profileId, tweetId, text, images),
  openReply: (profileId, tweetId, text, images) => pick(profileId).openReply(profileId, tweetId, text, images),

  profileSaved: (profile) => {
    externalLauncher.profileSaved?.(profile);
    embeddedLauncher.profileSaved?.(profile);
  },
  profileDeleted: (profileId) => {
    externalLauncher.profileDeleted?.(profileId);
    embeddedLauncher.profileDeleted?.(profileId);
  },
  afterLaunch: (profile, settings) => externalLauncher.afterLaunch?.(profile, settings),
};

/** El lanzador que lleva el perfil: el integrado si ya está abierto ahí; si no, el que dicten los ajustes. */
function pick(profileId: string): BrowserLauncher {
  if (embeddedLauncher.isActive(profileId)) return embeddedLauncher;
  if (externalLauncher.isActive(profileId)) return externalLauncher;
  return embedded() ? embeddedLauncher : externalLauncher;
}
