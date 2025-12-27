// utils.js
import * as components from './components.js';

export function numericDateToFormat(n) {
    const savedDate = new Date(parseInt(n));
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return `${String(savedDate.getDate()).padStart(2, '0')} ${months[savedDate.getMonth()]} ${savedDate.getFullYear()} ${String(savedDate.getHours()).padStart(2, '0')}:${String(savedDate.getMinutes()).padStart(2, '0')}:${String(savedDate.getSeconds()).padStart(2, '0')}`;
}

export function processShortcodes(html) {
    return html.replace(/\[(\w+)([^\]]*)\]/g, (match, name, attrs) => {
        if (!components[name]) return match;
        const params = {};
        attrs.replace(/(\w+)=(['"]?)([^'"]*)\2/g, (_, key, quote, value) => {
            try {
                params[key] = value.startsWith('{') ? JSON.parse(value.replace(/'/g, '"').replace(/(\w+):/g, '"$1":')) : value;
            } catch { params[key] = value; }
        });
        try {
            const result = components[name](...Object.values(params));
            return result || '';
        } catch (e) {
            console.error('Shortcode error:', e);
            return match;
        }
    });
}

export function formatFileSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024, sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}