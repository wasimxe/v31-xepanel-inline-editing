// forms.js
import { showToast } from './components.js';
import { api } from './api.js';
import { domCache } from './dom-cache.js';
import { cache } from './cache.js';

export function validateForm(form) {
    clearValidationErrors(form);
    let isValid = true;
    form.querySelectorAll('[required]').forEach(field => {
        if (!field.value.trim()) {
            markFieldInvalid(field, 'This field is required');
            isValid = false;
        } else if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(field.value)) {
            markFieldInvalid(field, 'Please enter a valid email');
            isValid = false;
        }
    });
    return isValid;
}

function markFieldInvalid(field, message) {
    field.classList.add('is-invalid');
    const feedback = document.createElement('div');
    feedback.className = 'invalid-feedback';
    feedback.textContent = message;
    field.parentNode.appendChild(feedback);
}

export function clearValidationErrors(form) {
    form.querySelectorAll('.is-invalid').forEach(field => field.classList.remove('is-invalid'));
    form.querySelectorAll('.invalid-feedback').forEach(feedback => feedback.remove());
}

export function displayValidationErrors(form, errors) {
    Object.keys(errors).forEach(fieldName => {
        const field = form.querySelector(`[name="${fieldName}"]`);
        if (field) markFieldInvalid(field, errors[fieldName]);
    });
}

export async function autoFillForm(table, id) {
    try {
        const form = domCache.get(`form[data-table="${table}"]`);
        if (!form) return;
        form.reset();
        form.querySelector('input[name="id"]')?.remove();

        const heading = domCache.get('h1, h2, h3, h4, .page-title');
        const passwordField = form.querySelector('input[name="password"]');

        if (!id) {
            if (heading) heading.textContent = `Add ${table.charAt(0).toUpperCase() + table.slice(1)}`;
            if (passwordField) passwordField.required = true;
            return;
        }

        if (passwordField) passwordField.required = false;

        const response = await api.get(table, id, { noCache: true });
        if (!response.success) {
            showToast('Error loading data', { type: 'danger' });
            return;
        }

        const data = response.data;

        Object.keys(data).forEach(key => {
            const field = form.querySelector(`[name="${key}"]`);
            if (field && key !== 'password' && field.type !== 'file') {
                if (field.type === 'checkbox') field.checked = data[key] == 1;
                else if (field.tagName === 'SELECT') field.value = data[key];
                else field.value = data[key] || '';
            } else if (key.includes('image') || key.includes('photo') || key.includes('picture')) {
                try {
                    const imageData = JSON.parse(data[key]);
                    const previewElement = form.querySelector(`[data-preview="${table}-${key}"]`);
                    if (previewElement && imageData.length > 0) {
                        const imageSrc = imageData[0].org || imageData[0].medium || imageData[0].thumb || imageData[0];
                        if (typeof imageSrc === 'string') {
                            previewElement.innerHTML =
                                `<img src="/assets/images/uploads/${table}/${imageSrc.replace('_org', '_profile')}" 
                                      alt="Preview" class="rounded-circle" 
                                      style="max-width: 100%; height: auto; object-fit: cover;">`;
                        }
                    }
                } catch { }
            }
        });

        const hiddenId = document.createElement('input');
        Object.assign(hiddenId, { type: 'hidden', name: 'id', value: id });
        form.appendChild(hiddenId);

        if (heading) heading.textContent = `Edit ${table.charAt(0).toUpperCase() + table.slice(1)}`;
    } catch (error) {
        console.error('Error loading data for edit:', error);
        showToast('Error loading data for editing', { type: 'danger' });
    }
}
