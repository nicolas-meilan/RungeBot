import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ChannelResource } from '@twitch-bot/contracts/events';
import type { z } from 'zod';
import { apiRequest, type RequestOptions } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';

type ContentResource = Extract<ChannelResource, 'commands' | 'events' | 'timers' | 'lists' | 'variables'>;

/** The path of a channel's route: /api/channels/:id/<path>. Names in it are encoded. */
export const channelPath = (channelId: number, ...parts: string[]): string => (
  `/api/channels/${channelId}/${parts.map(encodeURIComponent).join('/')}`
);

/**
 * A read of one resource of the channel. Its key starts with the resource's, so a change to it
 * (here or announced by channel.changed) reloads every read of that resource.
 */
export const useChannelQuery = <T>(channelId: number, resource: ContentResource, path: string, schema: z.ZodType<T>) => useQuery({
  queryKey: [...channelResourceKey(channelId, resource), path],
  queryFn: () => apiRequest(path, schema),
});

export interface Write extends RequestOptions {
  path: string;
}

/** A write to one resource of the channel: on success, its reads reload. */
export const useChannelWrite = (channelId: number, resource: ContentResource) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ path, ...options }: Write) => apiRequest(path, undefined, options),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: channelResourceKey(channelId, resource) }),
  });
};
