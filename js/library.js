// Biblioteca pública: catálogo publicado, acervo local e leitura voluntária.
const bookUrls = Object.create(null);
let libraryCatalog = [];
let libraryOwner = null;
let libraryRequest = 0;
let libraryLoading = false;
let libraryFilter = 'all';
let libraryBook = null;

function librarySearchText(value) {
  return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
}
function librarySession() {
  const info = getCurrentUserInfo();
  return info.isLoggedIn && info.user ? info.user.id : null;
}
function libraryStorage() { try { return window.localStorage; } catch (_) { return null; } }
function libraryPreferences() { return window.ADPELLibraryReading; }
function libraryEntry(id) { return libraryPreferences().item(libraryStorage(),libraryOwner,String(id)); }
function libraryById(id) { return libraryCatalog.find(b=>String(b.id)===String(id)); }
function libraryActiveBook(state) { return !!state && libraryBook===state && librarySession()===state.owner && libraryOwner===state.owner; }
function cacheBookUrl(id, url) {
  const safeUrl = safeNavigationUrl(url);
  if (id && safeUrl && libraryOwner && libraryOwner===librarySession() && libraryById(id)) bookUrls[id] = safeUrl;
}
function clearLibraryUrls() { Object.keys(bookUrls).forEach(key => delete bookUrls[key]); }
function setLibraryFilter(filter) {
  if (!['all','recent','favorites'].includes(filter)) return;
  libraryFilter=filter;
  document.querySelectorAll('[data-library-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.libraryFilter===filter)));
  filterLibraryCatalog();
}
function filterLibraryCatalog() {
  if (libraryLoading || !libraryOwner || libraryOwner !== librarySession()) return;
  const search = librarySearchText((document.getElementById('library-search') || {}).value);
  const category = (document.getElementById('library-category') || {}).value || '';
  let rows = libraryCatalog.filter(book => (!category || librarySearchText(book.category) === category) &&
    (!search || librarySearchText([book.title,book.author,book.category].join(' ')).includes(search)));
  const local = new Map(libraryPreferences().records(libraryStorage(),libraryOwner).map(r=>[r.book,r]));
  const recent=books=>books.filter(b=>local.get(String(b.id))?.opened).sort((a,b)=>local.get(String(b.id)).opened-local.get(String(a.id)).opened);
  if (libraryFilter==='favorites') rows=rows.filter(b=>local.get(String(b.id))?.favorite);
  if (libraryFilter==='recent') rows=recent(rows);
  const count = document.getElementById('library-count');
  if (count) count.textContent = rows.length + (rows.length === 1 ? ' livro' : ' livros');
  const showShelves = libraryFilter==='all'&&!search&&!category;
  const recentBooks=showShelves?recent(rows).slice(0,8):[];
  const featured=showShelves?rows.filter(b=>b.is_featured).slice(0,12):[];
  const recentSection=document.getElementById('library-recent-section');
  const featuredSection=document.getElementById('library-featured-section');
  if(recentSection) recentSection.classList.toggle('hidden',!recentBooks.length);
  if(featuredSection) featuredSection.classList.toggle('hidden',!featured.length);
  const recentContainer=document.getElementById('library-recent-books');
  if(recentContainer) recentContainer.innerHTML=recentBooks.map(b=>libraryCard(b,'recent')).join('');
  renderFeaturedBooks(featured);
  const heading=document.getElementById('library-grid-title');
  if(heading) heading.textContent=libraryFilter==='favorites'?'Meus favoritos':libraryFilter==='recent'?'Leituras recentes':search||category?'Resultados':'Explore o acervo';
  renderBooksGrid(rows, Boolean(search || category));
  document.getElementById('library-shelves')?.classList.remove('hidden');
}
function renderLibraryCategories() {
  const select = document.getElementById('library-category');
  if (!select) return;
  const previous = select.value, categories = new Map();
  libraryCatalog.forEach(book => {
    const label = String(book.category || '').trim(), key = librarySearchText(label);
    if (key && !categories.has(key)) categories.set(key,label);
  });
  const all = document.createElement('option');
  all.value = ''; all.textContent = 'Todas as categorias';
  select.replaceChildren(all);
  Array.from(categories.entries()).sort((a,b)=>a[1].localeCompare(b[1],'pt-BR')).forEach(([key,label])=>{
    const option = document.createElement('option');
    option.value = key; option.textContent = label; select.appendChild(option);
  });
  select.value = categories.has(previous) ? previous : '';
}
function resetLibrarySession() {
  ++libraryRequest;
  closeLibraryBook({restoreFocus:false});
  clearLibraryUrls();libraryCatalog=[];libraryOwner=null;libraryLoading=false;libraryFilter='all';
  document.getElementById('library-shelves')?.classList.add('hidden');
  ['books-grid','featured-books','library-recent-books'].forEach(id=>document.getElementById(id)?.replaceChildren());
  const search=document.getElementById('library-search');if(search)search.value='';
  const loading=document.getElementById('library-loading');if(loading)loading.classList.add('hidden');
  const count=document.getElementById('library-count');if(count)count.textContent='';
  renderLibraryCategories();
  document.querySelectorAll('[data-library-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.libraryFilter==='all')));
}
async function loadLibraryData() {
  const owner = librarySession();
  if (owner !== libraryOwner) { resetLibrarySession(); libraryOwner=owner; }
  const request=++libraryRequest;
  const loading = document.getElementById('library-loading');
  const grid = document.getElementById('books-grid');
  const count = document.getElementById('library-count');
  libraryLoading = true;
  clearLibraryUrls();
  document.getElementById('library-shelves')?.classList.add('hidden');
  if (grid) grid.replaceChildren();
  if (count) count.textContent = '';
  if (!owner) { libraryLoading=false; return; }
  if (loading) { loading.textContent='Carregando biblioteca…'; loading.classList.remove('hidden'); }
  try {
    const library = await ADPEL.fetch.library({published:true,strict:true});
    if (request !== libraryRequest || owner !== librarySession()) return;
    libraryCatalog = (library || []).filter(b => b.is_published);
    libraryLoading = false;
    renderLibraryCategories();
    filterLibraryCatalog();
    if (loading) loading.classList.add('hidden');
  } catch (e) {
    console.error(e);
    if (request === libraryRequest && owner === librarySession()) {
      libraryCatalog=[]; libraryLoading=false;
      if (loading) {
        loading.textContent='Não foi possível carregar a biblioteca.';
        const retry=document.createElement('button');retry.type='button';retry.className='learning-secondary';retry.textContent='Tentar novamente';retry.onclick=loadLibraryData;loading.appendChild(retry);
      }
    }
  }
}
function libraryCover(book) {
  const url=safeImageUrl(book.image);
  return '<span class="library-cover-fallback"><i class="fas fa-book" aria-hidden="true"></i><strong>'+escapeHtml(book.title||'Livro')+'</strong><span>'+escapeHtml(book.author||'')+'</span></span>'+
    (url?'<img src="'+escapeHtml(url)+'" alt="" loading="lazy" decoding="async" onerror="this.hidden=true">':'');
}
function libraryCard(book, variant='grid') {
  const id=escapeHtml(String(book.id||''));
  const title=escapeHtml(book.title||'Livro');
  const entry=libraryEntry(book.id);
  const favoriteLabel=entry.favorite?'Remover dos favoritos':'Adicionar aos favoritos';
  return '<article class="library-book-card library-'+variant+'-card" data-library-card="'+id+'">'+
    '<button type="button" class="library-book-open" data-book-id="'+id+'" onclick="readBook(this.dataset.bookId)">'+
      '<span class="library-book-cover">'+libraryCover(book)+'</span>'+
      '<span class="library-book-meta"><strong>'+title+'</strong><span class="library-book-author">'+escapeHtml(book.author||'Autor não informado')+'</span>'+
      (book.category?'<span class="library-book-category">'+escapeHtml(book.category)+'</span>':'')+
      (variant==='recent'&&entry.page?'<span class="library-book-page"><i class="fas fa-bookmark" aria-hidden="true"></i> Página '+entry.page+'</span>':'')+
      '<span class="library-book-action">'+(variant==='recent'?'Continuar':'Ver livro')+' <i class="fas fa-arrow-right" aria-hidden="true"></i></span></span></button>'+
    '<button type="button" class="library-favorite '+(entry.favorite?'is-favorite':'')+'" data-book-id="'+id+'" onclick="toggleLibraryFavorite(this.dataset.bookId,this)" aria-pressed="'+entry.favorite+'" aria-label="'+favoriteLabel+': '+title+'"><i class="'+(entry.favorite?'fas':'far')+' fa-heart" aria-hidden="true"></i></button></article>';
}
function renderFeaturedBooks(books) {
  const container = document.getElementById('featured-books');
  if(container)container.innerHTML=(books||[]).map(b=>libraryCard(b,'featured')).join('');
}
function renderBooksGrid(books, filtered) {
  const container = document.getElementById('books-grid');
  if (!container) return;
  if (!books || books.length===0) {
    const message=filtered?'Nenhum livro encontrado.':libraryFilter==='favorites'?'Você ainda não tem favoritos.':libraryFilter==='recent'?'Você ainda não abriu nenhum livro.':'Nenhum livro disponível.';
    const detail=filtered?'Experimente outro termo ou categoria.':libraryFilter==='favorites'?'Toque no coração de um livro para adicioná-lo.':libraryFilter==='recent'?'Suas leituras aparecem aqui depois de abrir um arquivo.':'Os materiais publicados aparecerão aqui.';
    container.innerHTML='<div class="course-empty-panel"><i class="fas fa-book-open" aria-hidden="true"></i><h3>'+message+'</h3><p>'+detail+'</p></div>';
    return;
  }
  container.innerHTML=books.map(b=>libraryCard(b)).join('');
}
function toggleLibraryFavorite(id, opener) {
  if (!libraryOwner || libraryOwner!==librarySession() || libraryLoading || !libraryById(id)) return;
  const entry=libraryEntry(id);
  if (!libraryPreferences().change(libraryStorage(),libraryOwner,String(id),{favorite:!entry.favorite})) {
    showToast('Não foi possível salvar o favorito neste dispositivo.','warning');return;
  }
  const variant=opener?.closest('article')?.className;
  filterLibraryCatalog();
  if(opener) {
    const target=Array.from(document.querySelectorAll('#library .library-favorite')).find(b=>b.dataset.bookId===String(id)&&b.closest('article')?.className===variant);
    (target||document.querySelector('[data-library-filter][aria-pressed="true"]'))?.focus({preventScroll:true});
  }
  if(libraryActiveBook(libraryBook)&&String(libraryBook.book.id)===String(id)) updateLibraryFavoriteButton(libraryBook);
}
function updateLibraryFavoriteButton(state) {
  const favorite=libraryEntry(state.book.id).favorite;
  const button=document.getElementById('library-detail-favorite');
  if (!button) return;
  button.setAttribute('aria-pressed',String(favorite));
  button.classList.toggle('is-favorite',favorite);
  button.querySelector('span').textContent=favorite?'Remover dos favoritos':'Favoritar';
}
function toggleOpenBookFavorite() {
  if(libraryActiveBook(libraryBook))toggleLibraryFavorite(libraryBook.book.id);
}
function libraryStatus(id,message) {
  const el=document.getElementById(id);
  if(el){el.textContent=message;el.classList.toggle('hidden',!message);}
}
function refreshLibraryBookLinks(state) {
  if(!libraryActiveBook(state)||!state.url)return;
  const entry=libraryEntry(state.book.id);
  const pdf=libraryPreferences().isPDF(state.url);
  const link=pdf?libraryPreferences().pageURL(state.url,entry.page):state.url;
  for(const id of ['library-original-link','library-reader-external']){
    const el=document.getElementById(id);
    if(el){el.href=link;el.onclick=event=>{if(!libraryActiveBook(state)){event.preventDefault();return;}markLibraryOpened(state);};}
  }
  const original=document.getElementById('library-original-link');
  const read=document.getElementById('library-book-read');
  original?.classList.remove('hidden');read?.classList.toggle('hidden',!pdf);
  const resume=document.getElementById('library-book-resume');
  if(resume){resume.textContent=pdf&&entry.page?'Marcador na página '+entry.page:'';resume.classList.toggle('hidden',!pdf||!entry.page);}
  const label=document.getElementById('library-read-label');
  if(label)label.textContent=entry.page?'Ler da página '+entry.page:'Ler PDF';
}
async function readBook(id) {
  const owner=librarySession();
  if(!owner){openModal('login-modal');return;}
  const book=libraryById(id);
  if(libraryLoading||owner!==libraryOwner||!book||!book.is_published)return;
  const opener=document.activeElement;
  closeLibraryBook({restoreFocus:false});
  const state={owner,book,opener,url:null,controller:null,objectUrl:null,preview:0,previousOverflow:document.body.style.overflow};
  libraryBook=state;
  const modal=document.getElementById('library-book-modal');
  if(!modal){libraryBook=null;return;}
  document.getElementById('library-book-title').textContent=book.title||'Livro';
  document.getElementById('library-book-author').textContent=book.author||'Autor não informado';
  document.getElementById('library-book-category').textContent=book.category||'';
  document.getElementById('library-book-description').textContent=book.description||'Sem descrição disponível.';
  document.getElementById('library-book-cover').innerHTML=libraryCover(book);
  document.getElementById('library-book-details').classList.remove('hidden');
  document.getElementById('library-pdf-reader').classList.add('hidden');
  ['library-book-read','library-original-link','library-book-resume'].forEach(key=>document.getElementById(key)?.classList.add('hidden'));
  updateLibraryFavoriteButton(state);
  libraryStatus('library-book-status','Carregando arquivo…');
  modal.classList.remove('hidden');
  document.body.style.overflow='hidden';
  document.getElementById('library-book-close')?.focus({preventScroll:true});
  try {
    let url=safeNavigationUrl(book.file_url)||bookUrls[id];
    if(!url) {
      const {data,error}=await window.supabaseClient.from('library_books').select('file_url').eq('id',id).eq('is_published',true).single();
      if(error)throw error;
      url=safeNavigationUrl(data?.file_url);
    }
    if(!libraryActiveBook(state))return;
    if(!url){libraryStatus('library-book-status','Este livro não possui arquivo disponível para leitura.');return;}
    state.url=url;cacheBookUrl(id,url);
    libraryStatus('library-book-status','');refreshLibraryBookLinks(state);
  } catch(e) {
    if(!libraryActiveBook(state))return;
    console.error('Erro ao abrir livro:',e);
    libraryStatus('library-book-status','Não foi possível localizar o arquivo. Feche o livro e tente novamente.');
  }
}
function markLibraryOpened(state) {
  if(!libraryActiveBook(state))return;
  libraryPreferences().change(libraryStorage(),state.owner,String(state.book.id),{opened:Date.now()});
}
function clearLibraryPreview(state) {
  if(!state)return;
  ++state.preview;
  state.controller?.abort();state.controller=null;
  const frame=document.getElementById('library-reader-frame');
  if(frame){frame.replaceChildren();frame.classList.add('hidden');}
  if(state.objectUrl){URL.revokeObjectURL(state.objectUrl);state.objectUrl=null;}
}
async function startLibraryReading() {
  const state=libraryBook;
  if(!libraryActiveBook(state)||!state.url||!libraryPreferences().isPDF(state.url))return;
  clearLibraryPreview(state);const preview=state.preview;
  markLibraryOpened(state);
  const page=libraryEntry(state.book.id).page||1;
  document.getElementById('library-page-number').value=String(page);
  libraryStatus('library-page-feedback','Informe a página em que parou. O marcador fica neste dispositivo.');
  document.getElementById('library-book-details').classList.add('hidden');
  document.getElementById('library-pdf-reader').classList.remove('hidden');
  refreshLibraryBookLinks(state);
  document.getElementById('library-pdf-reader').querySelector('button')?.focus({preventScroll:true});
  const active=()=>libraryActiveBook(state)&&state.preview===preview;
  if(navigator.pdfViewerEnabled===false){
    libraryStatus('library-reader-status','Seu navegador não exibe PDFs dentro do app. Use Abrir original; você pode marcar a página aqui.');return;
  }
  libraryStatus('library-reader-status','Carregando PDF…');
  const controller=new AbortController();state.controller=controller;
  const timer=setTimeout(()=>controller.abort(),18000);
  try {
    const response=await fetch(state.url,{signal:controller.signal,credentials:'omit',cache:'no-store'});
    const blob=await libraryPreferences().verifiedPdf(response);
    if(!active())return;
    state.objectUrl=URL.createObjectURL(blob);
    const frame=document.getElementById('library-reader-frame');
    const iframe=document.createElement('iframe');iframe.title='PDF: '+(state.book.title||'Livro');iframe.referrerPolicy='no-referrer';
    iframe.src=state.objectUrl+'#page='+page;
    frame.replaceChildren(iframe);frame.classList.remove('hidden');
    libraryStatus('library-reader-status','Se o PDF não aparecer, use Abrir original.');
  } catch(e) {
    if(active())libraryStatus('library-reader-status','Prévia indisponível neste navegador ou conexão. Use Abrir original para ler o arquivo.');
  } finally { clearTimeout(timer);if(state.controller===controller)state.controller=null; }
}
function saveLibraryPage() {
  const state=libraryBook;
  if(!libraryActiveBook(state)||!state.url||!libraryPreferences().isPDF(state.url))return;
  const page=libraryPreferences().pageNumber(document.getElementById('library-page-number').value);
  if(!page){libraryStatus('library-page-feedback','Informe um número de página válido.');return;}
  if(!libraryPreferences().change(libraryStorage(),state.owner,String(state.book.id),{page,opened:Date.now()})){
    libraryStatus('library-page-feedback','Não foi possível salvar a página neste dispositivo.');return;
  }
  libraryStatus('library-page-feedback','Página '+page+' marcada neste dispositivo.');
  refreshLibraryBookLinks(state);
}
function showLibraryBookDetails() {
  const state=libraryBook;
  if(!libraryActiveBook(state))return;
  clearLibraryPreview(state);
  document.getElementById('library-pdf-reader').classList.add('hidden');
  document.getElementById('library-book-details').classList.remove('hidden');
  refreshLibraryBookLinks(state);
  document.getElementById('library-book-read')?.focus({preventScroll:true});
}
function closeLibraryBook(options={}) {
  const state=libraryBook;
  if(!state)return;
  libraryBook=null;clearLibraryPreview(state);
  const modal=document.getElementById('library-book-modal');modal?.classList.add('hidden');
  for(const key of ['library-original-link','library-reader-external']){
    const link=document.getElementById(key);if(link){link.removeAttribute('href');link.onclick=null;}
  }
  document.getElementById('library-book-cover')?.replaceChildren();
  ['library-book-title','library-book-author','library-book-description','library-book-category','library-book-resume'].forEach(key=>{
    const el=document.getElementById(key);if(el)el.textContent='';
  });
  document.body.style.overflow=state.previousOverflow;
  if(options.restoreFocus!==false&&librarySession()===state.owner&&libraryOwner===state.owner){
    const id=String(state.book.id),variant=state.opener?.closest('article')?.className;
    filterLibraryCatalog();
    const target=Array.from(document.querySelectorAll('#library .library-book-open')).find(b=>b.dataset.bookId===id&&b.closest('article')?.className===variant);
    (target||document.getElementById('library-search'))?.focus({preventScroll:true});
  }
}
document.addEventListener('keydown',event=>{
  if(event.key!=='Tab'||!libraryActiveBook(libraryBook))return;
  const modal=document.getElementById('library-book-modal');
  if(!modal||modal.classList.contains('hidden'))return;
  const items=Array.from(modal.querySelectorAll('button:not([disabled]),a[href],input:not([disabled]),iframe')).filter(el=>el.getClientRects().length);
  const first=items[0],last=items.at(-1);
  if(!first)return;
  if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
});
Object.assign(window,{cacheBookUrl,readBook,loadLibraryData,renderFeaturedBooks,renderBooksGrid,setLibraryFilter,toggleLibraryFavorite,toggleOpenBookFavorite,startLibraryReading,saveLibraryPage,showLibraryBookDetails,closeLibraryBook,resetLibrarySession});
