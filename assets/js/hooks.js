// hooks.js
class Hooks {
    constructor() { this.registry = new Map(); }

    add(hookName, callback, priority = 10) {
        if (!this.registry.has(hookName)) this.registry.set(hookName, []);
        this.registry.get(hookName).push({ callback, priority });
        this.registry.get(hookName).sort((a, b) => a.priority - b.priority);
    }

    run(hookName, data = null) {
        if (!this.registry.has(hookName)) return data;
        let result = data;
        for (const { callback } of this.registry.get(hookName)) {
            try {
                const returned = callback(result);
                if (returned !== undefined) result = returned;
            } catch (error) {
                console.error(`Hook error in ${hookName}:`, error);
            }
        }
        return result;
    }

    apply(hookName, data = null) { return this.run(hookName, data); }

    remove(hookName, callback) {
        if (!this.registry.has(hookName)) return false;
        const callbacks = this.registry.get(hookName);
        const index = callbacks.findIndex(item => item.callback === callback);
        if (index !== -1) { callbacks.splice(index, 1); return true; }
        return false;
    }

    has(hookName) { return this.registry.has(hookName) && this.registry.get(hookName).length > 0; }
    list(hookName = null) { return hookName ? this.registry.get(hookName) || [] : Object.fromEntries(this.registry); }
    clear(hookName = null) { hookName ? this.registry.delete(hookName) : this.registry.clear(); }
}

export const hooks = new Hooks();