// datatable.js
import { showToast, showConfirm } from './components.js';
import { app } from './routes.js';
import { api } from './api.js';
import { hooks } from './hooks.js';
import { cache } from './cache.js';
import { domCache } from './dom-cache.js';

export class DataTable {
    constructor(container, options = {}) {
        if (window.dataTableInstances?.has(options.table)) {
            const existing = window.dataTableInstances.get(options.table);
            if (existing.container !== container) window.dataTableInstances.delete(options.table);
        }
        Object.assign(this, {
            container, table: options.table, columns: options.columns || [],
            expandableColumns: options.expandableColumns || {},
            actions: options.actions || ['edit', 'delete'], data: [], currentPage: 1,
            itemsPerPage: cache.get(`${options.table}_items_per_page`) || 25,
            sortColumn: cache.get(`${options.table}_sort_column`),
            sortDirection: cache.get(`${options.table}_sort_direction`) || 'asc',
            searchTerm: '', searchTermTo: '', searchColumn: 'all',
            comparisonOperator: 'LIKE', totalRecords: 0, activeFilters: {},
            isLoading: false, searchTimeout: null
        });
        this.init();
        this.editingCell = null;
        this.originalValue = null;
        this.inlineEditable = options.inlineEditable !== false;
    }

    async init() {
        await this.createTable();
        await this.loadData();
        this.registerInstance();
        hooks.run('datatable_init', { instance: this });
    }

    makeEditable(td, field, rowId, value) {
        if (this.editingCell) this.cancelEdit();

        this.editingCell = { td, field, rowId, value };
        this.originalValue = value;

        const input = this.createEditInput(field, value);
        td.innerHTML = '';
        td.appendChild(input);
        input.focus();

        if (input.tagName === 'INPUT') {
            input.select();
        }
    }

    createEditInput(field, value) {
        const col = this.columns.find(c => c.field === field);
        const type = col?.inputType || 'text';

        let input;
        if (col?.options) {
            input = document.createElement('select');
            input.className = 'form-control form-control-sm inline-edit';
            Object.entries(col.options).forEach(([k, v]) => {
                const option = document.createElement('option');
                option.value = k;
                option.textContent = v;
                if (k == value) option.selected = true;
                input.appendChild(option);
            });
        } else {
            input = document.createElement('input');
            input.type = type;
            input.className = 'form-control form-control-sm inline-edit';
            input.value = value || '';
        }

        input.dataset.field = field;
        return input;
    }

    async saveEdit() {
        if (!this.editingCell) return Promise.resolve();

        const { td, field, rowId } = this.editingCell;
        const input = td.querySelector('.inline-edit');
        const newValue = input.value;

        if (newValue === this.originalValue) {
            this.cancelEdit();
            return Promise.resolve();
        }

        input.disabled = true;
        td.classList.add('saving');

        try {
            const response = await api.put({ [field]: newValue }, this.table, rowId);

            if (response?.success) {
                td.dataset.value = newValue;

                const row = this.data.find(r => r.id == rowId);
                if (row) row[field] = newValue;

                const cacheDataKey = `table_${this.table}_all`;
                const cachedData = cache.get(cacheDataKey);

                if (cachedData) {
                    Object.keys(cachedData).forEach(urlKey => {
                        if (cachedData[urlKey]?.data?.records) {
                            const record = cachedData[urlKey].data.records.find(r => r.id == rowId);
                            if (record) record[field] = newValue;
                        }
                    });
                    cache.set(cacheDataKey, cachedData);
                }

                this.restoreCell(td, field, newValue, row);

                td.classList.add('save-success');
                setTimeout(() => td.classList.remove('save-success'), 1000);

                showToast('Updated successfully', { type: 'success' });
                return Promise.resolve();
            } else {
                throw new Error(response?.message || 'Save failed');
            }
        } catch (error) {
            td.classList.add('save-error');
            setTimeout(() => td.classList.remove('save-error'), 1000);
            this.cancelEdit();
            showToast('Failed to save: ' + (error.message || 'Unknown error'), { type: 'danger' });
            return Promise.reject(error);
        } finally {
            td.classList.remove('saving');
            this.editingCell = null;
        }
    }

    cancelEdit() {
        if (!this.editingCell) return;

        const { td, field, value } = this.editingCell;
        const row = this.data.find(r => r.id == this.editingCell.rowId);
        this.restoreCell(td, field, value, row);
        this.editingCell = null;
    }

    restoreCell(td, field, value, row) {
        const col = this.columns.find(c => c.field === field);

        if (col?.render) {
            try {
                const renderFn = typeof col.render === 'string' ? eval(`(${col.render})`) : col.render;
                td.innerHTML = renderFn(value, row);
            } catch {
                td.innerHTML = value || '';
            }
        } else {
            td.innerHTML = value || '';
        }

        if (this.isFieldEditable(col) && this.inlineEditable) {
            td.classList.add('editable-cell');
            td.dataset.field = field;
            td.dataset.id = row.id;
            td.dataset.value = value || '';
        }
    }

    buildApiUrl(page = this.currentPage) {
        const params = new URLSearchParams({
            page,
            limit: this.itemsPerPage,
            search: this.searchTerm,
            search_to: this.searchTermTo,
            search_column: this.searchColumn,
            comparison_operator: this.comparisonOperator,
            sort_column: this.sortColumn !== null ? this.columns[this.sortColumn].field : 'id',
            sort_direction: this.sortDirection,
            filters: JSON.stringify(this.activeFilters)
        });
        return params.toString();
    }

    async loadData() {
        if (this.isLoading) return;
        this.isLoading = true;
        const tbody = this.container.querySelector('.datatable-body');
        const insertPosition = this.currentPage == domCache.get('.page-item.active a')?.dataset.page ? "afterbegin" : "beforeend";

        try {
            const urlKey = this.buildApiUrl();
            const cacheUrlsKey = `table_${this.table}_cache_urls`;
            const cacheDataKey = `table_${this.table}_all`;

            let cachedUrls = cache.get(cacheUrlsKey) || {};
            let cachedData = cache.get(cacheDataKey) || {};

            if (!tbody.querySelector('.server-loading-row')) {
                tbody?.insertAdjacentHTML(insertPosition, '<tr class="server-loading-row"><td colspan="100%" class="text-center p-3"><div class="spinner-border spinner-border-sm me-2"></div>Loading...</td></tr>');
            }

            let response;

            if (cachedUrls[urlKey]) {
                response = cachedData[urlKey];
            } else {
                const params = {
                    page: this.currentPage,
                    limit: this.itemsPerPage,
                    search: this.searchTerm,
                    search_to: this.searchTermTo,
                    search_column: this.searchColumn,
                    comparison_operator: this.comparisonOperator,
                    sort_column: this.sortColumn !== null ? this.columns[this.sortColumn].field : 'id',
                    sort_direction: this.sortDirection,
                    filters: JSON.stringify(this.activeFilters)
                };
                response = await api.get(this.table, null, params);

                if (response?.success) {
                    cachedUrls[urlKey] = true;
                    cachedData[urlKey] = response;
                    cache.set(cacheUrlsKey, cachedUrls);
                    cache.set(cacheDataKey, cachedData);
                }
            }

            tbody?.querySelector('.server-loading-row')?.remove();

            if (response?.success && response.data) {
                this.data = response.data.records || [];
                this.totalRecords = response.data.total || 0;
            } else {
                this.data = [];
                this.totalRecords = 0;
            }

            hooks.run('datatable_data_loaded', { instance: this, data: this.data });
            this.render();
            this.updateSortIcons(this.sortColumn);
        } catch (error) {
            tbody?.querySelectorAll('.server-loading-row').forEach(el => el.remove());
            this.data = [];
            this.totalRecords = 0;
            this.render();
        } finally {
            this.isLoading = false;
        }
    }
    clearCache() {
        cache.delete(`table_${this.table}_cache_urls`);
        cache.delete(`table_${this.table}_all`);
    }
    refresh() {
        this.clearCache();
        this.loadData();
    }
    applyInstantFilter() {
        if (this.searchTimeout) clearTimeout(this.searchTimeout);
        this.searchTimeout = setTimeout(() => { if (!this.isLoading) this.loadData(); }, 300);
    }
    clearFilters() {
        this.activeFilters = {};
        this.searchTerm = '';
        this.searchTermTo = '';
        this.comparisonOperator = 'LIKE';
        this.currentPage = 1;
        this.sortColumn = cache.get(`${this.table}_sort_column`);
        this.sortDirection = cache.get(`${this.table}_sort_direction`) || 'asc';

        const searchInput = this.container.querySelector('.search-input');
        const searchInputTo = this.container.querySelector('.search-input-to');
        const comparisonSelect = this.container.querySelector('.comparison-operator');
        if (searchInput) searchInput.value = '';
        if (searchInputTo) searchInputTo.value = '';
        if (comparisonSelect) comparisonSelect.value = 'LIKE';

        this.loadData();
    }
    setItemsPerPage(items) {
        this.itemsPerPage = parseInt(items);
        cache.set(`${this.table}_items_per_page`, this.itemsPerPage);
        this.currentPage = 1;
        this.loadData();
    }
    setSearchColumn(column) {
        this.searchColumn = column;
        this.currentPage = 1;
        this.applyInstantFilter();
    }
    setSearchTerm(term, termTo = '') {
        this.searchTerm = term;
        this.searchTermTo = termTo;
        this.currentPage = 1;
        this.applyInstantFilter();
    }
    setComparisonOperator(operator) {
        this.comparisonOperator = operator;
        this.currentPage = 1;
        this.applyInstantFilter();
    }
    setFilter(field, value) {
        if (!value) delete this.activeFilters[field];
        else this.activeFilters[field] = value;
        this.currentPage = 1;
        this.applyInstantFilter();
    }
    setDateRangeFilter(field, range) {
        const today = new Date();
        let start, end;
        switch (range) {
            case 'today':
                start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
                end = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59);
                break;
            case 'week':
                const weekStart = new Date(today);
                weekStart.setDate(today.getDate() - today.getDay());
                weekStart.setHours(0, 0, 0, 0);
                start = weekStart;
                end = new Date();
                break;
            case 'month':
                start = new Date(today.getFullYear(), today.getMonth(), 1);
                end = new Date();
                break;
            default:
                return;
        }
        this.activeFilters[field] = { start: start.toISOString(), end: end.toISOString() };
        this.currentPage = 1;
        this.applyInstantFilter();
    }
    setPriceRangeFilter(field, range) {
        let min, max;
        switch (range) {
            case 'under_50':
                min = 0;
                max = 49.99;
                break;
            case '50_100':
                min = 50;
                max = 100;
                break;
            case 'over_100':
                min = 100.01;
                max = undefined;
                break;
            default:
                return;
        }
        this.activeFilters[field] = { min, max };
        this.currentPage = 1;
        this.applyInstantFilter();
    }
    sort(columnIndex) {
        if (this.sortColumn === columnIndex) this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
        else { this.sortColumn = columnIndex; this.sortDirection = 'asc'; }
        cache.set(`${this.table}_sort_column`, this.sortColumn);
        cache.set(`${this.table}_sort_direction`, this.sortDirection);
        this.currentPage = 1;
        this.updateSortIcons(this.sortColumn);
        this.loadData();
    }
    goToPage(page) {
        if (page !== this.currentPage && page > 0) {
            this.currentPage = page;
            this.loadData();
        }
    }
    updateSingleRecord(record, isDelete = false) {
        if (isDelete) {
            const index = this.data.findIndex(r => r.id == record.id);
            if (index !== -1) {
                this.data.splice(index, 1);
                this.totalRecords = Math.max(0, this.totalRecords - 1);
            }
        } else {
            const index = this.data.findIndex(r => r.id == record.id);
            if (index !== -1) this.data[index] = record;
        }
    }
    async handleStatusUpdate(id, newStatus) {
        const messages = {
            'deleted': 'Are you sure you want to delete this item?',
            'inactive': 'Are you sure you want to deactivate this item?',
            'active': 'Are you sure you want to activate this item?'
        };
        const successMessages = {
            'deleted': 'Item deleted successfully',
        };
        if (await showConfirm(messages[newStatus])) {
            try {
                const response = await api.put({ status: newStatus }, this.table, id);
                if (response.success) {
                    if (response.message || successMessages[newStatus]) {
                        showToast(response.message || successMessages[newStatus], { type: 'success' });
                    }
                    if (newStatus === 'deleted') {
                        this.updateSingleRecord({ id }, true);
                        if (this.data.length === 0 && this.currentPage > 1) {
                            this.currentPage--;
                            await this.loadData();
                            return;
                        }
                    } else if (response.data?.record) {
                        this.updateSingleRecord(response.data.record, false);
                    }
                    this.clearCache();
                    this.renderTable();
                    this.renderPagination();
                    this.renderInfo();
                } else {
                    showToast(response.message || 'Failed to update item', { type: 'danger' });
                }
            } catch (error) {
                showToast('Error updating item', { type: 'danger' });
            }
        }
    }
    static refreshTable(table) {
        const instance = DataTable.getInstance(table);
        if (instance) instance.refresh();
    }
    static getInstance(table) {
        return window.dataTableInstances?.get(table);
    }
    registerInstance() {
        if (!window.dataTableInstances) window.dataTableInstances = new Map();
        window.dataTableInstances.set(this.table, this);
    }
    updateSortIcons(activeColumn) {
        this.container.querySelectorAll('th.sortable').forEach(header => {
            const icon = header.querySelector('i');
            const columnIndex = parseInt(header.dataset.column);
            icon.className = columnIndex === activeColumn ? `bi bi-arrow-${this.sortDirection === 'asc' ? 'up' : 'down'} ms-1` : 'bi bi-arrow-down-up ms-1';
        });
    }
    detectColumnType(field) {
        if (!this.data?.length) return 'string';
        const samples = this.data.slice(0, 10).map(row => row[field]).filter(val => val != null && val !== '');
        if (!samples.length) return 'string';
        const numericCount = samples.filter(val => !isNaN(parseFloat(val)) && isFinite(val)).length;
        const dateCount = samples.filter(val => !isNaN(Date.parse(val)) && /\d{4}-\d{2}-\d{2}/.test(val)).length;
        if (numericCount / samples.length > 0.8) return 'number';
        if (dateCount / samples.length > 0.8) return 'date';
        return 'string';
    }
    updateOperatorOptions(columnField) {
        const operatorSelect = this.container.querySelector('.comparison-operator');
        if (!operatorSelect) return;
        const columnType = columnField === 'all' ? 'all' : this.detectColumnType(columnField);
        const currentValue = operatorSelect.value;
        const operators = this.getOperatorsByType(columnType);
        operatorSelect.innerHTML = operators.map(op => `<option value="${op.value}"${op.value === currentValue ? ' selected' : ''}>${op.text}</option>`).join('');
        if (!operators.some(op => op.value === currentValue)) {
            operatorSelect.value = operators[0].value;
            this.setComparisonOperator(operators[0].value);
        }
    }
    getOperatorsByType(type) {
        const ops = {
            string: [['LIKE', 'LIKE'], ['=', '='], ['!=', '≠'], ['IS NULL', 'IS NULL'], ['IS NOT NULL', 'IS NOT NULL']],
            number: [['=', '='], ['!=', '≠'], ['>', '>'], ['<', '<'], ['>=', '≥'], ['<=', '≤'], ['BETWEEN', 'BETWEEN'], ['IS NULL', 'IS NULL'], ['IS NOT NULL', 'IS NOT NULL']],
            date: [['=', '='], ['!=', '≠'], ['>', '>'], ['<', '<'], ['>=', '≥'], ['<=', '≤'], ['BETWEEN', 'BETWEEN'], ['IS NULL', 'IS NULL'], ['IS NOT NULL', 'IS NOT NULL']],
            all: [['LIKE', 'LIKE'], ['=', '='], ['!=', '≠'], ['>', '>'], ['<', '<'], ['>=', '≥'], ['<=', '≤'], ['BETWEEN', 'BETWEEN'], ['IS NULL', 'IS NULL'], ['IS NOT NULL', 'IS NOT NULL']]
        };
        return (ops[type] || ops.string).map(([value, text]) => ({ value, text }));
    }
    handleEdit(id) { app.render(`${this.table}/save?id=${id}`); }
    async createTable() {
        const cachedItemsPerPage = cache.get(`${this.table}_items_per_page`);
        if (cachedItemsPerPage) this.itemsPerPage = parseInt(cachedItemsPerPage);

        this.container.innerHTML = `<div class="datatable-wrapper">
            <div class="datatable-header d-flex justify-content-between align-items-center">
                <div class="datatable-length">
                    <select class="form-select form-select-sm d-inline-block w-auto">
                        ${[10, 25, 50, 100].map(v => `<option value="${v}"${v === this.itemsPerPage ? ' selected' : ''}>${v}</option>`).join('')}
                    </select> <label class="d-none d-sm-inline">Rows</label>
                </div>
                <div class="datatable-search w-75 w-md-50 w-lg-25">
                    <div class="input-group input-group-sm w-100 d-flex">
                        <select class="form-select column-filter pe-2" style="max-width:fit-content;">
                            <option value="all">All Columns</option>
                            ${this.columns.filter(col => col.field && col.field !== 'checkbox').map(col =>
                `<option value="${col.field}" data-type="${col.type || 'string'}">${col.title.replace(/<[^>]*>/g, '') || col.field.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}</option>`
            ).join('')}
                        </select>
                        <select class="form-select comparison-operator pe-2" style="max-width:fit-content;">
                            <option value="LIKE" selected>LIKE</option>
                            <option value="=">=</option>
                            <option value="!=">≠</option>
                            <option value=">">></option>
                            <option value="<"><</option>
                            <option value=">=">≥</option>
                            <option value="<=">≤</option>
                            <option value="BETWEEN">BETWEEN</option>
                            <option value="IS NULL">IS NULL</option>
                            <option value="IS NOT NULL">IS NOT NULL</option>
                        </select>
                        <input type="search" class="form-control search-input" placeholder="Search..." style="flex:1;">
                        <input type="search" class="form-control search-input-to d-none" placeholder="To..." style="flex:1;">
                    </div>
                </div>
            </div>
            <div class="table-responsive">
                <table class="table table-striped table-hover m-0">
                    <thead class="table-dark">
                        <tr>
                            ${this.columns.map((col, i) => `<th${col.width ? ` width="${col.width}"` : ''} class="${col.sortable !== false ? 'sortable' : ''}" ${col.sortable !== false ? `data-column="${i}" style="cursor:pointer;"` : ''}>${col.title} ${col.sortable !== false ? '<i class="bi bi-arrow-down-up ms-1"></i>' : ''}</th>`).join('')}
                            <th width="120">Actions</th>
                        </tr>
                    </thead>
                    <tbody class="datatable-body"></tbody>
                </table>
            </div>
            <div class="datatable-footer d-flex justify-content-between align-items-center">
                <div class="datatable-info"></div>
                <nav><ul class="pagination pagination-sm mb-0"></ul></nav>
            </div>
        </div>`;
        if (this.sortColumn !== null) this.updateSortIcons(this.sortColumn);
    }
    prefetchVisiblePages() {
        const pagination = this.container.querySelector('.pagination');
        if (!pagination) return;

        const pages = [...new Set(
            Array.from(pagination.querySelectorAll('a.page-link[data-page]'))
                .map(a => parseInt(a.dataset.page, 10))
                .filter(n => Number.isInteger(n) && n > 0)
        )];
        if (!pages.length) return;

        const cacheUrlsKey = `table_${this.table}_cache_urls`;
        const cacheDataKey = `table_${this.table}_all`;

        let cachedUrls = cache.get(cacheUrlsKey) || {};
        let cachedData = cache.get(cacheDataKey) || {};

        const fetches = [];
        for (const p of pages) {
            const urlKey = this.buildApiUrl(p);
            if (cachedUrls[urlKey]) continue;

            const params = {
                page: p,
                limit: this.itemsPerPage,
                search: this.searchTerm,
                search_to: this.searchTermTo,
                search_column: this.searchColumn,
                comparison_operator: this.comparisonOperator,
                sort_column: this.sortColumn !== null ? this.columns[this.sortColumn].field : 'id',
                sort_direction: this.sortDirection,
                filters: JSON.stringify(this.activeFilters)
            };

            fetches.push(
                api.get(this.table, null, params)
                    .then(res => {
                        if (res?.success) {
                            cachedUrls[urlKey] = true;
                            cachedData[urlKey] = res;
                        }
                    })
                    .catch(() => { })
            );
        }

        if (fetches.length) {
            Promise.allSettled(fetches).then(() => {
                cache.set(cacheUrlsKey, cachedUrls);
                cache.set(cacheDataKey, cachedData);
            });
        }
    }
    render() {
        const renderData = hooks.run('datatable_before_render', { table: this.table, columns: [...this.columns], data: this.data });
        if (renderData?.columns) this.columns = renderData.columns;

        this.renderTable();
        this.renderPagination();
        this.prefetchVisiblePages();
        this.renderInfo();

        hooks.run('datatable_after_render', { instance: this });
    }
    renderInfo() {
        const info = this.container.querySelector('.datatable-info');
        const start = (this.currentPage - 1) * this.itemsPerPage + 1;
        const end = Math.min(start + this.itemsPerPage - 1, this.totalRecords);
        info.textContent = this.totalRecords === 0 ? 'No entries found' : `Showing ${start} to ${end} of ${this.totalRecords} entries`;
    }
    renderPagination() {
        const totalPages = Math.ceil(this.totalRecords / this.itemsPerPage);
        const pagination = this.container.querySelector('.pagination');
        if (totalPages <= 1) { pagination.innerHTML = ''; return; }

        let html = '';
        if (this.currentPage > 1) html += `<li class="page-item"><a class="page-link" href="#" data-page="${this.currentPage - 1}">Previous</a></li>`;

        const maxVisible = 4, halfVisible = Math.floor(maxVisible / 2);
        let startPage = Math.max(1, this.currentPage - halfVisible);
        let endPage = Math.min(totalPages, this.currentPage + halfVisible);

        if (this.currentPage <= halfVisible) endPage = Math.min(totalPages, maxVisible);
        if (this.currentPage + halfVisible >= totalPages) startPage = Math.max(1, totalPages - maxVisible + 1);

        if (startPage > 1) {
            html += `<li class="page-item"><a class="page-link" href="#" data-page="1">1</a></li>`;
            if (startPage > 2) html += `<li class="page-item disabled"><span class="page-link">...</span></li>`;
        }

        for (let i = startPage; i <= endPage; i++) {
            html += `<li class="page-item ${i === this.currentPage ? 'active' : ''}"><a class="page-link" href="#" data-page="${i}">${i}</a></li>`;
        }

        if (endPage < totalPages) {
            if (endPage < totalPages - 1) html += `<li class="page-item disabled"><span class="page-link">...</span></li>`;
            html += `<li class="page-item"><a class="page-link" href="#" data-page="${totalPages}">${totalPages}</a></li>`;
        }

        if (this.currentPage < totalPages) html += `<li class="page-item"><a class="page-link" href="#" data-page="${this.currentPage + 1}">Next</a></li>`;

        pagination.innerHTML = html;
    }
    isFieldEditable(col) {
        if (col.editable === undefined) return false; // Default to non-editable
        if (col.editable === true || col.editable === 'true' || col.editable === '1' || col.editable === 1) return true;
        return false;
    }
    async renderTable() {
        const tbody = this.container.querySelector('.datatable-body');
        if (!this.data.length) {
            tbody.innerHTML = '<tr><td colspan="100%" class="text-center p-3">No data available</td></tr>';
            return;
        }

        const decodeMaybe = (str) => {
            try {
                if (typeof str !== 'string') return str;
                const utf8Patterns = [
                    /[\xC0-\xDF][\x80-\xBF]/g,
                    /[\xE0-\xEF][\x80-\xBF]{2}/g,
                    /[\xF0-\xF7][\x80-\xBF]{3}/g,
                    /Ã[\x80-\xBF]/g
                ];
                if (!utf8Patterns.some(p => p.test(str))) return str;
                const bytes = new Uint8Array(str.split('').map(c => c.charCodeAt(0)));
                return new TextDecoder('utf-8').decode(bytes);
            } catch { return str; }
        };

        const fragment = document.createDocumentFragment();
        this.data.forEach(row => {
            const tr = document.createElement('tr');
            this.columns.forEach(col => {
                const td = document.createElement('td');
                if (this.isFieldEditable(col) && this.inlineEditable &&
                    !['checkbox', 'actions'].includes(col.field)) {
                    td.classList.add('editable-cell');
                    td.dataset.field = col.field;
                    td.dataset.id = row.id;
                    td.dataset.value = row[col.field] || '';
                }
                if (col.field === 'checkbox') {
                    td.innerHTML = `<input type="checkbox" class="form-check-input row-select" data-table="${this.table}" value="${row.id}"> <label>${row.id}</label>`;
                } else if (this.expandableColumns[col.field]) {
                    const span = document.createElement('span');
                    span.className = 'expandable-link text-primary';
                    span.style.cursor = 'pointer';
                    Object.assign(span.dataset, { table: this.expandableColumns[col.field].table, id: row[col.field], field: this.expandableColumns[col.field].display });
                    span.textContent = row[col.field];
                    td.appendChild(span);
                } else if (col.render) {
                    try {
                        const renderCode = typeof col.render === 'string' ? decodeMaybe(col.render) : col.render;
                        const renderFn = typeof renderCode === 'string' ? eval(`(${renderCode})`) : renderCode;
                        let out = renderFn(row[col.field], row);
                        if (typeof out === 'string') out = decodeMaybe(out);
                        td.innerHTML = out;
                    } catch (error) {
                        console.error('Error executing render function:', error);
                        td.innerHTML = row[col.field] || '';
                    }
                } else {
                    td.innerHTML = row[col.field] || '';
                }
                tr.appendChild(td);
            });

            const actionsTd = document.createElement('td');
            const btnGroup = document.createElement('div');
            btnGroup.className = 'btn-group btn-group-sm';

            if (this.actions.includes('edit')) {
                const editBtn = document.createElement('button');
                Object.assign(editBtn, { className: 'btn btn-primary edit-btn', title: 'Edit', innerHTML: '<i class="bi bi-pencil"></i>' });
                editBtn.dataset.id = row.id;
                btnGroup.appendChild(editBtn);
            }

            const isActive = row.status === 'active';
            const statusBtn = document.createElement('button');
            Object.assign(statusBtn, {
                className: `btn ${isActive ? 'btn-warning' : 'btn-success'} status-btn`,
                title: isActive ? 'Deactivate' : 'Activate',
                innerHTML: `<i class="bi ${isActive ? 'bi-pause-fill' : 'bi-play-fill'}"></i>`
            });
            statusBtn.dataset.id = row.id;
            statusBtn.dataset.status = isActive ? 'inactive' : 'active';
            btnGroup.appendChild(statusBtn);

            if (this.actions.includes('delete')) {
                const deleteBtn = document.createElement('button');
                Object.assign(deleteBtn, { className: 'btn btn-danger delete-btn', title: 'Delete', innerHTML: '<i class="bi bi-trash"></i>' });
                deleteBtn.dataset.id = row.id;
                deleteBtn.dataset.status = 'deleted';
                btnGroup.appendChild(deleteBtn);
            }

            actionsTd.appendChild(btnGroup);
            tr.appendChild(actionsTd);
            fragment.appendChild(tr);
        });

        tbody.innerHTML = '';
        tbody.appendChild(fragment);
        this.updateSortIcons(this.sortColumn);
    }
    async handleExpandableClick(link, event) {
        event.preventDefault();
        const table = link.dataset.table;
        const row = link.closest('tr');
        let expandRow = row.nextElementSibling;

        if (expandRow?.classList.contains('expand-row')) {
            expandRow.remove();
            return;
        }

        const columnField = Object.keys(this.expandableColumns).find(field => this.expandableColumns[field].table === table);
        if (!columnField) return;

        const config = this.expandableColumns[columnField];
        const actualId = config.idField ? this.data[Array.from(row.parentNode.children).indexOf(row)][config.idField] : link.textContent.trim();

        if (!actualId) return;

        try {
            const response = await api.get(table, actualId);
            if (response.success) {
                expandRow = document.createElement('tr');
                expandRow.className = 'expand-row';
                expandRow.innerHTML = `<td colspan="${this.columns.length + 1}"><div class="p-3 bg-light border rounded">${this.createExpandContent(response.data)}</div></td>`;
                row.insertAdjacentElement('afterend', expandRow);
            } else {
                showToast('Failed to load details', { type: 'danger' });
            }
        } catch {
            showToast('Error loading details', { type: 'danger' });
        }
    }
    createExpandContent(data) {
        return `<div class="row">${Object.entries(data).map(([key, value]) => {
            if (['password', 'reset_token', 'verification_token'].includes(key)) return '';
            const formattedKey = key.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
            let formattedValue = value;
            if (key.includes('_at') && value) formattedValue = new Date(value).toLocaleString();
            else if (key === 'email_verified') formattedValue = value == 1 ? '<span class="badge bg-success">Yes</span>' : '<span class="badge bg-danger">No</span>';
            else if (key === 'status') formattedValue = `<span class="badge bg-${value === 'active' ? 'success' : 'secondary'}">${value}</span>`;
            return `<div class="col-md-6 col-lg-4 mb-2"><strong>${formattedKey}:</strong> <span class="ms-2">${formattedValue || 'N/A'}</span></div>`;
        }).join('')}</div>`;
    }
}
export function refreshTable(table) { DataTable.refreshTable(table); }