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
  // Handoff code: the selection registers (not notes or free text) packed into a short, pasteable string.
  // Stamps are kept exactly, so importing is an ordinary merge: newer operations win on both devices.
  // Layout (bytes, then base64url after "cn1."): format, conference hash(4), actor segments, actors, ids,
  // registers sorted by stamp with delta-coded times, checksum(4). Talk IDs are literal so older HTML copies still match.
  const HANDOFF_FIELDS=['attention','planned','done','missed','preparation','tier'];
  const HANDOFF_VALUES={preparation:['unread','overview','deep'],tier:['S','A','B','C','']};
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const B64='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  function utf8(s){const out=[],e=encodeURIComponent(String(s));for(let i=0;i<e.length;i++){if(e[i]==='%'){out.push(parseInt(e.slice(i+1,i+3),16));i+=2}else out.push(e.charCodeAt(i))}return out}
  function fromUtf8(bytes){return decodeURIComponent(bytes.map(b=>'%'+b.toString(16).padStart(2,'0')).join(''))}
  function fnv(bytes){let h=0x811c9dc5;for(const b of bytes){h^=b;h=Math.imul(h,0x01000193)>>>0}return h>>>0}
  function b64(bytes){let s='';for(let i=0;i<bytes.length;i+=3){const n=bytes[i]<<16|(bytes[i+1]??0)<<8|(bytes[i+2]??0),k=Math.min(3,bytes.length-i);for(let j=0;j<=k;j++)s+=B64[n>>>(18-6*j)&63]}return s}
  function unb64(s){const out=[];let acc=0,bits=0;for(const c of s){const v=B64.indexOf(c);if(v<0)throw Error('bad');acc=(acc<<6|v)&0xffffff;bits+=6;if(bits>=8){bits-=8;out.push(acc>>>bits&255)}}return out}
  function handoffRegisters(state){
    return Object.entries(state.registers).map(([key,r])=>{const i=key.indexOf(':'),field=key.slice(0,i),id=key.slice(i+1);const values=HANDOFF_VALUES[field];
      const code=!HANDOFF_FIELDS.includes(field)?-1:values?values.indexOf(r.value):typeof r.value==='boolean'?Number(r.value):-1;return {key,field,id,value:r.value,stamp:r.stamp,code}})
      .filter(r=>r.code>=0).sort((a,b)=>compare(a.stamp,b.stamp)||a.key.localeCompare(b.key,'en'));
  }
  function encodeHandoff(state){
    const regs=handoffRegisters(state),out=[1],u32=n=>out.push(n>>>24&255,n>>>16&255,n>>>8&255,n&255);
    const varint=n=>{while(n>=128){out.push(n%128|128);n=Math.floor(n/128)}out.push(n)},str=s=>{const b=utf8(s);varint(b.length);out.push(...b)};
    u32(fnv(utf8(state.conferenceId)));
    const actors=[...new Set(regs.map(r=>r.stamp.actor))],segs=[...new Set(actors.flatMap(a=>a.split('.')))],ids=[...new Set(regs.map(r=>r.id))];
    varint(segs.length);for(const s of segs){if(UUID.test(s)){out.push(0);for(const h of s.replace(/-/g,'').match(/../g))out.push(parseInt(h,16))}else{out.push(1);str(s)}}
    varint(actors.length);for(const a of actors){const parts=a.split('.');varint(parts.length);parts.forEach(p=>varint(segs.indexOf(p)))}
    varint(ids.length);ids.forEach(str);
    varint(regs.length);let prev=regs[0]?.stamp.at||0;varint(prev);
    for(const r of regs){varint(ids.indexOf(r.id));out.push(HANDOFF_FIELDS.indexOf(r.field)*8+r.code);varint(r.stamp.at-prev);prev=r.stamp.at;varint(r.stamp.counter);varint(actors.indexOf(r.stamp.actor))}
    u32(fnv(out));return 'cn1.'+b64(out);
  }
  function decodeHandoff(text,conferenceId){
    const m=String(text||'').replace(/\s+/g,'').match(/cn1\.([A-Za-z0-9_-]+)/);if(!m)throw Error('コードの形式が違います。cn1. で始まる文字列を貼り付けてください');
    let bytes;try{bytes=unb64(m[1])}catch(e){throw Error('コードに使えない文字が含まれています')}
    const broken=()=>Error('コードが途中で切れているか、壊れています。もう一度コピーしてください');
    if(bytes.length<9)throw broken();const body=bytes.slice(0,-4),sum=bytes.slice(-4).reduce((a,b)=>a*256+b,0);if(fnv(body)!==sum)throw broken();
    let p=0;const byte=()=>{if(p>=body.length)throw broken();return body[p++]};
    const u32=()=>((byte()*256+byte())*256+byte())*256+byte();
    const varint=()=>{let n=0,mul=1,b;do{b=byte();n+=(b&127)*mul;mul*=128;if(mul>2**56)throw broken()}while(b&128);return n};
    const str=()=>{const n=varint();if(n>200)throw broken();const b=[];for(let i=0;i<n;i++)b.push(byte());try{return fromUtf8(b)}catch(e){throw broken()}};
    const index=(list)=>{const i=varint();if(i>=list.length)throw broken();return list[i]};
    if(byte()!==1)throw Error('このアプリより新しい形式のコードです。新しい版のHTMLで取り込んでください');
    if(u32()!==fnv(utf8(conferenceId)))throw Error('この学会のコードではありません');
    const segs=[];for(let n=varint();n>0;n--){if(byte()===0){const h=[];for(let i=0;i<16;i++)h.push(byte().toString(16).padStart(2,'0'));const x=h.join('');segs.push(x.slice(0,8)+'-'+x.slice(8,12)+'-'+x.slice(12,16)+'-'+x.slice(16,20)+'-'+x.slice(20))}else segs.push(str())}
    const actors=[];for(let n=varint();n>0;n--){const parts=[];for(let k=varint();k>0;k--)parts.push(index(segs));actors.push(parts.join('.'))}
    const ids=[];for(let n=varint();n>0;n--)ids.push(str());
    const state=newState(conferenceId);let count=varint(),at=varint();
    for(;count>0;count--){const id=index(ids),fv=byte(),field=HANDOFF_FIELDS[fv>>3],code=fv&7;if(!field)throw broken();
      const values=HANDOFF_VALUES[field],value=values?values[code]:code===1;if(values?value===undefined:code>1)throw broken();
      at+=varint();const counter=varint(),actor=index(actors);if(!Number.isSafeInteger(at))throw broken();
      state.registers[field+':'+id]={value,stamp:{at,counter,actor}}}
    if(p!==body.length)throw broken();
    return validateState(state,conferenceId);
  }
  // What a handoff import would change here: newer incoming operations apply; older ones are ignored.
  function previewHandoff(current,incoming){
    const apply=[];let older=0;
    for(const [key,r] of Object.entries(incoming.registers)){const old=current.registers[key],i=key.indexOf(':');
      if(old&&compare(r.stamp,old.stamp)<=0){older++;continue}
      apply.push({key,field:key.slice(0,i),id:key.slice(i+1),from:old?.value,to:r.value,changes:!old||old.value!==r.value})}
    return {apply,older};
  }
  const api={uid,clone,minute,newState,validateState,engine,liveNotes,span,overlaps,interpolate,escape,markdown,compare,encodeHandoff,decodeHandoff,previewHandoff,handoffRegisters,HANDOFF_FIELDS};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CNCore=api;
})(globalThis);
