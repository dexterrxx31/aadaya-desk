import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assist } from './assist.mjs';
import { checklist } from './workflow.mjs';

process.env.GROQ_API_KEY = 'fake-key';
delete process.env.GROQ_MODEL;

const record = {
  stage: 0,
  name: 'Fictional applicant',
  income: 78000,
  source: 'ಕೂಲಿ ಕೆಲಸ',
  documents: [{name:'ಆದಾಯದ ಪುರಾವೆ',present:false}],
  history: [{note:'ಮಾದರಿ ಅರ್ಜಿ'}]
};

test('requests stage-specific Kannada advice from Groq using case evidence',async context => {
  const provider = context.mock.method(globalThis,'fetch',async () => Response.json({
    choices:[{message:{content:'ಆದಾಯದ ಪುರಾವೆ ಕೇಳಿ.'}}]
  }));
  const stagePrompts = [/missing attachments/,/field verification questions/,/Summarize the field verification note/];
  for (let stage = 0; stage < stagePrompts.length; stage++) {
    assert.deepEqual(await assist({...record,stage}),{mode:'ai',text:'ಆದಾಯದ ಪುರಾವೆ ಕೇಳಿ.'});
    const [url,options] = provider.mock.calls[stage].arguments;
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(options.headers.Authorization,'Bearer fake-key');
    const payload = JSON.parse(options.body);
    assert.equal(payload.model,'openai/gpt-oss-120b');
    assert.match(payload.messages[0].content,stagePrompts[stage]);
    assert.match(payload.messages[0].content,/never recommend approval or rejection/);
    assert.deepEqual(JSON.parse(payload.messages[1].content),{
      declaredAnnualIncomeInr:record.income,source:record.source,documents:record.documents,notes:['ಮಾದರಿ ಅರ್ಜಿ']
    });
  }
});

test('falls back to the checklist when Groq fails or returns no advice',async context => {
  const provider = context.mock.method(globalThis,'fetch',async () => new Response(null,{status:429}));
  const expected = {mode:'fallback',text:checklist(record)};
  assert.deepEqual(await assist(record),expected);
  provider.mock.mockImplementation(async () => Response.json({choices:[]}));
  assert.deepEqual(await assist(record),expected);
});
