import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';

let processUnderTest;
let base;
before(async () => {
  const reservation = net.createServer();
  await new Promise(resolve => reservation.listen(0,'127.0.0.1',resolve));
  const {port} = reservation.address();
  await new Promise(resolve => reservation.close(resolve));
  base = 'http://127.0.0.1:'+port;
  processUnderTest = spawn(process.execPath,['server.mjs'],{
    env:{...process.env,PORT:String(port),DB_PATH:':memory:',GROQ_API_KEY:'',SECURE_COOKIE:'0',DEMO_PASSWORD:'test-password'}
  });
  await Promise.race([
    once(processUnderTest.stdout,'data'),
    once(processUnderTest,'exit').then(([code]) => { throw new Error('Server exited: '+code); })
  ]);
});
after(async () => {
  if (processUnderTest?.exitCode === null) {
    const exited = once(processUnderTest,'exit');
    processUnderTest.kill();
    await exited;
  }
});
async function request(path, payload, cookie) {
  const headers = cookie ? {Cookie:cookie} : {};
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(base+'/api/'+path,{method:payload === undefined?'GET':'POST',headers,body:JSON.stringify(payload)});
}
async function login() {
  const response = await request('login',{email:'officer@aadaya.demo',password:'test-password'});
  assert.equal(response.status,200);
  return response.headers.get('set-cookie').split(';')[0];
}
const act = (cookie,id,action,version,note='ಪರಿಶೀಲಿಸಲಾಗಿದೆ') => request('cases/'+id+'/action',{action,version,note},cookie);

test('reports readiness without a session',async () => {
  const response = await fetch(base+'/healthz');
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{status:'ok'});
});

test('guards decisions, advances through three stages, records outcome, and rejects stale actions',async () => {
  assert.equal((await request('cases')).status,401);
  const cookie = await login();
  const id = 'INC-1045';
  assert.equal((await act(cookie,id,'approve',0)).status,400);
  assert.equal((await act(cookie,id,'next',0,' ')).status,400);
  for (const [version,action,status] of [[0,'next','open'],[1,'next','open'],[2,'approve','approved']]) {
    const response = await act(cookie,id,action,version);
    assert.equal(response.status,200);
    const record = await response.json();
    assert.equal(record.status,status);
    assert.equal(record.history.length,version+2);
    assert.equal(record.stage,Math.min(version+1,2));
    assert.equal(record.history.at(-1).note,'ಪರಿಶೀಲಿಸಲಾಗಿದೆ');
  }
  assert.equal((await act(cookie,id,'next',0)).status,409);
  assert.equal((await act(cookie,id,'return',3)).status,400);
});

test('returns and reopens a case, and keeps reviewer workspaces independent',async () => {
  const first = await login();
  const second = await login();
  const returned = await (await act(first,'INC-1043','return',0)).json();
  assert.equal(returned.status,'returned');
  assert.equal(returned.stage,1);
  const resumed = await (await act(first,'INC-1043','resume',1)).json();
  assert.equal(resumed.stage,0);
  assert.equal(resumed.status,'open');
  const records = await (await request('cases',undefined,second)).json();
  assert.equal(records.find(record=>record.id==='INC-1043').stage,1);
  const rejected = await (await act(first,'INC-1044','reject',0)).json();
  assert.equal(rejected.status,'rejected');
});

test('provides a checklist without AI configuration',async () => {
  const cookie = await login();
  for (const id of ['INC-1042','INC-1043','INC-1044']) {
    const response = await request('cases/'+id+'/assist',{},cookie);
    assert.equal(response.status,200);
    const suggestion = await response.json();
    assert.equal(suggestion.mode,'checklist');
    assert.ok(suggestion.text.length > 20);
  }
});

test('returns a checklist in the requested English locale',async () => {
  const cookie = await login();
  const response = await request('cases/INC-1043/assist',{language:'en'},cookie);
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(), {
    mode:'checklist',
    text:'Verify the declared annual income and its source in the field. Record the evidence and any differences.'
  });
});

async function roleLogin(role, workspaceCookie) {
  const response = await request('login',{email:role+'@aadaya.demo',password:'test-password'},workspaceCookie);
  assert.equal(response.status,200);
  const cookies = response.headers.getSetCookie().map(cookie => cookie.split(';')[0]);
  const workspace = cookies.find(cookie => cookie.startsWith('desk_workspace='));
  const identity = cookies.find(cookie => cookie.startsWith('desk_role='));
  return {workspace,identity,cookie:workspace+'; '+identity};
}

test('hands off one case across three officer sessions and records their identities',async () => {
  const id = 'INC-1045';
  const intake = await roleLogin('intake');
  const profile = await (await request('session',undefined,intake.cookie)).json();
  assert.equal(profile.officer.role,'intake');
  assert.equal((await act(intake.cookie,id,'approve',0)).status,403);
  const sent = await (await act(intake.cookie,id,'next',0)).json();
  assert.equal(sent.history.at(-1).officer,profile.officer.name);
  assert.equal(sent.history.at(-1).role,'intake');
  assert.equal(sent.access.canAct,false);
  assert.equal((await act(intake.cookie,id,'return',1)).status,403);
  assert.equal((await request('cases/'+id+'/assist',{},intake.cookie)).status,403);
  assert.equal((await request('logout',{},intake.cookie)).status,200);
  assert.equal((await request('cases',undefined,intake.cookie)).status,401);
  assert.equal((await request('cases',undefined,intake.workspace)).status,401);

  const field = await roleLogin('field',intake.workspace);
  assert.equal((await act(field.cookie,id,'approve',1)).status,403);
  assert.equal((await request('cases/'+id+'/assist',{},field.cookie)).status,200);
  assert.equal((await act(field.cookie,id,'next',0)).status,409);
  assert.equal((await act(field.cookie,id,'next',1)).status,200);
  assert.equal((await request('logout',{},field.cookie)).status,200);

  const decision = await roleLogin('decision',intake.workspace);
  const approved = await (await act(decision.cookie,id,'approve',2)).json();
  assert.equal(approved.status,'approved');
  assert.deepEqual(approved.history.slice(1).map(event=>event.role),['intake','field','decision']);
  assert.equal(new Set(approved.history.slice(1).map(event=>event.officer)).size,3);
  assert.equal((await request('cases/'+id+'/assist',{},decision.cookie)).status,403);
});

test('isolates role workspaces and reserves reopening for intake',async () => {
  const field = await roleLogin('field');
  const other = await roleLogin('intake');
  const id = 'INC-1043';
  assert.equal((await act(field.cookie,id,'return',0)).status,200);
  assert.equal((await act(field.cookie,id,'resume',1)).status,403);
  const mismatched = other.workspace+'; '+field.identity;
  assert.equal((await request('cases',undefined,mismatched)).status,401);
  const separateCases = await (await request('cases',undefined,other.cookie)).json();
  assert.equal(separateCases.find(record=>record.id===id).status,'open');
  const quick = await login();
  const quickCases = await (await request('cases',undefined,quick+'; '+field.workspace)).json();
  assert.equal(quickCases.find(record=>record.id===id).status,'open');
  const intake = await roleLogin('intake',field.workspace);
  const reopened = await (await act(intake.cookie,id,'resume',1)).json();
  assert.equal(reopened.status,'open');
  assert.equal(reopened.stage,0);
  assert.equal(reopened.history.at(-1).role,'intake');
});
