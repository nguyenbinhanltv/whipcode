import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC,
  type InitPayload,
  type OverlayEvent,
  type SoundSettings,
  type WhipperApi,
} from '../shared/types';

// Only these calls cross the bridge; the renderer never sees ipcRenderer itself.
const api: WhipperApi = {
  init: () => ipcRenderer.invoke(IPC.init) as Promise<InitPayload>,
  onEvent: (listener) => {
    ipcRenderer.on(IPC.event, (_event, payload: OverlayEvent) => listener(payload));
  },
  onSound: (listener) => {
    ipcRenderer.on(IPC.sound, (_event, sound: SoundSettings) => listener(sound));
  },
  setInteractive: (interactive) => ipcRenderer.send(IPC.setInteractive, interactive),
  dragStart: () => ipcRenderer.send(IPC.dragStart),
  dragMove: () => ipcRenderer.send(IPC.dragMove),
  dragEnd: () => ipcRenderer.send(IPC.dragEnd),
  toggleMute: () => ipcRenderer.send(IPC.toggleMute),
  hide: () => ipcRenderer.send(IPC.hide),
};

contextBridge.exposeInMainWorld('whipper', api);
