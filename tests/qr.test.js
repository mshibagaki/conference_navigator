/* QR encoder checks against published reference values (ISO/IEC 18004 tables and the
   widely used "HELLO WORLD" 1-M error correction example), plus structural checks. */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const Q=require('../web/qr.js'),I=Q._internal;

test('Reed-Solomon remainder matches the HELLO WORLD 1-M reference codewords',()=>{
  const data=[32,91,11,120,209,114,220,77,67,64,236,17,236,17,236,17];
  assert.deepEqual(I.rsRemainder(data,I.rsDivisor(10)),[196,35,39,119,235,215,231,226,93,23]);
});
test('alphanumeric mode reproduces the HELLO WORLD 1-M reference data codewords',()=>{
  const cw=I.codewords({alnum:true,text:'HELLO WORLD'},1,'M');
  assert.deepEqual(cw,[32,91,11,120,209,114,220,77,67,64,236,17,236,17,236,17,196,35,39,119,235,215,231,226,93,23]);
  assert.equal(Q.encode('HELLO WORLD').mode,'alphanumeric');assert.equal(Q.encode('hello').mode,'byte');
});
test('format and version information match the standard tables',()=>{
  const f=(e,m)=>I.formatBits(e,m).toString(2).padStart(15,'0');
  assert.equal(f('L',0),'111011111000100');assert.equal(f('L',7),'110100101110110');
  assert.equal(f('M',0),'101010000010010');assert.equal(f('M',5),'100000011001110');
  assert.equal(I.versionBits(7).toString(2).padStart(18,'0'),'000111110010010100');
  assert.equal(I.versionBits(40).toString(2).padStart(18,'0'),'101000110001101001');
});
test('byte-mode capacities and alignment positions match the standard tables',()=>{
  const cap=[[1,'L',17],[1,'M',14],[10,'L',271],[10,'M',213],[20,'L',858],[40,'L',2953],[40,'M',2331]];
  for(const [v,e,n] of cap)assert.equal(Q.byteCapacity(v,e),n,'v'+v+'-'+e);
  for(const [v,e,n] of [[1,'L',25],[1,'M',20],[10,'L',395],[10,'M',311],[25,'L',1853],[40,'L',4296],[40,'M',3391]])assert.equal(Q.alnumCapacity(v,e),n,'alnum v'+v+'-'+e);
  assert.deepEqual(I.alignment(1),[]);assert.deepEqual(I.alignment(2),[6,18]);assert.deepEqual(I.alignment(7),[6,22,38]);
  assert.deepEqual(I.alignment(32),[6,34,60,86,112,138]);assert.deepEqual(I.alignment(40),[6,30,58,86,114,142,170]);
});
test('encoded symbols carry finder, timing and dark modules and readable format bits',()=>{
  for(const text of ['cn2.short','CN2:SHORT','CN2:'+'A$%'.repeat(400)]){
    const q=Q.encode(text),m=q.modules,n=q.size,cap=q.mode==='alphanumeric'?Q.alnumCapacity:Q.byteCapacity;
    assert.equal(n,q.version*4+17);assert.ok(cap(q.version,'L')>=text.length);assert.ok(q.version===1||cap(q.version-1,'L')<text.length);
    for(const [x,y] of [[0,0],[n-7,0],[0,n-7]]){assert.ok(m[y][x]&&m[y+6][x+6]&&m[y+3][x+3]);assert.ok(!m[y+1][x+1])}
    for(let i=8;i<n-8;i++){assert.equal(m[6][i],i%2===0);assert.equal(m[i][6],i%2===0)}
    assert.ok(m[n-8][8]);
    // Both copies of the format information decode to the chosen level and mask.
    let a=0,b=0;for(let i=0;i<=5;i++)a|=m[i][8]<<i;a|=m[7][8]<<6|m[8][8]<<7|m[8][7]<<8;for(let i=9;i<15;i++)a|=m[8][14-i]<<i;
    for(let i=0;i<8;i++)b|=m[8][n-1-i]<<i;for(let i=8;i<15;i++)b|=m[n-15+i][8]<<i;
    assert.equal(a,I.formatBits('L',q.mask));assert.equal(b,a);
  }
});
test('too long text is refused instead of producing a broken symbol; SVG escapes its label',()=>{
  assert.throws(()=>Q.encode('x'.repeat(3000)),/入りきりません/);
  assert.throws(()=>Q.encode('x'.repeat(500),{maxVersion:5}),/入りきりません/);
  const s=Q.svg(Q.encode('CN2:A'),'<label>');assert.ok(s.startsWith('<svg'));assert.ok(!s.includes('<label>'));
});
