import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const { JOURNEY_AUTH_URL, JOURNEY_REST_URL, PGDATABASE } = process.env;
for (const url of [JOURNEY_AUTH_URL, JOURNEY_REST_URL]) {
  assert.equal(new URL(url).hostname, '127.0.0.1', 'Use somente serviços de homologação locais');
}
assert.match(PGDATABASE, /^adpel_http_\d+_\d+$/);
const password = 'Only-for-the-local-test#12';

async function http(origin, path, { body, token, method = 'POST', status = 200 } = {}) {
  const response = await fetch(origin + path, {
    method, headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json();
  assert.ok([status].flat().includes(response.status),
    `${method} ${path}: HTTP ${response.status}, esperado ${status} (${data.code || data.error_code || ''} ${data.message || data.msg || ''})`);
  return data;
}

async function account(name, localPart) {
  const email = localPart + '@example.com';
  await http(JOURNEY_AUTH_URL, '/signup', { body: { email, password, data: { full_name: name } } });
  const session = await http(JOURNEY_AUTH_URL, '/token?grant_type=password', { body: { email, password } });
  assert.ok(session.access_token);
  return session;
}

function rpc(name, body = {}, token, status) {
  return http(JOURNEY_REST_URL, '/rpc/' + name, { body, token, status });
}

const visitor = await rpc('get_journey_ranking', { p_period: 'all' });
assert.deepEqual(visitor.members, []);
assert.equal(visitor.mine, null);
await rpc('record_journey_action', { action_type: 'daily_visit' }, undefined, [401, 403]);

const [member, hidden] = await Promise.all([account('Membro visível', 'publico'), account('Membro privado', 'privado')]);
execFileSync('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-v', 'member_id=' + hidden.user.id], {
  input: "update public.profiles set show_public_profile = false, show_in_ranking = false where id = :'member_id'::uuid;\n",
  stdio: ['pipe', 'inherit', 'inherit']
});

const attempts = await Promise.all(Array.from({ length: 4 }, () =>
  rpc('record_journey_action', { action_type: 'daily_visit', source_key: 'sessao-http' }, member.access_token)
));
assert.deepEqual(attempts.map((item) => item.xp_awarded).sort((a, b) => a - b), [0, 0, 0, 10]);
assert.equal(attempts.filter((item) => item.action_recorded).length, 1);
const distinct = await rpc('record_journey_action', { action_type: 'daily_visit', source_key: 'outra-sessao' }, member.access_token);
assert.equal(distinct.action_recorded, true);
assert.equal(distinct.xp_awarded, 0);

await rpc('record_journey_action', { action_type: 'daily_visit' }, hidden.access_token);
await rpc('record_journey_action', { action_type: 'verse_of_day_read' }, hidden.access_token);
const missions = await rpc('get_daily_missions', {}, member.access_token);
assert.equal(missions.completed_count, 1);
assert.equal(missions.total_count, 4);
assert.equal(missions.progress.xp, 10);
assert.equal(missions.progress.total_points, 10);
assert.equal(missions.progress.level, 1);

for (const period of ['week', 'month', 'all']) {
  const asMember = await rpc('get_journey_ranking', { p_period: period }, member.access_token);
  const asHidden = await rpc('get_journey_ranking', { p_period: period }, hidden.access_token);
  const asGuest = await rpc('get_journey_ranking', { p_period: period });
  assert.equal(asMember.period, period);
  assert.deepEqual(asMember.members.map((row) => [row.user_id, row.user_name, row.points]), [
    [member.user.id, 'Membro visível', 10]
  ]);
  assert.deepEqual(asMember.members, asHidden.members);
  assert.deepEqual(asHidden.members, asGuest.members);
  assert.equal(asMember.mine.position, 1);
  assert.equal(asMember.mine.points, 10);
  assert.equal(asHidden.mine.visible, false);
  assert.equal(asHidden.mine.position, null);
  assert.equal(asHidden.mine.points, 20);
  assert.equal(asGuest.mine, null);
  assert.deepEqual(Object.keys(asGuest.members[0]).sort(),
    ['avatar_url', 'career_level', 'points', 'position', 'position_change', 'user_id', 'user_name']);
}

const publicProfiles = await http(JOURNEY_REST_URL,
  '/public_profiles?select=id&id=in.(' + member.user.id + ',' + hidden.user.id + ')', { method: 'GET' });
assert.deepEqual(publicProfiles, [{ id: member.user.id }]);

const ownEvents = await http(JOURNEY_REST_URL, '/journey_activity_events?select=user_id,ranking_points', {
  method: 'GET', token: member.access_token
});
assert.equal(ownEvents.length, 2);
assert.ok(ownEvents.every((row) => row.user_id === member.user.id));
assert.equal(ownEvents.reduce((sum, row) => sum + row.ranking_points, 0), 10);
await http(JOURNEY_REST_URL, '/spiritual_progress?user_id=eq.' + member.user.id, {
  method: 'PATCH', token: member.access_token, body: { xp: 9000 }, status: [401, 403]
});
console.log('PASS Supabase Auth e PostgREST: login, JWT, períodos, privacidade, RLS e concorrência');
