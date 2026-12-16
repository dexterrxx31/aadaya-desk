import http from 'node:http';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { assist } from './assist.mjs';
import { transition } from './workflow.mjs';

const db = new DatabaseSync(process.env.DB_PATH || 'desk.sqlite');
db.exec('CREATE TABLE IF NOT EXISTS cases (workspace TEXT, id TEXT, data TEXT, PRIMARY KEY (workspace,id))');
const secret = process.env.SESSION_SECRET || randomBytes(32).toString('hex');
const password = process.env.DEMO_PASSWORD || 'Aadaya-demo-2026';
const demoEmail = 'officer@aadaya.demo';
const officers = new Map([
  ['intake@aadaya.demo', {name:'ಆಶಾ ಎಂ.', role:'intake'}],
  ['field@aadaya.demo', {name:'ರವೀಶ್ ಕೆ.', role:'field'}],
  ['decision@aadaya.demo', {name:'ಮೀರಾ ಎಸ್.', role:'decision'}]
]);
const stageRoles = ['intake','field','decision'];
const allowedActions = {intake:['next','return','resume'], field:['next','return'], decision:['approve','reject','return']};
const roleSessions = new Map();
const names = ['ಲಕ್ಷ್ಮೀ ದೇವಿ', 'ಮಂಜುನಾಥ್ ಕೆ.', 'ಸವಿತಾ ಆರ್.', 'ರಮೇಶ್ ಬಿ.', 'ಗೀತಾ ಎಂ.'];
const villages = ['ಹೆಬ್ಬೂರು', 'ಗೂಳೂರು', 'ಊರ್ಡಿಗೆರೆ', 'ಬೆಳ್ಳಾವಿ', 'ಹೆಬ್ಬೂರು'];
const day = 86400000;
const readCase = db.prepare('SELECT data FROM cases WHERE workspace=? AND id=?');
const putCase = db.prepare('INSERT INTO cases VALUES (?, ?, ?) ON CONFLICT(workspace,id) DO UPDATE SET data=excluded.data');
const assets = new Map([['/', ['index.html','text/html']], ['/app.js',['app.js','text/javascript']], ['/language.js',['language.js','text/javascript']], ['/style.css',['style.css','text/css']]]);

function seed(workspace) {
  const now = Date.now();
  names.forEach((name, index) => {
    const id = 'INC-' + (1042 + index);
    const submitted = new Date(now - (4 - index) * day).toISOString();
    const record = {
      id, name, village: villages[index], submitted,
      due: new Date(now + (index - 1) * day).toISOString(),
      income: [78000, 120000, 96000, 150000, 62000][index],
      source: ['ಕೂಲಿ ಕೆಲಸ', 'ಕೃಷಿ', 'ಹೊಲಿಗೆ', 'ಖಾಸಗಿ ಉದ್ಯೋಗ', 'ಕೃಷಿ ಕೂಲಿ'][index],
      documents: [{name:'ಗುರುತಿನ ದಾಖಲೆ', present:true}, {name:'ಆದಾಯದ ಪುರಾವೆ', present:index !== 0}],
      stage: 0, status: 'open', version: 0,
      history: [{at:submitted, label:'ಅರ್ಜಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ', actor:'ನಾಡಕಚೇರಿ', note:'ಮಾದರಿ ಅರ್ಜಿ ದಾಖಲಿಸಲಾಗಿದೆ.'}]
    };
    if (index === 1 || index === 2) {
      record.stage = index;
      record.history.push({at:submitted,label:'ಕ್ಷೇತ್ರ ಪರಿಶೀಲನೆಗೆ ಕಳುಹಿಸಲಾಗಿದೆ',actor:'ನಾಡಕಚೇರಿ',note:'ಲಗತ್ತುಗಳು ಲಭ್ಯವಿವೆ.'});
      if (index === 2) record.history.push({at:submitted,label:'ಅಂತಿಮ ನಿರ್ಧಾರಕ್ಕೆ ಕಳುಹಿಸಲಾಗಿದೆ',actor:'ಕ್ಷೇತ್ರ ಅಧಿಕಾರಿ',note:'ಕ್ಷೇತ್ರ ಪರಿಶೀಲನೆಯಲ್ಲಿ ಘೋಷಿತ ಆದಾಯಕ್ಕೆ ಪುರಾವೆ ದೊರೆಯಿತು.'});
    }
    putCase.run(workspace,id,JSON.stringify(record));
  });
}
const sign = token => createHmac('sha256',secret).update(token).digest('hex');
function signedToken(req, name) {
  const cookie = req.headers.cookie?.match(new RegExp('(?:^|; *)'+name+'=([a-f0-9]{48})\\.([a-f0-9]{64})(?:;|$)'));
  if (!cookie || !timingSafeEqual(Buffer.from(cookie[2]),Buffer.from(sign(name === 'desk' ? cookie[1] : name+':'+cookie[1])))) return null;
  return cookie[1];
}
function signedCookie(name, token, options) {
  return name+'='+token+'.'+sign(name === 'desk' ? token : name+':'+token)+options;
}
function access(record, officer) {
  const owner = record.status === 'returned' ? 'intake' : stageRoles[record.stage];
  const ownsStage = !officer || officer.role === owner;
  return {...record, access:{owner, canAct:ownsStage, canAssist:ownsStage && record.status === 'open'}};
}
const json = (res,status,data,headers={}) => res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers}).end(JSON.stringify(data));
async function body(req) {
  let data = '';
  for await (const chunk of req) {
    data += chunk;
    if (Buffer.byteLength(data) > 16000) throw new Error('ವಿನಂತಿ ತುಂಬಾ ದೊಡ್ಡದಾಗಿದೆ.');
  }
  return JSON.parse(data);
}
const labels = {next:['ಕ್ಷೇತ್ರ ಪರಿಶೀಲನೆಗೆ ಕಳುಹಿಸಲಾಗಿದೆ','ಅಂತಿಮ ನಿರ್ಧಾರಕ್ಕೆ ಕಳುಹಿಸಲಾಗಿದೆ'],return:'ಹಿಂತಿರುಗಿಸಲಾಗಿದೆ',resume:'ಮತ್ತೆ ಸ್ವೀಕರಿಸಲಾಗಿದೆ',approve:'ಅನುಮೋದಿಸಲಾಗಿದೆ',reject:'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ'};
const actor = ['ನಾಡಕಚೇರಿ ನಿರ್ವಾಹಕ','ಕ್ಷೇತ್ರ ಅಧಿಕಾರಿ','ಉಪ ತಹಶೀಲ್ದಾರ್'];
http.createServer(async (req,res) => {
  const path = req.url.split('?')[0];
  const secure = process.env.SECURE_COOKIE === '1' ? '; Secure' : '';
  const cookieOptions = '; HttpOnly; SameSite=Strict; Path=/'+secure;
  try {
    if (req.method === 'GET' && path === '/healthz') {
      db.prepare('SELECT 1 FROM cases LIMIT 1').get();
      return json(res,200,{status:'ok'});
    }
    if (req.method === 'GET' && assets.has(path)) {
      const [file,type] = assets.get(path);
      const content = await readFile(new URL('./public/'+file,import.meta.url));
      return res.writeHead(200,{'Content-Type':type+'; charset=utf-8','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"}).end(content);
    }
    if (req.method === 'POST' && !req.headers['content-type']?.startsWith('application/json')) return json(res,415,{error:'JSON ಅಗತ್ಯವಿದೆ.'});
    const roleToken = signedToken(req,'desk_role');
    const roleWorkspace = signedToken(req,'desk_workspace');
    const roleSession = roleSessions.get(roleToken);
    const officer = roleSession && roleSession.workspace === roleWorkspace ? roleSession.officer : null;
    const quickWorkspace = signedToken(req,'desk');
    const workspace = officer ? roleWorkspace : quickWorkspace;
    const clearCookie = name => name+'='+cookieOptions+'; Max-Age=0';
    const forbidden = () => json(res,403,{error:'ಈ ಕ್ರಮಕ್ಕೆ ನಿಮ್ಮ ಪಾತ್ರಕ್ಕೆ ಅನುಮತಿ ಇಲ್ಲ.'});
    if (req.method === 'POST' && path === '/api/login') {
      const credentials = await body(req);
      const account = officers.get(credentials?.email);
      if ((!account && credentials?.email !== demoEmail) || credentials?.password !== password) {
        return json(res,401,{error:'ಲಾಗಿನ್ ವಿವರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.'});
      }
      if (officer) roleSessions.delete(roleToken);
      if (account) {
        const token = roleWorkspace || randomBytes(24).toString('hex');
        if (!roleWorkspace) seed(token);
        const sessionToken = randomBytes(24).toString('hex');
        roleSessions.set(sessionToken,{workspace:token,officer:account});
        return json(res,200,{}, {'Set-Cookie':[
          clearCookie('desk'), signedCookie('desk_workspace',token,cookieOptions),
          signedCookie('desk_role',sessionToken,cookieOptions)
        ]});
      }
      const token = quickWorkspace || randomBytes(24).toString('hex');
      if (!quickWorkspace) seed(token);
      return json(res,200,{}, {'Set-Cookie':[signedCookie('desk',token,cookieOptions),clearCookie('desk_role')]});
    }
    if (!workspace) return json(res,401,{error:'ಮೊದಲು ಲಾಗಿನ್ ಮಾಡಿ.'});
    if (req.method === 'POST' && path === '/api/logout') {
      if (officer) roleSessions.delete(roleToken);
      return json(res,200,{}, {'Set-Cookie':[clearCookie('desk'),clearCookie('desk_role')]});
    }
    if (req.method === 'GET' && path === '/api/session') return json(res,200,{officer});
    if (req.method === 'GET' && path === '/api/cases') {
      return json(res,200,db.prepare('SELECT data FROM cases WHERE workspace=?').all(workspace).map(row => access(JSON.parse(row.data),officer)));
    }
    const match = path.match(/^\/api\/cases\/(INC-\d+)\/(action|assist)$/);
    if (req.method !== 'POST' || !match) return json(res,404,{error:'ಪುಟ ಲಭ್ಯವಿಲ್ಲ.'});
    const input = await body(req);
    const row = readCase.get(workspace,match[1]);
    if (!row) return json(res,404,{error:'ಅರ್ಜಿ ಸಿಗಲಿಲ್ಲ.'});
    const record = JSON.parse(row.data);
    const {canAct, canAssist} = access(record,officer).access;
    if (match[2] === 'assist') {
      if (officer && !canAssist) return forbidden();
      return json(res,200,await assist(record,input?.language));
    }
    if (officer && (!canAct || !allowedActions[officer.role].includes(input?.action))) return forbidden();
    if (record.version !== input?.version) return json(res,409,{error:'ಅರ್ಜಿ ಬದಲಾಗಿದೆ. ಪುಟವನ್ನು ಮರುಲೋಡ್ ಮಾಡಿ.'});
    let next;
    try { next = transition(record,input.action,input.note); }
    catch (error) { return json(res,400,{error:error.message}); }
    const label = input.action === 'next' ? labels.next[record.stage] : labels[input.action];
    const event = {at:new Date().toISOString(),label,actor:actor[input.action === 'resume' ? 0 : record.stage],note:input.note.trim()};
    if (officer) Object.assign(event,{officer:officer.name,role:officer.role});
    const updated = {...record,...next,version:record.version+1,history:[...record.history,event]};
    putCase.run(workspace,record.id,JSON.stringify(updated));
    return json(res,200,access(updated,officer));
  } catch (error) {
    if (!(error instanceof SyntaxError)) console.error(error);
    return json(res,error instanceof SyntaxError ? 400 : 500,{error:'ವಿನಂತಿಯನ್ನು ಪೂರ್ಣಗೊಳಿಸಲಾಗಲಿಲ್ಲ.'});
  }
}).listen(Number(process.env.PORT || 3000),'0.0.0.0',() => console.log('Aadaya Desk listening'));
