import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type PackProblem, type SettingsApi, type SettingsPayload } from '../shared/types';

const api: SettingsApi = {
  load: () => ipcRenderer.invoke(IPC.settingsLoad) as Promise<SettingsPayload>,
  onUpdate: (listener) => {
    ipcRenderer.on(IPC.settingsPayload, (_event, payload: SettingsPayload) => listener(payload));
  },
  onShow: (listener) => {
    ipcRenderer.on(IPC.settingsShow, (_event, section: string) => listener(section));
  },
  change: (changes) => ipcRenderer.send(IPC.settingsChange, changes),
  act: (action) => ipcRenderer.send(IPC.settingsAct, action),
  connect: (agent) => ipcRenderer.send(IPC.settingsConnect, agent),
  test: (agent) => ipcRenderer.send(IPC.settingsTest, agent),
  hearSound: (sound) => ipcRenderer.send(IPC.settingsHearSound, sound),
  tryCommand: (news) => ipcRenderer.invoke(IPC.settingsTryCommand, news) as Promise<number | null>,
  countDown: (minutes) => ipcRenderer.send(IPC.settingsCountDown, minutes),
  moveTo: (display) => ipcRenderer.send(IPC.settingsMoveTo, display),
  addPack: (name, files) =>
    ipcRenderer.invoke(IPC.settingsAddPack, name, files) as Promise<PackProblem | null>,
  removePack: (name) => ipcRenderer.send(IPC.settingsRemovePack, name),
};

contextBridge.exposeInMainWorld('settings', api);
