// dom-cache.js
class DOMCache {
    constructor() {
        this.cache = new Map();
        this.setupMutationObserver();
    }

    get(selector, context = document) {
        const cacheKey = `${context === document ? 'doc' : 'ctx'}:${selector}`;

        if (this.cache.has(cacheKey)) {
            const cached = this.cache.get(cacheKey);
            if (cached.element && this.isElementValid(cached.element)) return cached.element;
            this.cache.delete(cacheKey);
        }

        let element = selector === 'body' && context === document ? document.body :
            selector.startsWith('#') && !selector.includes(' ') && context.getElementById ? context.getElementById(selector.replace('#', '')) :
                context.querySelector(selector);

        if (element) {
            if (this.cache.size >= this.maxSize) this.cleanup();
            this.cache.set(cacheKey, { element, selector, context, timestamp: Date.now() });
        }
        return element;
    }

    cleanup() {
        Array.from(this.cache.entries()).sort((a, b) => a[1].timestamp - b[1].timestamp).slice(0, 20).forEach(([key]) => this.cache.delete(key));
    }

    getAll(selector, context = document) { return Array.from(context.querySelectorAll(selector)); }
    isElementValid(element) { return element && element.isConnected; }

    invalidate(selector = null) {
        if (selector) {
            const keysToDelete = [];
            for (const [key] of this.cache) if (key.includes(selector)) keysToDelete.push(key);
            keysToDelete.forEach(key => this.cache.delete(key));
        } else this.cache.clear();
    }

    setupMutationObserver() {
        const observer = new MutationObserver((mutations) => {
            let shouldInvalidate = false;
            mutations.forEach((mutation) => {
                if (mutation.type === 'childList') {
                    mutation.removedNodes.forEach((node) => {
                        if (node.nodeType === Node.ELEMENT_NODE && (node.id || node.querySelector('[id]'))) shouldInvalidate = true;
                    });
                }
                if (mutation.type === 'attributes' && ['id', 'class'].includes(mutation.attributeName)) {
                    const target = mutation.target;
                    if (target.id) this.invalidate(`#${target.id}`);
                }
            });
            if (shouldInvalidate) this.cache.clear();
        });
        observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['id', 'class'] });
    }

    invalidateOnStyleChange() { this.cache.clear(); }
    dispose() { this.cache.clear(); if (this.observer) this.observer.disconnect(); }
}

export const domCache = new DOMCache();