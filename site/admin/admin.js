'use strict';

const $ = (id) => document.getElementById(id);
let catalog;
let selectedDraft;
const text = (tag, value) => Object.assign(document.createElement(tag), { textContent:value });

async function request(path, method = 'GET', data) {
  const isFile = data instanceof File;
  const response = await fetch('/api/admin/' + path, {
    method,
    ...(data ? {headers:{'Content-Type':isFile ? 'application/octet-stream' : 'application/json'},body:isFile ? data : JSON.stringify(data)} : {}),
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path !== 'login') display(false);
    throw new Error(result.error);
  }
  return result;
}
function message(value, error = false) {
  $('admin-message').hidden = !value;
  $('admin-message').textContent = value || '';
  $('admin-message').classList.toggle('error', error);
}
function display(authorized) {
  $('login').hidden = authorized;
  $('dashboard').hidden = !authorized;
  $('logout').hidden = !authorized;
  if (!authorized) { selectedDraft = null; $('draft-panel').hidden = true; }
}
function action(handler) {
  return async (event) => {
    event.preventDefault();
    const button = event.submitter || (event.currentTarget.matches('button') ? event.currentTarget : null);
    if (button) button.disabled = true;
    message('');
    try { await handler(event); }
    catch (error) { message(error.message, true); }
    finally { if (button && button !== $('publish')) button.disabled = false; }
  };
}

function updateStoryFields() {
  const isNew = !$('story-select').value;
  $('new-story').hidden = !isNew;
  $('create-chapter').elements.storyTitle.required = isNew;
}
function showDraft(id, moveFocus = false) {
  selectedDraft = catalog.chapters.find((chapter) => chapter.id === id && !chapter.published);
  $('draft-panel').hidden = !selectedDraft;
  if (!selectedDraft) return;
  const d = selectedDraft;
  $('draft-heading').textContent = `Tập ${d.number} · ${d.title}`;
  $('draft-count').textContent = `Đã tải ${d.uploaded} / ${d.pages} trang`;
  $('publish').disabled = d.uploaded !== d.pages;
  $('start-page').max = d.pages;
  if (moveFocus) {
    $('upload').reset();
    $('start-page').focus();
  }
}
async function loadCatalog(preferredStory) {
  catalog = await request('catalog');
  const select = $('story-select');
  const old = preferredStory ?? (select.value || catalog.stories[0]?.id || '');
  select.replaceChildren(...catalog.stories.map(s => new Option(s.title,s.id)), new Option('Truyện mới',''));
  select.value = old;
  const releaseSelect=$('release-story');
  const previousStory=releaseSelect.value;
  releaseSelect.replaceChildren(...catalog.stories.map(s=>new Option(s.title,s.id)));
  if (catalog.stories.some(s=>s.id===previousStory)) releaseSelect.value=previousStory;
  updateStoryFields();
  const list = $('chapter-list');
  list.replaceChildren();
  for (const chapter of catalog.chapters) {
    const item = text('div','');
    item.className = 'chapter-item';
    const story = catalog.stories.find(s => s.id === chapter.story);
    item.append(text('strong',`Tập ${chapter.number} · ${chapter.title}`),text('small',story.title));
    item.append(text('small',chapter.published ? `Đã đăng · ${chapter.pages} trang` : `Bản nháp · ${chapter.uploaded} / ${chapter.pages} trang`));
    if (!chapter.published) {
      const edit = text('button','Mở bản nháp');
      edit.className = 'secondary';
      edit.addEventListener('click', () => showDraft(chapter.id,true));
      item.append(edit);
    }
    list.append(item);
  }
  if (selectedDraft) showDraft(selectedDraft.id);
}
$('story-select').addEventListener('change',updateStoryFields);
$('login').addEventListener('submit', action(async (e) => {
  const form = e.currentTarget;
  await request('login','POST',{password:form.elements.password.value});
  form.reset();
  display(true);
  await loadCatalog();
}));
$('logout').addEventListener('click', action(async () => {
  await request('logout','POST');
  display(false);
}));
$('create-chapter').addEventListener('submit', action(async (e) => {
  const form = e.currentTarget;
  const data = Object.fromEntries(new FormData(form));
  const reply = await request('chapters','POST',data);
  form.reset();
  await loadCatalog(data.story);
  showDraft(reply.id,true);
  message('Đã tạo bản nháp. Bạn có thể tải ảnh trang lên.');
}));
$('upload').addEventListener('submit', action(async (e) => {
  if (!selectedDraft) return;
  const form = e.currentTarget;
  const d = selectedDraft;
  const start = Number(form.elements.start.value);
  const files = Array.from(form.elements.files.files).sort((a,b) => a.name.localeCompare(b.name,undefined,{numeric:true}));
  if (start + files.length - 1 > d.pages) throw new Error('Số ảnh vượt quá số trang của tập.');
  $('publish').disabled = true;
  try {
    for (let i = 0; i < files.length; i++) {
      message(`Đang tải ảnh ${i + 1} / ${files.length}…`);
      await request(`chapters/${d.id}/pages/${start+i}`,'PUT',files[i]);
    }
    form.reset();
    message('Đã tải ảnh lên bản nháp.');
  } finally {
    await loadCatalog();
  }
}));
$('publish').addEventListener('click', action(async () => {
  await request(`chapters/${selectedDraft.id}/publish`,'POST');
  selectedDraft = null;
  $('draft-panel').hidden = true;
  await loadCatalog();
  message('Đã đăng tập. Tập mới đã xuất hiện trong kho truyện.');
}));

async function loadComments() {
  const selected = $('comment-filter').value;
  const comments = await request('comments?status='+selected);
  if ($('comment-filter').value !== selected) return;
  const queue = $('queue');
  queue.replaceChildren();
  if (!comments.length) queue.append(text('p','Chưa có bình luận trong mục này.'));
  for (const comment of comments) {
    const row = text('article','');
    row.className = 'queue-item';
    row.append(text('strong',comment.author),text('small',`${comment.title} · ${new Date(comment.created).toLocaleString('vi-VN')}`),text('p',comment.body));
    const actions = text('div','');
    actions.className = 'queue-actions';
    for (const [status,label] of [['approved','Duyệt'],['rejected','Từ chối'],['pending','Đưa về hàng chờ']]) {
      if (status === selected) continue;
      const button = text('button',label);
      button.className = status === 'approved' ? 'primary' : 'secondary';
      button.addEventListener('click',action(async () => {
        await request('comments/'+comment.id,'PATCH',{status});
        await loadComments();
        message('Đã cập nhật bình luận.');
      }));
      actions.append(button);
    }
    row.append(actions);
    queue.append(row);
  }
}
document.querySelectorAll('[data-view]').forEach((tab) => tab.addEventListener('click', () => {
  for (const item of document.querySelectorAll('[data-view]')) {
    $(item.dataset.view).hidden = item !== tab;
    if (item === tab) item.setAttribute('aria-current','page');
    else item.removeAttribute('aria-current');
  }
  if (tab.dataset.view === 'moderation') loadComments().catch((error) => message(error.message,true));
}));
$('comment-filter').addEventListener('change', () => loadComments().catch((error) => message(error.message,true)));
request('session').then(() => {
  display(true);
  return loadCatalog();
}).catch((error) => {
  display(false);
  if (error.message !== 'Cần đăng nhập quản trị.') message(error.message,true);
});

$('release-form').addEventListener('submit',action(async event=>{
  const form=event.currentTarget;
  const remove=event.submitter?.value==='remove';
  const release=remove ? null : new Date(form.elements.release.value).getTime();
  if (!remove && (!Number.isFinite(release) || release<=Date.now())) throw new Error('Chọn ngày giờ trong tương lai.');
  await request('upcoming','PUT',{story:form.elements.story.value,release});
  message(remove ? 'Đã gỡ lịch ra mắt.' : 'Đã lưu lịch ra mắt.');
}));
