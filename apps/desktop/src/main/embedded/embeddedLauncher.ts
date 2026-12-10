import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { BrowserLauncher, PostImage } from '@xpm/core';
import { fillQuote, fillReply, fillThread, runCdp } from '../threadComposer';
import type { CdpTarget } from '../threadComposer';
import { embeddedBrowser } from './embeddedBrowser';
import { loginSequence, pinSequence } from './cdpFlows';

const COMPOSER_URL = 'https://x.com/compose/post';
const CHAT_URL = 'https://x.com/i/chat';

/** Guarda las imágenes en archivos temporales (el navegador las adjunta por ruta) y los borra al terminar. */
async function withTempImages<T>(images: PostImage[], task: (paths: string[]) => Promise<T>): Promise<T> {
  if (images.length === 0) return task([]);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xpm-post-images-'));
  try {
    const paths = images.map((image, i) => {
      const safeName = image.name.replace(/[^\w.\-]+/g, '_') || `image-${i}`;
      const file = path.join(dir, `${i + 1}-${safeName}`);
      fs.writeFileSync(file, Buffer.from(image.data, 'base64'));
      return file;
    });
    return await task(paths);
  } finally {
    // X lee los archivos al adjuntarlos: se dejan unos segundos por si aún los está procesando
    setTimeout(() => fs.rmSync(dir, { recursive: true, force: true }), 60000);
  }
}

/** Abre la URL en el perfil y espera a que su pestaña activa esté en ella. Lanza con el motivo si no llega. */
async function openAndWait(profileId: string, url: string, urlPart: string, couldNotOpen: string, notReached: string): Promise<CdpTarget> {
  if (!(await embeddedBrowser.openUrl(profileId, url))) throw new Error(couldNotOpen);
  const target = await embeddedBrowser.waitForActiveUrl(profileId, urlPart, 25000);
  if (!target) throw new Error(`${notReached}. Current page: ${embeddedBrowser.activeUrl(profileId) ?? 'none'}`);
  return target;
}

/** Implementa `BrowserLauncher` con el navegador integrado (Chromium dentro de la app). */
export const embeddedLauncher: BrowserLauncher = {
  async launch(profileId, url) {
    const result = await embeddedBrowser.launch(profileId, url);
    return result ? { profileId, pid: process.pid, startTime: result.startTime } : null;
  },
  close: (profileId) => embeddedBrowser.close(profileId),
  isActive: (profileId) => embeddedBrowser.isActive(profileId),
  getActive: () => embeddedBrowser.getActive(),
  focusWindow: async (profileId) => embeddedBrowser.focus(profileId),

  async autoLogin(profileId, username, password) {
    const target = embeddedBrowser.activeTarget(profileId);
    if (!target) return false;
    embeddedBrowser.focus(profileId);
    return !!(await runCdp(target, (send) => loginSequence(send, username, password), 90000));
  },
  isLoggedIn: async (profileId) => embeddedBrowser.isLoggedIn(profileId),
  isOnHomeUrl: async (profileId) => embeddedBrowser.isOnHomeUrl(profileId),

  async fillPinRecovery(profileId, pin) {
    const target = embeddedBrowser.activeTarget(profileId);
    if (!target) return false;
    const alreadyOnPinRecovery = !!embeddedBrowser.activeUrl(profileId)?.includes('/i/chat/pin/recovery');
    embeddedBrowser.focus(profileId);
    return !!(await runCdp(target, (send) => pinSequence(send, alreadyOnPinRecovery, pin), 30000));
  },

  openChat: (profileId) => embeddedBrowser.openUrl(profileId, CHAT_URL),
  openUrl: (profileId, url) => embeddedBrowser.openUrl(profileId, url),

  async openThread(profileId, texts, images = []) {
    const posts = texts.filter((t) => t.trim().length > 0);
    if (posts.length === 0) return false;
    const target = await openAndWait(
      profileId, COMPOSER_URL, '/compose/',
      'Could not open the composer URL in the profile',
      'The X composer did not open (not logged in?)'
    );
    await withTempImages(images, (paths) => fillThread(target, posts, paths));
    return true;
  },

  async openQuote(profileId, tweetId, text, images = []) {
    if (!text.trim()) return false;
    const target = await openAndWait(
      profileId, `https://x.com/i/status/${tweetId}`, `/status/${tweetId}`,
      'Could not open the tweet in the profile',
      'The tweet page did not open (not logged in?)'
    );
    await withTempImages(images, (paths) => fillQuote(target, tweetId, text, paths));
    return true;
  },

  async openReply(profileId, tweetId, text, images = []) {
    if (!text.trim()) return false;
    const target = await openAndWait(
      profileId, `https://x.com/i/status/${tweetId}`, `/status/${tweetId}`,
      'Could not open the tweet in the profile',
      'The tweet page did not open (not logged in?)'
    );
    await withTempImages(images, (paths) => fillReply(target, text, paths));
    return true;
  },

  profileSaved: () => embeddedBrowser.refresh(),
  profileDeleted: (profileId) => void embeddedBrowser.wipe(profileId),
};
