import { translate } from './language.js';

const app = document.querySelector('#app');
const logout = document.querySelector('#logout');
const languageToggle = document.querySelector('#language');
let language = localStorage.getItem('aadaya-language') === 'en' ? 'en' : 'kn';
const t = value => translate(value, language);
let screen = 'loading';
let officer = null;
const roleLabels = {intake:'ನಾಡಕಚೇರಿ ನಿರ್ವಾಹಕ',field:'ಕ್ಷೇತ್ರ ಅಧಿಕಾರಿ',decision:'ಉಪ ತಹಶೀಲ್ದಾರ್'};
const stages = ['ದಾಖಲೆ ಪರಿಶೀಲನೆ','ಕ್ಷೇತ್ರ ಪರಿಶೀಲನೆ','ಅಂತಿಮ ನಿರ್ಧಾರ'];
const statuses = {open:'ಬಾಕಿ',returned:'ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ',approved:'ಅನುಮೋದಿಸಲಾಗಿದೆ',rejected:'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ'};
const date = (value, includeTime = false) => new Intl.DateTimeFormat(language + '-IN', {
  dateStyle:'medium', ...(includeTime ? {timeStyle:'short'} : {}), timeZone:'Asia/Kolkata'
}).format(new Date(value));
const money = new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0});
const escape = value => String(value).replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
let cases = [];
let selected = '';
let filter = 'all';
let query = '';
const day = 86400000;
const needsAttention = record => record.status === 'open' && Date.parse(record.due) <= Date.now()+day;
const order = (a,b) => Number(b.status === 'open')-Number(a.status === 'open') || Date.parse(a.due)-Date.parse(b.due);

async function api(path,data) {
  const response = await fetch('/api/'+path,data === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(t(result.error)),{status:response.status});
  return result;
}
function login() {
  screen = 'login';
  logout.hidden = true;
  app.innerHTML = `<section class="card login"><p class="eyebrow">${t('ತುಮಕೂರು ತಾಲ್ಲೂಕು · ಮಾದರಿ')}</p><h1>${t('ಅಧಿಕಾರಿ ಲಾಗಿನ್')}</h1><p class="muted">${t('ಆದಾಯ ಪ್ರಮಾಣಪತ್ರ ಅರ್ಜಿಗಳ ಪರಿಶೀಲನೆ')}</p><form><label for="email">${t('ಇಮೇಲ್')}</label><input id="email" name="email" type="email" autocomplete="username" required><label for="password">${t('ಗುಪ್ತಪದ')}</label><input id="password" name="password" type="password" autocomplete="current-password" required><button>${t('ಲಾಗಿನ್ ಮಾಡಿ')}</button><p class="error" role="alert"></p></form></section>`;
  app.querySelector('form').addEventListener('submit',async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button');
    button.disabled = true;
    try { await api('login',Object.fromEntries(new FormData(form))); await load(); }
    catch (error) { form.querySelector('.error').textContent = error.message; button.disabled = false; }
  });
}
function visibleCases() {
  const term = query.trim().toLocaleLowerCase('kn');
  return cases.filter(record => (filter === 'all' || record.status === filter) &&
    [record.id,record.name,record.village,translate(record.name,'en'),translate(record.village,'en')].some(value => value.toLocaleLowerCase('kn').includes(term)));
}
function render() {
  screen = 'queue';
  logout.hidden = false;
  updateIdentity();
  app.innerHTML = `
    <p class="eyebrow">${t('ತುಮಕೂರು ತಾಲ್ಲೂಕು · ಮಾದರಿ ಕಾರ್ಯಮೇಜು')}</p><h1>${t('ಆದಾಯ ಪ್ರಮಾಣಪತ್ರ ಅರ್ಜಿಗಳು')}</h1>
    <div class="stats"><div class="stat"><span>${t('ಬಾಕಿ ಅರ್ಜಿಗಳು')}</span><b>${cases.filter(item=>item.status==='open').length}</b></div>
    <div class="stat attention"><span>${t('ತಕ್ಷಣ ಗಮನಿಸಿ')}</span><b>${cases.filter(needsAttention).length}</b></div>
    <div class="stat"><span>${t('ಹಿಂತಿರುಗಿಸಿದ ಅರ್ಜಿಗಳು')}</span><b>${cases.filter(item=>item.status==='returned').length}</b></div></div>
    <p id="notice" class="notice" role="status"></p>
    <div class="layout"><section class="card queue"><h2>${t('ಅರ್ಜಿ ಪಟ್ಟಿ')}</h2>
      <label for="query">${t('ಅರ್ಜಿ ಹುಡುಕಿ')}</label><input id="query" type="search" placeholder="${t('ಸಂಖ್ಯೆ, ಹೆಸರು ಅಥವಾ ಗ್ರಾಮ')}">
      <label for="filter">${t('ಸ್ಥಿತಿ')}</label><select id="filter"><option value="all">${t('ಎಲ್ಲಾ ಅರ್ಜಿಗಳು')}</option>${Object.entries(statuses).map(([key,label])=>`<option value="${key}">${t(label)}</option>`).join('')}</select>
      <div class="list" id="queue"></div></section><section class="card" id="detail" aria-label="${t('ಅರ್ಜಿ ವಿವರಗಳು')}"></section></div>`;
  const search = app.querySelector('#query');
  const status = app.querySelector('#filter');
  search.value = query;
  status.value = filter;
  search.addEventListener('input', () => { query = search.value; updateQueue(); });
  status.addEventListener('change', () => { filter = status.value; updateQueue(); });
  updateQueue();
}
function updateQueue() {
  const visible = visibleCases();
  if (!visible.some(record => record.id === selected)) selected = visible[0]?.id;
  const queue = app.querySelector('#queue');
  queue.innerHTML = visible.map(record => `
    <button class="case" aria-current="${record.id === selected}" data-id="${record.id}">
      <span class="case-top"><small>${record.id}</small><span class="pill ${needsAttention(record)?'urgent':''}">${needsAttention(record)?(Date.parse(record.due)<=Date.now()?t('ಗಡುವು ಮೀರಿದೆ'):t('ಗಡುವು ಹತ್ತಿರ')):t(statuses[record.status])}</span></span>
      <strong>${escape(t(record.name))}</strong><small>${escape(t(record.village))} · ${t(stages[record.stage])}</small>
    </button>`).join('') || `<p class="muted">${t('ಅರ್ಜಿಗಳು ಸಿಗಲಿಲ್ಲ.')}</p>`;
  queue.querySelectorAll('button').forEach(button => button.onclick = () => {
    selected = button.dataset.id;
    queue.querySelectorAll('button').forEach(item => item.setAttribute('aria-current',String(item === button)));
    showCase(visible.find(record => record.id === selected));
    app.querySelector('#case-heading').focus();
  });
  showCase(visible.find(record => record.id === selected));
}
function showCase(record) {
  const detail = app.querySelector('#detail');
  if (!record) { detail.innerHTML = `<p class="muted">${t('ತೋರಿಸಲು ಅರ್ಜಿ ಇಲ್ಲ.')}</p>`; return; }
  const buttons = !record.access.canAct ? [] : record.status === 'returned' ? [['resume',t('ಮತ್ತೆ ಸ್ವೀಕರಿಸಿ'),'']] : record.status !== 'open' ? [] :
    [...(record.stage < 2 ? [['next',t('ಮುಂದಿನ ಹಂತಕ್ಕೆ ಕಳುಹಿಸಿ'),'']] : [['approve',t('ಅನುಮೋದಿಸಿ'),''],['reject',t('ತಿರಸ್ಕರಿಸಿ'),'danger']]),['return',t('ಹಿಂತಿರುಗಿಸಿ'),'secondary']];
  detail.innerHTML = `
    <div class="spread"><p class="eyebrow">${record.id}</p><span class="pill">${t(statuses[record.status])}</span></div>
    <h2 id="case-heading" tabindex="-1">${escape(t(record.name))}</h2>
    ${officer && ['open','returned'].includes(record.status) ? `<p class="muted">${t('ಜವಾಬ್ದಾರಿ ಪಾತ್ರ')} · ${t(roleLabels[record.access.owner])}</p>` : ''}
    <ol class="stage-list">${stages.map((stage,index)=>`<li class="${index===record.stage?'current':index<record.stage?'done':''}" ${index===record.stage?'aria-current="step"':''}>${index+1}. ${t(stage)}</li>`).join('')}</ol>
    <dl class="facts"><div><dt>${t('ಗ್ರಾಮ')}</dt><dd>${escape(t(record.village))}</dd></div><div><dt>${t('ಆಂತರಿಕ ಗಡುವು')}</dt><dd>${date(record.due)}</dd></div>
    <div><dt>${t('ಘೋಷಿತ ವಾರ್ಷಿಕ ಆದಾಯ')}</dt><dd>${money.format(record.income)}</dd></div><div><dt>${t('ಆದಾಯದ ಮೂಲ')}</dt><dd>${escape(t(record.source))}</dd></div></dl>
    <div class="section"><h3>${t('ಲಗತ್ತುಗಳ ಪಟ್ಟಿ')}</h3><ul>${record.documents.map(item=>`<li>${escape(t(item.name))} · ${item.present?t('ಲಭ್ಯವಿದೆ'):t('ಲಭ್ಯವಿಲ್ಲ')}</li>`).join('')}</ul></div>
    ${record.access.canAssist?`<section class="assist"><h3>${t('ಪರಿಶೀಲನಾ ಸಹಾಯ')}</h3><button id="assist" class="secondary">${t('ಹಂತದ ಸಲಹೆ ಪಡೆಯಿರಿ')}</button><p id="suggestion" role="status"></p></section>`:''}
    ${buttons.length?`<form class="section"><label for="note">${t('ಕ್ರಮದ ಕಾರಣ ಅಥವಾ ಪರಿಶೀಲನಾ ಟಿಪ್ಪಣಿ')}</label><textarea id="note" required maxlength="1500"></textarea>
    <div class="actions">${buttons.map(([action,label,style])=>`<button name="action" value="${action}" class="${style}">${label}</button>`).join('')}</div><p class="error" role="alert"></p></form>`:''}
    <section class="section"><h3>${t('ಅರ್ಜಿಯ ಇತಿಹಾಸ')}</h3><ol class="timeline">${[...record.history].reverse().map(event=>`<li><strong>${escape(t(event.label))}</strong><br><small>${event.officer ? escape(t(event.officer))+' · ' : ''}${escape(t(event.role ? roleLabels[event.role] : event.actor))} · ${date(event.at,true)}</small><p>${escape(event.note)}</p></li>`).join('')}</ol></section>`;
  detail.querySelector('#assist')?.addEventListener('click',async event => {
    const button = event.currentTarget;
    const suggestion = detail.querySelector('#suggestion');
    button.disabled = true;
    suggestion.textContent = t('ಸಲಹೆ ಸಿದ್ಧಪಡಿಸಲಾಗುತ್ತಿದೆ…');
    try {
      const result = await api('cases/'+record.id+'/assist',{language});
      const prefix = {ai:t('AI ಸಲಹೆ. ಬಳಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ.'),checklist:t('ಪರಿಶೀಲನಾ ಪಟ್ಟಿ'),fallback:t('AI ಸದ್ಯ ಲಭ್ಯವಿಲ್ಲ. ಪರಿಶೀಲನಾ ಪಟ್ಟಿ')}[result.mode];
      suggestion.textContent = prefix + '\n' + result.text;
    } catch (error) { suggestion.textContent = error.message; }
    finally { button.disabled = false; }
  });
  detail.querySelector('form')?.addEventListener('submit',async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const controls = form.querySelectorAll('button');
    controls.forEach(button => button.disabled = true);
    try {
      const updated = await api('cases/'+record.id+'/action',{action:event.submitter.value,note:form.querySelector('textarea').value,version:record.version});
      cases = cases.map(item=>item.id===updated.id?updated:item).sort(order);
      render();
      app.querySelector('#notice').textContent = updated.id+' · '+t(updated.history.at(-1).label);
      app.querySelector('#case-heading')?.focus();
    } catch (error) {
      form.querySelector('.error').textContent = error.message;
      controls.forEach(button => button.disabled = false);
    }
  });
}
async function load() {
  const [session, records] = await Promise.all([api('session'),api('cases')]);
  officer = session.officer;
  cases = records.sort(order);
  render();
}
logout.onclick = async () => {
  try { await api('logout',{}); cases=[]; selected=''; filter='all'; query=''; officer=null; updateIdentity(); login(); }
  catch (error) { app.querySelector('#notice').textContent = error.message; }
};
function updateIdentity() {
  const badge = document.querySelector('#identity');
  badge.hidden = !officer;
  badge.textContent = officer ? t(officer.name)+' · '+t(roleLabels[officer.role]) : '';
}
function updateLanguage() {
  document.documentElement.lang = language;
  document.title = language === 'en' ? 'Aadaya | Application desk' : 'ಆದಾಯ | ಅರ್ಜಿ ಕಾರ್ಯಮೇಜು';
  document.querySelector('.brand strong').textContent = language === 'en' ? 'Aadaya' : 'ಆದಾಯ';
  document.querySelector('.brand small').textContent = t('ಅರ್ಜಿ ಕಾರ್ಯಮೇಜು');
  logout.textContent = t('ನಿರ್ಗಮಿಸಿ');
  updateIdentity();
  languageToggle.textContent = language === 'en' ? 'ಕನ್ನಡ' : 'English';
  languageToggle.lang = language === 'en' ? 'kn' : 'en';
}
languageToggle.onclick = () => {
  const note = app.querySelector('#note')?.value;
  const credentials = screen === 'login' ? new FormData(app.querySelector('form')) : null;
  language = language === 'en' ? 'kn' : 'en';
  localStorage.setItem('aadaya-language', language);
  updateLanguage();
  if (screen === 'queue') {
    render();
    const input = app.querySelector('#note');
    if (input && note !== undefined) input.value = note;
  }
  if (credentials) {
    login();
    app.querySelector('#email').value = credentials.get('email');
    app.querySelector('#password').value = credentials.get('password');
  }
};
updateLanguage();
load().catch(error => {
  if (error.status === 401) login();
  else app.textContent = error.message;
});
