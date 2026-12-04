'use strict';
const $ = (id) => document.getElementById(id);
let email;

async function request(path,method='GET',data) {
  const response = await fetch('/api/reader/'+path,{
    method, ...(data ? {headers:{'Content-Type':'application/json'},body:JSON.stringify(data)} : {}),
  });
  if (response.status === 401 && path === 'account') return null;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}
function feedback(id,value) { $(id).textContent=value; }
function entry(primary, secondary, href) {
  const block=document.createElement(href ? 'a' : 'div');
  block.className='account-entry';
  if (href) block.href=href;
  const title=document.createElement('strong');
  const caption=document.createElement('small');
  title.textContent=primary;
  caption.textContent=secondary;
  block.append(title,caption);
  return block;
}
const noEntries = (text) => Object.assign(document.createElement('p'),{textContent:text});

async function renderAccount() {
  const account=await request('account');
  $('account').hidden=!account;
  $('login').hidden=Boolean(account);
  if (!account) return;
  $('account-email').textContent=account.email;
  $('upcoming').checked=account.upcomingEnabled;
  let pending;
  try { pending=sessionStorage.getItem('manga-follow-intent'); } catch {}
  if (pending) {
    await request('follows','PUT',{story:pending,follow:true});
    try { sessionStorage.removeItem('manga-follow-intent'); } catch {}
    location.href = pending==='dead-came-ashore' ? '/#truyen' : '/#truyen/'+pending;
    return;
  }
  const updates=account.updates.map(c=>entry(`Tập ${c.number} · ${c.title}`,c.story_title,c.id==='tap-1' ? '/#doc/1' : '/#doc/'+c.id+'/1'));
  $('updates').replaceChildren(...(updates.length ? updates : [noEntries('Bạn chưa theo dõi truyện nào.')]));
  const releases=account.upcoming.map(c=>entry(c.title,new Intl.DateTimeFormat('vi-VN',{dateStyle:'medium',timeStyle:'short'}).format(c.release)));
  $('upcoming-list').replaceChildren(...(releases.length ? releases : [noEntries(account.upcomingEnabled ? 'Chưa có lịch ra mắt.' : 'Bạn đã tắt hiển thị lịch ra mắt.')]));
}
function handle(form,operation) {
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=form.querySelector('button');
    button.disabled=true;
    feedback('login-status','');
    try { await operation(); }
    catch(error) { feedback('login-status',error.message); }
    finally { button.disabled=false; }
  });
}
handle($('email-form'),async()=>{
  email=$('email-form').elements.email.value.trim();
  await request('code','POST',{email});
  $('email-form').hidden=true;
  $('code-form').hidden=false;
  $('destination').textContent='Nhập mã 8 chữ số đã gửi đến '+email;
  $('code-form').elements.code.focus();
});
handle($('code-form'),async()=>{
  await request('verify','POST',{email,code:$('code-form').elements.code.value});
  $('code-form').reset();
  await renderAccount();
});
$('email-again').addEventListener('click',()=>{
  $('code-form').hidden=true;
  $('email-form').hidden=false;
  feedback('login-status','');
  $('email-form').elements.email.focus();
});
$('sign-out').addEventListener('click',async()=>{
  try { await request('logout','POST'); location.reload(); }
  catch(error) { feedback('account-status',error.message); }
});
$('upcoming').addEventListener('change',async()=>{
  const toggle=$('upcoming');
  toggle.disabled=true;
  try { await request('account','PATCH',{upcoming:toggle.checked}); await renderAccount(); }
  catch(error) { toggle.checked=!toggle.checked; feedback('account-status',error.message); }
  finally { toggle.disabled=false; }
});
renderAccount().catch(error=>feedback($('login').hidden ? 'account-status' : 'login-status',error.message));
