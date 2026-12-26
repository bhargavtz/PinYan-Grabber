/*
 * Service worker: opens the side panel from the toolbar icon and sets install
 * defaults. It handles no messages and fetches nothing.
 */
(function () {
  'use strict';

  const DEFAULT_SETTINGS = { limit: 500, speed: 'normal' };

  function enableSidePanelOnActionClick() {
    if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
      chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    }
  }

  enableSidePanelOnActionClick();

  chrome.runtime.onInstalled.addListener(async () => {
    enableSidePanelOnActionClick();
    const stored = await chrome.storage.local.get('pinyan.settings');
    if (!stored['pinyan.settings']) {
      await chrome.storage.local.set({ 'pinyan.settings': DEFAULT_SETTINGS });
    }
  });
})();
