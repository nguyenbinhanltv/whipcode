import { contextBridge, ipcRenderer } from 'electron';
import { IPC, type JournalApi, type JournalPayload } from '../shared/types';

const api: JournalApi = {
  load: () => ipcRenderer.invoke(IPC.journalLoad) as Promise<JournalPayload>,
  onUpdate: (listener) => {
    ipcRenderer.on(IPC.journalPayload, (_event, payload: JournalPayload) => listener(payload));
  },
  copyNote: () => ipcRenderer.send(IPC.journalCopyNote),
  exportCsv: () => ipcRenderer.send(IPC.journalExport),
  saveCard: (png) => ipcRenderer.send(IPC.journalSaveCard, png),
  copyCard: (png) => ipcRenderer.send(IPC.journalCopyCard, png),
};

contextBridge.exposeInMainWorld('journal', api);
