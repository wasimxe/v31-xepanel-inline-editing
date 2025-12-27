// extensions.js
import { extensionManager } from './extension-manager.js';
import { hooks } from './hooks.js';
import { domCache } from './dom-cache.js';
import { CACHE_SETTINGS } from './constants.js';

extensionManager.register('asset-manager', {
    name: 'Asset Manager', description: 'Manages dynamic CSS and JavaScript injection', version: '1.0.0', author: 'System', core: true,

    init() { this.cssRegistry = new Map(); this.jsRegistry = new Map(); this.styleElement = null; },

    activate() {
        hooks.add('add_css', this.handleAddCSS.bind(this));
        hooks.add('add_js', this.handleAddJS.bind(this));
        hooks.add('clear_assets', this.handleClearAssets.bind(this));
    },

    deactivate() {
        hooks.remove('add_css', this.handleAddCSS);
        hooks.remove('add_js', this.handleAddJS);
        hooks.remove('clear_assets', this.handleClearAssets);
    },

    handleAddCSS(data) {
        const { id, css, priority = 10 } = data;
        if (id && css) { this.cssRegistry.set(id, { css, priority }); this.updateStyles(); }
        return data;
    },

    handleAddJS(data) {
        const { id, js, priority = 10 } = data;
        if (id && js) {
            this.jsRegistry.set(id, { js, priority });
            try { new Function(js)(); } catch (error) { console.error(`JS execution error for ${id}:`, error); }
        }
        return data;
    },

    handleClearAssets() {
        this.cssRegistry.clear();
        this.jsRegistry.clear();
        if (this.styleElement) this.styleElement.textContent = '';
    },

    updateStyles() {
        const sortedCSS = Array.from(this.cssRegistry.values()).sort((a, b) => a.priority - b.priority).map(item => item.css).join('\n');

        if (!this.styleElement) {
            this.styleElement = domCache.get('#dynamic-styles');
            if (!this.styleElement) {
                this.styleElement = document.createElement('style');
                this.styleElement.id = 'dynamic-styles';
                document.head.appendChild(this.styleElement);
            }
        }
        this.styleElement.textContent = sortedCSS;
    }
});

extensionManager.register('fetch-enhancer', {
    name: 'Fetch Enhancer', description: 'Adds caching and monitoring to API requests', version: '1.0.0', author: 'System',

    init() { this.requestCache = new Map(); this.requestMetrics = new Map(); },

    hooks: {
        'fetch_before_request': function (data) {
            const { url, options = {}, requestId } = data;
            data.startTime = Date.now();

            console.log(`🚀 Fetch Request [${requestId}]:`, { url, method: options.method || 'GET', headers: options.headers });

            if ((!options.method || options.method === 'GET') && this.requestCache.has(url)) {
                const cached = this.requestCache.get(url);
                if (Date.now() - cached.timestamp < CACHE_SETTINGS.REQUEST_CACHE_AGE) {
                    data.useCache = true;
                    data.cachedResponse = cached.response;
                    console.log(`📦 Using cached response for: ${url}`);
                }
            }
            return data;
        }.bind(this),

        'fetch_after_response': function (data) {
            const { url, response, requestId, startTime, options = {} } = data;
            const duration = Date.now() - startTime;

            this.requestMetrics.set(requestId, { url, method: options.method || 'GET', status: response?.status, duration, timestamp: Date.now() });

            console.log(`✅ Fetch Response [${requestId}]:`, { status: response?.status, duration: `${duration}ms`, url });

            if (response?.ok && (!options.method || options.method === 'GET')) {
                response.clone().json().then(jsonData => this.requestCache.set(url, { response: jsonData, timestamp: Date.now() })).catch(() => { });
            }

            if (duration > 1000) console.warn(`🐌 Slow request detected: ${url} (${duration}ms)`);
            return data;
        }.bind(this),

        'fetch_error': function (data) {
            const { url, error, requestId, startTime } = data;
            const duration = Date.now() - startTime;
            console.error(`❌ Fetch Error [${requestId}]:`, { url, error: error.message, duration: `${duration}ms` });
            this.requestMetrics.set(requestId, { url, error: error.message, duration, timestamp: Date.now() });
            return data;
        }.bind(this),

        'get_request_metrics': function () { return Array.from(this.requestMetrics.values()); }.bind(this),
        'clear_request_cache': function () { this.requestCache.clear(); console.log('🗑️ Request cache cleared'); }.bind(this)
    }
});

/* extensionManager.register('datatable-enhancer', {
    name: 'DataTable Enhancer', description: 'Adds extra functionality to data tables', version: '1.0.0', author: 'System',
    routes: ['users', 'products', 'orders', 'extensions'],

    hooks: {
        'datatable_before_render': function (data) {
            if (data.table === 'users') {
                data.columns.push({ field: 'actions_extra', title: 'Extra', render: () => '<button class="btn btn-sm btn-info">Profile</button>' });
            }
            return data;
        },

        'datatable_row_click': function (data) {
            const { table, rowData, event } = data;
            if (event.target.textContent === 'Profile') console.log(`Profile clicked for ${table}:`, rowData);
            return data;
        }
    }
}); */

extensionManager.register('form-enhancer', {
    name: 'Form Enhancer', description: 'Adds form validation and submission enhancements', version: '1.0.0', author: 'System',
    routes: ['*save', '*edit', '*add'],

    hooks: {
        'form_before_submit': function (data) { console.log('Form before submit:', data.form, data.formData); return data; },

        'form_after_submit': function (data) {
            const { success, table } = data;
            if (success && table === 'users') {
                hooks.run('add_js', { id: 'user_success_animation', js: 'console.log("User saved successfully with animation!");', priority: 5 });
            }
            return data;
        }
    }
});

extensionManager.register('datatable-performance', {
    name: 'DataTable Performance', description: 'Optimizes large dataset operations', version: '1.0.0', author: 'System',
    routes: ['users', 'products', 'orders'],

    hooks: {
        'datatable_after_filter': function (data) {
            if (data.filtered.length > 1000) console.log(`🚀 Large dataset filtered: ${data.filtered.length} rows`);
            return data;
        },

        'datatable_after_sort': function (data) {
            if (data.sorted.length > 1000) console.log(`🚀 Large dataset sorted: ${data.sorted.length} rows`);
            return data;
        }
    }
});

/*
// This is the sample code to put in when creating extension from interface
return {
    id: 'menu-enhancer',
    name: 'Menu Extender',
    description: 'Adds custom menu items to sidebar',
    version: '1.0.1',
    author: 'Wasim',

    init() {
        this.menuItems = [
            { href: '/reports', icon: 'bi-graph-up', name: 'Reports' },
            { href: '/analytics', icon: 'bi-pie-chart', name: 'Analytics' }
        ];
    },

    activate() {
        const sidebarMenu = domCache.get('#lb-items');
        if (!sidebarMenu) return;

        this.menuItems.forEach(item => {
            const menuWrapper = document.createElement('div');
            menuWrapper.className = 'd-flex align-items-center';
            menuWrapper.setAttribute('data-extension', 'menu-enhancer');

            const menuElement = document.createElement('a');
            menuElement.href = item.href;
            menuElement.className = '0';
            menuElement.innerHTML = `
                <i class="${item.icon}"></i>
                <span class="name ms-2">${item.name}</span>
            `;

            menuWrapper.appendChild(menuElement);
            sidebarMenu.appendChild(menuWrapper);
        });
    },

    deactivate() {
        domCache.getAll('[data-extension="menu-enhancer"]').forEach(el => el.remove());
    }
}

*/