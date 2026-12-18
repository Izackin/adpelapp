const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const prefs=require('../js/library-reading.js');
function storage(){let value='';return {getItem:()=>value,setItem:(_,v)=>{value=v;}};}
test('favorites, history and explicit page markers are account-scoped, bounded and contain no content',()=>{
 const s=storage();
 assert.equal(prefs.change(s,'u1','a',{favorite:true}),true);
 prefs.change(s,'u1','a',{opened:123,page:11,url:'private',title:'secret'});
 prefs.change(s,'u2','a',{favorite:false,opened:456,page:3});
 assert.deepEqual(prefs.item(s,'u1','a'),{owner:'u1',book:'a',favorite:true,opened:123,page:11});
 assert.equal(prefs.item(s,'u2','a').page,3);
 assert.equal(prefs.item(s,'u3','a').page,null);
 assert.doesNotMatch(s.getItem(),/secret|private|url|title/);
 assert.equal(prefs.change(s,'u1','a',{page:0}),false);
 assert.equal(prefs.change(s,'u1','a',{page:1.5}),false);
 assert.equal(prefs.change(null,'u1','a',{favorite:true}),false);
 for(let i=0;i<210;i++)prefs.change(s,'u1','id'+i,{favorite:true});
 assert.equal(JSON.parse(s.getItem()).length,200);
 s.setItem('', '[{"owner":"u1","book":"a","page":999999,"opened":-1,"favorite":false}]');
 assert.equal(prefs.records(s,'u1').length,0);
});
test('validates PDF path, page marker and preserves query parameters',()=>{
 assert.equal(prefs.pageNumber(' 32 '),32);
 for(const val of [0,null,undefined,'1e2','1.5',NaN,100001,true]) assert.equal(prefs.pageNumber(val),null);
 assert.equal(prefs.isPDF('https://example.test/books/test.PDF?token=abc#foo'),true);
 assert.equal(prefs.isPDF('https://example.test/book.docx?q=.pdf'),false);
 assert.equal(prefs.isPDF('javascript:alert(1).pdf'),false);
 assert.equal(prefs.pageURL('https://example.test/a.pdf?token=abc#view=fit',42),'https://example.test/a.pdf?token=abc#page=42');
 assert.equal(prefs.pageURL('https://example.test/a.docx',42),'https://example.test/a.docx');
});
test('only a bounded PDF byte stream is passed to the embedded reader',async()=>{
 const pdf=await prefs.verifiedPdf(new Response('%PDF-1.7\nfixture'));
 assert.equal(pdf.type,'application/pdf');
 assert.equal(await pdf.text(),'%PDF-1.7\nfixture');
 await assert.rejects(prefs.verifiedPdf(new Response('<html><script>bad</script></html>')),/não é PDF/);
 await assert.rejects(prefs.verifiedPdf(new Response('not found',{status:404})),/indisponível/);
 await assert.rejects(prefs.verifiedPdf(new Response('%PDF-1.7',{headers:{'content-length':String(prefs.MAX_BYTES+1)}})),/grande/);
 const oversized=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(prefs.MAX_BYTES+1));controller.close();}});
 await assert.rejects(prefs.verifiedPdf(new Response(oversized)),/grande/);
});
const source=fs.readFileSync(require.resolve('../js/library.js'),'utf8');
function harness(){
 const nodes={};let owner='u1',resolveQuery,readCalls=0;
 function node(){const set=new Set(['hidden']);return {value:'',textContent:'',innerHTML:'',style:{},children:[],classList:{add:x=>set.add(x),remove:x=>set.delete(x),contains:x=>set.has(x),toggle:(x,v)=>v?set.add(x):set.delete(x)},setAttribute(){},removeAttribute(){},replaceChildren(...v){this.children=v;},appendChild(v){this.children.push(v);},querySelector(){return {textContent:''};},focus(){}};}
 const document={getElementById:id=>nodes[id]||(nodes[id]=node()),createElement:node,querySelectorAll:()=>[],querySelector:()=>null,addEventListener(){},body:{style:{overflow:''}}};
 const local=storage();
 const context={window:{ADPELLibraryReading:prefs,localStorage:local,supabaseClient:{from(){readCalls++;const q={select:()=>q,eq:()=>q,single:()=>new Promise(r=>{resolveQuery=r;})};return q;}}},document,getCurrentUserInfo:()=>({isLoggedIn:!!owner,user:owner?{id:owner}:null}),safeNavigationUrl:v=>typeof v==='string'&&v.startsWith('https://')?v:'',safeImageUrl:v=>typeof v==='string'&&v.startsWith('https://')?v:'',escapeHtml:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),openModal(){},showToast(){},console:{error(){}},ADPEL:{fetch:{library:async()=>[{id:'a',title:'<Livro>',author:'Ana',category:'Fé',is_published:true,is_featured:true,file_url:'https://example.test/a.pdf',image:'javascript:alert(1)'},{id:'b',title:'Outro',is_published:true},{id:'unpublished',is_published:false}]}}};
 vm.createContext(context);vm.runInContext(source,context);
 return {context,nodes,local,setOwner:v=>owner=v,getReadCalls:()=>readCalls,resolveQuery:v=>resolveQuery(v)};
}
test('catalog only renders published books, safe covers/text, favorites filter and recent ordering',async()=>{
 const h=harness(),c=h.context;await c.loadLibraryData();
 assert.match(h.nodes['books-grid'].innerHTML,/&lt;Livro&gt;/);
 assert.doesNotMatch(h.nodes['books-grid'].innerHTML,/javascript:|unpublished/);
 assert.match(h.nodes['featured-books'].innerHTML,/&lt;Livro&gt;/);
 c.toggleLibraryFavorite('a');c.setLibraryFilter('favorites');
 assert.match(h.nodes['books-grid'].innerHTML,/&lt;Livro&gt;/);
 assert.doesNotMatch(h.nodes['books-grid'].innerHTML,/Outro/);
 prefs.change(h.local,'u1','b',{opened:10});
 prefs.change(h.local,'u1','a',{opened:20,page:12});
 c.setLibraryFilter('recent');
 assert.ok(h.nodes['books-grid'].innerHTML.indexOf('&lt;Livro&gt;')<h.nodes['books-grid'].innerHTML.indexOf('Outro'));
 c.setLibraryFilter('all');
 assert.match(h.nodes['library-recent-books'].innerHTML,/Página 12/);
 h.setOwner('u2');c.resetLibrarySession();await c.loadLibraryData();c.setLibraryFilter('favorites');
 assert.match(h.nodes['books-grid'].innerHTML,/ainda não tem favoritos/);
});
test('access guard, original link and stale file response on close/account switch',async()=>{
 const h=harness(),c=h.context;await c.loadLibraryData();
 await c.readBook('unpublished');assert.equal(h.getReadCalls(),0);
 await c.readBook('a');assert.equal(h.nodes['library-original-link'].href,'https://example.test/a.pdf');
 assert.equal(h.nodes['library-book-modal'].classList.contains('hidden'),false);
 c.closeLibraryBook();
 const pending=c.readBook('b');assert.equal(h.getReadCalls(),1);
 h.setOwner('u2');c.resetLibrarySession();h.resolveQuery({data:{file_url:'https://example.test/b.pdf'}});await pending;
 assert.equal(h.nodes['library-book-modal'].classList.contains('hidden'),true);
 assert.equal(h.nodes['library-book-title'].textContent,'');
 assert.equal(prefs.records(h.local,'u2').length,0);
});
