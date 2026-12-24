import { contextBridge, ipcRenderer } from 'electron';
import type { Text } from '../shared/strings';
import {
  IPC,
  type Banner,
  type InitPayload,
  type Mark,
  type OverlayEvent,
  type OverlaySettings,
  type Sound,
  type SpriteSources,
  type Usage,
  type WhipperApi,
  type Worker,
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
  onBanner: (listener) => {
    ipcRenderer.on(IPC.banner, (_event, banner: Banner) => listener(banner));
  },
  onMark: (listener) => {
    ipcRenderer.on(IPC.mark, (_event, changed: [Worker, string, Mark | null]) => listener(...changed));
  },
  onSound: (listener) => {
    ipcRenderer.on(IPC.sound, (_event, sound: Sound) => listener(sound));
  },
  onDeadline: (listener) => {
    ipcRenderer.on(IPC.deadline, (_event, endsAt: number | null) => listener(endsAt));
  },
  onAlarm: (listener) => {
    ipcRenderer.on(IPC.alarm, () => listener());
  },
  onShown: (listener) => {
    ipcRenderer.on(IPC.shown, (_event, shown: boolean) => listener(shown));
  },
  onUsage: (listener) => {
    ipcRenderer.on(IPC.usage, (_event, usage: Usage) => listener(usage));
  },
  onMouse: (listener) => {
    ipcRenderer.on(IPC.mouse, (_event, [x, y]: [number, number]) => listener(x, y));
  },
  sprites: () => ipcRenderer.invoke(IPC.sprites) as Promise<SpriteSources>,
  onCaptureReplay: (listener) => {
    ipcRenderer.on(IPC.captureReplay, () => listener());
  },
  saveReplay: (gif) => ipcRenderer.send(IPC.saveReplay, gif),
  recordHit: (hit) => ipcRenderer.send(IPC.recordHit, hit),
  recordCoffee: (endedStrike) => ipcRenderer.send(IPC.recordCoffee, endedStrike),
  recordStroke: () => ipcRenderer.send(IPC.recordStroke),
  openSession: (agent, session) => ipcRenderer.send(IPC.openSession, agent, session),
  markSession: (agent, session, mark) => ipcRenderer.send(IPC.markSession, agent, session, mark),
  setInteractive: (interactive) => ipcRenderer.send(IPC.setInteractive, interactive),
  dragStart: () => ipcRenderer.send(IPC.dragStart),
  dragMove: () => ipcRenderer.send(IPC.dragMove),
  dragEnd: () => ipcRenderer.send(IPC.dragEnd),
  toggleMute: () => ipcRenderer.send(IPC.toggleMute),
  openSettings: () => ipcRenderer.send(IPC.openSettings),
  hide: () => ipcRenderer.send(IPC.hide),
};

contextBridge.exposeInMainWorld('whipper', api);
