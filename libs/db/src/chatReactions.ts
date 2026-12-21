import type { ChatReactionRepository } from '@runge-bot/core/domain/ports';
import type { ChatReaction, NewChatReaction } from '@runge-bot/core/domain/reactions';
import type { Kysely } from 'kysely';
import type { Database } from './database';
import type { Tables } from './tables';

const insertPhrases = async (trx: Kysely<Tables>, channelId: number, reactionId: number, phrases: string[]): Promise<void> => {
  await trx.insertInto('chat_reaction_phrase')
    .values(phrases.map((phrase, position) => ({ user_id: channelId, phrase, chat_reaction_id: reactionId, position })))
    .execute();
};

/** Adds a reaction with its phrases, in order. Returns its ID. */
export const insertChatReaction = async (trx: Kysely<Tables>, channelId: number, reaction: NewChatReaction): Promise<number> => {
  const { insertId } = await trx.insertInto('chat_reaction')
    .values({ user_id: channelId, action: reaction.action, description: reaction.description, cooldown_seconds: reaction.cooldownSeconds })
    .executeTakeFirstOrThrow();
  await insertPhrases(trx, channelId, Number(insertId), reaction.phrases);
  return Number(insertId);
};

/** Every reaction of the channel, in the order they were created. */
export const selectChatReactions = async (kysely: Kysely<Tables>, channelId: number): Promise<ChatReaction[]> => {
  const rows = await kysely.selectFrom('chat_reaction')
    .select(['id', 'action', 'description', 'cooldown_seconds as cooldownSeconds'])
    .where('user_id', '=', channelId)
    .orderBy('id')
    .execute();
  const phraseRows = await kysely.selectFrom('chat_reaction_phrase')
    .select(['chat_reaction_id as reactionId', 'phrase'])
    .where('user_id', '=', channelId)
    .orderBy('chat_reaction_id')
    .orderBy('position')
    .execute();
  return rows.map((row) => ({
    ...row,
    phrases: phraseRows.filter(({ reactionId }) => reactionId === row.id).map(({ phrase }) => phrase),
  }));
};

export const createChatReactionRepository = (db: Database): ChatReactionRepository => {
  const { kysely } = db;
  // Every chat message reads them: kept in memory from the first one, until a write.
  const reactionsByChannel = new Map<number, Promise<ChatReaction[]>>();

  const getChatReactions = (channelId: number): Promise<ChatReaction[]> => {
    const cached = reactionsByChannel.get(channelId);
    if (cached) return cached;
    const loading = selectChatReactions(kysely, channelId);
    reactionsByChannel.set(channelId, loading);
    // A failed read is not kept: the next message tries again.
    loading.catch(() => {
      if (reactionsByChannel.get(channelId) === loading) reactionsByChannel.delete(channelId);
    });
    return loading;
  };

  return {
    getChatReactions,
    refreshChatReactionCache: () => reactionsByChannel.clear(),
    addChatReaction: async (channelId, reaction) => {
      const id = await db.transaction((trx) => insertChatReaction(trx, channelId, reaction));
      reactionsByChannel.delete(channelId);
      return { id, ...reaction };
    },
    updateChatReaction: async (channelId, { id, phrases, action, description, cooldownSeconds }) => {
      const updated = await db.transaction(async (trx) => {
        const { numUpdatedRows } = await trx.updateTable('chat_reaction')
          .set({ action, description, cooldown_seconds: cooldownSeconds })
          .where('user_id', '=', channelId)
          .where('id', '=', id)
          .executeTakeFirst();
        if (numUpdatedRows === 0n) return false;
        await trx.deleteFrom('chat_reaction_phrase').where('chat_reaction_id', '=', id).execute();
        await insertPhrases(trx, channelId, id, phrases);
        return true;
      });
      reactionsByChannel.delete(channelId);
      return updated;
    },
    removeChatReaction: async (channelId, reactionId) => {
      // Its phrases go with it (ON DELETE CASCADE).
      const { numDeletedRows } = await kysely.deleteFrom('chat_reaction')
        .where('user_id', '=', channelId)
        .where('id', '=', reactionId)
        .executeTakeFirst();
      reactionsByChannel.delete(channelId);
      return numDeletedRows > 0n;
    },
  };
};
