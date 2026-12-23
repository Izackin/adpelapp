(function(){
  'use strict';
  const root=document.getElementById('portal-feed');
  if(!root) return;
  async function load(){
    try{
      const res=await fetch('/portal-feed.json',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(6000)});
      if(!res.ok) return;
      const entries=await res.json();
      if(!Array.isArray(entries)) return;
      const fragment=document.createDocumentFragment();
      for(const item of entries.filter(a=>a && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(a.slug) && typeof a.title==='string' && typeof a.summary==='string').slice(0,3)){
        const link=document.createElement('a');link.className='portal-feed-card';link.href='/blog/'+item.slug+'/';
        const title=document.createElement('strong');title.textContent=item.title;
        const desc=document.createElement('small');desc.textContent=item.summary;
        link.append(title,desc);fragment.append(link);
      }
      if(fragment.childNodes.length) root.replaceChildren(fragment);
    }catch{/* keep accessible static fallback */}
  }
  load();
  window.addEventListener('online',load);
})();
