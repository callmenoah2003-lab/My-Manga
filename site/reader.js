'use strict';

const originalStory = { id:'dead-came-ashore', title:'The Dead Came Ashore',
  summary:'Một buổi sáng trên đảo, John nhận tin chú Ben qua đời. Khi những bản tin bất thường xuất hiện, anh phải tìm cách bảo vệ gia đình và đến Bến Gió đón Jessica.' };
const originalChapter = { id:'tap-1', story:originalStory.id, number:1, title:'Linh cảm', pages:45 };
let stories = [originalStory];
let chapters = [originalChapter];
let chapter = originalChapter;
let detailing;
let catalogLoaded = false;
const previews = [1, 2, 4, 5, 6, 8, 10];
const icons = {
  book: '<path d="M12 7v14M3 5.5c3.6-1 6.7 0 9 2 2.3-2 5.4-3 9-2v13c-3.6-1-6.7 0-9 2-2.3-2-5.4-3-9-2z"/>',
  home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  library: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="8" y="4" width="5" height="16" rx="1"/><path d="m14 5 4-1 4 15-4 1zM3 8h10m-10 8h10"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  list: '<path d="M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
};

const $ = (id) => document.getElementById(id);
const pathFor = (n, type = 'pages') => `assets/${type}/${String(n).padStart(2, '0')}.webp`;
const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
document.querySelectorAll('[data-icon]').forEach((el) => { el.innerHTML = icon(el.dataset.icon); });

const previewTrack = $('preview-track');
previewTrack.innerHTML = previews.map((n) => `
  <a href="#doc/${n}" class="preview-card" aria-label="${n === 1 ? 'Mở bìa tập 1' : `Mở trang ${n} tập 1`}">
    <img src="${pathFor(n, 'preview')}" width="420" height="560" alt="">
    <span>${n === 1 ? 'Bìa tập 1' : `Trang ${n}`}</span>
  </a>`).join('');

const chapterHref = (id, n) => id === originalChapter.id ? '#doc' + (n ? '/' + n : '') : '#doc/' + id + (n ? '/' + n : '');
const storyHref = (id) => id === originalStory.id ? '#truyen' : '#truyen/' + id;
const chapterArt = (id, n) => id === originalChapter.id ? pathFor(n) : '/api/page/' + id + '/' + n;
const firstChapter = (id) => chapters.find((c) => c.story === id);
const progressKey = (id) => id === originalChapter.id ? 'dead-came-ashore-tap-1' : 'manga-progress-' + id;
const createText = (tag, text) => Object.assign(document.createElement(tag), { textContent:text });

function showCatalog() {
  document.querySelectorAll('[data-catalog]').forEach((root) => {
    root.replaceChildren();
    for (const story of stories) {
      const opening = firstChapter(story.id);
      const latest = chapters.filter(c => c.story === story.id).at(-1);
      if (!opening || !latest) continue;
      const item = document.createElement('a');
      item.className = 'catalog-card';
      item.href = storyHref(story.id);
      const cover = document.createElement('img');
      cover.src = opening.id === originalChapter.id ? pathFor(1,'preview') : chapterArt(opening.id,1);
      cover.alt = '';
      const info = createText('div','');
      info.className = 'catalog-text';
      info.append(createText('strong',story.title),createText('span',`Tập ${latest.number} · ${latest.title}`));
      item.append(cover,info);
      item.insertAdjacentHTML('beforeend',icon('right'));
      root.append(item);
    }
  });
}
showCatalog();

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const carouselPrev = $('carousel-prev');
const carouselNext = $('carousel-next');
function updateCarousel() {
  carouselPrev.disabled = previewTrack.scrollLeft <= 1;
  carouselNext.disabled = previewTrack.scrollLeft + previewTrack.clientWidth >= previewTrack.scrollWidth - 1;
}
function skipCards(direction) {
  const width = previewTrack.firstElementChild.getBoundingClientRect().width;
  const gap = parseFloat(getComputedStyle(previewTrack).columnGap);
  previewTrack.scrollBy({ left: direction * (width + gap) * 2, behavior: reducedMotion.matches ? 'instant' : 'smooth' });
}
carouselPrev.addEventListener('click', () => skipCards(-1));
carouselNext.addEventListener('click', () => skipCards(1));
previewTrack.addEventListener('scroll', updateCarousel, { passive: true });
new ResizeObserver(updateCarousel).observe(previewTrack);

const readerTrack = $('reader-track');
const pageGrid = $('page-grid');
const slider = $('page-slider');
const contents = $('contents');
const reader = $('reader');
let page = 1;
let openScreen = '';
let jumpTarget = null;
let scrollTimer;
let closeTimer;
const clampPage = (n) => Math.max(1, Math.min(chapter.pages, Math.trunc(Number(n)) || 1));

function savedPage(id = chapter.id) {
  try { return Number(localStorage.getItem(progressKey(id))) || 1; }
  catch { return 1; }
}

function initPages() {
  if (readerTrack.dataset.chapter === chapter.id) return;
  readerTrack.dataset.chapter = chapter.id;
  readerTrack.replaceChildren();
  pageGrid.replaceChildren();
  slider.max = chapter.pages;
  $('reader-chapter').textContent = chapter.title;
  $('reader-story').textContent = `${stories.find(s => s.id === chapter.story).title} · Tập ${chapter.number}`;
  $('drawer-chapter').textContent = `Tập ${chapter.number} · ${chapter.title}`;
  $('drawer-pages').textContent = `${chapter.pages} trang`;
  const related = $('drawer-episodes');
  related.replaceChildren();
  for (const other of chapters.filter(c => c.story === chapter.story && c.id !== chapter.id)) {
    const link = createText('a',`Tập ${other.number} · ${other.title}`);
    link.className = 'chapter-choice';
    link.href = chapterHref(other.id);
    related.append(link);
  }
  const slides = document.createDocumentFragment();
  const choices = document.createDocumentFragment();
  for (let n = 1; n <= chapter.pages; n += 1) {
    const slide = document.createElement('div');
    slide.className = 'reader-slide';
    const art = new Image(1024, 1536);
    art.loading = 'lazy';
    art.src = chapterArt(chapter.id,n);
    art.alt = n === 1 ? 'Bìa tập 1' : `Trang manga ${n}`;
    art.decoding = 'async';
    art.draggable = false;
    slide.append(art);
    slides.append(slide);
    const button = document.createElement('button');
    button.textContent = String(n);
    button.dataset.page = String(n);
    button.setAttribute('aria-label', `Trang ${n}`);
    choices.append(button);
  }
  readerTrack.append(slides);
  pageGrid.append(choices);
}

function updatePage(next) {
  page = next;
  slider.value = String(page);
  slider.setAttribute('aria-valuetext', `Trang ${page} trên ${chapter.pages}`);
  $('page-count').value = `${page} / ${chapter.pages}`;
  $('prev-page').disabled = page === 1;
  $('next-page').disabled = page === chapter.pages;
  pageGrid.querySelector('[aria-current]')?.removeAttribute('aria-current');
  pageGrid.children[page - 1]?.setAttribute('aria-current', 'page');
  for (let n = Math.max(1, page - 1); n <= Math.min(chapter.pages, page + 1); n += 1) {
    readerTrack.children[n - 1].firstElementChild.loading = 'eager';
  }
  try {
    localStorage.setItem(progressKey(chapter.id), String(page));
    localStorage.setItem('manga-last-chapter', chapter.id);
  } catch {}
  const target = chapterHref(chapter.id,page);
  if (location.hash !== target) history.replaceState(null, '', target);
}

function jumpTo(value, animate = false) {
  clearTimeout(scrollTimer);
  const next = clampPage(value);
  jumpTarget = next;
  readerTrack.scrollTo({
    left: (next - 1) * readerTrack.clientWidth,
    behavior: animate && !reducedMotion.matches ? 'smooth' : 'instant',
  });
  updatePage(next);
}

function settleScroll() {
  if (openScreen !== 'reader' || !readerTrack.clientWidth) return;
  const shown = clampPage(Math.round(readerTrack.scrollLeft / readerTrack.clientWidth) + 1);
  if (jumpTarget !== null && shown !== jumpTarget) return;
  jumpTarget = null;
  if (shown !== page) updatePage(shown);
}

readerTrack.addEventListener('scroll', () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(settleScroll, 110);
}, { passive: true });
readerTrack.addEventListener('scrollend', settleScroll, { passive: true });
for (const event of ['touchstart', 'pointerdown', 'wheel']) {
  readerTrack.addEventListener(event, () => { jumpTarget = null; }, { passive: true });
}
new ResizeObserver(() => {
  if (openScreen === 'reader' && readerTrack.clientWidth) jumpTo(page);
}).observe(readerTrack);

$('prev-page').addEventListener('click', () => jumpTo(page - 1, true));
$('next-page').addEventListener('click', () => jumpTo(page + 1, true));
slider.addEventListener('input', () => jumpTo(slider.value));

function dismissContents(immediate = false) {
  if (!contents.open) return;
  clearTimeout(closeTimer);
  if (immediate || reducedMotion.matches) {
    contents.close();
    contents.classList.remove('closing');
  } else {
    contents.classList.add('closing');
    closeTimer = setTimeout(() => dismissContents(true), 170);
  }
}
$('open-contents').addEventListener('click', () => {
  contents.showModal();
  $('close-contents').focus();
});
$('close-contents').addEventListener('click', () => dismissContents());
contents.addEventListener('cancel', (event) => {
  event.preventDefault();
  dismissContents();
});
contents.addEventListener('click', (event) => {
  if (event.target !== contents) return;
  const rect = contents.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right) dismissContents();
});
pageGrid.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-page]');
  if (!button) return;
  jumpTo(button.dataset.page);
  dismissContents();
});
$('choose-chapter').addEventListener('click', () => {
  jumpTo(1);
  dismissContents();
});

document.addEventListener('keydown', (event) => {
  if (openScreen !== 'reader' || contents.open || event.target === slider || event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    jumpTo(page + (event.key === 'ArrowRight' ? 1 : -1), true);
  }
});

async function showComments(story) {
  const container = $('public-comments');
  try {
    const response = await fetch('/api/comments?story=' + encodeURIComponent(story.id));
    if (!response.ok) throw new Error();
    const comments = await response.json();
    if (detailing?.id !== story.id) return;
    container.replaceChildren();
    if (!comments.length) container.append(createText('p','Chưa có bình luận.'));
    for (const comment of comments) {
      const block = createText('article','');
      block.className = 'published-comment';
      block.append(createText('strong',comment.author),createText('p',comment.body));
      container.append(block);
    }
  } catch {
    if (detailing?.id === story.id) container.textContent = 'Chưa tải được bình luận.';
  }
}
$('comment-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!detailing) return;
  const form = event.currentTarget;
  const submit = form.querySelector('button');
  const note = $('comment-message');
  const story = detailing.id;
  submit.disabled = true;
  try {
    const data = { ...Object.fromEntries(new FormData(form)), story };
    const response = await fetch('/api/comments',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (detailing?.id !== story) return;
    form.reset();
    note.textContent = 'Đã gửi bình luận. Bình luận sẽ hiện sau khi được duyệt.';
  } catch (error) {
    if (detailing?.id === story) note.textContent = error.message;
  } finally { submit.disabled = false; }
});
let readerAccount;
function updateFollow(story) {
  const followed=Boolean(readerAccount?.following.includes(story.id));
  $('follow-story').textContent=followed ? 'Đang theo dõi' : 'Theo dõi truyện';
  $('follow-story').setAttribute('aria-pressed',String(followed));
}
const fetchReaderAccount = async () => {
  const res=await fetch('/api/reader/account');
  if (res.status===401) return null;
  if (!res.ok) throw new Error('Chưa tải được tủ truyện.');
  return res.json();
};
$('follow-story').addEventListener('click',async()=>{
  if (!detailing) return;
  const story=detailing;
  const button=$('follow-story');
  button.disabled=true;
  try {
    readerAccount=readerAccount || await fetchReaderAccount();
    if (!readerAccount) {
      try { sessionStorage.setItem('manga-follow-intent',story.id); } catch {}
      location.href='/dang-nhap/';
      return;
    }
    const follow=!readerAccount.following.includes(story.id);
    const res=await fetch('/api/reader/follows',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({story:story.id,follow})});
    if (!res.ok) throw new Error((await res.json()).error);
    readerAccount.following=readerAccount.following.filter(id=>id!==story.id);
    if (follow) readerAccount.following.push(story.id);
    if (detailing?.id===story.id) {
      updateFollow(story);
      $('follow-status').textContent=follow ? 'Đã thêm vào tủ truyện.' : 'Đã bỏ theo dõi.';
    }
  } catch(error) { if (detailing?.id===story.id) $('follow-status').textContent=error.message; }
  finally { button.disabled=false; }
});
function showStory(story) {
  const changed = detailing?.id !== story.id;
  detailing = story;
  $('story-title').textContent = story.title;
  $('story-summary').textContent = story.summary;
  const opening = firstChapter(story.id);
  const cover = $('story-cover');
  cover.src = opening.id === originalChapter.id ? pathFor(1,'preview') : chapterArt(opening.id,1);
  cover.alt = 'Bìa ' + story.title;
  const details = chapters.filter(c => c.story === story.id);
  const resume = [...details].reverse().find(c => savedPage(c.id) > 1) || opening;
  const last = savedPage(resume.id);
  $('detail-resume').href = chapterHref(resume.id);
  $('detail-resume').replaceChildren(document.createTextNode(last>1 ? `Đọc tiếp trang ${last}` : `Đọc tập ${resume.number}`));
  $('detail-resume').insertAdjacentHTML('beforeend',icon('right'));
  $('episode-list').replaceChildren(...details.map(c => {
    const item = createText('a','');
    item.className = 'episode';
    item.href = chapterHref(c.id,1);
    item.append(createText('strong',`Tập ${c.number} · ${c.title}`),createText('span',`${c.pages} trang`));
    return item;
  }));
  updateFollow(story);
  if (changed) {
    $('follow-status').textContent='';
    fetchReaderAccount().then(account=>{
      readerAccount=account;
      if (detailing?.id===story.id) updateFollow(story);
    }).catch(()=>{});
    $('comment-form').reset();
    $('comment-message').textContent = '';
    $('public-comments').replaceChildren();
    showComments(story);
  }
}

function route() {
  const hash = location.hash;
  const legacy = /^#doc(?:\/(\d+))?$/.exec(hash) || /^#p(\d+)$/.exec(hash);
  const read = /^#doc\/([a-z0-9-]+)(?:\/(\d+))?$/.exec(hash);
  let lastChapter;
  if (hash === '#doc') {
    try { lastChapter = localStorage.getItem('manga-last-chapter'); } catch {}
    if (lastChapter && lastChapter !== originalChapter.id && !catalogLoaded) return;
  }
  const reading = legacy ? chapters.find(c => c.id === lastChapter) || originalChapter : read ? chapters.find(c => c.id === read[1]) : null;
  const detail = /^#truyen(?:\/([a-z0-9-]+))?$/.exec(hash);
  const story = detail && stories.find(s => s.id === (detail[1] || originalStory.id));
  if (!catalogLoaded && (read && !reading || detail && !story)) return;
  const screen = reading ? 'reader' : hash === '#kho-truyen' || (detail && !story) || (read && !reading) ? 'library' : story ? 'detail' : 'home';
  const changed = screen !== openScreen;
  openScreen = screen;
  if (!reading) dismissContents(true);
  for (const id of ['home', 'library', 'detail', 'reader']) {
    $(id).hidden = id !== screen;
  }
  document.body.classList.toggle('reading', Boolean(reading));
  $('masthead').hidden = Boolean(reading);
  $('bottom-nav').hidden = Boolean(reading);
  document.querySelector('meta[name="theme-color"]').content = reading ? '#050505' : '#FFFFFF';
  for (const tab of document.querySelectorAll('[data-tab]')) {
    if (tab.dataset.tab === (screen === 'detail' ? 'library' : screen)) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  if (changed) {
    window.scrollTo(0, 0);
    $('main').focus({ preventScroll: true });
  }
  if (reading) {
    chapter = reading;
    initPages();
    jumpTo((legacy ? legacy[1] : read[2]) || savedPage());
  } else if (screen === 'detail') {
    showStory(story);
  } else if (screen === 'home') {
    updateCarousel();
  }
}

document.querySelector('.skip').addEventListener('click', (event) => {
  event.preventDefault();
  $('main').focus();
});
window.addEventListener('hashchange', route);
route();

fetch('/api/catalog').then(response => {
  if (!response.ok) throw new Error();
  return response.json();
}).then(data => {
  stories = data.stories;
  chapters = data.chapters;
  showCatalog();
}).catch(() => {}).finally(() => {
  catalogLoaded = true;
  route();
});
