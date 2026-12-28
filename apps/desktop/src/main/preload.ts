/**
 * Preload Script - Expone API segura a renderer
 */

import { contextBridge, ipcRenderer } from 'electron';
import type { BackupExportOptions, PlatformAPI, PlatformCapabilities } from '@xpm/core';

/**
 * Helper function to unwrap IPC responses
 */
const unwrapResponse = async <T>(promise: Promise<any>): Promise<T> => {
  const response = await promise;
  if (response && response.success) {
    return response.data as T;
  }
  if (response && response.error) {
    throw new Error(response.error);
  }
  throw new Error('Unknown error from main process');
};

// El navegador integrado (proceso principal) cambia datos, p. ej. la etiqueta de un perfil: la interfaz los recarga
ipcRenderer.on('xpm:data-changed', () => {
  const w = globalThis as any;
  w.dispatchEvent(new w.Event('rpbuddy:data-synced'));
});

const capabilities: PlatformCapabilities = {
  browserPaths: true,
  profilesDir: true,
  windowManagement: true,
  openDirectory: true,
  perProfileExtensions: true,
  autoLaunchOnStartup: true,
  browserView: false,
  postThread: true,
  postQuote: true,
  postImages: true,
  controlPanelConfig: true,
  embeddedBrowser: true,
};

const platformAPI: PlatformAPI = {
   platform: process.platform as 'darwin' | 'win32' | 'linux',
   capabilities,
    profiles: {
     getAll: () => unwrapResponse(ipcRenderer.invoke('profiles:getAll')),
     create: (name, color, icon, xAccount, folderId, directoryPath) =>
       unwrapResponse(ipcRenderer.invoke('profiles:create', name, color, icon, xAccount, folderId, directoryPath)),
     update: (profileId, updates) =>
       unwrapResponse(ipcRenderer.invoke('profiles:update', profileId, updates)),
     delete: (profileId) =>
       unwrapResponse(ipcRenderer.invoke('profiles:delete', profileId)),
     saveOrder: (profileIds) =>
       unwrapResponse(ipcRenderer.invoke('profiles:saveOrder', profileIds)),
   },
   launcher: {
     launch: (profileId, url) =>
       unwrapResponse(ipcRenderer.invoke('launcher:launch', profileId, url)),
     close: (profileId) =>
       unwrapResponse(ipcRenderer.invoke('launcher:close', profileId)),
     closeAll: () =>
       unwrapResponse(ipcRenderer.invoke('launcher:closeAll')),
     focusWindow: (profileId) =>
       unwrapResponse(ipcRenderer.invoke('launcher:focusWindow', profileId)),
     getActive: () => unwrapResponse(ipcRenderer.invoke('launcher:getActive')),
      isActive: (profileId) =>
        unwrapResponse(ipcRenderer.invoke('launcher:isActive', profileId)),
      autoLogin: (profileId: string) =>
        unwrapResponse(ipcRenderer.invoke('launcher:autoLogin', profileId)),
      isLoggedIn: (profileId: string) =>
        unwrapResponse(ipcRenderer.invoke('launcher:isLoggedIn', profileId)),
      isOnHomeUrl: (profileId: string) =>
        unwrapResponse(ipcRenderer.invoke('launcher:isOnHomeUrl', profileId)),
      fillPinRecovery: (profileId: string) =>
        unwrapResponse(ipcRenderer.invoke('launcher:fillPinRecovery', profileId)),
      openChat: (profileId: string) =>
        unwrapResponse(ipcRenderer.invoke('launcher:openChat', profileId)),
      openUrl: (profileId: string, url: string) =>
        unwrapResponse(ipcRenderer.invoke('launcher:openUrl', profileId, url)),
      openThread: (profileId: string, texts: string[], images?: any[]) =>
        unwrapResponse(ipcRenderer.invoke('launcher:openThread', profileId, texts, images)),
      openQuote: (profileId: string, tweetId: string, text: string, images?: any[]) =>
        unwrapResponse(ipcRenderer.invoke('launcher:openQuote', profileId, tweetId, text, images)),
      openReply: (profileId: string, tweetId: string, text: string, images?: any[]) =>
        unwrapResponse(ipcRenderer.invoke('launcher:openReply', profileId, tweetId, text, images)),
    },
   folders: {
     getAll: () => unwrapResponse(ipcRenderer.invoke('folders:getAll')),
     create: (name, color, icon) =>
       unwrapResponse(ipcRenderer.invoke('folders:create', name, color, icon)),
     update: (folderId, updates) =>
       unwrapResponse(ipcRenderer.invoke('folders:update', folderId, updates)),
     delete: (folderId) =>
       unwrapResponse(ipcRenderer.invoke('folders:delete', folderId)),
     saveOrder: (folderIds) =>
       unwrapResponse(ipcRenderer.invoke('folders:saveOrder', folderIds)),
   },
  settings: {
    get: () => unwrapResponse(ipcRenderer.invoke('settings:get')),
    update: (updates) =>
      unwrapResponse(ipcRenderer.invoke('settings:update', updates)),
  },
   system: {
      getInfo: () => unwrapResponse(ipcRenderer.invoke('system:getInfo')),
      clearAllData: () => unwrapResponse(ipcRenderer.invoke('system:clearAllData')),
      selectFile: () => unwrapResponse(ipcRenderer.invoke('system:selectFile')),
      selectDirectory: () => unwrapResponse(ipcRenderer.invoke('system:selectDirectory')),
      openEmbeddedDataDir: () => unwrapResponse(ipcRenderer.invoke('embedded:openDataDir')),
      autoUpdate: {
        getState: () => unwrapResponse(ipcRenderer.invoke('appUpdate:getState')),
        check: () => unwrapResponse(ipcRenderer.invoke('appUpdate:check')),
        install: () => unwrapResponse(ipcRenderer.invoke('appUpdate:install')),
        onState: (callback) => {
          const listener = (_event: unknown, state: any) => callback(state);
          ipcRenderer.on('xpm:app-update', listener);
          return () => ipcRenderer.removeListener('xpm:app-update', listener);
        },
      },
    },
     dialog: {
       openFile: (options?) =>
         unwrapResponse(ipcRenderer.invoke('dialog:openFile', options)),
       fileToDataUrl: (filePath: string) =>
         unwrapResponse(ipcRenderer.invoke('dialog:fileToDataUrl', filePath)),
     },
     backup: {
       export: () =>
         unwrapResponse(ipcRenderer.invoke('backup:export')),
        exportSelected: (profileIds: string[], options: Omit<BackupExportOptions, "profileIds"> = {}) =>
          unwrapResponse(ipcRenderer.invoke('backup:exportSelected', profileIds, options)),
       import: () =>
         unwrapResponse(ipcRenderer.invoke('backup:import')),
       restore: (filePath: string, options: { targetFolderId?: string | null } = {}) =>
         unwrapResponse(ipcRenderer.invoke('backup:restore', filePath, options)),
     },
      icons: {
        backup: (filePath: string) =>
          unwrapResponse<string>(ipcRenderer.invoke('icons:backup', filePath)),
        deleteAll: () =>
          unwrapResponse<boolean>(ipcRenderer.invoke('icons:deleteAll')),
      },
       shell: {
         openExternal: (url: string) =>
           unwrapResponse<boolean>(ipcRenderer.invoke('shell:openExternal', url)),
         openPath: (filePath: string) =>
           unwrapResponse<boolean>(ipcRenderer.invoke('shell:openPath', filePath)),
       },
       sync: {
         getSnapshot: (options) => unwrapResponse(ipcRenderer.invoke('sync:getSnapshot', options)),
         applyRemote: (changes) => unwrapResponse(ipcRenderer.invoke('sync:applyRemote', changes)),
         applyShared: (shared) => unwrapResponse(ipcRenderer.invoke('sync:applyShared', shared)),
         readImage: (imagePath) => unwrapResponse(ipcRenderer.invoke('sync:readImage', imagePath)),
         saveImage: (fileName, data) => unwrapResponse(ipcRenderer.invoke('sync:saveImage', fileName, data)),
       },
       drafts: {
         getAll: () => unwrapResponse(ipcRenderer.invoke('drafts:getAll')),
         save: (input) => unwrapResponse(ipcRenderer.invoke('drafts:save', input)),
         delete: (id) => unwrapResponse(ipcRenderer.invoke('drafts:delete', id)),
       },
       secureStore: {
         get: (key: string) => unwrapResponse(ipcRenderer.invoke('secure:get', key)),
         set: (key: string, value: string) => unwrapResponse(ipcRenderer.invoke('secure:set', key, value)),
         remove: (key: string) => unwrapResponse(ipcRenderer.invoke('secure:remove', key)),
       },
       auth: {
         begin: () => unwrapResponse(ipcRenderer.invoke('auth:begin')),
         complete: (authUrl: string) => unwrapResponse(ipcRenderer.invoke('auth:complete', authUrl)),
       },
        passwords: {
          getAll: () =>
            unwrapResponse(ipcRenderer.invoke('passwords:getAll')),
          create: (name: string, value: string, profileIds: string[]) =>
            unwrapResponse(ipcRenderer.invoke('passwords:create', name, value, profileIds)),
          update: (id: string, updates: { name?: string; value?: string; profileIds?: string[] }) =>
            unwrapResponse(ipcRenderer.invoke('passwords:update', id, updates)),
          delete: (id: string) =>
            unwrapResponse<boolean>(ipcRenderer.invoke('passwords:delete', id)),
          getDecryptedForProfile: (profileId: string) =>
            unwrapResponse<string | null>(ipcRenderer.invoke('passwords:getDecryptedForProfile', profileId)),
          getDecryptedById: (id: string) =>
            unwrapResponse<string | null>(ipcRenderer.invoke('passwords:getDecryptedById', id)),
        },
        mails: {
          getAll: () =>
            unwrapResponse(ipcRenderer.invoke('mails:getAll')),
          create: (email: string, profileIds: string[]) =>
            unwrapResponse(ipcRenderer.invoke('mails:create', email, profileIds)),
          update: (id: string, updates: { email?: string; profileIds?: string[] }) =>
            unwrapResponse(ipcRenderer.invoke('mails:update', id, updates)),
          delete: (id: string) =>
            unwrapResponse<boolean>(ipcRenderer.invoke('mails:delete', id)),
        },
};

contextBridge.exposeInMainWorld('platformAPI', platformAPI);
// Modales que el navegador integrado carga con esta misma interfaz (Post Helper): piden cerrarse así
contextBridge.exposeInMainWorld('xpmModal', { close: () => ipcRenderer.send('xpm-modal:close') });

declare global {
  interface Window {
    platformAPI: PlatformAPI;
  }
}
