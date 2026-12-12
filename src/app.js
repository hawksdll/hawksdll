/**
 * 網站前端邏輯。所有文字與作品資料都來自建置時注入的 #site-data
 * （site.json + photos/ 資料夾），這個檔案通常不需要修改。
 */
(() => {
  'use strict';

  const { site, projects } = JSON.parse(document.getElementById('site-data').textContent);
  const brand = site.brand || {};
  const pp = site.projectsPage || {};
  const ab = site.about || {};
  const ct = site.contact || {};

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /* ---------- 工具 ---------- */
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
  const escBr = (v) => esc(v).replace(/\r?\n/g, '<br class="hidden sm:inline">');
  const safeHref = (u) => {
    const s = String(u || '').trim();
    return /^(https?:|mailto:|tel:|\/|#|assets\/)/i.test(s) ? esc(s) : '';
  };
  const fill = (tpl, map) => String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => (k in map ? map[k] : m));
  const pad2 = (n) => String(n).padStart(2, '0');

  let toastTimer = null;
  function toast(msg) {
    const el = $('#toastNotice');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3600);
  }

  // 圖片載入失敗時以建築線稿佔位（error 事件不冒泡，所以用 capture）
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.fallback === '1') return;
      img.dataset.fallback = '1';
      const label = esc((img.alt || brand.en || 'HAWK SPACE DESIGN').slice(0, 24));
      const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">` +
        `<rect width="800" height="600" fill="#EFECE6"/><rect x="240" y="160" width="320" height="280" fill="none" stroke="#8C735B" stroke-width="1.5" stroke-opacity=".5"/>` +
        `<line x1="240" y1="300" x2="560" y2="300" stroke="#8C735B" stroke-opacity=".3"/>` +
        `<text x="400" y="292" text-anchor="middle" fill="#8C735B" font-family="serif" font-size="18" letter-spacing="4">${label}</text></svg>`;
      img.removeAttribute('srcset');
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    },
    true
  );

  const srcsetOf = (img) =>
    img.largeW && img.thumbW && img.largeW > img.thumbW ? `srcset="${esc(img.thumb)} ${img.thumbW}w, ${esc(img.large)} ${img.largeW}w"` : '';

  /* ---------- 版頭 / 頁尾 / 作品首頁文字 ---------- */
  $('#brandZh').textContent = brand.zh || '';
  $('#brandEn').textContent = brand.en || '';
  $('#footBrand').textContent = `${brand.zh || ''} ${brand.en || ''}`.trim();
  const footer = site.footer || {};
  $('#footLicense').textContent = footer.license || '';
  if (!footer.license) $('#footSep').classList.add('hidden');
  $('#footCopy').textContent = footer.copyright || '';
  $('#projEyebrow').textContent = pp.eyebrow || '';
  $('#projTitle').textContent = pp.title || '';
  $('#projIntro').textContent = pp.intro || '';

  /* ---------- 作品網格 ---------- */
  const state = { view: null, project: null, gi: 0, closeTimer: null, lastFocus: null, imgToken: 0 };

  function cardHtml(p, index) {
    const eager = index < 3;
    const meta = [p.location, (p.area || '').split('（')[0]].filter(Boolean).map(esc).join('<span class="text-sand mx-2">•</span>');
    return `
      <a class="project-card group cursor-pointer flex flex-col" href="#/project/${encodeURIComponent(p.slug)}">
        <div class="relative w-full aspect-[4/3] rounded-xl overflow-hidden bg-sand shadow-xs">
          <img src="${esc(p.cover.thumb)}" ${srcsetOf(p.cover)} sizes="(min-width:1024px) 33vw, (min-width:768px) 50vw, 100vw"
            alt="${esc(p.title)}${p.location ? '｜' + esc(p.location) : ''}" loading="${eager ? 'eager' : 'lazy'}" decoding="async"
            class="project-card-img w-full h-full object-cover" />
          <div class="absolute inset-0 bg-charcoal/0 group-hover:bg-charcoal/20 transition-colors duration-500 flex items-end justify-end p-4">
            <span class="px-3.5 py-1.5 rounded-full bg-charcoal/85 text-surface text-xs tracking-widest opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300">探索空間 &rarr;</span>
          </div>
        </div>
        <div class="pt-4 flex items-baseline justify-between gap-3">
          <h2 class="font-serif text-xl text-charcoal group-hover:text-bronze transition-colors duration-300 tracking-wide">${esc(p.title)}</h2>
          <span class="font-enSerif text-xs text-muted tracking-wider shrink-0">${esc(p.year)}</span>
        </div>
        <div class="mt-1.5 text-xs sm:text-sm text-muted font-light">${meta}</div>
      </a>`;
  }

  function renderGrid() {
    $('#projectsGrid').innerHTML = projects.length
      ? projects.map(cardHtml).join('')
      : `<div class="col-span-full py-16 text-center text-muted text-sm">作品即將上線，敬請期待。</div>`;
  }

  /* ---------- 公司簡介 ---------- */
  function renderAbout() {
    const stats = ab.stats || [];
    const proc = ab.process || {};
    const img = ab.image || {};

    const statsHtml = stats.length
      ? `<div class="pt-6 grid gap-6 border-t border-sand" style="grid-template-columns:repeat(${stats.length},minmax(0,1fr))">
          ${stats
            .map(
              (s) => `<div><span class="block font-enSerif text-3xl sm:text-4xl text-bronze font-semibold">${esc(s.value)}</span>
              <span class="block text-xs sm:text-sm text-muted tracking-wider mt-1">${esc(s.label)}</span></div>`
            )
            .join('')}</div>`
      : '';

    const imageHtml = img.src
      ? `<div class="lg:col-span-6"><div class="relative rounded-xl overflow-hidden bg-sand aspect-[4/3] shadow-xs">
          <img src="${safeHref(img.src)}" alt="${esc(img.alt || brand.zh)}" class="w-full h-full object-cover" loading="eager" />
          ${img.badge ? `<div class="absolute bottom-4 right-4 bg-surface/90 backdrop-blur-xs px-4 py-2 rounded-lg text-xs tracking-widest text-charcoal">${esc(img.badge)}</div>` : ''}
        </div></div>`
      : '';

    const sectionHead = (o, center) => `
      <div class="${center ? 'text-center max-w-xl mx-auto mb-14' : ''}">
        ${o.eyebrow ? `<p class="font-enSerif text-sm tracking-[0.25em] text-bronze uppercase mb-2">${esc(o.eyebrow)}</p>` : ''}
        ${o.title ? `<h2 class="font-serif text-2xl sm:text-3xl text-charcoal tracking-wider">${esc(o.title)}</h2>` : ''}
      </div>`;

    const procHtml = (proc.steps || []).length
      ? `<div class="pt-16 sm:pt-20">
          <div class="flex flex-col sm:flex-row sm:items-end justify-between mb-12">
            ${sectionHead(proc, false)}
            ${proc.note ? `<p class="text-xs sm:text-sm text-muted mt-3 sm:mt-0">${esc(proc.note)}</p>` : ''}
          </div>
          <div class="auto-grid" style="--min:200px">
            ${proc.steps
              .map(
                (s, i) => `<div class="bg-surface p-6 rounded-xl border border-sand">
                  <span class="inline-block px-2.5 py-1 rounded bg-warmbg text-bronze font-enSerif text-sm font-semibold mb-4">STEP ${pad2(i + 1)}</span>
                  <h3 class="font-serif text-lg text-charcoal mb-2">${esc(s.title)}</h3>
                  <p class="text-xs text-muted leading-relaxed">${esc(s.text)}</p></div>`
              )
              .join('')}
          </div></div>`
      : '';

    $('#view-about').innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-center pb-16 sm:pb-24 border-b border-sand">
        <div class="${img.src ? 'lg:col-span-6' : 'lg:col-span-12 max-w-3xl'} space-y-6">
          ${ab.eyebrow ? `<p class="font-enSerif text-sm tracking-[0.25em] text-bronze uppercase">${esc(ab.eyebrow)}</p>` : ''}
          <h1 class="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal tracking-wider text-charcoal leading-snug">${escBr(ab.headline)}</h1>
          ${(ab.paragraphs || []).map((t) => `<p class="text-sm sm:text-base text-muted leading-loose font-light">${esc(t)}</p>`).join('')}
          ${statsHtml}
        </div>
        ${imageHtml}
      </div>
      ${procHtml}`;
  }

  /* ---------- 聯絡我們 ---------- */
  const ICON = {
    pin: '<path stroke-linecap="round" stroke-linejoin="round" d="M15 10.5a3 3 0 11-6 0 3 3 0 016 0z" /><path stroke-linecap="round" stroke-linejoin="round" d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1115 0z" />',
    phone:
      '<path stroke-linecap="round" stroke-linejoin="round" d="M2.25 6.75c0 8.284 6.716 15 15 15h2.25a2.25 2.25 0 002.25-2.25v-1.372c0-.516-.351-.966-.852-1.091l-4.423-1.106c-.44-.11-.902.055-1.173.417l-.97 1.293c-.282.376-.769.542-1.21.38a12.035 12.035 0 01-7.143-7.143c-.162-.441.004-.928.38-1.21l1.293-.97c.363-.271.527-.734.417-1.173L6.963 3.102a1.125 1.125 0 00-1.091-.852H4.5A2.25 2.25 0 002.25 4.5v2.25z" />',
    mail: '<path stroke-linecap="round" stroke-linejoin="round" d="M21.75 6.75v10.5a2.25 2.25 0 01-2.25 2.25h-15a2.25 2.25 0 01-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25m19.5 0v.243a2.25 2.25 0 01-1.07 1.916l-7.5 4.615a2.25 2.25 0 01-2.36 0L3.32 8.91a2.25 2.25 0 01-1.07-1.916V6.75" />',
    clock: '<path stroke-linecap="round" stroke-linejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />',
  };

  function infoRow(icon, label, valueHtml) {
    if (!valueHtml) return '';
    return `<div class="flex items-start gap-3.5">
      <svg class="w-5 h-5 text-bronze shrink-0 mt-0.5" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" aria-hidden="true">${ICON[icon]}</svg>
      <div><span class="block text-xs text-muted">${label}</span>${valueHtml}</div></div>`;
  }

  function renderContact() {
    const phoneDigits = String(ct.phone || '').replace(/[^\d+]/g, '');
    const socials = (ct.socials || []).filter((s) => safeHref(s.url));

    $('#view-contact').innerHTML = `
      <div class="max-w-2xl mb-12">
        ${ct.eyebrow ? `<p class="font-enSerif text-sm tracking-[0.25em] text-bronze uppercase mb-2">${esc(ct.eyebrow)}</p>` : ''}
        <h1 class="font-serif text-3xl sm:text-4xl lg:text-[42px] font-normal tracking-wider text-charcoal">${esc(ct.title)}</h1>
        <p class="mt-4 text-sm sm:text-base text-muted leading-relaxed font-light">${esc(ct.intro)}</p>
      </div>

      <div class="max-w-xl bg-surface p-8 rounded-xl border border-sand space-y-6">
        <div>
          <h2 class="font-serif text-xl text-charcoal tracking-wide">${esc(ct.studioName)}</h2>
          ${ct.studioTag ? `<p class="text-xs text-bronze tracking-widest mt-1">${esc(ct.studioTag)}</p>` : ''}
        </div>
        <div class="space-y-4 text-sm">
          ${infoRow('phone', '諮詢專線', ct.phone ? `<a href="tel:${esc(phoneDigits)}" class="text-charcoal font-enSerif text-base tracking-wider hover:text-bronze">${esc(ct.phone)}</a>` : '')}
          ${infoRow('mail', '專案洽詢信箱', ct.email ? `<a href="mailto:${esc(ct.email)}" class="text-charcoal font-enSerif text-base hover:text-bronze">${esc(ct.email)}</a>` : '')}
          ${infoRow('clock', '營業時間', ct.hours ? `<span class="text-charcoal">${esc(ct.hours)}</span>` : '')}
        </div>
        ${
          socials.length
            ? `<div class="pt-4 border-t border-sand flex flex-wrap items-center gap-3">
                <span class="text-xs text-muted tracking-wider">FOLLOW US</span>
                ${socials.map((s) => `<a href="${safeHref(s.url)}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-full bg-warmbg text-xs text-charcoal hover:bg-bronze hover:text-surface transition-colors">${esc(s.name)}</a>`).join('')}
              </div>`
            : ''
        }
      </div>`;
  }

  /* ---------- 作品彈窗與相簿 ---------- */
  const modal = $('#projectModal');
  const dialog = $('#modalDialog');
  const mainImg = $('#modalMainImage');

  function openProject(p) {
    clearTimeout(state.closeTimer);
    if (state.project === p && !modal.classList.contains('hidden')) return;
    state.project = p;
    state.gi = 0;
    state.lastFocus = document.activeElement;

    $('#modalLocationTop').textContent = [p.location, p.year].filter(Boolean).join(' ｜ ');
    $('#modalTitle').textContent = p.title;
    $('#modalSubtitle').textContent = p.subtitle;
    $('#modalDescription').innerHTML = p.description.map((t) => `<p>${esc(t)}</p>`).join('');

    const specs = [
      ['座落位置', p.location],
      ['空間坪數', p.area],
      ['完工年份', p.year],
    ].filter(([, v]) => v);
    $('#modalSpecs').innerHTML =
      specs.map(([k, v]) => `<div class="flex justify-between gap-4"><dt class="text-muted shrink-0">${k}</dt><dd class="text-charcoal font-medium text-right">${esc(v)}</dd></div>`).join('');

    const multi = p.gallery.length > 1;
    $('#galleryPrev').classList.toggle('hidden', !multi);
    $('#galleryNext').classList.toggle('hidden', !multi);
    $('#modalThumbnails').classList.toggle('hidden', !multi);
    $('#modalThumbnails').innerHTML = multi
      ? p.gallery
          .map(
            (g, i) => `<button type="button" data-i="${i}" aria-label="第 ${i + 1} 張照片" class="gallery-thumb relative aspect-[16/10] rounded-lg overflow-hidden border-2 border-transparent opacity-65 hover:opacity-100 transition-all duration-200">
              <img src="${esc(g.thumb)}" alt="${esc(g.caption || p.title)}" loading="lazy" class="w-full h-full object-cover" /></button>`
          )
          .join('')
      : '';

    showImage(0, true);

    document.body.classList.add('modal-open');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    $('#modalScroll').scrollTop = 0;
    requestAnimationFrame(() => {
      modal.classList.remove('opacity-0');
      dialog.classList.remove('scale-95');
      dialog.classList.add('scale-100');
    });
    $('#modalClose').focus({ preventScroll: true });
  }

  function hideProject() {
    if (!state.project) return;
    state.project = null;
    modal.classList.add('opacity-0');
    dialog.classList.remove('scale-100');
    dialog.classList.add('scale-95');
    clearTimeout(state.closeTimer);
    state.closeTimer = setTimeout(() => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      document.body.classList.remove('modal-open');
    }, 280);
    if (state.lastFocus && document.contains(state.lastFocus)) state.lastFocus.focus({ preventScroll: true });
    state.lastFocus = null;
  }

  function showImage(index, instant) {
    const p = state.project;
    if (!p || !p.gallery[index]) return;
    state.gi = index;
    const g = p.gallery[index];
    const token = ++state.imgToken;

    const apply = () => {
      if (token !== state.imgToken) return;
      mainImg.removeAttribute('data-fallback');
      mainImg.src = g.large;
      mainImg.alt = g.caption || p.title;
      // 橫幅照片滿版裁切，直幅或接近方形的照片完整顯示
      mainImg.classList.toggle('object-contain', !(g.w && g.h && g.w / g.h >= 1.4));
      mainImg.classList.toggle('object-cover', !!(g.w && g.h && g.w / g.h >= 1.4));
      mainImg.style.opacity = '1';
    };
    if (instant) {
      apply();
    } else {
      mainImg.style.opacity = '0.35';
      const pre = new Image();
      pre.onload = apply;
      pre.onerror = apply;
      pre.src = g.large;
    }

    $('#modalImageCaption').textContent = `${g.caption ? g.caption + '  ' : ''}(${index + 1} / ${p.gallery.length})`;
    $$('.gallery-thumb').forEach((btn, i) => {
      const on = i === index;
      btn.classList.toggle('border-bronze', on);
      btn.classList.toggle('ring-2', on);
      btn.classList.toggle('ring-bronze/20', on);
      btn.classList.toggle('opacity-100', on);
      btn.classList.toggle('border-transparent', !on);
      btn.classList.toggle('opacity-65', !on);
      if (on) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });

    // 預載相鄰照片
    [index + 1, index - 1].forEach((i) => {
      const n = p.gallery[(i + p.gallery.length) % p.gallery.length];
      if (n) new Image().src = n.large;
    });
  }

  function step(dir) {
    const p = state.project;
    if (!p || p.gallery.length < 2) return;
    showImage((state.gi + dir + p.gallery.length) % p.gallery.length, false);
  }

  $('#modalThumbnails').addEventListener('click', (e) => {
    const btn = e.target.closest('.gallery-thumb');
    if (btn) showImage(Number(btn.dataset.i), false);
  });
  $('#galleryPrev').addEventListener('click', () => step(-1));
  $('#galleryNext').addEventListener('click', () => step(1));
  const closeViaHash = () => {
    location.hash = '#/';
  };
  $('#modalClose').addEventListener('click', closeViaHash);
  $('#modalBackdrop').addEventListener('click', closeViaHash);

  // 手機滑動切換
  let touchX = null;
  const stage = $('#galleryStage');
  stage.addEventListener('touchstart', (e) => (touchX = e.touches[0].clientX), { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
  });

  document.addEventListener('keydown', (e) => {
    if (!state.project) return;
    if (e.key === 'Escape') {
      closeViaHash();
    } else if (e.key === 'ArrowRight') {
      step(1);
    } else if (e.key === 'ArrowLeft') {
      step(-1);
    } else if (e.key === 'Tab') {
      // 焦點限制在彈窗內
      const f = $$('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])', dialog).filter((el) => el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  /* ---------- 路由（網址 #/、#/about、#/contact、#/project/作品代號） ---------- */
  const VIEWS = ['projects', 'about', 'contact'];
  const BASE_TITLE = document.title;
  const PAGE_LABEL = { about: '公司簡介', contact: '聯絡我們' };

  function parseRoute() {
    const parts = location.hash
      .replace(/^#\/?/, '')
      .split('/')
      .filter(Boolean)
      .map((s) => {
        try {
          return decodeURIComponent(s);
        } catch {
          return s;
        }
      });
    if (parts[0] === 'about') return { view: 'about' };
    if (parts[0] === 'contact') return { view: 'contact' };
    if (parts[0] === 'project' && parts[1]) return { view: 'projects', slug: parts[1] };
    return { view: 'projects' };
  }

  function setView(view) {
    const changed = state.view !== view;
    state.view = view;
    VIEWS.forEach((v) => {
      const el = $(`#view-${v}`);
      if (v === view) {
        el.classList.add('active');
        requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('visible')));
      } else {
        el.classList.remove('active', 'visible');
      }
    });
    $$('[data-route]').forEach((a) => {
      const on = a.dataset.route === view;
      a.classList.toggle('is-active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    toggleMobileMenu(false);
    if (changed) window.scrollTo(0, 0);
  }

  function route() {
    const r = parseRoute();
    let project = null;
    if (r.slug) {
      project = projects.find((p) => p.slug === r.slug) || null;
      if (!project) {
        history.replaceState(null, '', '#/');
        return route();
      }
    }
    setView(r.view);
    if (project) openProject(project);
    else hideProject();
    document.title = project ? `${project.title}｜${brand.zh}` : PAGE_LABEL[r.view] ? `${PAGE_LABEL[r.view]}｜${brand.zh}` : BASE_TITLE;
  }

  /* ---------- 手機選單 ---------- */
  const menuBtn = $('#mobileMenuBtn');
  const menuPanel = $('#mobileNavPanel');
  function toggleMobileMenu(force) {
    const open = typeof force === 'boolean' ? force : menuPanel.classList.contains('hidden');
    menuPanel.classList.toggle('hidden', !open);
    $('#menuIconOpen').classList.toggle('hidden', open);
    $('#menuIconClose').classList.toggle('hidden', !open);
    menuBtn.setAttribute('aria-expanded', String(open));
  }
  menuBtn.addEventListener('click', () => toggleMobileMenu());

  /* ---------- 啟動 ---------- */
  renderGrid();
  renderAbout();
  renderContact();
  window.addEventListener('hashchange', route);
  route();
})();
