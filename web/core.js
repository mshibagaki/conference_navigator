/* Pure data operations shared by the offline app and tests. No external services. */
(function (root) {
  'use strict';
  const FIELDS = new Set(['attention','planned','done','missed','preparation','start','end','focus','question','tier','prompt','defaultPrompt','goal']);
  const BOOL = new Set(['attention','planned','done','missed']);
  const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  const clone = x => JSON.parse(JSON.stringify(x));
  const canonical = x => JSON.stringify(x, function(k,v){return v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(key=>[key,v[key]])):v});
  const object = x => !!x && typeof x === 'object' && !Array.isArray(x);
  const safeKey = x => typeof x === 'string' && x.length > 0 && x.length < 200 && !['__proto__','constructor','prototype'].includes(x);
  const stampOK = x => object(x) && Number.isSafeInteger(x.at) && x.at >= 0 && Number.isSafeInteger(x.counter) && x.counter >= 0 && typeof x.actor === 'string' && x.actor.length < 240;
  const compare = (a,b) => a.at-b.at || a.counter-b.counter || a.actor.localeCompare(b.actor,'en');
  function minute(t) { if (!/^\d{2}:\d{2}$/.test(t||'')) return null; const [h,m]=t.split(':').map(Number); return h<24&&m<60?h*60+m:null; }
  function newState(id) { return {format:'conference-navigator-state',version:1,conferenceId:id,registers:{},operations:{}}; }
  function validateState(s,id) {
    if (!object(s) || s.format!=='conference-navigator-state' || s.version!==1 || s.conferenceId!==id) throw Error('この学会の対応JSONではありません');
    if (!object(s.registers)||!object(s.operations)) throw Error('JSONの保存形式が不正です');
    for (const [k,r] of Object.entries(s.registers)) {
      const i=k.indexOf(':'); const f=k.slice(0,i);
      if (!safeKey(k)||i<1||!FIELDS.has(f)||!stampOK(r?.stamp)||!Object.hasOwn(r,'value')) throw Error('設定の履歴が不正です');
      if (BOOL.has(f) ? typeof r.value!=='boolean' : typeof r.value!=='string') throw Error('設定値が不正です');
      if (['start','end'].includes(f)&&r.value!==''&&minute(r.value)===null) throw Error('時刻が不正です');
      if (f==='preparation'&&!['unread','overview','deep'].includes(r.value)) throw Error('予習状態が不正です');
    }
    for (const [k,o] of Object.entries(s.operations)) {
      if (!safeKey(k)||o?.id!==k||!safeKey(o.noteId)||!stampOK(o.stamp)||!['talk','free'].includes(o.kind)||!Array.isArray(o.parents)||o.parents.some(p=>!safeKey(p)||p===k)||typeof o.deleted!=='boolean') throw Error('メモの履歴が不正です');
      for (const f of ['text','tag','title','date','talkId']) if (typeof o[f]!=='string') throw Error('メモ本文が不正です');
    }
    // A malicious import must not hide all notes by introducing parent cycles.
    const visiting=new Set(),seen=new Set();
    function visit(k){if(visiting.has(k))throw Error('メモ履歴が循環しています');if(seen.has(k))return;visiting.add(k);const op=s.operations[k];if(op)for(const p of op.parents){if(s.operations[p]&&s.operations[p].noteId!==op.noteId)throw Error('メモの親子関係が不正です');visit(p)}visiting.delete(k);seen.add(k)}
    Object.keys(s.operations).forEach(visit);
    return s;
  }
  function engine(state,actor=uid(),now=()=>Date.now()) {
    let clock={at:0,counter:0};
    function observe(s){if(s.at>clock.at||(s.at===clock.at&&s.counter>clock.counter))clock={at:s.at,counter:s.counter}}
    for(const r of Object.values(state.registers))observe(r.stamp);
    for(const o of Object.values(state.operations))observe(o.stamp);
    function tick(){const at=Math.max(now(),clock.at);clock={at,counter:at===clock.at?clock.counter+1:0};return {...clock,actor}}
    function get(field,id,fallback=''){return state.registers[field+':'+id]?.value??fallback}
    function set(field,id,value){if(!FIELDS.has(field)||!safeKey(field+':'+id))throw Error('未知の設定');if(field==='preparation'&&!['unread','overview','deep'].includes(value))throw Error('予習状態が不正です');const key=field+':'+id;state.registers[key]={value,stamp:tick()};return value}
    function note(note,parents=[]){const op={id:uid(),noteId:note.noteId||uid(),kind:note.kind||'talk',talkId:note.talkId||'',date:note.date||'',title:note.title||'',text:note.text||'',tag:note.tag||'',deleted:!!note.deleted,parents:[...parents],stamp:tick()};state.operations[op.id]=op;return op}
    function merge(payload){
      const incoming=validateState(payload?.state||payload,state.conferenceId),candidate=clone(state);let changed=0;
      for(const [key,r] of Object.entries(incoming.registers)){
        const old=candidate.registers[key];
        if(!old||compare(r.stamp,old.stamp)>0){candidate.registers[key]=clone(r);changed++}
        else if(compare(r.stamp,old.stamp)===0&&JSON.stringify(r.value)!==JSON.stringify(old.value))throw Error('同じ操作に異なる値があります');
      }
      for(const [key,o] of Object.entries(incoming.operations)){
        const old=candidate.operations[key];
        if(old&&canonical(old)!==canonical(o))throw Error('同じメモ操作に異なる内容があります');
        if(!old){candidate.operations[key]=clone(o);changed++}
      }
      validateState(candidate,state.conferenceId); // Atomic: no mutation until all input passes.
      state.registers=candidate.registers;state.operations=candidate.operations;
      for(const r of Object.values(incoming.registers))observe(r.stamp);
      for(const o of Object.values(incoming.operations))observe(o.stamp);
      return changed;
    }
    return {state,get,set,note,merge};
  }
  function liveNotes(state,{kind,talkId}={}){
    const referenced=new Set(Object.values(state.operations).flatMap(o=>o.parents));
    const tips=Object.values(state.operations).filter(o=>!referenced.has(o.id)&&!o.deleted);
    const counts={};for(const o of tips)counts[o.noteId]=(counts[o.noteId]||0)+1;
    return tips.filter(o=>(!kind||o.kind===kind)&&(!talkId||o.talkId===talkId)).map(o=>({...o,conflict:counts[o.noteId]>1})).sort((a,b)=>compare(a.stamp,b.stamp));
  }
  function span(t,e){return {start:minute(e.get('start',t.id,t.start)),end:minute(e.get('end',t.id,t.end))}}
  function overlaps(a,b,e){if(a.date!==b.date)return 0;const x=span(a,e),y=span(b,e);return [x.start,x.end,y.start,y.end].some(v=>v===null)?0:Math.max(0,Math.min(x.end,y.end)-Math.max(x.start,y.start))}
  function interpolate(template,values){return String(template).replace(/\{\{([^{}]+)\}\}/g,(m,k)=>Object.hasOwn(values,k)?values[k]:m)}
  function escape(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
  function markdown(data,e,scope='all'){
    let out='# '+data.conference.name+' 聴講メモ\n';
    const rows=data.talks.filter(t=>scope==='all'||t.date===scope).sort((a,b)=>a.date.localeCompare(b.date)||(minute(e.get('start',a.id,a.start))??1440)-(minute(e.get('start',b.id,b.start))??1440));
    for(const t of rows){const notes=liveNotes(e.state,{kind:'talk',talkId:t.id}),missed=e.get('missed',t.id,false),prep=e.get('preparation',t.id,'unread');if(!notes.length&&!missed&&prep==='unread')continue;
      out+='\n## '+t.id+' '+t.title+'\n'+t.date+' '+e.get('start',t.id,t.start)+'–'+e.get('end',t.id,t.end||'未確認')+' / '+t.roomId+'\n';
      out+='著者：'+t.authors.map(a=>(a.presenting?'○':'')+a.name+(a.affiliation?'（'+a.affiliation+'）':'')).join('、')+'\n';
      if(t.source?.pdfPage)out+='要旨PDF p.'+t.source.pdfPage+(t.source.printedPage?' / 冊子 '+t.source.printedPage:'')+'\n';
      if(missed)out+='\n**聴講を見送り**\n';
      if(prep!=='unread')out+='\n予習：'+({overview:'概要確認',deep:'深掘り済み'})[prep]+'\n';
      const q=e.get('question',t.id,t.question||'');if(q)out+='\n質問案：'+q+'\n';
      for(const n of notes)out+='\n'+(n.conflict?'**競合版** ':'')+(n.tag?'**'+n.tag+'**\n':'')+n.text+'\n';
    }
    const free=liveNotes(e.state,{kind:'free'}).filter(n=>scope==='all'||n.date===scope);if(free.length)out+='\n## 自由メモ\n';
    for(const n of free)out+='\n### '+(n.title||'無題')+'\n'+(n.date||'日付なし')+'\n\n'+n.text+'\n';
    return out;
  }
  const api={uid,clone,minute,newState,validateState,engine,liveNotes,span,overlaps,interpolate,escape,markdown,compare};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCore=api;
})(globalThis);
