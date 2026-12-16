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
