/* ADPEL — cliente isolado do piloto de agenda.
 * Carregado apenas na homologação; não pelo aplicativo legado. Nenhum cache/fallback de escopo.
 * RLS é a autoridade; parâmetros do cliente nunca concedem permissão.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ADPELChurchAgenda = factory();
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const eventFields = ['title','description','location','category','event_date','event_time','end_date','end_time',
    'image_url','maps_url','is_featured','is_active','is_published','visibility','display_order'];
  const announcementFields = ['title','message','image_url','link','start_date','end_date','priority',
    'is_active','is_published','visibility','display_order'];
  const columns = fields => ['id','church_id','congregation_id',...fields,'created_at','updated_at'].join(',');
  const eventColumns = columns(eventFields);
  const announcementColumns = columns(announcementFields);

  function uuid(value) {
    if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
      throw new Error('Identificador de escopo inválido.');
    }
    return value;
  }
  function validSlug(value) {
    if (typeof value !== 'string' || !/^[a-z0-9-]{1,80}$/.test(value)) throw new Error('Slug inválido.');
    return value;
  }
  function normalizeScope(scope, slugMode = false) {
    const churchKey = slugMode ? 'churchSlug' : 'churchId';
    const localKey = slugMode ? 'congregationSlug' : 'congregationId';
    if (!scope || !Object.prototype.hasOwnProperty.call(scope, localKey)) {
      throw new Error('Escolha explicitamente a igreja e a unidade (null para matriz).');
    }
    const validate = slugMode ? validSlug : uuid;
    return Object.freeze({ church: validate(scope[churchKey]), congregation: scope[localKey] === null ? null : validate(scope[localKey]) });
  }
  function day(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Data inválida.');
    const parsed = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== value) throw new Error('Data inválida.');
    return value;
  }
  function range(from, through) {
    const first = day(from), last = day(through);
    const span = (Date.parse(last) - Date.parse(first)) / 86400000;
    if (span < 0 || span > 365) throw new Error('Intervalo inválido ou superior a 366 dias.');
    return { from: first, through: last };
  }
  function filterScope(query, s) {
    query = query.eq('church_id', s.church);
    return s.congregation === null ? query.is('congregation_id', null) : query.eq('congregation_id', s.congregation);
  }
  function payload(input, fields) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Dados inválidos.');
    const data = {};
    for (const key of Object.keys(input)) {
      if (!fields.includes(key)) throw new Error('Campo não permitido: ' + key);
      data[key] = input[key];
    }
    if (!Object.keys(data).length) throw new Error('Nenhum campo informado.');
    return data;
  }
  async function checked(query, single = false) {
    const result = await query;
    if (!result || result.error) throw result?.error || new Error('Resposta inválida.');
    if (single && !result.data?.id) throw new Error('Registro inexistente ou fora do escopo autorizado.');
    return result.data;
  }

  function create(client) {
    if (!client || typeof client.from !== 'function' || typeof client.rpc !== 'function') throw new Error('Cliente Supabase indisponível.');
    async function listEvents(scope, options) {
      const s = normalizeScope(scope);
      const {from,through} = range(options?.from,options?.through);
      let q = filterScope(client.from('church_agenda_events').select(eventColumns),s)
        .lte('event_date',through).or('end_date.gte.' + from + ',and(end_date.is.null,event_date.gte.' + from + ')');
      if (options?.includeDrafts !== true) q = q.eq('is_published',true).eq('is_active',true);
      return checked(q.order('event_date',{ascending:true}).order('id',{ascending:true}).limit(100));
    }
    async function listAnnouncements(scope, options) {
      const s = normalizeScope(scope);
      let q = filterScope(client.from('church_agenda_announcements').select(announcementColumns),s);
      if (options?.includeDrafts !== true) {
        const asOf = day(options?.asOf);
        q = q.eq('is_published',true).eq('is_active',true)
          .or('start_date.is.null,start_date.lte.' + asOf)
          .or('end_date.is.null,end_date.gte.' + asOf);
      }
      return checked(q.order('display_order',{ascending:true}).order('id',{ascending:true}).limit(100));
    }
    async function listPublicEvents(scope, options) {
      const s = normalizeScope(scope,true);
      const {from,through} = range(options?.from,options?.through);
      return checked(client.rpc('list_public_church_events',{p_church_slug:s.church,p_congregation_slug:s.congregation,p_from:from,p_through:through}));
    }
    async function listPublicAnnouncements(scope) {
      const s = normalizeScope(scope,true);
      return checked(client.rpc('list_public_church_announcements',{p_church_slug:s.church,p_congregation_slug:s.congregation}));
    }
    async function createRecord(table,fields,scope,input) {
      const s = normalizeScope(scope);
      const data = payload(input,fields);
      return checked(client.from(table).insert({...data,church_id:s.church,congregation_id:s.congregation}).select('id').single(),true);
    }
    async function updateRecord(table,fields,scope,id,input) {
      const s = normalizeScope(scope);
      const target = uuid(id);
      const data = payload(input,fields);
      return checked(filterScope(client.from(table).update(data),s).eq('id',target).select('id').maybeSingle(),true);
    }
    async function deleteRecord(table,scope,id) {
      const s = normalizeScope(scope);
      const target = uuid(id);
      return checked(filterScope(client.from(table).delete(),s).eq('id',target).select('id').maybeSingle(),true);
    }
    // A unidade é determinada pelo evento pai. Limitar presença aos IDs
    // previamente carregados para o escopo e à própria conta.
    async function listOwnAttendances(scope, userId, eventIds) {
      const s = normalizeScope(scope), user = uuid(userId);
      if (!Array.isArray(eventIds) || eventIds.length > 100) throw new Error('Eventos inválidos.');
      const ids = [...new Set(eventIds.map(uuid))];
      if (!ids.length) return [];
      return checked(client.from('church_agenda_attendances').select('event_id')
        .eq('church_id',s.church).eq('user_id',user).in('event_id',ids).limit(100));
    }
    async function confirmAttendance(scope, eventId) {
      const s = normalizeScope(scope), id = uuid(eventId);
      const data = await checked(client.from('church_agenda_attendances')
        .insert({church_id:s.church,event_id:id}).select('event_id').single());
      if (data?.event_id !== id) throw new Error('Confirmação não verificada.');
      return data;
    }
    async function cancelAttendance(scope, userId, eventId) {
      const s = normalizeScope(scope), id = uuid(eventId), user = uuid(userId);
      const data = await checked(client.from('church_agenda_attendances').delete()
        .eq('church_id',s.church).eq('event_id',id).eq('user_id',user).select('event_id').maybeSingle());
      if (data?.event_id !== id) throw new Error('Cancelamento não verificado.');
      return data;
    }
    return Object.freeze({
      listEvents,listAnnouncements,listPublicEvents,listPublicAnnouncements,
      listOwnAttendances,confirmAttendance,cancelAttendance,
      createEvent:(s,input)=>createRecord('church_agenda_events',eventFields,s,input),
      updateEvent:(s,id,input)=>updateRecord('church_agenda_events',eventFields,s,id,input),
      deleteEvent:(s,id)=>deleteRecord('church_agenda_events',s,id),
      createAnnouncement:(s,input)=>createRecord('church_agenda_announcements',announcementFields,s,input),
      updateAnnouncement:(s,id,input)=>updateRecord('church_agenda_announcements',announcementFields,s,id,input),
      deleteAnnouncement:(s,id)=>deleteRecord('church_agenda_announcements',s,id)
    });
  }
  return Object.freeze({create});
});
