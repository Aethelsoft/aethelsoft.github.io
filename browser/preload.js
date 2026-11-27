const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);
const listen = (channel) => (cb) => ipcRenderer.on(channel, (_e, data) => cb(data));

// The only bridge between the browser UI and the main process.
contextBridge.exposeInMainWorld('api', {
  newTab: invoke('tabs:new'),
  newPrivateTab: invoke('tabs:newPrivate'),
  activateTab: invoke('tabs:activate'),
  closeTab: invoke('tabs:close'),
  go: invoke('nav:go'),
  back: invoke('nav:back'),
  forward: invoke('nav:forward'),
  reload: invoke('nav:reload'),
  togglePanel: invoke('panel:toggle'),
  setPanel: invoke('panel:set'),
  moreMenu: invoke('menu:more'),
  extensionsMenu: invoke('menu:extensions'),
  getSettings: invoke('settings:get'),
  setSettings: invoke('settings:set'),
  agentRun: invoke('agent:run'),
  agentStop: invoke('agent:stop'),
  agentReset: invoke('agent:reset'),
  onTabs: listen('tabs'),
  onPanel: listen('panel'),
  onAgent: listen('agent'),
  onFocusAddress: listen('focus-address'),
  onOpenSettings: listen('open-settings'),
});
