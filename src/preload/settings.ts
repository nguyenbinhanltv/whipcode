import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type SettingsApi, type SettingsPayload } from '../shared/types';

const api: SettingsApi = {
  load: () => ipcRenderer.invoke(IPC.settingsLoad) as Promise<SettingsPayload>,
  onUpdate: (listener) => {
    ipcRenderer.on(IPC.settingsPayload, (_event, payload: SettingsPayload) => listener(payload));
  },
  change: (changes) => ipcRenderer.send(IPC.settingsChange, changes),
  act: (action) => ipcRenderer.send(IPC.settingsAct, action),
  connect: (agent) => ipcRenderer.send(IPC.settingsConnect, agent),
};

contextBridge.exposeInMainWorld('settings', api);
