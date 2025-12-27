// extension-manager.js
import { hooks } from './hooks.js';
import { showToast } from './components.js';
import { api } from './api.js';
import { domCache } from './dom-cache.js';

class ExtensionManager {
    constructor() {
        this.extensions = new Map();
        this.loadedExtensions = new Set();
        this.routeExtensions = new Map();
        this.extensionData = this.loadExtensionData();
        this.init();
    }

    init() {
        this.loadCustomExtensions();
        this.loadCoreExtensions();
        this.setupHooks();
    }

    loadCustomExtensions() {
        for (const [id, data] of Object.entries(this.extensionData)) {
            if (data.code && !this.extensions.has(id)) {
                try {
                    const extensionFunction = new Function('hooks', 'showToast', 'api', 'domCache', data.code);
                    const extension = extensionFunction(hooks, showToast, api, domCache);
                    if (extension && extension.id) {
                        this.register(extension.id, { ...extension, installed: true, code: data.code, enabled: data.enabled !== false, routes: data.routes || extension.routes });
                    }
                } catch (error) {
                    console.error(`Failed to load custom extension ${id}:`, error);
                }
            }
        }
    }

    loadCoreExtensions() {
        for (const [id, extension] of this.extensions) {
            if (extension.core && extension.enabled && !this.loadedExtensions.has(id)) this.loadExtension(id);
        }
    }

    loadExtensions() {
        for (const [id, extension] of this.extensions) {
            if (extension.enabled && !extension.routes && !this.loadedExtensions.has(id)) this.loadExtension(id);
        }
    }

    loadExtensionsByRoute(pageName) {
        for (const [id, extension] of this.extensions) {
            if (extension.enabled && extension.routes && !this.loadedExtensions.has(id)) {
                const shouldLoad = extension.routes.includes('*') || extension.routes.includes(pageName) || extension.routes.some(route => {
                    if (route.includes('*')) {
                        const pattern = route.replace('*', '.*');
                        return new RegExp(`^${pattern}$`).test(pageName);
                    }
                    return route === pageName;
                });
                if (shouldLoad) this.loadExtension(id);
            }
        }
    }

    register(id, extension) {
        const extensionObj = {
            id, name: extension.name || id, description: extension.description || '', version: extension.version || '1.0.0',
            author: extension.author || 'Unknown', dependencies: extension.dependencies || [], routes: extension.routes || null,
            hooks: extension.hooks || {}, activate: extension.activate || (() => { }), deactivate: extension.deactivate || (() => { }),
            init: extension.init || (() => { }), uninstall: extension.uninstall || (() => { }), settings: extension.settings || null,
            enabled: extension.enabled !== undefined ? extension.enabled : (this.extensionData[id]?.enabled !== false),
            installed: true, core: extension.core || false, code: extension.code || ''
        };

        this.extensions.set(id, extensionObj);

        if (extensionObj.routes) {
            extensionObj.routes.forEach(route => {
                if (!this.routeExtensions.has(route)) this.routeExtensions.set(route, new Set());
                this.routeExtensions.get(route).add(id);
            });
        }

        if (!this.extensionData[id]) {
            this.extensionData[id] = { enabled: extensionObj.enabled, installed: true, settings: {}, code: extensionObj.code, routes: extensionObj.routes };
            this.saveExtensionData();
        }

        console.log(`📦 Extension registered: ${extensionObj.name} v${extensionObj.version}`);
        return extensionObj;
    }

    setupHooks() {
        hooks.add('get_extensions', () => this.getAll());
        hooks.add('get_enabled_extensions', () => this.getEnabled());
        hooks.add('page_before_render', (data) => { this.loadExtensionsByRoute(data.pageName); return data; });
    }

    install(extensionCode) {
        try {
            const extensionFunction = new Function('hooks', 'showToast', 'api', 'domCache', extensionCode);
            const extension = extensionFunction(hooks, showToast, api, domCache);

            if (!extension || !extension.id) throw new Error('Extension must return an object with an id property');

            const registeredExtension = this.register(extension.id, { ...extension, installed: true, code: extensionCode, enabled: true });

            this.extensionData[extension.id] = { code: extensionCode, enabled: true, installed: true, settings: {}, routes: extension.routes || null };
            this.saveExtensionData();

            if (!extension.routes) this.loadExtension(extension.id);

            showToast(`Extension "${registeredExtension.name}" installed successfully`, { type: 'success' });
            this.refreshDataTable();
            return registeredExtension;
        } catch (error) {
            console.error('Failed to install extension:', error);
            showToast('Failed to install extension: ' + error.message, { type: 'danger' });
            return null;
        }
    }

    update(id, extensionCode) {
        const extension = this.extensions.get(id);
        if (!extension) return false;

        if (extension.core) {
            showToast('Core extensions cannot be modified', { type: 'warning' });
            return false;
        }

        try {
            const wasEnabled = extension.enabled;
            this.unloadExtension(id);

            if (extension.routes) {
                extension.routes.forEach(route => {
                    const routeSet = this.routeExtensions.get(route);
                    if (routeSet) {
                        routeSet.delete(id);
                        if (routeSet.size === 0) this.routeExtensions.delete(route);
                    }
                });
            }

            const extensionFunction = new Function('hooks', 'showToast', 'api', 'domCache', extensionCode);
            const updatedExtension = extensionFunction(hooks, showToast, api, domCache);

            if (!updatedExtension || updatedExtension.id !== id) throw new Error('Extension ID mismatch or invalid extension object');

            const mergedExtension = this.register(id, { ...updatedExtension, code: extensionCode, enabled: wasEnabled });

            this.extensionData[id].code = extensionCode;
            this.extensionData[id].enabled = wasEnabled;
            this.extensionData[id].routes = updatedExtension.routes || null;
            this.saveExtensionData();

            if (wasEnabled && !updatedExtension.routes) this.loadExtension(id);

            showToast(`Extension "${mergedExtension.name}" updated successfully`, { type: 'success' });
            this.refreshDataTable();
            return mergedExtension;
        } catch (error) {
            console.error('Failed to update extension:', error);
            showToast('Failed to update extension: ' + error.message, { type: 'danger' });
            return null;
        }
    }

    loadExtension(id) {
        const extension = this.extensions.get(id);
        if (!extension || this.loadedExtensions.has(id)) return this.loadedExtensions.has(id);

        try {
            if (!this.checkDependencies(extension)) {
                console.error(`Dependencies not met for extension: ${id}`);
                return false;
            }

            this.registerExtensionHooks(extension);
            extension.init();
            extension.activate();

            this.loadedExtensions.add(id);
            console.log(`✅ Extension loaded: ${extension.name}`);

            hooks.run('extension_loaded', { extension, id });
            return true;
        } catch (error) {
            console.error(`Failed to load extension ${id}:`, error);
            return false;
        }
    }

    unloadExtension(id) {
        const extension = this.extensions.get(id);
        if (!extension || !this.loadedExtensions.has(id)) return !this.loadedExtensions.has(id);

        try {
            extension.deactivate();
            this.unregisterExtensionHooks(extension);
            this.loadedExtensions.delete(id);
            console.log(`❌ Extension unloaded: ${extension.name}`);
            hooks.run('extension_unloaded', { extension, id });
            return true;
        } catch (error) {
            console.error(`Failed to unload extension ${id}:`, error);
            return false;
        }
    }

    enable(id) {
        const extension = this.extensions.get(id);
        if (!extension || extension.core) {
            if (extension?.core) showToast('Core extensions cannot be disabled', { type: 'warning' });
            return false;
        }

        extension.enabled = true;
        if (this.extensionData[id]) this.extensionData[id].enabled = true;
        this.saveExtensionData();

        if (!this.loadedExtensions.has(id) && !extension.routes) this.loadExtension(id);
        this.refreshDataTable();
        return true;
    }

    disable(id) {
        const extension = this.extensions.get(id);
        if (!extension || extension.core) {
            if (extension?.core) showToast('Core extensions cannot be disabled', { type: 'warning' });
            return false;
        }

        extension.enabled = false;
        if (this.extensionData[id]) this.extensionData[id].enabled = false;
        this.saveExtensionData();

        if (this.loadedExtensions.has(id)) this.unloadExtension(id);
        this.refreshDataTable();
        return true;
    }

    uninstall(id) {
        const extension = this.extensions.get(id);
        if (!extension || extension.core) {
            if (extension?.core) showToast('Core extensions cannot be uninstalled', { type: 'warning' });
            return false;
        }

        try {
            this.unloadExtension(id);
            extension.uninstall();

            if (extension.routes) {
                extension.routes.forEach(route => {
                    const routeSet = this.routeExtensions.get(route);
                    if (routeSet) {
                        routeSet.delete(id);
                        if (routeSet.size === 0) this.routeExtensions.delete(route);
                    }
                });
            }

            this.extensions.delete(id);
            delete this.extensionData[id];
            this.saveExtensionData();

            showToast(`Extension "${extension.name}" uninstalled successfully`, { type: 'success' });
            hooks.run('extension_uninstalled', { extension, id });
            this.refreshDataTable();
            return true;
        } catch (error) {
            console.error(`Failed to uninstall extension ${id}:`, error);
            showToast('Failed to uninstall extension: ' + error.message, { type: 'danger' });
            return false;
        }
    }

    checkDependencies(extension) {
        return !extension.dependencies.length || extension.dependencies.every(depId => {
            const dependency = this.extensions.get(depId);
            return dependency && dependency.enabled && this.loadedExtensions.has(depId);
        });
    }

    registerExtensionHooks(extension) {
        Object.entries(extension.hooks).forEach(([hookName, callback]) => hooks.add(hookName, callback, 10));
    }

    unregisterExtensionHooks(extension) {
        Object.entries(extension.hooks).forEach(([hookName, callback]) => hooks.remove(hookName, callback));
    }

    getAll() { return Array.from(this.extensions.values()); }
    getEnabled() { return this.getAll().filter(ext => ext.enabled); }
    get(id) { return this.extensions.get(id); }

    getForDataTable() {
        return this.getAll().map(ext => ({
            id: ext.id, name: ext.name, description: ext.description, version: ext.version, author: ext.author,
            status: ext.enabled ? 'active' : 'inactive', type: ext.core ? 'core' : 'custom',
            routes: ext.routes ? ext.routes.join(', ') : 'All pages', dependencies: ext.dependencies.join(', ') || 'None'
        }));
    }

    refreshDataTable() { window.dataTableInstances?.get('extensions')?.loadData(); }
    loadExtensionData() { const stored = localStorage.getItem('extensions_data'); return stored ? JSON.parse(stored) : {}; }
    saveExtensionData() { localStorage.setItem('extensions_data', JSON.stringify(this.extensionData)); }

    exportExtensions() {
        const exportData = {};
        for (const [id, extension] of this.extensions) {
            if (!extension.core) {
                exportData[id] = { ...extension, settings: this.extensionData[id]?.settings || {}, code: this.extensionData[id]?.code || '' };
            }
        }
        return JSON.stringify(exportData, null, 2);
    }

    importExtensions(data) {
        try {
            const importData = JSON.parse(data);
            let imported = 0;

            for (const [id, extensionData] of Object.entries(importData)) {
                if (!this.extensions.has(id)) {
                    if (extensionData.code) { this.install(extensionData.code); imported++; }
                } else {
                    if (this.extensionData[id]) this.extensionData[id].settings = extensionData.settings || {};
                    imported++;
                }
            }

            this.saveExtensionData();
            showToast(`Imported ${imported} extensions`, { type: 'success' });
        } catch (error) {
            showToast('Failed to import extensions: ' + error.message, { type: 'danger' });
        }
    }
}

export const extensionManager = new ExtensionManager();