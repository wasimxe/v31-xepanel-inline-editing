// routes.js
import { hooks } from './hooks.js';
import { processShortcodes } from './utils.js';
import { createBreadcrumb, showLoginModal } from './components.js';
import { autoFillForm } from './forms.js';
import { domCache } from './dom-cache.js';

const cachedElements = { container: domCache.get('#page-content'), pageHeading: domCache.get('#page-heading') };

export const app = {
    container: cachedElements.container,
    pageHeading: cachedElements.pageHeading,
    currentPage: null,
    async render(route = '') {
        const basePath = window.config.basePath;
        const currentPath = window.location.pathname;
        const routePart = currentPath.replace(basePath, '').replace(/^\//, '');
        const defaultPage = localStorage.getItem('defaultPage') || window.config.defaultPage;

        if (!route) {
            route = routePart || defaultPage;
            if (window.location.search) route += window.location.search;
        } else route = (route === '.' ? defaultPage : route);

        route = route.replace(/^\//, '');

        if (route === 'login') { showLoginModal(); return; }

        let targetSearch = '';
        if (route.includes('?')) [route, targetSearch] = route.split('?'), targetSearch = '?' + targetSearch;

        const [baseRoute] = route.split('?');
        const [pageName, method = 'index'] = baseRoute.split('/');
        this.currentPage = pageName;

        hooks.run('page_before_render', { pageName, route: baseRoute });

        try {
            const pageId = `view_${pageName}_${method}`;
            let pageEl = domCache.get(`#${pageId}`, this.container);
            let needsScriptExecution = false;

            if (!pageEl) {
                pageEl = document.createElement('div');
                pageEl.id = pageId;
                this.container.appendChild(pageEl);
                needsScriptExecution = true;

                const filePath = `${basePath}pages/${pageName}${method !== 'index' ? `_${method}` : ''}.html`;

                try {
                    const response = await fetch(filePath);
                    let template = await response.text();
                    if (template.includes('id="pages"')) throw new Error('Page template not found');
                    const contentData = hooks.run('page_content_loaded', { pageName, content: template });
                    template = contentData?.content || template;

                    pageEl.innerHTML = processShortcodes(template);
                } catch (error) {
                    try {
                        const notFoundResponse = await fetch(`${basePath}pages/404.html`);
                        const notFoundTemplate = await notFoundResponse.text();
                        pageEl.innerHTML = processShortcodes(notFoundTemplate);
                    } catch { pageEl.innerHTML = `<div class="alert alert-danger">404 Page not found</div>`; }
                }
            } else {
                const tableContainer = pageEl.querySelector(`#${pageName}-table`);
                needsScriptExecution = !tableContainer || !tableContainer.querySelector('table') || !window.dataTableInstances?.get(pageName);
            }

            if (needsScriptExecution) {
                pageEl.querySelectorAll('script').forEach(script => {
                    if (script.type === 'module' || script.textContent.includes('import ')) {
                        try {
                            let scriptContent = script.textContent.replace(/from\s+['"]\.\/([^'"]+)['"]/g, (match, filename) => {
                                return `from '${window.location.origin}${basePath}assets/js/${filename}'`;
                            });

                            const blob = new Blob([scriptContent], { type: 'application/javascript' });
                            const moduleUrl = URL.createObjectURL(blob);
                            import(moduleUrl).then(() => URL.revokeObjectURL(moduleUrl)).catch(error => {
                                console.error('Module execution error:', error);
                                URL.revokeObjectURL(moduleUrl);
                            });
                        } catch (error) { console.error('Module creation error:', error); }
                    } else {
                        try { new Function(script.textContent)(); } catch (error) { console.error('Script execution error:', error); }
                    }
                });
            }

            hooks.run('page_after_render', { pageName, pageElement: pageEl });

            [...this.container.children].forEach(child => child.style.display = 'none');
            pageEl.style.display = 'block';

            if (method === 'save') {
                const urlParams = new URLSearchParams(targetSearch.substring(1));
                const id = urlParams.get('id');
                setTimeout(() => autoFillForm(pageName, id), 100);
            }

            document.querySelector('.app-view.active')?.classList.remove('active');
            const activeLink = domCache.get(`.app-view[href='/${pageName}']`);
            let pageTitle = pageName;

            if (activeLink) {
                activeLink.classList.add('active');
                const nameEl = activeLink.querySelector('.name');
                pageTitle = nameEl ? nameEl.textContent : (method === 'save' ? 'Add/Edit' : pageName);
                createBreadcrumb(pageName, method, pageTitle);
            } else if (method === 'save') {
                const parentLink = domCache.get(`.app-view[href='/${pageName}']`);
                if (parentLink) {
                    parentLink.classList.add('active');
                    const parentTitle = parentLink.querySelector('.name')?.textContent || pageName;
                    pageTitle = `Add/Edit ${parentTitle}`;
                    createBreadcrumb(pageName, method, parentTitle);
                }
            } else {
                const capitalizedPageName = pageName.charAt(0).toUpperCase() + pageName.slice(1);
                pageTitle = capitalizedPageName;
                createBreadcrumb(pageName, method, capitalizedPageName);
            }

            document.title = `${pageTitle} ❖ ${window.config.appName} v${window.config.version}`;

            const newPath = basePath + pageName + (method !== 'index' ? `/${method}` : '') + targetSearch;
            if (window.location.pathname + window.location.search !== newPath) {
                history.pushState({ page: pageName }, '', newPath);
            }
        } catch (error) { console.error('Routing error:', error); }
    }
};