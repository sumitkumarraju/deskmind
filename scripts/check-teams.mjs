// Policy check for the teams backend, through the Data API as two users and signed out.
// Modelled on the aws-amplify skill's check script (backend-page-with-login.md step 6).
// Run only against the local stack or a preview deployment, never production:
//   AMPLIFY_BACKEND_URL=$(jq -r .local.endpoint amplify.local.json) AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local \
//   CHECK_LOGIN_PASSWORD="$(openssl rand -base64 18)" node scripts/check-teams.mjs
// It signs up two throwaway users; delete each printed `test user:` afterwards
// (aws amplifygen3 local backend user delete --email <email> --yes).
import { createClientFromEnv } from '@aws-amplifygen3/backend-client-js'

const password = process.env.CHECK_LOGIN_PASSWORD // a throwaway test password, never committed
if (!password) throw new Error('Set CHECK_LOGIN_PASSWORD to a throwaway test password.')

const stamp = Date.now()
async function user(tag) {
  const backend = createClientFromEnv() // in Node each client is its own session
  const email = `check-${tag}-${stamp}@example.com`
  console.log('test user:', email)
  for (const r of [
    await backend.auth.signUp.email({ email, password, name: tag.toUpperCase() }),
    await backend.auth.signIn.email({ email, password }),
  ]) {
    if (r.error) throw new Error(`${tag}: ${r.error.code ?? ''} ${r.error.message}`)
  }
  return backend
}

const failures = []
function expect(label, ok, detail) {
  if (!ok) failures.push(`${label}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`)
}
function must(label, res) {
  if (res.error) throw new Error(`${label}: ${res.error.code} ${res.error.message}`)
  return res.data
}

const a = await user('a')
const b = await user('b')
const anon = createClientFromEnv()

// MD-04: one call creates the team and the owner's membership together.
const created = must('A creates a team', await a.rpc('create_team', { p_name: 'Check team', p_display_name: 'A' }))
const team = Array.isArray(created) ? created[0] : created
const counts = {}
try {
  expect('create_team returns id, name and join code', !!team?.id && team.name === 'Check team' && !!team.join_code, team)
  const aRole = must('A reads its membership', await a.from('team_members').select('role').eq('team_id', team.id))
  expect('A is the owner member', aRole.length === 1 && aRole[0].role === 'owner', aRole)
  const directTeam = await a.from('teams').insert({ name: 'Direct' }).select('id')
  counts.directTeamInsert = directTeam.error?.code ?? 'accepted'
  expect('teams are created only through create_team', !!directTeam.error, directTeam.data)
  if (!directTeam.error) for (const t of directTeam.data ?? []) await a.from('teams').delete().eq('id', t.id)
  const anonCreate = await anon.rpc('create_team', { p_name: 'anon', p_display_name: 'anon' })
  expect('anon cannot call create_team', !!anonCreate.error, anonCreate.data)
  const taskId = crypto.randomUUID()
  const inserted = must(
    'A inserts a task',
    await a
      .from('tasks')
      .insert({
        team_id: team.id,
        id: taskId,
        title: 'check task',
        status: 'todo',
        priority: 'high',
        blocked_by: [],
        source_note_title: 'Check note',
      })
      .select(),
  )
  expect('A insert returns the task', inserted?.length === 1, inserted)
  const aUserId = inserted?.[0]?.updated_by

  // B before joining: sees nothing, can't write into A's team
  const bTasksBefore = must('B reads tasks before joining', await b.from('tasks').select())
  const bTeamsBefore = must('B reads teams before joining', await b.from('teams').select())
  counts.bTasksBefore = bTasksBefore.length
  counts.bTeamsBefore = bTeamsBefore.length
  expect('B sees no tasks before joining', bTasksBefore.length === 0, bTasksBefore)
  expect('B sees no teams before joining', bTeamsBefore.length === 0, bTeamsBefore)
  const bWrite = await b.from('tasks').insert({ team_id: team.id, id: crypto.randomUUID(), title: 'intruder' })
  counts.bWriteBefore = bWrite.error?.code ?? 'accepted'
  expect('B cannot insert into A team before joining', !!bWrite.error, bWrite.status)
  const bSelfAdd = await b.from('team_members').insert({ team_id: team.id, display_name: 'B', role: 'owner' })
  expect('B cannot add itself to A team directly', !!bSelfAdd.error, bSelfAdd.status)

  // B joins by code (spaces and lower case exercise the normalization)
  const joined = must(
    'B joins with the code',
    await b.rpc('join_team', { p_code: ' ' + team.join_code.toLowerCase() + ' ', p_display_name: 'B' }),
  )
  const joinedRow = Array.isArray(joined) ? joined[0] : joined
  const bId = (await b.auth.getSession()).data?.session?.user?.id
  expect('B has a user id', !!bId, bId)
  expect('join_team returns the team id', joinedRow?.team_id === team.id, joined)
  expect('join_team returns only id and name', Object.keys(joinedRow ?? {}).sort().join() === 'team_id,team_name', joinedRow)
  const badJoin = await b.rpc('join_team', { p_code: 'ZZZZZZZZZZ', p_display_name: 'B' })
  counts.badJoin = badJoin.error?.code ?? 'accepted'
  expect('join_team refuses an unknown code', !!badJoin.error, badJoin.data)

  // B after joining: sees the task, updates it, records decisions
  const bTasksAfter = must('B reads tasks after joining', await b.from('tasks').select())
  counts.bTasksAfter = bTasksAfter.length
  expect('B sees exactly 1 task after joining', bTasksAfter.length === 1, bTasksAfter)
  const updated = must(
    'B updates the task status',
    await b.from('tasks').update({ status: 'doing' }).eq('team_id', team.id).eq('id', taskId).select(),
  )
  expect('B update returns the row', updated?.length === 1, updated)
  const aView = must('A reads the task', await a.from('tasks').select('status, updated_by').eq('id', taskId).single())
  expect('A sees status doing', aView.status === 'doing', aView)
  expect('updated_by changed to B', !!aView.updated_by && aView.updated_by !== aUserId, aView)
  const bDelete = await b.from('tasks').delete().eq('team_id', team.id).eq('id', taskId).select()
  expect('tasks cannot be hard-deleted', !!bDelete.error || (bDelete.data ?? []).length === 0, bDelete.data)

  const decision = {
    team_id: team.id,
    local_key: 'check:0',
    text: 'We ship Friday',
    decided_on: '2026-12-19',
    note_title: 'Check note',
  }
  must('B inserts a decision', await b.from('decisions').insert(decision).select())
  must(
    'B upserts the same decision',
    await b
      .from('decisions')
      .upsert({ ...decision, text: 'We ship Friday at noon' }, { onConflict: 'team_id,local_key' })
      .select(),
  )
  // MD-03: created_by is the server's, on insert and on update; a decision is changed only by its author.
  const forged = await b
    .from('decisions')
    .insert({ ...decision, local_key: 'check:forged', created_by: aUserId })
    .select('created_by')
  counts.forgedInsert = forged.error?.code ?? (forged.data?.[0]?.created_by === bId ? 'server-set' : 'FORGED')
  expect('created_by cannot be chosen on insert', !!forged.error || forged.data?.[0]?.created_by === bId, forged.error ?? forged.data)
  const aTask = must('A reads its task author', await a.from('tasks').select('created_by').eq('id', taskId).single())
  const steal = await b.from('tasks').update({ created_by: bId }).eq('team_id', team.id).eq('id', taskId).select('created_by')
  counts.stealTask = steal.error?.code ?? `rows:${steal.data?.length}`
  const aTaskAfter = must('A reads its task author again', await a.from('tasks').select('created_by').eq('id', taskId).single())
  expect('created_by cannot be changed on update', aTaskAfter.created_by === aTask.created_by && aTask.created_by === aUserId, { aTask, aTaskAfter })
  const aDecision = { ...decision, local_key: 'check:a' }
  must('A records a decision', await a.from('decisions').insert(aDecision).select())
  const overwrite = await b.from('decisions').update({ text: 'Forged text' }).eq('team_id', team.id).eq('local_key', 'check:a').select('text')
  counts.overwriteDecision = overwrite.error?.code ?? `rows:${overwrite.data?.length}`
  const aDecisionAfter = must('A reads its decision', await a.from('decisions').select('text').eq('team_id', team.id).eq('local_key', 'check:a').single())
  expect("B cannot rewrite A's decision", aDecisionAfter.text === aDecision.text, aDecisionAfter)

  const decisions = must('A reads decisions', await a.from('decisions').select('local_key, text').eq('team_id', team.id).eq('local_key', 'check:0'))
  counts.decisions = decisions.length
  expect('upsert updates instead of duplicating', decisions.length === 1 && decisions[0].text === 'We ship Friday at noon', decisions)

  // MD-02: a member can't take over or delete the team, or promote itself.
  const teamBefore = must('A reads the team', await a.from('teams').select('created_by, join_code').eq('id', team.id).single())
  for (const [label, patch] of [
    ['B cannot set created_by', { created_by: bId }],
    ['B cannot change join_code', { join_code: 'HIJACKED00' }],
  ]) {
    const r = await b.from('teams').update(patch).eq('id', team.id).select('id')
    counts[label] = r.error?.code ?? `rows:${r.data?.length}`
    expect(label, !!r.error || (r.data ?? []).length === 0, r.data)
  }
  const teamAfter = must('A reads the team again', await a.from('teams').select('created_by, join_code').eq('id', team.id).single())
  expect('created_by and join_code unchanged', teamAfter.created_by === teamBefore.created_by && teamAfter.join_code === teamBefore.join_code, teamAfter)
  const promote = await b.from('team_members').update({ role: 'owner' }).eq('team_id', team.id).eq('user_id', bId).select('role')
  counts.bPromote = promote.error?.code ?? `rows:${promote.data?.length}`
  expect('B cannot make itself owner', !!promote.error || (promote.data ?? []).length === 0, promote.data)
  const bRole = must('A reads B role', await a.from('team_members').select('role').eq('team_id', team.id).eq('user_id', bId).single())
  expect('B is still a member', bRole.role === 'member', bRole)
  const rename = await b.from('team_members').update({ display_name: 'B renamed' }).eq('team_id', team.id).eq('user_id', bId).select('display_name')
  expect('B can still change its display name', !rename.error && rename.data?.length === 1, rename.error ?? rename.data)
  const bDeleteTeam = await b.from('teams').delete().eq('id', team.id).select('id')
  counts.bDeleteTeam = bDeleteTeam.error?.code ?? `rows:${bDeleteTeam.data?.length}`
  expect('B cannot delete the team', !!bDeleteTeam.error || (bDeleteTeam.data ?? []).length === 0, bDeleteTeam.data)
  const stillThere = must('A reads the team after B tried to delete it', await a.from('teams').select('id').eq('id', team.id))
  expect('the team still exists', stillThere.length === 1, stillThere)

  // MD-04: a creator who leaves no longer sees the team (visibility is membership only).
  const t2 = must('A creates a second team', await a.rpc('create_team', { p_name: 'Check team 2', p_display_name: 'A' }))
  const team2 = Array.isArray(t2) ? t2[0] : t2
  must('A leaves its second team', await a.from('team_members').delete().eq('team_id', team2.id).eq('user_id', aUserId))
  const aSees2 = must('A lists teams after leaving', await a.from('teams').select('id').eq('id', team2.id))
  counts.creatorSeesLeftTeam = aSees2.length
  expect('a creator who left does not see the team', aSees2.length === 0, aSees2)
  must('A rejoins to clean up', await a.rpc('join_team', { p_code: team2.join_code, p_display_name: 'A' }))
  const del2 = await a.from('teams').delete().eq('id', team2.id).select('id')
  expect('cleanup: second team deleted', !del2.error && del2.data?.length === 1, del2.error ?? del2.data)

  const members = must('B reads members', await b.from('team_members').select('user_id, display_name, role'))
  counts.bMembers = members.length
  expect('B sees 2 members', members.length === 2, members)

  // Signed out: nothing
  const anonTasks = await anon.from('tasks').select()
  counts.anonTasks = anonTasks.error ? anonTasks.error.code : anonTasks.data.length
  expect('anon reads no tasks', (anonTasks.error && anonTasks.error.code === '42501') || anonTasks.data?.length === 0, anonTasks.error ?? anonTasks.data)
  const anonJoin = await anon.rpc('join_team', { p_code: team.join_code, p_display_name: 'anon' })
  counts.anonJoin = anonJoin.error?.code ?? 'accepted'
  expect('anon cannot call join_team', !!anonJoin.error, anonJoin.data)
} finally {
  // The team goes, pass or fail; tasks, decisions and members cascade with it.
  const del = await a.from('teams').delete().eq('id', team.id).select('id')
  if (del.error || del.data?.length !== 1) failures.push(`cleanup: team ${team.id} not deleted`)
}

for (const f of failures) console.error('FAIL', f)
console.log(counts, failures.length === 0 ? 'OK' : 'FAIL')
process.exitCode = failures.length === 0 ? 0 : 1
