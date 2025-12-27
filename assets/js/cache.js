// cache.js
import { CACHE_SETTINGS } from './constants.js';

class SimpleCache {
    constructor(prefix = window.appName, maxAge = CACHE_SETTINGS.DEFAULT_MAX_AGE) {
        this.prefix = prefix;
        this.maxAge = maxAge;
    }

    _getKey(key) { return `${this.prefix}_${key}`; }
    _isExpired(timestamp) { return Date.now() - timestamp > this.maxAge; }

    has(key) {
        try {
            const item = localStorage.getItem(this._getKey(key));
            if (!item) return false;
            const { timestamp } = JSON.parse(item);
            if (this._isExpired(timestamp)) { this.delete(key); return false; }
            return true;
        } catch { return false; }
    }

    get(key) {
        try {
            const item = localStorage.getItem(this._getKey(key));
            if (!item) return null;
            const { data, timestamp } = JSON.parse(item);
            if (this._isExpired(timestamp)) { this.delete(key); return null; }
            return data;
        } catch { return null; }
    }

    getOrSet(key, asyncFn, maxAge) {
        const cached = this.get(key);
        if (cached !== null) return Promise.resolve(cached);
        return asyncFn().then(data => {
            this.set(key, data, maxAge);
            return data;
        });
    }

    set(key, value) {
        try {
            localStorage.setItem(this._getKey(key), JSON.stringify({ data: value, timestamp: Date.now() }));
            return true;
        } catch { return false; }
    }

    delete(key) {
        try { localStorage.removeItem(this._getKey(key)); return true; } catch { return false; }
    }

    clear() {
        try {
            Object.keys(localStorage).forEach(key => key.startsWith(this.prefix) && localStorage.removeItem(key));
            return true;
        } catch { return false; }
    }

    invalidatePattern(pattern) {
        try {
            const regex = new RegExp(pattern);
            Object.keys(localStorage).forEach(key => {
                if (key.startsWith(this.prefix) && regex.test(key.replace(`${this.prefix}_`, ''))) {
                    localStorage.removeItem(key);
                }
            });
            return true;
        } catch { return false; }
    }

    invalidateTable(tableName) {
        try {
            this.delete(`table_${tableName}_all`);
            Object.keys(localStorage).forEach(key => {
                if (key.startsWith(`${this.prefix}_${tableName}_`)) {
                    localStorage.removeItem(key);
                }
            });
            return true;
        } catch { return false; }
    }
}

export const cache = new SimpleCache('xepanel', 5 * 60 * 1000);