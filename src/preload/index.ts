import { contextBridge, ipcRenderer } from 'electron'
contextBridge.exposeInMainWorld('studio', (action: string, ...args: unknown[]) =>
  ipcRenderer.invoke('studio', action, ...args)
)
