/* Catalog pilot: metadata only, explicit scope, no legacy fallback. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();
  else root.AmenfyContentCatalog=factory();
})(typeof window!=='undefined'?window:globalThis,function(){
  'use strict';
  const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const COLUMNS='id,church_id,congregation_id,kind,title,summary,is_published,created_at';
  function scopeValue(scope){
    if(!scope||!Object.hasOwn(scope,'churchId')||!Object.hasOwn(scope,'congregationId'))throw Error('Informe o escopo explicitamente.');
    const {churchId,congregationId}=scope;
    if((churchId!==null&&(typeof churchId!=='string'||!UUID.test(churchId)))||(congregationId!==null&&(typeof congregationId!=='string'||!UUID.test(congregationId)))||(churchId===null&&congregationId!==null))throw Error('Escopo inválido.');
    return {churchId:churchId?.toLowerCase()??null,congregationId:congregationId?.toLowerCase()??null};
  }
  function create(client){
    if(!client||typeof client.from!=='function')throw Error('Cliente indisponível.');
    async function list(scope,kind,page=0){
      const {churchId,congregationId}=scopeValue(scope);
      if(!['course','library'].includes(kind)||!Number.isInteger(page)||page<0||page>1000)throw Error('Filtro inválido.');
      let query=client.from('church_content_catalog').select(COLUMNS).eq('kind',kind);
      query=churchId===null?query.is('church_id',null):query.eq('church_id',churchId);
      query=congregationId===null?query.is('congregation_id',null):query.eq('congregation_id',congregationId);
      const result=await query.order('created_at',{ascending:false}).order('id').range(page*24,page*24+23);
      if(!result||result.error)throw result?.error||Error('Catálogo indisponível.');
      const rows=result.data;
      if(!Array.isArray(rows)||rows.length>24||new Set(rows.map(r=>r?.id)).size!==rows.length||
        rows.some(r=>!r||!UUID.test(r.id)||r.church_id!==churchId||r.congregation_id!==congregationId||
          r.kind!==kind||typeof r.title!=='string'||typeof r.summary!=='string'||typeof r.is_published!=='boolean'))
        throw Error('Resposta de catálogo inválida ou fora do escopo.');
      return rows;
    }
    return Object.freeze({list});
  }
  return Object.freeze({create});
});
