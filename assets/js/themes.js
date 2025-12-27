// themes.js
import { hooks } from './hooks.js';
import { domCache } from './dom-cache.js';

export function updatePWATheme(theme) {
    const body = document.body;
    body.setAttribute('theme', theme);
    const color = getComputedStyle(body).getPropertyValue('--bg-color').trim() || '#32517a';

    let themeMetaTag = domCache.get('meta[name="theme-color"]');
    if (themeMetaTag) {
        themeMetaTag.content = color;
    } else {
        themeMetaTag = document.createElement('meta');
        Object.assign(themeMetaTag, { name: 'theme-color', content: color });
        document.head.appendChild(themeMetaTag);
    }
}

export function initThemeHandling() {
    const theme = localStorage.getItem('defaultTheme') || window.config.defaultTheme;
    updatePWATheme(theme);
    document.body.setAttribute('theme', theme);
    document.head.insertAdjacentHTML('beforeend', `<style>#lb-brand::before{content:"${window.config.appName}"}#left-bar-wrapper[data-display="compact"] #lb-brand::before{content:"${window.config.shortName}"}</style>`);
    hooks.run('app_ready');
}