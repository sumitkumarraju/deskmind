import { type ClientSchema, a, defineData } from '@aws-amplify/backend';
import { joinTeam } from '../functions/join-team/resource';

// Every record carries memberIds (Cognito subs) so only teammates can read or write it.
// joinTeam copies a new member's sub onto the team and all of its records.
const schema = a
  .schema({
    Team: a
      .model({
        name: a.string().required(),
        joinCode: a.string().required(),
        memberIds: a.string().array().required(),
        memberNames: a.string().array(),
      })
      .secondaryIndexes((index) => [index('joinCode')])
      .authorization((allow) => [allow.ownersDefinedIn('memberIds')]),

    Note: a
      .model({
        teamId: a.id().required(),
        title: a.string().required(),
        body: a.string(),
        embedding: a.float().array(),
        memberIds: a.string().array().required(),
      })
      .secondaryIndexes((index) => [index('teamId')])
      .authorization((allow) => [allow.ownersDefinedIn('memberIds')]),

    Task: a
      .model({
        teamId: a.id().required(),
        title: a.string().required(),
        status: a.enum(['todo', 'doing', 'done']),
        assignee: a.string(),
        due: a.date(),
        priority: a.enum(['low', 'medium', 'high']),
        sourceNoteId: a.id(),
        position: a.float(),
        memberIds: a.string().array().required(),
      })
      .secondaryIndexes((index) => [index('teamId')])
      .authorization((allow) => [allow.ownersDefinedIn('memberIds')]),

    joinTeam: a
      .mutation()
      .arguments({ code: a.string().required(), displayName: a.string() })
      .returns(a.ref('Team'))
      .authorization((allow) => [allow.authenticated()])
      .handler(a.handler.function(joinTeam)),
  })
  .authorization((allow) => [allow.resource(joinTeam)]);

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});
