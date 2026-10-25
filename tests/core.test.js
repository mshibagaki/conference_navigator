const {test}=require('node:test');
const assert=require('node:assert/strict');
const C=require('../web/core');
const fixture=require('../examples/synthetic/conference.json');
function device(actor,time=1000){return C.engine(C.newState('synthetic-demo'),actor,()=>time)}
function send(a,b){return b.merge(JSON.parse(JSON.stringify(a.state)))}

test('add, remove, re-add and delayed old backup converge per flag',()=>{
  const a=device('a',1000),b=device('b',2000);a.set('planned','T001',true);const old=C.clone(a.state);send(a,b);b.set('planned','T001',false);send(b,a);assert.equal(a.get('planned','T001'),false);a.merge({exportedAt:'2999-01-01',state:old});assert.equal(a.get('planned','T001'),false);a.set('planned','T001',true);send(a,b);assert.equal(b.get('planned','T001'),true);assert.equal(b.get('attention','T001',false),false);
});
test('same-time offline operations resolve deterministically without file ordering',()=>{
  const a=device('actor-a'),b=device('actor-b');a.set('planned','T001',true);b.set('planned','T001',false);const sa=C.clone(a.state),sb=C.clone(b.state);a.merge(sb);b.merge(sa);assert.deepEqual(a.state,b.state);assert.equal(a.get('planned','T001'),false);
});
test('receiving a future operation makes a later local action newer despite clock skew',()=>{
  const a=device('a',50000),b=device('b',1);a.set('attention','T001',true);send(a,b);b.set('attention','T001',false);send(b,a);assert.equal(a.get('attention','T001'),false);
});
test('sequential note edits do not resurrect from old exports',()=>{
  const a=device('a'),b=device('b');const n=a.note({talkId:'T001',text:'first',tag:''});const old=C.clone(a.state);send(a,b);const edit=b.note({...n,text:'second',tag:'目的'},[n.id]);send(b,a);a.merge(old);assert.deepEqual(C.liveNotes(a.state).map(x=>x.text),['second']);assert.equal(C.liveNotes(a.state)[0].tag,'目的');assert.ok(a.state.operations[edit.id]);
});
test('offline concurrent edits preserve both branches and repeated exchange is bounded',()=>{
  const a=device('a'),b=device('b');const n=a.note({talkId:'T001',text:'original'});send(a,b);a.note({...n,text:'branch a'},[n.id]);b.note({...n,text:'branch b'},[n.id]);for(let i=0;i<4;i++){send(a,b);send(b,a)}assert.deepEqual(C.liveNotes(a.state).map(n=>n.text).sort(),['branch a','branch b']);assert.ok(C.liveNotes(a.state).every(n=>n.conflict));assert.equal(Object.keys(a.state.operations).length,3);assert.deepEqual(a.state,b.state);
});
test('deletion is causal and cannot be undone by a delayed old backup',()=>{
  const a=device('a'),b=device('b');const n=a.note({kind:'free',title:'synthetic',text:'memo',date:'2099-06-01'});const old=C.clone(a.state);send(a,b);b.note({...n,deleted:true},[n.id]);send(b,a);a.merge(old);assert.equal(C.liveNotes(a.state).length,0);
});
test('a concurrent edit survives deletion of the older branch',()=>{
  const a=device('a'),b=device('b');const n=a.note({talkId:'T001',text:'old'});send(a,b);a.note({...n,deleted:true},[n.id]);b.note({...n,text:'concurrent'},[n.id]);send(a,b);send(b,a);assert.deepEqual(C.liveNotes(a.state).map(x=>x.text),['concurrent']);
});
test('malformed and wrong-conference imports leave local state unchanged',()=>{
  const a=device('a');a.set('planned','T001',true);const before=C.clone(a.state),bad=C.clone(a.state);bad.conferenceId='another-event';assert.throws(()=>a.merge(bad));assert.deepEqual(a.state,before);bad.conferenceId='synthetic-demo';bad.registers['planned:T002']={value:'wrong',stamp:{at:99999,counter:0,actor:'x'}};assert.throws(()=>a.merge(bad));assert.deepEqual(a.state,before);
});
test('cycle injection and conflicting operation identities are rejected atomically',()=>{
  const a=device('a');const n=a.note({talkId:'T001',text:'safe'}),before=C.clone(a.state),bad=C.clone(a.state);bad.operations[n.id].parents=[n.id];assert.throws(()=>a.merge(bad));assert.deepEqual(a.state,before);bad.operations[n.id].parents=[];bad.operations[n.id].text='different';assert.throws(()=>a.merge(bad));assert.deepEqual(a.state,before);
});
test('nonadjacent and contained overlaps detected; unknown end does not create a fake overlap',()=>{
  const e=device('a'),a={...fixture.talks[0],start:'09:00',end:'10:00'},b={...fixture.talks[3],start:'09:15',end:'09:35'};assert.equal(C.overlaps(a,b,e),20);assert.equal(C.overlaps(a,{...b,date:'2099-06-02'},e),0);assert.equal(C.overlaps({...a,end:''},b,e),0);assert.equal(C.overlaps(a,{...b,start:'10:00',end:'10:20'},e),0);
});
test('Markdown includes all saved rough notes, full authors, tags, free notes and missed talks',()=>{
  const e=device('a');e.note({talkId:'T001',date:'2099-06-01',text:'rough\nsecond line'});e.note({talkId:'T001',date:'2099-06-01',tag:'Q&A',text:'question reply'});e.note({kind:'free',title:'free',text:'loose memo',date:'2099-06-02'});e.set('missed','T002',true);const md=C.markdown(fixture,e);for(const value of ['rough\nsecond line','question reply','研究者B（架空）','loose memo','聴講を見送り'])assert.ok(md.includes(value),value);assert.ok(!C.markdown(fixture,e,'2099-06-01').includes('loose memo'));
});
test('AI templates preserve unknown placeholders and escape user content for HTML',()=>{
  assert.equal(C.interpolate('{{演題番号}} {{ラフメモ}} {{unknown}}',{'演題番号':'T001','ラフメモ':'line1\nline2'}),'T001 line1\nline2 {{unknown}}');assert.equal(C.escape('<img src=x>'),'&lt;img src=x&gt;');assert.equal(C.minute('24:00'),null);assert.equal(C.minute('09:60'),null);
});
test('JSON object property reordering is not treated as a conflicting operation',()=>{
  const a=device('a'),b=device('b');a.note({talkId:'T001',text:'safe'});send(a,b);const reordered=C.clone(a.state);for(const key of Object.keys(reordered.operations))reordered.operations[key]=Object.fromEntries(Object.entries(reordered.operations[key]).reverse());assert.equal(b.merge(reordered),0);
});
test('preparation resets survive old imports without changing stars or plans',()=>{
  const a=C.engine(C.newState('prep-demo'),'a',()=>100),b=C.engine(C.newState('prep-demo'),'b',()=>100);
  a.set('preparation','T1','overview');const old=C.clone(a.state);b.merge(old);
  b.set('preparation','T1','unread');a.merge(b.state);a.merge(old);
  assert.equal(a.get('preparation','T1'),'unread');
  assert.equal(a.state.registers['attention:T1'],undefined);
  assert.equal(a.state.registers['planned:T1'],undefined);
  assert.throws(()=>a.set('preparation','T1','attended'),/予習状態/);
  const invalid=C.clone(a.state);invalid.registers['preparation:T1'].value='attended';
  assert.throws(()=>a.merge(invalid),/予習状態/);
});
