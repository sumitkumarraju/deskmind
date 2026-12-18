import { defineFunction } from '@aws-amplify/backend';

export const joinTeam = defineFunction({
  name: 'join-team',
  entry: './handler.ts',
});
