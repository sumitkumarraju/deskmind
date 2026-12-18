import { defineBackend } from '@aws-amplify/backend';
import { auth } from './auth/resource';
import { data } from './data/resource';
import { joinTeam } from './functions/join-team/resource';

defineBackend({
  auth,
  data,
  joinTeam,
});
