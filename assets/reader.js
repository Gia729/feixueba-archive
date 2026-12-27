(() => {
    'use strict';

    const PAGE_SIZE = 40;
    const numberFormat = new Intl.NumberFormat('zh-CN');
    const fmt = (value) => numberFormat.format(value);
    const URL_RE = /(?:https?:\/\/[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+|thread\.html\?id=\d+)/g;
    const LINK_RE = /(?:https?:\/\/[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+|thread\.html\?id=\d+)/;
    const IMAGE_RE = /https?:\/\/\S+?\.(?:jpe?g|png|gif|bmp|webp)/i;
    const TRAILING_PUNCTUATION_RE = /[)\].,;:!?]+$/;

    const threadId = (new URL(window.location.href).searchParams.get('id') || '').trim();

    const el = {
        filters: document.querySelector('.filters'),
        filterToggle: document.getElementById('filter-toggle'),
        search: document.getElementById('search-input'),
        opFilter: document.getElementById('op-filter'),
        mediaFilter: document.getElementById('media-filter'),
        floorInput: document.getElementById('floor-input'),
        floorGo: document.getElementById('floor-go'),
        fromTrigger: document.getElementById('from-trigger'),
        fromDate: document.getElementById('from-date'),
        fromLabel: document.getElementById('from-label'),
        toTrigger: document.getElementById('to-trigger'),
        toDate: document.getElementById('to-date'),
        toLabel: document.getElementById('to-label'),
        resetFilters: document.getElementById('reset-filters'),
        filterStatus: document.getElementById('filter-status'),
        results: document.getElementById('results'),
        resultSummary: document.getElementById('result-summary'),
        pageSummary: document.getElementById('page-summary'),
        postList: document.getElementById('post-list'),
        pagination: document.getElementById('pagination'),
        prevPage: document.getElementById('prev-page'),
        nextPage: document.getElementById('next-page'),
        pageNumbers: document.getElementById('page-numbers'),
        pageIndicator: document.getElementById('page-indicator'),
        pageInput: document.getElementById('page-input'),
        pageGo: document.getElementById('page-go'),
        toTop: document.getElementById('to-top'),
        dateDialog: document.getElementById('date-dialog'),
        dateDialogTitle: document.getElementById('date-dialog-title'),
        dateDialogInput: document.getElementById('date-dialog-input'),
        dateDialogClear: document.getElementById('date-dialog-clear'),
        dateDialogCancel: document.getElementById('date-dialog-cancel'),
        dateDialogConfirm: document.getElementById('date-dialog-confirm'),
        lightbox: document.getElementById('lightbox'),
        lightboxImage: document.getElementById('lightbox-image'),
        lightboxClose: document.getElementById('lightbox-close'),
        threadTitle: document.getElementById('thread-title'),
        threadSubtitle: document.getElementById('thread-subtitle'),
        threadMeta: document.getElementById('thread-meta')
    };

    const state = {
        thread: null,
        posts: [],
        opAuthor: '',
        commentMap: new Map(),
        floors: [],
        minDate: '',
        maxDate: '',
        page: 1,
        query: '',
        op: false,
        from: '',
        to: '',
        media: '',
        filtered: null,
        renderToken: 0,
        filterToken: 0
    };

    let searchTimer = null;
    let eventsBound = false;
    let dateTarget = null;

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

    function linkify(escapedText) {
        return escapedText.replace(URL_RE, (match) => {
            const url = match.replace(TRAILING_PUNCTUATION_RE, '');
            const tail = match.slice(url.length);
            if (!url) return match;
            if (url.startsWith('thread.html')) {
                return `<a href="${url}">${url}</a>${tail}`;
            }
            return `<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>${tail}`;
        });
    }

    function textToHtml(text) {
        return String(text ?? '').split(/\n{2,}/).map((paragraph) => {
            const lines = paragraph.split('\n').map((line) => linkify(escapeHtml(line))).join('<br>');
            return `<p>${lines}</p>`;
        }).join('');
    }

    function inlineTextToHtml(text) {
        return linkify(escapeHtml(text)).replace(/\n/g, '<br>');
    }

    function prefersReducedMotion() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    async function fetchJSON(url, cache = 'default') {
        const response = await fetch(url, { cache });
        if (!response.ok) {
            throw new Error(`${response.status} ${response.statusText} · ${url}`);
        }
        return response.json();
    }

    function formatTime(value) {
        const match = String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/);
        return match ? `${match[1]} ${match[2]}` : String(value ?? '');
    }

    function dateHeading(dateValue) {
        const date = String(dateValue ?? '');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return { main: '未知日期', weekday: '' };
        }

        const [year, month, day] = date.split('-').map(Number);
        const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
        const weekday = weekdays[new Date(year, month - 1, day).getDay()];
        return { main: `${year} 年 ${month} 月 ${day} 日`, weekday };
    }

    function postAuthor(post) {
        return post.author || '匿名用户';
    }

    function isOpPost(post) {
        return Boolean(state.opAuthor) && postAuthor(post) === state.opAuthor;
    }

    function postHtml(post) {
        const floor = Number(post.floor) || 0;
        const author = postAuthor(post);
        const time = formatTime(post.time);
        const fullTime = post.time || '';
        const date = String(post.time || '').slice(0, 10);
        const content = post.content || '';
        const images = Array.isArray(post.images) ? post.images : [];
        const recovered = images.filter((image) => image && image.local);
        const missing = images.filter((image) => image && !image.local);

        let textHtml = content.trim()
            ? `<div class="post-text">${textToHtml(content)}</div>`
            : '';

        let imagesHtml = '';
        if (recovered.length) {
            imagesHtml += `<div class="post-images">${recovered.map((image) => `<button type="button" class="post-image" data-full="${escapeHtml(image.local)}" aria-label="查看第 ${floor} 楼图片大图"><img src="${escapeHtml(image.local)}" alt="第 ${floor} 楼图片" loading="lazy" decoding="async"></button>`).join('')}</div>`;
        }
        if (missing.length) {
            const links = missing.map((image, index) => {
                const label = missing.length > 1 ? `原链接 ${index + 1}` : '原链接';
                return `<a href="${escapeHtml(image.url)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
            }).join(' · ');
            imagesHtml += `<p class="image-missing">图片未找回${missing.length > 1 ? `（${missing.length}）` : ''} · ${links}</p>`;
        }
        if (!textHtml && !imagesHtml) {
            textHtml = '<div class="post-text post-text--empty">（此楼没有正文）</div>';
        }

        const comments = state.commentMap.get(post.id) || [];
        const commentsHtml = comments.length
            ? `<div class="post-comments">${comments.map((comment) => `
                <div class="comment">
                    <span class="comment-author">${escapeHtml(comment.author || '匿名用户')}</span><span class="comment-text">${inlineTextToHtml(comment.content || '')}</span><span class="comment-time" title="${escapeHtml(comment.time || '')}">${escapeHtml(formatTime(comment.time))}</span>
                </div>`).join('')}</div>`
            : '';

        return `<article class="post" id="floor-${floor}" data-date="${escapeHtml(date)}" tabindex="-1">
            <div class="post-grid">
                <div class="post-meta">
                    <span class="post-floor">${floor} 楼</span>
                    <span class="post-time" title="${escapeHtml(fullTime)}">${escapeHtml(time)}</span>
                </div>
                <div class="post-main">
                    <header class="post-head">
                        <span class="post-author">${escapeHtml(author)}</span>
                        ${isOpPost(post) ? '<span class="op-tag">楼主</span>' : ''}
                    </header>
                    ${textHtml}
                    ${imagesHtml}
                    ${commentsHtml}
                </div>
            </div>
        </article>`;
    }

    function renderPosts(posts) {
        if (!posts.length) {
            showEmpty();
            return;
        }

        const html = [];
        let lastDate = null;

        for (const post of posts) {
            const date = String(post.time || '').slice(0, 10);
            if (date !== lastDate) {
                const heading = dateHeading(date);
                html.push(`<div class="date-divider"><strong>${escapeHtml(heading.main)}</strong>${heading.weekday ? `<span>${heading.weekday}</span>` : ''}</div>`);
                lastDate = date;
            }
            html.push(postHtml(post));
        }

        el.postList.innerHTML = html.join('');
    }

    function showLoading(message = '正在加载存档…') {
        el.postList.innerHTML = `<div class="list-state"><span class="loader"></span><span>${escapeHtml(message)}</span></div>`;
        el.postList.setAttribute('aria-busy', 'true');
        el.pagination.hidden = true;
    }

    function showEmpty() {
        if (!state.posts.length) {
            el.postList.innerHTML = `<div class="list-state">
                <strong>此帖暂无楼层数据</strong>
                <p>该帖尚未抓取到楼层，或楼层已无法取得。</p>
                <a class="text-button" href="index.html">返回精品帖列表</a>
            </div>`;
            el.pagination.hidden = true;
            return;
        }

        el.postList.innerHTML = `<div class="list-state">
            <strong>没有符合条件的楼层</strong>
            <p>试试更短的关键词，或清空日期与图片/链接筛选。</p>
            <button type="button" class="text-button" data-empty-reset>清空筛选</button>
        </div>`;
        el.postList.querySelector('[data-empty-reset]')?.addEventListener('click', () => resetFilters(), { once: true });
        el.pagination.hidden = true;
    }

    function showError(title, message, retry) {
        el.postList.innerHTML = `<div class="list-state">
            <strong>${escapeHtml(title)}</strong>
            <p>${escapeHtml(message)}</p>
            ${retry ? '<button type="button" class="text-button" data-retry>重试</button>' : ''}
            <a class="text-button" href="index.html">返回精品帖列表</a>
        </div>`;
        el.postList.setAttribute('aria-busy', 'false');
        el.pagination.hidden = true;
        if (retry) {
            el.postList.querySelector('[data-retry]')?.addEventListener('click', retry, { once: true });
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
        const count = state.filtered ? state.filtered.length : state.posts.length;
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
            el.resultSummary.textContent = total ? `筛选出 ${fmt(total)} 条` : '没有符合条件的楼层';
            el.pageSummary.textContent = total
                ? `第 ${page} / ${pages} 页 · 共 ${fmt(state.posts.length)} 楼`
                : `共 ${fmt(state.posts.length)} 楼`;
        } else {
            el.resultSummary.textContent = `共 ${fmt(total)} 楼`;
            el.pageSummary.textContent = `第 ${page} / ${pages} 页 · 每页 ${PAGE_SIZE} 楼`;
        }
    }

    function syncUrl() {
        const url = new URL(window.location.href);
        if (state.filtered ? false : state.page > 1) {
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

    function highlightFloor(floor) {
        const node = document.getElementById(`floor-${floor}`);
        if (!node) return;

        node.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'center'
        });
        node.classList.add('is-highlighted');
        window.setTimeout(() => node.classList.remove('is-highlighted'), 2200);
    }

    function renderPage({ scroll = false, anchorFloor = null } = {}) {
        const token = ++state.renderToken;
        setFilterStatus('');

        const source = state.filtered || state.posts;
        const total = source.length;

        if (!total) {
            showEmpty();
            updateSummary(0);
            renderPagination();
            syncUrl();
            el.postList.setAttribute('aria-busy', 'false');
            return;
        }

        state.page = clamp(state.page, 1, totalPages());
        const start = (state.page - 1) * PAGE_SIZE;
        const posts = source.slice(start, start + PAGE_SIZE);

        if (token !== state.renderToken) return;

        renderPosts(posts);
        updateSummary(total);
        renderPagination();
        syncUrl();
        el.postList.setAttribute('aria-busy', 'false');

        if (scroll) scrollToResults();

        if (anchorFloor != null) {
            window.requestAnimationFrame(() => highlightFloor(anchorFloor));
        }
    }

    function hasActiveFilters() {
        return Boolean(state.query.trim() || state.op || state.from || state.to || state.media);
    }

    function setFilterStatus(message) {
        el.filterStatus.textContent = message || '';
        el.filterStatus.hidden = !message;
    }

    function updateResetVisibility() {
        const active = hasActiveFilters();
        el.resetFilters.hidden = !active;
        el.filterToggle?.classList.toggle('has-active', active);
    }

    function hasImages(post) {
        return (Array.isArray(post.images) && post.images.length > 0) || IMAGE_RE.test(post.content || '');
    }

    function hasLinks(post) {
        return LINK_RE.test(post.content || '');
    }

    function matchPost(post, terms) {
        if (state.op && !isOpPost(post)) return false;

        const day = String(post.time || '').slice(0, 10);
        if (state.from && day < state.from) return false;
        if (state.to && day > state.to) return false;

        if (state.media === 'image' && !hasImages(post)) return false;
        if (state.media === 'link' && !hasLinks(post)) return false;
        if (state.media === 'any' && !hasImages(post) && !hasLinks(post)) return false;

        if (terms.length) {
            const haystack = `${post.content || ''}\n${postAuthor(post)}`.toLowerCase();
            if (!terms.every((term) => haystack.includes(term))) return false;
        }

        return true;
    }

    function applyFilters({ immediate = false } = {}) {
        if (!state.thread) return;
        window.clearTimeout(searchTimer);
        state.filterToken += 1;
        updateResetVisibility();

        if (!hasActiveFilters()) {
            state.filtered = null;
            state.page = 1;
            renderPage({ scroll: immediate });
            return;
        }

        const terms = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        state.filtered = state.posts.filter((post) => matchPost(post, terms));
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

    function updateDateLabels() {
        el.fromLabel.textContent = state.from || '起始日期';
        el.toLabel.textContent = state.to || '结束日期';
    }

    function resetFilters({ silent = false } = {}) {
        window.clearTimeout(searchTimer);
        state.filterToken += 1;
        state.query = '';
        state.op = false;
        state.from = '';
        state.to = '';
        state.media = '';
        state.filtered = null;

        el.search.value = '';
        el.fromDate.value = '';
        el.toDate.value = '';
        setSegment(el.opFilter, 'op', '0');
        setSegment(el.mediaFilter, 'media', '');
        updateDateLabels();
        updateResetVisibility();
        setFilterStatus('');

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

    function onDateChange() {
        let from = el.fromDate.value;
        let to = el.toDate.value;

        if (from && to && from > to) {
            [from, to] = [to, from];
            el.fromDate.value = from;
            el.toDate.value = to;
        }

        state.from = from;
        state.to = to;
        updateDateLabels();
        updateResetVisibility();
        applyFilters();
    }

    function isTouchLike() {
        return window.matchMedia('(hover: none), (pointer: coarse)').matches;
    }

    function closeDateDialog() {
        if (!el.dateDialog) return;
        if (el.dateDialog.open && typeof el.dateDialog.close === 'function') {
            el.dateDialog.close();
        } else {
            el.dateDialog.removeAttribute('open');
        }
    }

    function openDateDialog(kind) {
        if (!el.dateDialog) return;
        dateTarget = kind;
        const min = state.minDate || '2006-01-01';
        const max = state.maxDate || new Date().toISOString().slice(0, 10);
        const current = kind === 'from' ? state.from : state.to;

        el.dateDialogTitle.textContent = kind === 'from' ? '选择起始日期' : '选择结束日期';
        el.dateDialogInput.min = min;
        el.dateDialogInput.max = max;
        el.dateDialogInput.value = current || (kind === 'from' ? min : max);

        if (typeof el.dateDialog.showModal === 'function') {
            el.dateDialog.showModal();
        } else {
            el.dateDialog.setAttribute('open', '');
        }

        try {
            el.dateDialogConfirm.focus({ preventScroll: true });
        } catch {
            el.dateDialogConfirm.focus();
        }
    }

    function applyDateDialog(clear) {
        if (!dateTarget) return;
        const value = clear ? '' : el.dateDialogInput.value;
        if (dateTarget === 'from') {
            el.fromDate.value = value;
        } else {
            el.toDate.value = value;
        }
        dateTarget = null;
        closeDateDialog();
        onDateChange();
    }

    function updateToTop() {
        el.toTop?.classList.toggle('is-visible', window.scrollY > 600);
    }

    function openLightbox(button) {
        if (!el.lightbox || !button) return;
        const full = button.dataset.full;
        if (!full) return;
        el.lightboxImage.src = full;
        el.lightboxImage.alt = button.querySelector('img')?.alt || '楼层图片';
        if (typeof el.lightbox.showModal === 'function') {
            el.lightbox.showModal();
        } else {
            el.lightbox.setAttribute('open', '');
        }
    }

    function closeLightbox() {
        if (!el.lightbox) return;
        if (el.lightbox.open && typeof el.lightbox.close === 'function') {
            el.lightbox.close();
        } else {
            el.lightbox.removeAttribute('open');
        }
    }

    function findFloor(floors, target) {
        let low = 0;
        let high = floors.length - 1;

        while (low <= high) {
            const middle = (low + high) >> 1;
            if (floors[middle] === target) return middle;
            if (floors[middle] < target) {
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }

        return -1;
    }

    function jumpToFloor() {
        if (!state.thread) return;
        const raw = el.floorInput.value.trim();
        const floor = Number(raw);

        if (!raw || !Number.isFinite(floor) || floor < 1) {
            setFilterStatus('请输入有效的楼层号。');
            return;
        }

        const index = findFloor(state.floors, floor);
        if (index < 0) {
            setFilterStatus(`未找到 ${floor} 楼，该楼层可能已被删除。`);
            return;
        }

        resetFilters({ silent: true });
        state.page = Math.floor(index / PAGE_SIZE) + 1;
        renderPage({ scroll: true, anchorFloor: floor });
    }

    function goToPage(page) {
        if (!state.thread) return;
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

        el.opFilter.addEventListener('click', (event) => {
            const button = event.target.closest('.segment');
            if (!button) return;
            state.op = button.dataset.op === '1';
            setSegment(el.opFilter, 'op', button.dataset.op);
            applyFilters({ immediate: true });
            collapseFilterPanel();
        });

        el.mediaFilter.addEventListener('click', (event) => {
            const button = event.target.closest('.segment');
            if (!button) return;
            state.media = button.dataset.media;
            setSegment(el.mediaFilter, 'media', state.media);
            applyFilters({ immediate: true });
            collapseFilterPanel();
        });

        el.fromTrigger.addEventListener('click', () => {
            if (isTouchLike()) {
                openDateDialog('from');
                return;
            }
            try {
                el.fromDate.showPicker();
            } catch {
                el.fromDate.focus();
            }
        });

        el.toTrigger.addEventListener('click', () => {
            if (isTouchLike()) {
                openDateDialog('to');
                return;
            }
            try {
                el.toDate.showPicker();
            } catch {
                el.toDate.focus();
            }
        });

        el.fromDate.addEventListener('change', onDateChange);
        el.toDate.addEventListener('change', onDateChange);

        el.dateDialogConfirm?.addEventListener('click', () => applyDateDialog(false));
        el.dateDialogClear?.addEventListener('click', () => applyDateDialog(true));
        el.dateDialogCancel?.addEventListener('click', closeDateDialog);
        el.dateDialog?.addEventListener('click', (event) => {
            if (event.target === el.dateDialog) closeDateDialog();
        });
        el.dateDialog?.addEventListener('close', () => {
            dateTarget = null;
        });

        el.toTop?.addEventListener('click', () => {
            window.scrollTo({
                top: 0,
                behavior: prefersReducedMotion() ? 'auto' : 'smooth'
            });
        });
        window.addEventListener('scroll', updateToTop, { passive: true });
        updateToTop();

        el.resetFilters.addEventListener('click', () => {
            resetFilters();
            collapseFilterPanel();
        });

        el.floorGo.addEventListener('click', jumpToFloor);
        el.floorInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                jumpToFloor();
            }
        });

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

        el.postList.addEventListener('click', (event) => {
            const button = event.target.closest('.post-image');
            if (button) openLightbox(button);
        });
        el.lightboxClose?.addEventListener('click', closeLightbox);
        el.lightbox?.addEventListener('click', (event) => {
            if (event.target === el.lightbox) closeLightbox();
        });
        el.lightbox?.addEventListener('close', () => {
            el.lightboxImage?.removeAttribute('src');
        });
    }

    async function init() {
        bindEvents();

        if (!/^\d+$/.test(threadId)) {
            showError('帖子不存在', '链接缺少有效的帖子编号（?id=...）。', null);
            return;
        }

        showLoading('正在加载帖子…');

        try {
            const data = await fetchJSON(`data/threads/${threadId}.json`, 'no-cache');
            state.thread = data;
            state.posts = Array.isArray(data.posts) ? data.posts : [];
            state.opAuthor = data.author || '';

            const commentMap = new Map();
            for (const comment of (Array.isArray(data.comments) ? data.comments : [])) {
                if (!commentMap.has(comment.post_id)) {
                    commentMap.set(comment.post_id, []);
                }
                commentMap.get(comment.post_id).push(comment);
            }
            state.commentMap = commentMap;
            state.floors = state.posts
                .map((post) => Number(post.floor))
                .filter((floor) => Number.isFinite(floor))
                .sort((a, b) => a - b);

            const times = state.posts.map((post) => post.time).filter(Boolean).sort();
            state.minDate = times.length ? String(times[0]).slice(0, 10) : '';
            state.maxDate = times.length ? String(times[times.length - 1]).slice(0, 10) : '';
            if (state.minDate && state.maxDate) {
                el.fromDate.min = state.minDate;
                el.fromDate.max = state.maxDate;
                el.toDate.min = state.minDate;
                el.toDate.max = state.maxDate;
            }

            const title = data.title || '（无标题）';
            document.title = `${title} · 飞雪档案馆`;
            if (el.threadTitle) el.threadTitle.textContent = title;

            const opCount = state.posts.filter(isOpPost).length;
            const commentsCount = state.commentMap.size
                ? [...state.commentMap.values()].reduce((sum, list) => sum + list.length, 0)
                : 0;
            if (el.threadSubtitle) {
                el.threadSubtitle.innerHTML = `<span class="nowrap">${escapeHtml(state.opAuthor || '匿名用户')}</span> · 共 ${fmt(state.posts.length)} 楼 · ${fmt(Number(data.reply_num) || 0)} 条回复${commentsCount ? ` · 楼中楼 ${fmt(commentsCount)} 条` : ''}`;
            }
            if (el.threadMeta) {
                const range = state.minDate && state.maxDate
                    ? `${state.minDate} — ${state.maxDate}`
                    : '未知时间';
                el.threadMeta.textContent = `${range} · 楼主发言 ${fmt(opCount)} 楼 · 每页 ${PAGE_SIZE} 楼`;
            }

            const requestedPage = Number(new URL(window.location.href).searchParams.get('page'));
            state.page = Number.isFinite(requestedPage) && requestedPage >= 1 ? Math.floor(requestedPage) : 1;
            renderPage();
        } catch (error) {
            console.error(error);
            showError('帖子读取失败', '未找到该帖子的存档数据，或 data 目录未与页面一起部署。', () => init());
        }
    }

    init();
})();
