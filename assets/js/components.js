// components.js
import { domCache } from './dom-cache.js';
import { UI_SETTINGS } from './constants.js';

export function showToast(message, options = {}) {
    const { title = 'Notification', duration = UI_SETTINGS.TOAST_DURATION, type = 'info', timestamp = 'Just now', position = 'bottom-end' } = options;

    const icons = { success: 'bi-check-circle-fill', warning: 'bi-exclamation-triangle-fill', danger: 'bi-exclamation-triangle-fill', info: 'bi-info-circle-fill' };
    const bgClasses = { success: 'text-bg-success', warning: 'text-bg-warning', danger: 'text-bg-danger', info: 'text-bg-primary' };
    const positions = {
        'top-start': 'top-0 start-0', 'top-center': 'top-0 start-50 translate-middle-x', 'top-end': 'top-0 end-0',
        'middle-start': 'top-50 start-0 translate-middle-y', 'middle-center': 'top-50 start-50 translate-middle', 'middle-end': 'top-50 end-0 translate-middle-y',
        'bottom-start': 'bottom-0 start-0', 'bottom-center': 'bottom-0 start-50 translate-middle-x', 'bottom-end': 'bottom-0 end-0'
    };

    if (!domCache.get('#toast-animation-styles')) {
        const style = document.createElement('style');
        style.id = 'toast-animation-styles';
        style.textContent = `@keyframes elasticInLeft{0%{transform:translateX(-100%) scaleX(0.8);opacity:0}60%{transform:translateX(30px) scaleX(1.1);opacity:1}80%{transform:translateX(-10px) scaleX(0.95)}100%{transform:translateX(0) scaleX(1)}}@keyframes elasticInRight{0%{transform:translateX(100%) scaleX(0.8);opacity:0}60%{transform:translateX(-30px) scaleX(1.1);opacity:1}80%{transform:translateX(10px) scaleX(0.95)}100%{transform:translateX(0) scaleX(1)}}.toast-elastic-left{animation:elasticInLeft 0.6s ease}.toast-elastic-right{animation:elasticInRight 0.6s ease}`;
        document.head.appendChild(style);
    }

    let container = domCache.get(`#toast-container-${position}`);
    if (!container) {
        container = document.createElement('div');
        container.id = `toast-container-${position}`;
        container.className = `position-fixed ${positions[position]} p-3`;
        container.style.zIndex = '9999';
        document.body.appendChild(container);
    }

    const toast = document.createElement('div');
    toast.className = `toast align-items-center ${bgClasses[type]} border-0 show mb-2`;

    const isStart = position.includes('start'), isEnd = position.includes('end');
    if (isStart) toast.classList.add('toast-elastic-left');
    else if (isEnd) toast.classList.add('toast-elastic-right');

    toast.setAttribute('role', 'alert');
    toast.innerHTML = `<div class="toast-header ${bgClasses[type]} border-0"><i class="bi ${icons[type]} me-2"></i><strong class="me-auto">${title}</strong><small>${timestamp}</small><button type="button" class="btn-close btn-close-white ms-2" aria-label="Close"></button></div>${duration > 0 ? `<div class="progress" style="height:3px;"><div class="progress-bar" role="progressbar" style="width:100%;transition:width ${duration}ms linear;"></div></div>` : ''}<div class="toast-body">${message}</div>`;

    toast.querySelector('.btn-close').onclick = () => toast.remove();
    container.appendChild(toast);

    if (duration > 0) {
        const progressBar = toast.querySelector('.progress-bar');
        setTimeout(() => progressBar.style.width = '0%', 10);
        setTimeout(() => toast.remove(), duration);
    }
}
export function showPrompt(message, options = {}) {
    const { title = 'Input Required', confirmText = 'Submit', cancelText = 'Cancel', placeholder = '', defaultValue = '', inputType = 'text', required = false } = options;
    return new Promise((resolve) => {
        const modal = document.createElement('div');
        modal.className = 'modal fade';
        modal.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content"><div class="modal-header"><h5 class="modal-title"><i class="bi-pencil-square me-2"></i>${title}</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div><div class="modal-body"><p>${message}</p><input type="${inputType}" class="form-control prompt-input" placeholder="${placeholder}" value="${defaultValue}" ${required ? 'required' : ''}></div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">${cancelText}</button><button type="button" class="btn btn-primary confirm-btn">${confirmText}</button></div></div></div>`;
        document.body.appendChild(modal);
        const bootstrapModal = new bootstrap.Modal(modal);
        const input = modal.querySelector('.prompt-input');
        const confirmBtn = modal.querySelector('.confirm-btn');
        confirmBtn.onclick = () => {
            if (required && !input.value.trim()) return input.focus();
            bootstrapModal.hide();
            resolve(input.value);
        };
        input.addEventListener('keypress', (e) => e.key === 'Enter' && confirmBtn.click());
        modal.addEventListener('hidden.bs.modal', () => (modal.remove(), resolve(null)));
        bootstrapModal.show();
        setTimeout(() => input.focus(), 100);
    });
}

export function showAlert(message, options = {}) {
    const { title = 'Alert', confirmText = 'OK', type = 'info' } = options;
    return new Promise((resolve) => {
        const typeClasses = { success: 'text-success', warning: 'text-warning', danger: 'text-danger', info: 'text-primary' };
        const iconClasses = { success: 'bi-check-circle', warning: 'bi-exclamation-triangle', danger: 'bi-exclamation-triangle', info: 'bi-info-circle' };
        const modal = document.createElement('div');
        modal.className = 'modal fade';
        modal.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content"><div class="modal-header"><h5 class="modal-title ${typeClasses[type]}"><i class="${iconClasses[type]} me-2"></i>${title}</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div><div class="modal-body">${message}</div><div class="modal-footer"><button type="button" class="btn btn-primary confirm-btn" data-bs-dismiss="modal">${confirmText}</button></div></div></div>`;
        document.body.appendChild(modal);
        const bootstrapModal = new bootstrap.Modal(modal);
        modal.querySelector('.confirm-btn').onclick = () => resolve(true);
        modal.addEventListener('hidden.bs.modal', () => (modal.remove(), resolve(true)));
        bootstrapModal.show();
    });
}

export function showConfirm(message, options = {}) {
    const { title = 'Confirm Action', confirmText = 'Confirm', cancelText = 'Cancel', type = 'danger' } = options;
    return new Promise((resolve) => {
        const typeClasses = { success: 'btn-success', warning: 'btn-warning', danger: 'btn-danger', info: 'btn-primary' };
        const iconClasses = { success: 'bi-check-circle', warning: 'bi-exclamation-triangle', danger: 'bi-exclamation-triangle', info: 'bi-info-circle' };
        const modal = document.createElement('div');
        modal.className = 'modal fade';
        modal.innerHTML = `<div class="modal-dialog modal-dialog-centered"><div class="modal-content"><div class="modal-header"><h5 class="modal-title"><i class="${iconClasses[type]} me-2"></i>${title}</h5><button type="button" class="btn-close" data-bs-dismiss="modal"></button></div><div class="modal-body">${message}</div><div class="modal-footer"><button type="button" class="btn btn-secondary" data-bs-dismiss="modal">${cancelText}</button><button type="button" class="btn ${typeClasses[type]} confirm-btn">${confirmText}</button></div></div></div>`;
        document.body.appendChild(modal);
        const bootstrapModal = new bootstrap.Modal(modal);
        modal.querySelector('.confirm-btn').onclick = () => (bootstrapModal.hide(), resolve(true));
        modal.addEventListener('hidden.bs.modal', () => (modal.remove(), resolve(false)));
        bootstrapModal.show();
    });
}

let pageHeadingCache = null;

export function createBreadcrumb(page, method, pageTitle) {
    if (!pageHeadingCache) pageHeadingCache = domCache.get('#page-heading');
    if (!pageHeadingCache) return;

    pageHeadingCache.innerHTML = '';
    pageHeadingCache.className = 'd-flex align-items-center gap-2';

    const breadcrumbNav = document.createElement('nav');
    breadcrumbNav.className = 'd-flex align-items-center flex-wrap gap-1';

    const homeLink = document.createElement('a');
    homeLink.className = 'btn app-view px-2 py-1 d-flex align-items-center gap-1';
    homeLink.href = '/dashboard';
    homeLink.innerHTML = '<i class="bi bi-house-door"></i>';
    breadcrumbNav.appendChild(homeLink);

    if (page !== 'dashboard') {
        breadcrumbNav.appendChild(createSeparator());

        if (method === 'save') {
            const pageLink = document.createElement('a');
            pageLink.className = 'btn app-view px-2 py-1';
            pageLink.href = `/${page}`;
            pageLink.textContent = pageTitle;
            breadcrumbNav.appendChild(pageLink);

            breadcrumbNav.appendChild(createSeparator());

            const currentSpan = document.createElement('span');
            currentSpan.className = 'px-2 py-1';
            currentSpan.textContent = 'Add/Edit';
            breadcrumbNav.appendChild(currentSpan);
        } else {
            const currentSpan = document.createElement('span');
            currentSpan.className = 'px-2 py-1';
            currentSpan.textContent = pageTitle;
            breadcrumbNav.appendChild(currentSpan);
        }
    } else {
        breadcrumbNav.appendChild(createSeparator());
        const currentSpan = document.createElement('span');
        currentSpan.className = 'px-2 py-1';
        currentSpan.textContent = 'Dashboard';
        breadcrumbNav.appendChild(currentSpan);
    }

    pageHeadingCache.appendChild(breadcrumbNav);
}

function createSeparator() {
    const separator = document.createElement('i');
    separator.className = 'bi bi-chevron-right mx-1';
    return separator;
}

export function showLoginModal() {
    const loginModal = domCache.get('#loginModal');
    if (loginModal) new bootstrap.Modal(loginModal).show();
}

export function createSidebarMenu(menuData) {
    const container = domCache.get('#lb-items');
    if (!container) return;

    const fragment = document.createDocumentFragment();

    menuData.forEach(item => {
        if (item.type === 'single') {
            const wrapper = document.createElement('div');
            wrapper.className = 'd-flex align-items-center';
            wrapper.innerHTML = `<a href="${item.href}" class="btn d-flex my-1 app-view w-100 me-2"><i class="${item.icon}"></i><span class="name ms-2">${item.name}</span></a>`;
            fragment.appendChild(wrapper);
        } else if (item.type === 'group') {
            const wrapper = document.createElement('div');
            wrapper.className = 'd-flex align-items-center';
            wrapper.innerHTML = `<a href="${item.href}" class="btn d-flex my-1 app-view w-100 me-0"><i class="${item.icon}"></i><span class="name ms-2">${item.name}</span>${item.badge ? `<span class="badge bg-danger ms-auto">${item.badge}</span>` : ''}</a>${item.add ? `<a href="${item.add}" class="btn btn-save p-2 my-1 ms-0 app-view"><i class="bi bi-plus-circle"></i></a>` : ''}`;
            fragment.appendChild(wrapper);
        } else if (item.type === 'dropdown') {
            const dropdownId = `dropdown-${item.name.toLowerCase().replace(/\s+/g, '-')}`;

            const wrapper = document.createElement('div');
            wrapper.className = 'd-flex align-items-center';
            wrapper.innerHTML = `<button class="btn d-flex my-1 app-view-clone w-100" type="button" data-bs-toggle="collapse" data-bs-target="#${dropdownId}"><i class="${item.icon}"></i><span class="name ms-2">${item.name}</span><i class="bi bi-chevron-down ms-auto"></i></button>`;
            fragment.appendChild(wrapper);

            const collapse = document.createElement('div');
            collapse.className = 'collapse mx-3 has-dropdown';
            collapse.id = dropdownId;
            collapse.innerHTML = item.items.map(sub => `<a href="${sub.href}" class="btn d-flex app-view w-100 submenu-item"><i class="${sub.icon}"></i><span class="name ms-2">${sub.name}</span></a>`).join('');
            fragment.appendChild(collapse);
        }
    });

    container.innerHTML = '';
    container.appendChild(fragment);
}

export function pageHeader(table) {
    const tableTitle = table.charAt(0).toUpperCase() + table.slice(1);
    return `<div class="container-fluid">
        <div class="d-flex justify-content-between align-items-center mb-4">
            <div>
                <h4 class="mb-0">${tableTitle} Management</h4>
                <small>Manage your ${table} records</small>
            </div>
            <div class="d-flex gap-2 flex-column flex-sm-row">
                <div class="dropdown">
                    <button class="btn btn-outline-secondary dropdown-toggle bulk-actions-btn" type="button" data-bs-toggle="dropdown" data-table="${table}" disabled>
                        <i class="bi bi-check-square"></i> Bulk Actions
                    </button>
                    <ul class="dropdown-menu">
                        <li><a class="dropdown-item bulk-action" href="javascript:;" data-action="activate"><i class="bi bi-check-circle text-success"></i> Activate</a></li>
                        <li><a class="dropdown-item bulk-action" href="javascript:;" data-action="inactivate"><i class="bi bi-pause-circle text-warning"></i> Inactivate</a></li>
                        <li>
                            <hr class="dropdown-divider">
                        </li>
                        <li><a class="dropdown-item bulk-action" href="javascript:;" data-action="delete"><i class="bi bi-trash text-danger"></i> Delete</a></li>
                    </ul>
                </div>
                <a href="${table}/save" class="btn btn-primary app-view">
                    <i class="bi bi-plus"></i> Add ${tableTitle}
                </a>
            </div>
        </div>

        <div class="card">
            <div class="card-body p-0">
                <div id="${table}-table"></div>
            </div>
        </div>
    </div>`;
}