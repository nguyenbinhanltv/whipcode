import { contextBridge, ipcRenderer } from 'electron';
import type { Text } from '../shared/strings';
import {
  IPC,
  type InitPayload,
  type OverlayEvent,
  type OverlaySettings,
  type SpriteSources,
  type Usage,
  type WhipperApi,
} from '../shared/types';

// Only these calls cross the bridge; the renderer never sees ipcRenderer itself.
const api: WhipperApi = {
  init: () => ipcRenderer.invoke(IPC.init) as Promise<InitPayload>,
  onEvent: (listener) => {
    ipcRenderer.on(IPC.event, (_event, payload: OverlayEvent) => listener(payload));
  },
  onSettings: (listener) => {
    ipcRenderer.on(IPC.settings, (_event, settings: OverlaySettings) => listener(settings));
  },
  onReminder: (listener) => {
    ipcRenderer.on(IPC.reminder, (_event, payload: OverlayEvent) => listener(payload));
  },
  onAchievement: (listener) => {
    ipcRenderer.on(IPC.achievement, (_event, title: Text) => listener(title));
  },
  onDeadline: (listener) => {
    ipcRenderer.on(IPC.deadline, (_event, endsAt: number | null) => listener(endsAt));
  },
  onAlarm: (listener) => {
    ipcRenderer.on(IPC.alarm, () => listener());
  },
  onUsage: (listener) => {
    ipcRenderer.on(IPC.usage, (_event, usage: Usage) => listener(usage));
  },
  sprites: () => ipcRenderer.invoke(IPC.sprites) as Promise<SpriteSources>,
  onCaptureReplay: (listener) => {
    ipcRenderer.on(IPC.captureReplay, () => listener());
  },
  saveReplay: (gif) => ipcRenderer.send(IPC.saveReplay, gif),
  recordHit: (combo) => ipcRenderer.send(IPC.recordHit, combo),
  recordCoffee: (endedStrike) => ipcRenderer.send(IPC.recordCoffee, endedStrike),
  openSession: (agent, session) => ipcRenderer.send(IPC.openSession, agent, session),
  markSession: (agent, session, mark) => ipcRenderer.send(IPC.markSession, agent, session, mark),
  setInteractive: (interactive) => ipcRenderer.send(IPC.setInteractive, interactive),
  dragStart: () => ipcRenderer.send(IPC.dragStart),
  dragMove: () => ipcRenderer.send(IPC.dragMove),
  dragEnd: () => ipcRenderer.send(IPC.dragEnd),
  toggleMute: () => ipcRenderer.send(IPC.toggleMute),
  hide: () => ipcRenderer.send(IPC.hide),
};

contextBridge.exposeInMainWorld('whipper', api);
