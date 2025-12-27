// script.js
import { app } from './routes.js';
import './extensions.js';
import './event-manager.js';
import { domCache } from './dom-cache.js';
import { PWA_SETTINGS } from './constants.js';
import { showLoginModal } from './components.js'

(function () {
   if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
         navigator.serviceWorker.register(`sw.js?version=${window.config.version}&testMode=${window.config.testMode}`);
         navigator.serviceWorker.addEventListener('message', event => {
            if (event.data.type === 'SW_UPDATED') location.reload();
         });
      });

      if ('PushManager' in window) {
         window.addEventListener('appinstalled', () => domCache.get('#pwa-install-banner')?.remove());
      }
   }

   let deferredPrompt;
   window.addEventListener('beforeinstallprompt', e => {
      e.preventDefault();
      deferredPrompt = e;
      window.deferredPrompt = deferredPrompt;
      if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) return;

      const lastDismissed = localStorage.getItem('pwaPromptDismissed');
      const now = Date.now();
      if (lastDismissed && (now - parseInt(lastDismissed)) < 86400000) return;

      setTimeout(() => {
         const banner = document.createElement('div');
         banner.id = "pwa-install-banner";
         banner.className = "position-fixed bottom-0 start-0 end-0 m-3 bg-dark-n1 p-3 rounded-3 shadow d-flex align-items-center justify-content-between flex-wrap";
         banner.style.zIndex = 9999;
         banner.innerHTML = `<div class="flex-grow-1 min-w-0" style="min-width:180px;"><strong>Install ${window.config.appName} Application</strong><p class="mb-0 mt-1 small text-break">Install our app for offline access and better experience</p></div><div class="ms-3 mt-2 mt-sm-0 d-flex flex-row flex-wrap gap-2"><button id="pwa-install-btn" class="rounded btn me-2 mb-2 mb-sm-0">Install</button><button id="pwa-later-btn" class="rounded btn mb-2 mb-sm-0">Later</button></div>`;
         document.body.appendChild(banner);
      }, PWA_SETTINGS.INSTALL_BANNER_DELAY);
   });

   window.installPWA = function () {
      if (window.deferredPrompt) {
         window.deferredPrompt.prompt();
         window.deferredPrompt.userChoice.then(() => {
            window.deferredPrompt = null;
            domCache.get('#pwa-install-banner')?.remove();
         });
      }
   };
})();