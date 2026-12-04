const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("budgetAPI", {
  load: () => ipcRenderer.invoke("budget:load"),
  save: (data) => ipcRenderer.invoke("budget:save", data),
  reset: () => ipcRenderer.invoke("budget:reset"),
  exportProfile: (args) => ipcRenderer.invoke("budget:export", args),
  pickImport: () => ipcRenderer.invoke("budget:pick"),
  decrypt: (args) => ipcRenderer.invoke("budget:decrypt", args),
  inboxStatus: () => ipcRenderer.invoke("inbox:status"),
  inboxReady: () => ipcRenderer.invoke("inbox:ready"),
  inboxSettle: (outcome) => ipcRenderer.invoke("inbox:settle", outcome),
  inboxRelease: (name) => ipcRenderer.invoke("inbox:release", name),
  inboxNote: (outcome) => ipcRenderer.invoke("inbox:note", outcome),
  inboxChooseDir: () => ipcRenderer.invoke("inbox:chooseDir"),
  inboxResetDir: () => ipcRenderer.invoke("inbox:resetDir"),
  inboxSetToken: (token) => ipcRenderer.invoke("inbox:setToken", token),
  inboxPick: () => ipcRenderer.invoke("inbox:pickFile"),
  onInbox(callback) {
    const handler = (_event, files) => callback(files);
    ipcRenderer.on("inbox:pending", handler);
    return () => ipcRenderer.removeListener("inbox:pending", handler);
  },
  onInboxNotice(callback) {
    const handler = (_event, items) => callback(items);
    ipcRenderer.on("inbox:notice", handler);
    return () => ipcRenderer.removeListener("inbox:notice", handler);
  },
});
