import type { AppSyncIdentityCognito } from 'aws-lambda';
import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/data';
import { getAmplifyDataClientConfig } from '@aws-amplify/backend/function/runtime';
import { env } from '$amplify/env/join-team';
import type { Schema } from '../../data/resource';

const { resourceConfig, libraryOptions } = await getAmplifyDataClientConfig(env);
Amplify.configure(resourceConfig, libraryOptions);
const client = generateClient<Schema>();

export const handler: Schema['joinTeam']['functionHandler'] = async (event) => {
  const sub = (event.identity as AppSyncIdentityCognito).sub;
  const code = event.arguments.code.trim().toUpperCase();

  const { data: teams } = await client.models.Team.listTeamByJoinCode({ joinCode: code });
  const team = teams[0];
  if (!team) throw new Error('No team uses that code.');
  if (team.memberIds.includes(sub)) return team;

  const memberIds = [...team.memberIds, sub];
  const memberNames = [...(team.memberNames ?? []), event.arguments.displayName ?? 'Teammate'];

  let nextToken: string | null | undefined;
  do {
    const page = await client.models.Note.listNoteByTeamId({ teamId: team.id }, { nextToken });
    await Promise.all(page.data.map((row) => client.models.Note.update({ id: row.id, memberIds })));
    nextToken = page.nextToken;
  } while (nextToken);

  do {
    const page = await client.models.Task.listTaskByTeamId({ teamId: team.id }, { nextToken });
    await Promise.all(page.data.map((row) => client.models.Task.update({ id: row.id, memberIds })));
    nextToken = page.nextToken;
  } while (nextToken);

  const { data: updated, errors } = await client.models.Team.update({ id: team.id, memberIds, memberNames });
  if (errors?.length || !updated) throw new Error('Could not join the team. Try again.');
  return updated;
};
