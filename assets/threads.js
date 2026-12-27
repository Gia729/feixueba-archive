(() => {
    'use strict';

    const PAGE_SIZE = 20;
    const LIST_STATE_KEY = 'feixueba_list_state';
    const numberFormat = new Intl.NumberFormat('zh-CN');
    const fmt = (value) => numberFormat.format(value);

    const el = {
        filters: document.querySelector('.filters'),
        filterToggle: document.getElementById('filter-toggle'),
        search: document.getElementById('search-input'),
        sortFilter: document.getElementById('sort-filter'),
        mediaFilter: document.getElementById('media-filter'),
        resetFilters: document.getElementById('reset-filters'),
        filterStatus: document.getElementById('filter-status'),
        results: document.getElementById('results'),
        resultSummary: document.getElementById('result-summary'),
        pageSummary: document.getElementById('page-summary'),
        list: document.getElementById('thread-list'),
        pagination: document.getElementById('pagination'),
        prevPage: document.getElementById('prev-page'),
        nextPage: document.getElementById('next-page'),
        pageNumbers: document.getElementById('page-numbers'),
        pageIndicator: document.getElementById('page-indicator'),
        pageInput: document.getElementById('page-input'),
        pageGo: document.getElementById('page-go'),
        toTop: document.getElementById('to-top'),
        statThreads: document.getElementById('stat-threads'),
        statPosts: document.getElementById('stat-posts'),
        statComments: document.getElementById('stat-comments'),
        pageMeta: document.getElementById('page-meta')
    };

    const state = {
        threads: [],
        sorted: [],
        filtered: null,
        query: '',
        sort: 'last',
        media: '',
        page: 1
    };

    let searchTimer = null;
    let eventsBound = false;

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, (char) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[char]));
    }

    function clamp(value, min, max) {
        return Math.min(Math.max(value, min), max);
    }

    function formatTime(value) {
        const match = String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
        return match ? `${match[1]} ${match[2]}` : String(value ?? '');
    }

    function prefersReducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function saveListState(tid) {
        try {
            sessionStorage.setItem(LIST_STATE_KEY, JSON.stringify({
                tid: String(tid || ''),
                page: state.page,
                query: state.query,
                sort: state.sort,
                media: state.media,
                scrollY: window.scrollY,
                ts: Date.now()
            }));
        } catch (error) {
            console.warn('saveListState failed', error);
        }
    }

    function loadListState() {
        try {
            const raw = sessionStorage.getItem(LIST_STATE_KEY);
            if (!raw) return null;
            sessionStorage.removeItem(LIST_STATE_KEY);
            const saved = JSON.parse(raw);
            return saved && saved.tid ? saved : null;
        } catch (error) {
            return null;
        }
    }

    async function fetchJSON(url, cache = 'default') {
        const response = await fetch(url, { cache });
        if (!response.ok) {
            throw new Error(`${response.status} ${response.statusText} · ${url}`);
        }
        return response.json();
    }

    function threadHtml(thread) {
        const replies = Number(thread.reply_num) || 0;
        const floors = Number(thread.post_count) || 0;
        const comments = Number(thread.comment_count) || 0;
        const excerpt = thread.excerpt || '';
        const lastTime = formatTime(thread.last_post_time || thread.first_post_time);
        const lastTitle = thread.last_post_time || thread.first_post_time || '';

        return `<a class="thread-item" data-tid="${escapeHtml(thread.id)}" href="thread.html?id=${encodeURIComponent(thread.id)}">
            <div class="thread-grid">
                <div class="thread-meta">
                    <span class="thread-replies">${fmt(replies)}<small>回覆</small></span>
                    <span class="thread-time" title="最后回复 ${escapeHtml(lastTitle)}">${escapeHtml(lastTime)}</span>
                </div>
                <div class="thread-main">
                    <h2 class="thread-title">${escapeHtml(thread.title || '（无标题）')}</h2>
                    ${excerpt ? `<p class="thread-excerpt">${escapeHtml(excerpt)}</p>` : ''}
                    <p class="thread-byline">
                        <span class="thread-author">${escapeHtml(thread.author || '匿名用户')}</span>
                        <span class="thread-dot">·</span>
                        <span>${fmt(floors)} 楼已入库</span>
                        ${comments ? `<span class="thread-dot">·</span><span>${fmt(comments)} 条楼中楼</span>` : ''}
                    </p>
                </div>
            </div>
        </a>`;
    }

    function showLoading(message = '正在读取存档…') {
        el.list.innerHTML = `<div class="list-state"><span class="loader"></span><span>${escapeHtml(message)}</span></div>`;
        el.list.setAttribute('aria-busy', 'true');
        el.pagination.hidden = true;
    }

    function showEmpty() {
        el.list.innerHTML = `<div class="list-state">
            <strong>没有符合条件的帖子</strong>
            <p>试试更短的关键词，或清空筛选。</p>
            <button type="button" class="text-button" data-empty-reset>清空筛选</button>
        </div>`;
        el.list.querySelector('[data-empty-reset]')?.addEventListener('click', () => resetFilters(), { once: true });
        el.pagination.hidden = true;
    }

    function showError(title, message, retry) {
        el.list.innerHTML = `<div class="list-state">
            <strong>${escapeHtml(title)}</strong>
            <p>${escapeHtml(message)}</p>
            ${retry ? '<button type="button" class="text-button" data-retry>重试</button>' : ''}
        </div>`;
        el.list.setAttribute('aria-busy', 'false');
        el.pagination.hidden = true;
        if (retry) {
            el.list.querySelector('[data-retry]')?.addEventListener('click', retry, { once: true });
        }
    }

    function pageItems(current, total) {
        if (total <= 7) {
            return Array.from({ length: total }, (_, index) => index + 1);
        }

        const candidates = new Set([1, total, current - 2, current - 1, current, current + 1, current + 2]);
        const pages = [...candidates].filter((page) => page >= 1 && page <= total).sort((a, b) => a - b);
        const items = [];

        pages.forEach((page, index) => {
            if (index > 0 && page - pages[index - 1] > 1) {
                items.push('…');
            }
            items.push(page);
        });

        return items;
    }

    function totalPages() {
        const count = state.filtered ? state.filtered.length : state.sorted.length;
        return Math.max(1, Math.ceil(count / PAGE_SIZE));
    }

    function renderPagination() {
        const pages = totalPages();

        if (pages <= 1) {
            el.pagination.hidden = true;
            return;
        }

        el.pagination.hidden = false;
        el.prevPage.disabled = state.page <= 1;
        el.nextPage.disabled = state.page >= pages;
        el.pageIndicator.textContent = `第 ${state.page} / ${pages} 页`;
        el.pageInput.max = String(pages);

        el.pageNumbers.innerHTML = pageItems(state.page, pages).map((item) => {
            if (item === '…') {
                return '<span class="page-ellipsis">…</span>';
            }
            const active = item === state.page;
            return `<button type="button" class="page-number${active ? ' is-active' : ''}" data-page="${item}" aria-label="第 ${item} 页"${active ? ' aria-current="page"' : ''}>${item}</button>`;
        }).join('');
    }

    function updateSummary(total) {
        const pages = totalPages();
        const page = state.page;

        if (state.filtered) {
            el.resultSummary.textContent = total ? `筛选出 ${fmt(total)} 帖` : '没有符合条件的帖子';
            el.pageSummary.textContent = total
                ? `第 ${page} / ${pages} 页 · 共 ${fmt(state.threads.length)} 帖`
                : `共 ${fmt(state.threads.length)} 帖`;
        } else {
            el.resultSummary.textContent = `共 ${fmt(total)} 帖`;
            el.pageSummary.textContent = `第 ${page} / ${pages} 页 · 每页 ${PAGE_SIZE} 帖`;
        }
    }

    function syncUrl() {
        const url = new URL(window.location.href);
        if (state.page > 1) {
            url.searchParams.set('page', String(state.page));
        } else {
            url.searchParams.delete('page');
        }
        window.history.replaceState(null, '', url);
    }

    function setFilterExpanded(expanded) {
        if (!el.filters || !el.filterToggle) return;
        el.filters.classList.toggle('is-expanded', expanded);
        el.filterToggle.setAttribute('aria-expanded', String(expanded));
        const label = el.filterToggle.querySelector('.filter-toggle-label');
        if (label) label.textContent = expanded ? '收起' : '筛选';
    }

    function collapseFilterPanel() {
        if (window.matchMedia('(min-width: 761px)').matches) return;
        setFilterExpanded(false);
    }

    function scrollToResults() {
        collapseFilterPanel();
        el.results.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'start'
        });
    }

    function sortThreads(list, mode) {
        const copy = [...list];
        if (mode === 'reply') {
            copy.sort((a, b) => (Number(b.reply_num) || 0) - (Number(a.reply_num) || 0) || Number(b.id) - Number(a.id));
        } else if (mode === 'new') {
            copy.sort((a, b) => String(b.first_post_time || '').localeCompare(String(a.first_post_time || '')) || Number(b.id) - Number(a.id));
        } else {
            copy.sort((a, b) => String(b.last_post_time || '').localeCompare(String(a.last_post_time || '')) || Number(b.id) - Number(a.id));
        }
        return copy;
    }

    function renderPage({ scroll = false } = {}) {
        const source = state.filtered || state.sorted;
        const total = source.length;
        const pages = totalPages();
        state.page = clamp(state.page, 1, pages);

        if (!total) {
            showEmpty();
            updateSummary(0);
            renderPagination();
            syncUrl();
            return;
        }

        const start = (state.page - 1) * PAGE_SIZE;
        const threads = source.slice(start, start + PAGE_SIZE);

        el.list.innerHTML = threads.map(threadHtml).join('');
        el.list.setAttribute('aria-busy', 'false');
        updateSummary(total);
        renderPagination();
        syncUrl();

        if (scroll) scrollToResults();
    }

    function hasActiveFilters() {
        return Boolean(state.query.trim() || state.sort !== 'last' || state.media);
    }

    function updateResetVisibility() {
        el.resetFilters.hidden = !hasActiveFilters();
        el.filterToggle?.classList.toggle('has-active', hasActiveFilters());
    }

    function matchThread(thread, terms) {
        if (state.media === 'image' && !thread.has_images) return false;
        if (state.media === 'link' && !thread.has_links) return false;
        if (!terms.length) return true;
        const haystack = `${thread.title || ''}\n${thread.author || ''}\n${thread.excerpt || ''}\n${thread.id || ''}`.toLowerCase();
        return terms.every((term) => haystack.includes(term));
    }

    function applyFilters({ immediate = false } = {}) {
        window.clearTimeout(searchTimer);
        updateResetVisibility();

        if (!state.query.trim() && !state.media) {
            state.filtered = null;
        } else {
            const terms = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
            state.filtered = state.sorted.filter((thread) => matchThread(thread, terms));
        }

        state.page = 1;
        renderPage({ scroll: immediate });
    }

    function setSegment(group, attribute, value) {
        group.querySelectorAll('.segment').forEach((button) => {
            const active = button.dataset[attribute] === value;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
        });
    }

    function resetFilters({ silent = false } = {}) {
        window.clearTimeout(searchTimer);
        state.query = '';
        state.sort = 'last';
        state.media = '';
        state.filtered = null;

        el.search.value = '';
        setSegment(el.sortFilter, 'sort', 'last');
        setSegment(el.mediaFilter, 'media', '');
        updateResetVisibility();

        if (!silent) {
            state.page = 1;
            renderPage({ scroll: false });
        }
    }

    function onSearchInput() {
        state.query = el.search.value;
        updateResetVisibility();
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => applyFilters(), 300);
    }

    function onSearchEnter(event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        window.clearTimeout(searchTimer);
        state.query = el.search.value;
        applyFilters({ immediate: true });
    }

    function updateToTop() {
        el.toTop?.classList.toggle('is-visible', window.scrollY > 600);
    }

    async function goToPage(page) {
        const pages = totalPages();
        const next = clamp(page, 1, pages);
        if (next === state.page) return;
        state.page = next;
        renderPage({ scroll: true });
    }

    function bindEvents() {
        if (eventsBound) return;
        eventsBound = true;

        el.search.addEventListener('input', onSearchInput);
        el.search.addEventListener('search', () => {
            state.query = el.search.value;
            window.clearTimeout(searchTimer);
            applyFilters();
        });
        el.search.addEventListener('keydown', onSearchEnter);

        if (el.filterToggle) {
            el.filterToggle.addEventListener('click', () => {
                setFilterExpanded(!el.filters.classList.contains('is-expanded'));
            });
        }

        el.sortFilter.addEventListener('click', (event) => {
            const button = event.target.closest('.segment');
            if (!button) return;
            state.sort = button.dataset.sort || 'last';
            state.sorted = sortThreads(state.threads, state.sort);
            setSegment(el.sortFilter, 'sort', state.sort);
            applyFilters({ immediate: true });
        });

        el.mediaFilter.addEventListener('click', (event) => {
            const button = event.target.closest('.segment');
            if (!button) return;
            state.media = button.dataset.media || '';
            setSegment(el.mediaFilter, 'media', state.media);
            applyFilters({ immediate: true });
            collapseFilterPanel();
        });

        el.resetFilters.addEventListener('click', () => {
            resetFilters();
            collapseFilterPanel();
        });

        el.toTop?.addEventListener('click', () => {
            window.scrollTo({
                top: 0,
                behavior: prefersReducedMotion() ? 'auto' : 'smooth'
            });
        });
        window.addEventListener('scroll', updateToTop, { passive: true });
        updateToTop();

        el.prevPage.addEventListener('click', () => goToPage(state.page - 1));
        el.nextPage.addEventListener('click', () => goToPage(state.page + 1));

        el.pageNumbers.addEventListener('click', (event) => {
            const button = event.target.closest('[data-page]');
            if (button) goToPage(Number(button.dataset.page));
        });

        el.pageGo.addEventListener('click', () => {
            const value = Number(el.pageInput.value);
            if (Number.isFinite(value) && value >= 1) {
                goToPage(Math.floor(value));
            }
        });

        el.pageInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                el.pageGo.click();
            }
        });

        el.list.addEventListener('click', (event) => {
            const link = event.target.closest('.thread-item');
            if (!link) return;
            saveListState(link.dataset.tid || '');
        });

        window.addEventListener('pageshow', (event) => {
            if (event.persisted) {
                try {
                    sessionStorage.removeItem(LIST_STATE_KEY);
                } catch (error) {
                    // ignore
                }
            }
        });
    }

    async function init() {
        bindEvents();
        showLoading();

        try {
            const data = await fetchJSON('data/index.json', 'no-cache');
            state.threads = Array.isArray(data.threads) ? data.threads : [];
            state.sorted = sortThreads(state.threads, state.sort);

            const stats = data.stats || {};
            const dates = state.threads
                .flatMap((t) => [t.first_post_time, t.last_post_time])
                .filter(Boolean)
                .sort();
            const firstDate = dates.length ? String(dates[0]).slice(0, 10) : '';
            const lastDate = dates.length ? String(dates[dates.length - 1]).slice(0, 10) : '';

            if (el.statThreads) el.statThreads.textContent = fmt(stats.threads ?? state.threads.length);
            if (el.statPosts) el.statPosts.textContent = fmt(stats.posts ?? 0);
            if (el.statComments) el.statComments.textContent = fmt(stats.comments ?? 0);
            if (el.pageMeta) {
                const parts = [
                    `${fmt(stats.threads ?? state.threads.length)} 帖`,
                    `${fmt(stats.posts ?? 0)} 楼`,
                    firstDate && lastDate ? `${firstDate} — ${lastDate}` : ''
                ].filter(Boolean);
                el.pageMeta.textContent = parts.join(' · ');
            }

            const saved = loadListState();
            let anchorTid = null;
            if (saved) {
                state.query = saved.query || '';
                state.sort = saved.sort || 'last';
                state.media = saved.media || '';
                el.search.value = state.query;
                state.sorted = sortThreads(state.threads, state.sort);
                setSegment(el.sortFilter, 'sort', state.sort);
                setSegment(el.mediaFilter, 'media', state.media);
                updateResetVisibility();
                state.page = Number(saved.page) || 1;
                anchorTid = saved.tid;
            } else {
                const requestedPage = Number(new URL(window.location.href).searchParams.get('page'));
                state.page = Number.isFinite(requestedPage) && requestedPage >= 1 ? Math.floor(requestedPage) : 1;
            }

            if (state.query.trim() || state.media) {
                const terms = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
                state.filtered = state.sorted.filter((thread) => matchThread(thread, terms));
            } else {
                state.filtered = null;
            }

            renderPage();

            if (anchorTid) {
                window.requestAnimationFrame(() => {
                    const node = el.list.querySelector(`.thread-item[data-tid="${CSS.escape(anchorTid)}"]`);
                    if (!node) return;
                    node.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
                    node.classList.add('is-highlighted');
                    window.setTimeout(() => node.classList.remove('is-highlighted'), 2600);
                });
            }
        } catch (error) {
            console.error(error);
            showError('存档读取失败', '请确认 data 目录与页面一起部署，然后重试。', () => init());
        }
    }

    init();
})();
