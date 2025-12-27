// api.js
export const API_BASE = `${window.config.basePath}api/`;
import { hooks } from './hooks.js';
import { cache } from './cache.js';
import { domCache } from './dom-cache.js';

const requestCache = new Map();

async function enhancedFetch(url, options = {}) {
    const requestId = `req_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
    const method = (options.method || 'GET').toUpperCase();
    const cacheKey = `${method}:${url}:${JSON.stringify(options.body || {})}`;

    if (requestCache.has(cacheKey)) return requestCache.get(cacheKey);

    try {
        const beforeData = hooks.run('fetch_before_request', { url, options: { ...options }, requestId });
        if (beforeData?.useCache && beforeData?.cachedResponse) {
            return { ok: true, status: 200, json: () => Promise.resolve(beforeData.cachedResponse) };
        }

        const modifiedData = hooks.run('fetch_modify_options', { url, options: beforeData.options, requestId });
        const requestPromise = fetch(url, modifiedData.options).then(response => {
            if(response.status == 401)domCache.get("#page-content").innerHTML = '';
            requestCache.delete(cacheKey);
            hooks.run('fetch_after_response', { url, response, requestId, startTime: beforeData.startTime, options: modifiedData.options });
            return response;
        }).catch(error => {
            requestCache.delete(cacheKey);
            hooks.run('fetch_error', { url, error, requestId, startTime: beforeData?.startTime || Date.now() });
            throw error;
        });

        requestCache.set(cacheKey, requestPromise);
        return requestPromise;
    } catch (error) {
        requestCache.delete(cacheKey);
        hooks.run('fetch_error', { url, error, requestId, startTime: beforeData?.startTime || Date.now() });
        throw error;
    }
}

async function handleAuthError(response) {
    if (response.status === 401) {
        const { showToast, showLoginModal } = await import('./components.js');
        showToast('Please login to continue', { title: 'Authentication Required', type: 'warning' });
        showLoginModal();
        return true;
    }
    return false;
}

export const api = {
    async get(table, id = null, params = null) {
        try {
            const isDatatableRequest = params && (params.page || params.limit || params.sort_column);

            if (!isDatatableRequest && !params?.noCache) {
                const cacheKey = params ? `${table}_${id || 'list'}_${JSON.stringify(params)}` : `${table}_${id || 'list'}`;
                if (cache.has(cacheKey)) return cache.get(cacheKey);
            }

            const urlParams = new URLSearchParams();
            if (id) urlParams.append('id', id);
            if (params) Object.entries(params).forEach(([key, value]) => value != null && urlParams.append(key, value));

            const url = table.startsWith('auth/') ?
                `${API_BASE}?path=${table}${urlParams.toString() ? '&' + urlParams.toString() : ''}` :
                `${API_BASE}${urlParams.toString() ? '?' + urlParams.toString() : ''}`;

            const headers = table.startsWith('auth/') ? {} : { 'X-Table': table };
            const response = await enhancedFetch(url, { headers });
            if (await handleAuthError(response)) return { success: false, error: 'Authentication required' };

            const result = await response.json();

            if (!isDatatableRequest && !params?.noCache) {
                const cacheKey = params ? `${table}_${id || 'list'}_${JSON.stringify(params)}` : `${table}_${id || 'list'}`;
                cache.set(cacheKey, result);
            }

            return result;
        } catch (error) {
            return { success: false, error: error.message };
        }
    },

    async post(pathOrData, table = null) {
        try {
            let headers = {}, body, url = API_BASE;

            if (typeof pathOrData === 'string' && pathOrData.startsWith('auth/')) {
                url = `${API_BASE}?path=${pathOrData}`;
                headers['Content-Type'] = 'application/json';
                body = JSON.stringify({});
            } else {
                headers = { 'Content-Type': 'application/json', 'X-Table': table };
                body = JSON.stringify(pathOrData);
            }

            const response = await enhancedFetch(url, { method: 'POST', headers, body });
            if (await handleAuthError(response)) return { success: false, error: 'Authentication required' };

            const result = await response.json();

            if (result.success && table) {
                cache.invalidatePattern(`${table}_`);
            }

            return result;
        } catch (error) {
            return { success: false, error: error.message };
        }
    },

    async put(data, table, id) {
        try {
            const response = await enhancedFetch(`${API_BASE}?${new URLSearchParams({ id })}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', 'X-Table': table },
                body: JSON.stringify(data)
            });
            if (await handleAuthError(response)) return { success: false, error: 'Authentication required' };

            const result = await response.json();

            if (result.success && table && result.data && result.data.record) {
                const tableInstance = window.dataTableInstances?.get(table);
                if (tableInstance) {
                    const isDelete = result.data.operation === 'delete';
                    tableInstance.updateSingleRecord(result.data.record, isDelete);
                }
            }

            return result;
        } catch (error) {
            return { success: false, error: error.message };
        }
    },

    async delete(table, id) {
        try {
            const response = await enhancedFetch(`${API_BASE}?${new URLSearchParams({ id })}`, {
                method: 'DELETE',
                headers: { 'X-Table': table }
            });
            if (await handleAuthError(response)) return { success: false, error: 'Authentication required' };

            const result = await response.json();

            if (result.success && table && result.data && result.data.record) {
                const tableInstance = window.dataTableInstances?.get(table);
                if (tableInstance) {
                    const isDelete = result.data.operation === 'delete';
                    tableInstance.updateSingleRecord(result.data.record, isDelete);
                }
            }

            return result;
        } catch (error) {
            return { success: false, error: error.message };
        }
    }
};