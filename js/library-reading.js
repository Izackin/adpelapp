/* Local presentation preferences only. No URLs, book contents or authorization. */
(function (global) {
  'use strict';
  const KEY = 'adpel_library_reading_v1';
  const LIMIT = 200;
  const MAX_PAGE = 100000;
  const MAX_BYTES = 20 * 1024 * 1024;
  function validId(value) { return typeof value === 'string' && value.length > 0 && value.length <= 128; }
  function pageNumber(value) {
    if (typeof value === 'string' && !/^\d+$/.test(value.trim())) return null;
    if (typeof value !== 'number' && typeof value !== 'string') return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n >= 1 && n <= MAX_PAGE ? n : null;
  }
  function read(storage) {
    try {
      const data = JSON.parse(storage.getItem(KEY) || '[]');
      if (!Array.isArray(data)) return [];
      const seen = new Set();
      return data.filter(r => r && validId(r.owner) && validId(r.book)).map(r => ({
        owner:r.owner, book:r.book, favorite:r.favorite === true,
        opened:Number.isSafeInteger(r.opened) && r.opened > 0 ? r.opened : 0, page:pageNumber(r.page)
      })).filter(r => {
        const key = JSON.stringify([r.owner,r.book]);
        if (seen.has(key)) return false;
        seen.add(key); return r.favorite || r.opened || r.page;
      }).slice(0,LIMIT);
    } catch (_) { return []; }
  }
  function records(storage, owner) { return validId(owner) ? read(storage).filter(r=>r.owner===owner) : []; }
  function item(storage, owner, book) {
    return records(storage,owner).find(r=>r.book===book) || {owner,book,favorite:false,opened:0,page:null};
  }
  function change(storage, owner, book, update) {
    if (!validId(owner) || !validId(book)) return false;
    const prior=item(storage,owner,book);
    const next={...prior};
    if (typeof update.favorite === 'boolean') next.favorite=update.favorite;
    if (Number.isSafeInteger(update.opened) && update.opened>0) next.opened=update.opened;
    if ('page' in update) { const page=pageNumber(update.page); if (!page) return false; next.page=page; }
    const others=read(storage).filter(r=>r.owner!==owner||r.book!==book);
    const rows=(next.favorite||next.opened||next.page?[next,...others]:others).slice(0,LIMIT);
    try { storage.setItem(KEY,JSON.stringify(rows)); return true; } catch (_) { return false; }
  }
  function isPDF(url) {
    try { const parsed=new URL(url, 'https://adpel.invalid'); return ['https:','http:'].includes(parsed.protocol) && /\.pdf$/i.test(parsed.pathname); }
    catch (_) { return false; }
  }
  function pageURL(url, page) {
    if (!isPDF(url)||!pageNumber(page)) return url;
    const split=url.split('#');
    return split[0]+'#page='+pageNumber(page);
  }
  // Only locally render verified PDF bytes, never navigate an iframe to book-supplied HTML.
  async function verifiedPdf(response) {
    if (!response.ok) throw new Error('PDF indisponível');
    const size=Number(response.headers.get('content-length'));
    if (size > MAX_BYTES) { try { await response.body?.cancel(); } catch (_) {} throw new Error('Arquivo muito grande para o leitor'); }
    if (!response.body?.getReader) throw new Error('Leitor indisponível');
    const reader=response.body.getReader();
    const chunks=[]; let length=0;
    try {
      for (;;) {
        const {done,value}=await reader.read();
        if (done) break;
        length+=value.byteLength;
        if (length>MAX_BYTES) throw new Error('Arquivo muito grande para o leitor');
        chunks.push(value);
      }
    } catch (e) { try { await reader.cancel(); } catch (_) {} throw e; }
    finally { reader.releaseLock(); }
    const blob=new Blob(chunks,{type:'application/pdf'});
    const signature=new Uint8Array(await blob.slice(0,5).arrayBuffer());
    if (signature.length!==5||String.fromCharCode(...signature)!=='%PDF-') throw new Error('Arquivo não é PDF');
    return blob;
  }
  const api={pageNumber,records,item,change,isPDF,pageURL,verifiedPdf,MAX_BYTES};
  if (typeof module!=='undefined'&&module.exports) module.exports=api;
  if (global) global.ADPELLibraryReading=api;
})(typeof window!=='undefined'?window:null);
