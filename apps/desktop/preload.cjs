const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("ytmDesktop", {
  isDesktop: true,
  platform: process.platform,
});
