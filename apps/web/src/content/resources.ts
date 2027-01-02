import { useMutation, useQuery, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import type { ChannelResource } from '@runge-bot/contracts/events';
import type { z } from 'zod';
import { apiRequest, type RequestOptions } from '../api/apiClient';
import { changedQueriesKey, channelResourceKey } from '../api/keys';

/** The resources the panel reads and writes; an import changes all of them. */
type ContentResource = Extract<ChannelResource, 'commands' | 'reactions' | 'events' | 'timers' | 'lists' | 'variables' | 'settings' | 'overlay' | 'overlay-connections' | 'music' | 'giveaways' | 'discord'>;
type WrittenResource = ContentResource | 'import';

/** The path of a channel's route: /api/channels/:id/<path>. Names in it are encoded. */
export const channelPath = (channelId: string, ...parts: string[]): string => (
  `/api/channels/${channelId}/${parts.map(encodeURIComponent).join('/')}`
);

/**
 * A read of one resource of the channel. Its key starts with the resource's, so a change to it
 * (here or announced by channel.changed) reloads every read of that resource. Not `enabled`, it reads nothing.
 */
export const useChannelQuery = <T>(
  channelId: string, resource: ContentResource, path: string, schema: z.ZodType<T>, { enabled = true }: { enabled?: boolean } = {},
) => {
  const key = [...channelResourceKey(channelId, resource), path];
  return useQuery({ queryKey: key, queryFn: () => apiRequest(path, schema), enabled });
};

export interface Write extends RequestOptions {
  path: string;
}

/**
 * A write to one resource of the channel (an import writes all of them): on success, its reads
 * reload. With a schema, it reads the answer.
 */
export function useChannelWrite(channelId: string, resource: WrittenResource): UseMutationResult<void, Error, Write>;
export function useChannelWrite<T>(channelId: string, resource: WrittenResource, schema: z.ZodType<T>): UseMutationResult<T, Error, Write>;
export function useChannelWrite<T>(channelId: string, resource: WrittenResource, schema?: z.ZodType<T>) {
  const queryClient = useQueryClient();
  return useMutation<T | void, Error, Write>({
    mutationFn: ({ path, ...options }: Write) => (schema ? apiRequest(path, schema, options) : apiRequest(path, undefined, options)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: changedQueriesKey(channelId, resource) }),
  });
}
