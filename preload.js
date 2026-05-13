// preload.js
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("bridge", {
  onWorking: (fn) => ipcRenderer.on("grammar:working", (_e, data) => fn(data)),
  onResult: (fn) => ipcRenderer.on("grammar:result", (_e, data) => fn(data)),
  onShow: (fn) => ipcRenderer.on("grammar:show", (_e, data) => fn(data)),

  acceptReplace: (payload) => ipcRenderer.invoke("grammar:accept-replace", payload),
  copyOnly: (payload) => ipcRenderer.invoke("grammar:copy-only", payload),
  cancel: () => ipcRenderer.invoke("grammar:cancel")
});
