// event-manager.js
import { api } from './api.js';
import { app } from './routes.js';
import { showToast, showConfirm, showLoginModal } from './components.js';
import { validateForm, clearValidationErrors, displayValidationErrors } from './forms.js';
import { domCache } from './dom-cache.js';
import { hooks } from './hooks.js';
import { tryTranslateWholePage, setRTL } from './lang.js';
import { UI_SETTINGS } from './constants.js';
import { cache } from './cache.js';

class EventManager {
    constructor() {
        this.searchTimeouts = new Map();
        this.init();
    }

    init() {
        document.addEventListener('DOMContentLoaded', this.handleDOMContentLoaded.bind(this));
        document.body.addEventListener('click', this.handleClick.bind(this));
        document.body.addEventListener('submit', this.handleSubmit.bind(this));
        document.body.addEventListener('input', this.handleInput.bind(this));
        document.body.addEventListener('change', this.handleChange.bind(this));
        window.addEventListener('popstate', this.handlePopState.bind(this));

        document.body.addEventListener('dblclick', this.handleDoubleClick.bind(this));
        document.body.addEventListener('keydown', this.handleInlineEditKeydown.bind(this));
        document.body.addEventListener('blur', this.handleInlineEditBlur.bind(this), true);

    }

    handleClick(e) {
        const t = e.target;
        const handlers = [
            [() => t.closest('.app-view'), this.handleNavigation],
            [() => t.closest('th.sortable'), this.handleSort],
            [() => t.closest('.page-link'), this.handlePagination],
            [() => t.classList.contains('expandable-link') || t.closest('.expandable-link'), this.handleExpandable],
            [() => t.classList.contains('edit-btn') || t.closest('.edit-btn'), this.handleEdit],
            [() => t.closest('.btn-close'), this.handleToastClose],
            [() => t.closest('[id^="toggle-"]'), this.handleUIToggle],
            [() => t.closest('.fullscreen'), this.handleFullscreen],
            [() => t.closest('#pwa-install-btn'), this.handlePWAInstall],
            [() => t.closest('#pwa-later-btn'), this.handlePWALater],
            [() => t.closest('.bulk-action'), this.handleBulkAction],
            [() => t.id === 'togglePasswordBtn' || t.closest('#togglePasswordBtn'), this.handleTogglePassword],
            [() => t.closest('[data-preview]'), this.handlePhotoCardClick],
            [() => t.classList.contains('delete-btn') || t.closest('.delete-btn'), this.handleStatusUpdate],
            [() => t.classList.contains('status-btn') || t.closest('.status-btn'), this.handleStatusUpdate],
        ];
        for (const [cond, fn] of handlers) if (cond()) { fn.call(this, e); break; }
        this.handleRightBarClose(e);
        this.handleDataTableRowClick(e);
    }

    handleDoubleClick(e) {
        const td = e.target.closest('td.editable-cell');
        if (!td) return;

        const table = td.closest('.datatable-wrapper');
        const tableInstance = this.getTableInstance(table);
        if (!tableInstance) return;

        const field = td.dataset.field;
        const id = td.dataset.id;
        const value = td.dataset.value;

        tableInstance.makeEditable(td, field, id, value);
    }

    handleInlineEditKeydown(e) {
        const input = e.target.closest('.inline-edit');
        if (!input) return;

        const table = input.closest('.datatable-wrapper');
        const tableInstance = this.getTableInstance(table);
        if (!tableInstance) return;

        if (e.key === 'Enter') {
            e.preventDefault();
            tableInstance.saveEdit();
        } else if (e.key === 'Escape') {
            e.preventDefault();
            tableInstance.cancelEdit();
        } else if (e.key === 'Tab') {
            e.preventDefault();

            const currentTd = input.closest('td');
            const allEditableCells = Array.from(table.querySelectorAll('td.editable-cell'));
            const currentIndex = allEditableCells.indexOf(currentTd);

            if (currentIndex === -1) return;

            const nextIndex = e.shiftKey
                ? (currentIndex - 1 + allEditableCells.length) % allEditableCells.length
                : (currentIndex + 1) % allEditableCells.length;

            const nextCell = allEditableCells[nextIndex];

            tableInstance.saveEdit().then(() => {
                if (nextCell) {
                    tableInstance.makeEditable(
                        nextCell,
                        nextCell.dataset.field,
                        nextCell.dataset.id,
                        nextCell.dataset.value
                    );
                }
            });
        }
    }

    handleInlineEditBlur(e) {
        const input = e.target.closest('.inline-edit');
        if (!input) return;

        setTimeout(() => {
            const table = input.closest('.datatable-wrapper');
            const tableInstance = this.getTableInstance(table);
            if (tableInstance && tableInstance.editingCell) {
                tableInstance.saveEdit();
            }
        }, 200);
    }

    handlePhotoCardClick(e) {
        e.preventDefault();
        e.target.closest('.card')?.querySelector('input[type="file"]')?.click();
    }

    handlePhotoPreview(e) {
        const input = e.target;
        const preview = domCache.get('[data-preview]');

        if (input.files && input.files[0] && preview) {
            const reader = new FileReader();
            reader.onload = function (ev) {
                preview.innerHTML = `<img src="${ev.target.result}" class="rounded-circle" style="width: 140px; height: 140px; object-fit: cover;">`;
            };
            reader.readAsDataURL(input.files[0]);
        }
    }

    handleChange(e) {
        if (e.target.matches('.datatable-length select')) return this.handlePageSize(e);
        if (e.target.matches('.column-filter')) return this.handleColumnFilter(e);
        if (e.target.matches('.comparison-operator')) return this.handleComparisonOperator(e);
        if (e.target.matches('.select-all')) return this.handleSelectAll(e);
        if (e.target.matches('.row-select')) return this.handleRowSelect(e);
        if (e.target.type === 'file') return this.handlePhotoPreview(e);

        const handlers = {
            themeSelect: this.handleThemeChange,
            languageSelect: this.handleLanguageChange,
            defaultPage: this.handleDefaultPageChange
        };
        handlers[e.target.id]?.call(this, e);
    }


    handleComparisonOperator(e) {
        const select = e.target;
        const table = select.closest('.datatable-wrapper');
        const tableInstance = this.getTableInstance(table);
        const searchInput = table.querySelector('.search-input');
        const searchInputTo = table.querySelector('.search-input-to');
        const columnFilter = table.querySelector('.column-filter');

        if (tableInstance) {
            tableInstance.comparisonOperator = select.value;

            const isNull = ['IS NULL', 'IS NOT NULL'].includes(select.value);
            const isBetween = select.value === 'BETWEEN';

            searchInput.classList.toggle('d-none', isNull);
            searchInputTo.classList.toggle('d-none', !isBetween);

            if (isNull) {
                searchInput.value = searchInputTo.value = tableInstance.searchTerm = tableInstance.searchTermTo = columnFilter.style.maxWidth = select.style.maxWidth = '';
            } else {
                searchInput.placeholder = isBetween ? 'From...' : 'Search...';
                if (!isBetween) {
                    searchInputTo.value = tableInstance.searchTermTo = '';
                }
                columnFilter.style.maxWidth = select.style.maxWidth = 'fit-content';
            }

            tableInstance.currentPage = 1;
            tableInstance.applyInstantFilter();
        }
    }

    handleColumnFilter(e) {
        const select = e.target;
        const table = select.closest('.datatable-wrapper');
        const tableInstance = this.getTableInstance(table);

        if (tableInstance) {
            tableInstance.updateOperatorOptions(select.value);
            tableInstance.setSearchColumn(select.value);
        }
    }

    handleSearch(e) {
        const input = e.target;
        const table = input.closest('.datatable-wrapper');
        const tableInstance = this.getTableInstance(table);
        if (!tableInstance) return;

        const tableId = tableInstance.table;
        if (this.searchTimeouts.has(tableId)) clearTimeout(this.searchTimeouts.get(tableId));

        const timeout = setTimeout(() => {
            if (input.classList.contains('search-input-to')) {
                tableInstance.searchTermTo = input.value;
            } else {
                tableInstance.searchTerm = input.value;
            }
            tableInstance.currentPage = 1;
            tableInstance.applyInstantFilter();
            this.searchTimeouts.delete(tableId);
        }, UI_SETTINGS.SEARCH_DEBOUNCE);

        this.searchTimeouts.set(tableId, timeout);
    }

    handleTogglePassword(e) {
        e.preventDefault();
        const passwordField = domCache.get('#passwordField');
        const passwordIcon = domCache.get('#passwordIcon');
        if (passwordField && passwordIcon) {
            if (passwordField.type === 'password') {
                passwordField.type = 'text';
                passwordIcon.className = 'bi bi-eye-slash';
            } else {
                passwordField.type = 'password';
                passwordIcon.className = 'bi bi-eye';
            }
        }
    }

    async handleBulkAction(e) {
        e.preventDefault();
        const action = e.target.dataset.action;
        const tableName = e.target.closest('.dropdown').querySelector('button').dataset.table;
        await this.bulkAction(action, tableName);
    }

    async bulkAction(action, tableName) {
        const selected = document.querySelectorAll(`.row-select[data-table="${tableName}"]:checked`);
        const ids = Array.from(selected).map(cb => cb.value);

        if (ids.length === 0) {
            showToast('Please select at least one item', { type: 'warning' });
            return;
        }

        const actionMessages = {
            'activate': `Are you sure you want to activate ${ids.length} selected item(s)?`,
            'inactivate': `Are you sure you want to deactivate ${ids.length} selected item(s)?`,
            'delete': `Are you sure you want to delete ${ids.length} selected item(s)? This action cannot be undone.`
        };

        const confirmed = await showConfirm(actionMessages[action] || 'Are you sure you want to perform this action?', {
            type: action === 'delete' ? 'danger' : 'warning'
        });

        if (!confirmed) return;

        try {
            const response = await fetch(`${window.config.basePath}api/?path=bulk-action`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ table: tableName, action: action, ids: ids })
            });

            const data = await response.json();

            if (data.success) {
                showToast(data.message || 'Bulk action completed successfully', { type: 'success' });
                const tableInstance = window.dataTableInstances?.get(tableName);
                if (tableInstance) {
                    tableInstance.clearCache();
                    tableInstance.loadData();
                }
                document.querySelector(`.select-all[data-table="${tableName}"]`).checked = false;
                this.updateBulkActions(tableName);
            } else {
                showToast(data.message || 'Bulk action failed', { type: 'danger' });
            }
        } catch (error) {
            console.error('Bulk action error:', error);
            showToast('Network error occurred during bulk action', { type: 'danger' });
        }
    }

    async handleDataForm(form, table) {
        const formData = new FormData(form);
        if (!validateForm(form)) return;

        const submitBtn = form.querySelector('button[type="submit"]');
        const originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Saving...';

        try {
            const response = await fetch(`${window.config.basePath}api/`, {
                method: 'POST', body: formData, headers: { 'X-Table': table }
            });

            if (response.status === 401) {
                showToast('Please login to continue', { type: 'warning' });
                showLoginModal();
                return;
            }

            const result = await response.json();

            if (result.success) {
                showToast(result.message || 'Operation successful', { type: 'success' });
                form.reset();

                const tableInstance = window.dataTableInstances?.get(table);
                if (tableInstance) {
                    tableInstance.clearCache();
                    tableInstance.loadData();
                }

                clearValidationErrors(form);
                const urlParams = new URLSearchParams(window.location.search);
                if (urlParams.get('id')) setTimeout(() => app.render(table), 500);
            } else {
                showToast(result.message || 'An error occurred', { type: 'danger' });
                if (result.errors) displayValidationErrors(form, result.errors);
            }
        } catch (error) {
            showToast('Network error occurred', { type: 'danger' });
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    }

    handleSubmit(e) { if (e.target.tagName === 'FORM') this.handleFormSubmit(e); }
    handleInput(e) {
        if (e.target.matches('.datatable-search .search-input') || e.target.matches('.datatable-search .search-input-to')) {
            this.handleSearch(e);
        }
        if (e.target.closest('#lb-search-bar')) {
            this.handleLeftBarSearch(e);
        }
    }
    handleLeftBarSearch(e) {
        const searchTerm = e.target.value.toLowerCase().trim();
        cache.set('lb_search_term', searchTerm);
        this.applyMenuFilter(searchTerm);
    }

    applyMenuFilter(searchTerm) {
        const menuItems = domCache.getAll('#lb-items .d-flex.align-items-center');

        menuItems.forEach(item => {
            const text = item.querySelector('.name')?.textContent.toLowerCase() || '';
            const button = item.querySelector('[data-bs-target]');
            const targetDropdown = button ? domCache.get(button.dataset.bsTarget) : null;

            if (targetDropdown) {
                const submenuItems = targetDropdown.querySelectorAll('.submenu-item');
                let hasVisibleSubmenu = false;

                submenuItems.forEach(submenu => {
                    const submenuText = submenu.querySelector('.name')?.textContent.toLowerCase() || '';
                    const shouldShow = !searchTerm || submenuText.includes(searchTerm);
                    submenu.classList.toggle('d-none', !shouldShow);
                    if (shouldShow) hasVisibleSubmenu = true;
                });

                const shouldShowParent = !searchTerm || text.includes(searchTerm) || hasVisibleSubmenu;
                item.classList.toggle('d-none', !shouldShowParent);
                targetDropdown.classList.toggle('d-none', !shouldShowParent);
            } else {
                const shouldShow = !searchTerm || text.includes(searchTerm);
                item.classList.toggle('d-none', !shouldShow);
            }
        });
    }

    handleSelectAll(e) {
        const checkbox = e.target;
        const tableName = checkbox.dataset.table;
        const rowCheckboxes = document.querySelectorAll(`.row-select[data-table="${tableName}"]`);
        rowCheckboxes.forEach(cb => cb.checked = checkbox.checked);
        this.updateBulkActions(tableName);
    }

    handleRowSelect(e) {
        const tableName = e.target.dataset.table;
        this.updateBulkActions(tableName);
    }

    updateBulkActions(tableName) {
        const selected = document.querySelectorAll(`.row-select[data-table="${tableName}"]:checked`).length;
        const bulkBtn = document.querySelector(`.bulk-actions-btn[data-table="${tableName}"]`);

        if (bulkBtn && selected > 0) {
            bulkBtn.disabled = false;
            bulkBtn.innerHTML = `<i class="bi bi-check-square"></i> Bulk Actions <span class="badge bg-primary">${selected}</span>`;
        } else if (bulkBtn) {
            bulkBtn.disabled = true;
            bulkBtn.innerHTML = '<i class="bi bi-check-square"></i> Bulk Actions';
        }
    }

    handleNavigation(e) {
        const target = e.target.closest('.app-view');
        if (!target) return;
        e.preventDefault();
        const href = target.getAttribute('href');
        if (target.classList.contains('logout')) {
            api.post('auth/logout').then(() => {
                cache.clear();
                domCache.get("#page-content").innerHTML = '';
                showLoginModal();
            });
        } else {
            app.render(href);
        }
    }

    handleSort(e) {
        const th = e.target.closest('th.sortable'), table = th.closest('.datatable-wrapper'), tableInstance = this.getTableInstance(table);
        if (tableInstance) tableInstance.sort(parseInt(th.dataset.column));
    }

    handlePagination(e) {
        e.preventDefault();
        const link = e.target.closest('.page-link');
        if (!link) return;
        const page = parseInt(link.dataset.page, 10);
        const table = link.closest('.datatable-wrapper');
        const tableInstance = this.getTableInstance(table);
        if (tableInstance && Number.isInteger(page)) tableInstance.goToPage(page);
    }


    async handleExpandable(e) {
        e.preventDefault();
        const link = e.target.closest('.expandable-link') || e.target, table = link.closest('.datatable-wrapper'), tableInstance = this.getTableInstance(table);
        if (tableInstance) await tableInstance.handleExpandableClick(link, e);
    }

    handleEdit(e) {
        const btn = e.target.closest('.edit-btn') || e.target, table = btn.closest('.datatable-wrapper'), tableInstance = this.getTableInstance(table);
        if (tableInstance) tableInstance.handleEdit(btn.dataset.id);
    }

    handleStatusUpdate(e) {
        const btn = e.target.closest('.delete-btn, .status-btn') || e.target;
        const table = btn.closest('.datatable-wrapper');
        const tableInstance = this.getTableInstance(table);
        if (tableInstance) {
            tableInstance.handleStatusUpdate(btn.dataset.id, btn.dataset.status);
        }
    }

    handleToastClose(e) { e.target.closest('.toast')?.remove(); }

    handleUIToggle(e) {
        const button = e.target.closest('[id^="toggle-"]');
        if (!button) return;

        const toggleMap = {
            "toggle-lb-display-close": { el: domCache.get("#left-bar-wrapper"), attr: "display", toggleTo: "close", values: ["normal", "compact"], defaultTo: "normal" },
            "toggle-content-display-expand": { el: domCache.get("#pages"), attr: "display", values: ["normal"], toggleTo: "expand", defaultTo: "normal" },
            "toggle-lb-overlay": { el: domCache.get("#left-bar-wrapper"), attr: "overlay", values: ["true"], toggleTo: "false", defaultTo: "true" },
            "toggle-lb-display-compact": { el: domCache.get("#left-bar-wrapper"), attr: "display", values: ["normal"], toggleTo: "compact", defaultTo: "normal" },
            "toggle-lb-interaction-mouse": { el: domCache.get("#left-bar-wrapper"), attr: "interaction", values: ["normal"], toggleTo: "mouse", defaultTo: "normal" },
            "toggle-rb-display-close": { el: domCache.get("#right-bar"), attr: "display", values: ["close"], toggleTo: "normal", defaultTo: "close" },
            "rb-close-btn": { el: domCache.get("#right-bar"), attr: "display", values: ["normal"], toggleTo: "close", defaultTo: "normal" }
        };

        const config = toggleMap[button.id];
        if (config && config.el) {
            const { el, attr, values, toggleTo, defaultTo } = config;
            el.dataset[attr] = values.includes(el.dataset[attr]) ? toggleTo : defaultTo;
        }
    }

    handleFullscreen(e) { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); }

    handlePWAInstall(e) {
        if (window.deferredPrompt) {
            window.deferredPrompt.prompt();
            window.deferredPrompt.userChoice.then(() => {
                window.deferredPrompt = null;
                domCache.get('#pwa-install-banner')?.remove();
            });
        }
    }

    handlePWALater(e) {
        localStorage.setItem('pwaPromptDismissed', Date.now().toString());
        e.target.closest('#pwa-install-banner')?.remove();
    }

    handleRightBarClose(e) {
        const rightBar = domCache.get("#right-bar"), toggleBtn = domCache.get("#toggle-rb-display-close");
        if (rightBar && toggleBtn && rightBar.dataset.display === "normal" && !rightBar.contains(e.target) && !toggleBtn.contains(e.target)) {
            rightBar.dataset.display = "close";
        }
    }

    handleDataTableRowClick(e) {
        const row = e.target.closest('tr');
        if (!row || !row.closest('.datatable-wrapper')) return;

        const table = row.closest('.datatable-wrapper'), tableInstance = this.getTableInstance(table);
        if (!tableInstance) return;

        const tbody = row.closest('tbody');
        if (!tbody) return;

        const rowIndex = Array.from(tbody.children).indexOf(row);
        if (rowIndex === -1) return;

        const rowData = tableInstance.data[rowIndex];
        if (rowData) hooks.run('datatable_row_click', { table: tableInstance.table, rowData, event: e, instance: tableInstance });
    }

    handlePageSize(e) {
        const select = e.target, table = select.closest('.datatable-wrapper'), tableInstance = this.getTableInstance(table);
        if (tableInstance) {
            tableInstance.setItemsPerPage(parseInt(select.value));
        }
    }

    async handleFormSubmit(e) {
        e.preventDefault();
        const form = e.target, table = form.dataset.table;
        if (form.id === 'tab-login') await this.handleLoginForm(form);
        else if (form.id === 'tab-register') await this.handleRegisterForm(form);
        else await this.handleDataForm(form, table);
    }

    async handleLoginForm(form) {
        const data = Object.fromEntries(new FormData(form));
        if (!validateForm(form)) return;

        const submitBtn = form.querySelector('button[type="submit"]'), originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Signing in...';

        try {
            const response = await fetch(`${window.config.basePath}api/?path=auth/login`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
            });
            const result = await response.json();
            if (result.success) {
                bootstrap.Modal.getInstance(domCache.get('#loginModal'))?.hide();
                this.loadSideMenu();
                app.render();
                clearValidationErrors(form);
            } else {
                domCache.get('#lb-items').innerHTML = '';
                showToast(result.message || 'Login failed', { type: 'danger' });
                if (result.errors) displayValidationErrors(form, result.errors);
            }
        } catch (error) {
            showToast('Network error occurred', { type: 'danger' });
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    }

    async loadSideMenu() {
        let menu = cache.get('sidebar_menu');
        if (!menu) {
            try {
                const response = await fetch(`${window.config.basePath}api/?path=user/menu`, {
                    method: 'POST',
                    headers: { 'X-Table': 'users', 'Content-Type': 'application/json' }
                });
                const result = await response.json();
                if (result.success && result.data?.menu) {
                    cache.set('sidebar_menu', menu = result.data.menu);
                } else return;
            } catch {
                console.log('Failed to load user menu');
            }
        }

        const { createSidebarMenu } = await import('./components.js');
        createSidebarMenu(menu);

        const searchTerm = cache.get('lb_search_term') || '';
        const searchInput = domCache.get('#lb-search-bar input');
        if (searchInput) {
            searchInput.value = searchTerm;
            this.applyMenuFilter(searchTerm);
        }
    }

    async handleRegisterForm(form) {
        const data = Object.fromEntries(new FormData(form));
        if (!validateForm(form)) return;

        const submitBtn = form.querySelector('button[type="submit"]'), originalText = submitBtn.textContent;
        submitBtn.disabled = true;
        submitBtn.textContent = 'Registering...';

        try {
            const response = await fetch(`${window.config.basePath}api/?path=auth/register`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
            });
            const result = await response.json();

            if (result.success) {
                showToast(result.message || 'Registration successful', { type: 'success' });
                domCache.get('#nav-login-tab')?.click();
                form.reset();
                clearValidationErrors(form);
            } else {
                showToast(result.message || 'Registration failed', { type: 'danger' });
                if (result.errors) displayValidationErrors(form, result.errors);
            }
        } catch (error) {
            showToast('Network error occurred', { type: 'danger' });
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    }

    handleThemeChange(e) {
        const newTheme = e.target.value;
        document.body.setAttribute('theme', newTheme);
        localStorage.setItem('defaultTheme', newTheme);

        const body = document.body, computedStyle = getComputedStyle(body);
        const color = computedStyle.getPropertyValue('--bg-color').trim() || '#32517a';

        let themeMetaTag = domCache.get('meta[name="theme-color"]');
        if (themeMetaTag) themeMetaTag.content = color;
        domCache.invalidateOnStyleChange();
    }

    handleLanguageChange(e) {
        localStorage.setItem('language', e.target.value);
        const language = e.target.value, isRTL = ['arabic', 'urdu'].includes(language);
        document.body[isRTL ? 'setAttribute' : 'removeAttribute']('dir', 'rtl');
        document.body.classList.toggle('urdu-font', language === 'urdu');

        const bootstrapLink = domCache.getAll('link[href*="bootstrap"]').find(link => link.href.includes('bootstrap.min.css') || link.href.includes('bootstrap.rtl.min.css'));
        if (bootstrapLink) {
            bootstrapLink.href = isRTL ? 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.rtl.min.css' : 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css';
        }
        tryTranslateWholePage();
        domCache.invalidateOnStyleChange();
    }

    handleDefaultPageChange(e) { localStorage.setItem('defaultPage', e.target.value); }

    getTableInstance(element) {
        if (!element || !window.dataTableInstances) return null;
        const wrapper = element.closest('.datatable-wrapper') || element;
        for (const [tableName, instance] of window.dataTableInstances) {
            if (instance.container === wrapper || instance.container.contains(wrapper) || wrapper.contains(instance.container)) return instance;
        }
        return null;
    }

    handleDOMContentLoaded() {
        this.initializeApp();
        app.render();
    }
    handlePopState() { app.render(); }

    initializeApp() {
        this.initThemeHandling();
        this.initLanguageHandling();
        this.addProtectionToLinks();
        this.loadSideMenu();
    }

    initThemeHandling() {
        const theme = localStorage.getItem('defaultTheme') || window.config.defaultTheme;
        this.updatePWATheme(theme);
        document.body.setAttribute('theme', theme);
        document.head.insertAdjacentHTML('beforeend', `<style>#lb-brand::before{content:"${window.config.appName}"}#left-bar-wrapper[data-display="compact"] #lb-brand::before{content:"${window.config.shortName}"}</style>`);
        hooks.run('app_ready');
    }

    initLanguageHandling() {
        const languageSelect = domCache.get('#languageSelect');
        if (languageSelect) languageSelect.value = localStorage.getItem('language') || window.config.defaultLanguage;
        setRTL();
        tryTranslateWholePage();
    }

    updatePWATheme(theme) {
        const body = document.body;
        body.setAttribute('theme', theme);
        const color = getComputedStyle(body).getPropertyValue('--bg-color').trim() || '#32517a';

        let themeMetaTag = domCache.get('meta[name="theme-color"]');
        if (themeMetaTag) {
            themeMetaTag.content = color;
        } else {
            themeMetaTag = document.createElement('meta');
            Object.assign(themeMetaTag, { name: 'theme-color', content: color });
            document.head.appendChild(themeMetaTag);
        }
    }

    addProtectionToLinks() {
        document.querySelectorAll('a[href^="/dashboard"], a[href^="/users"], a[href^="/products"], a[href^="/settings"], a[href^="/extensions"]').forEach(link => {
            if (!link.classList.contains('app-view')) link.classList.add('app-view');
        });
    }
}

export const eventManager = new EventManager();