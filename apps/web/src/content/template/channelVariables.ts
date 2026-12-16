import { useQuery } from '@tanstack/react-query';
import { useContext, useMemo } from 'react';
import { apiRequest } from '../../api/apiClient';
import { channelResourceKey } from '../../api/keys';
import { CurrentChannelContext } from '../../channel/currentChannel';
import { channelListEntries, VARIABLES, type ReferenceEntry } from '../../docs/reference';
import { listListSchema } from '../lists/lists';
import { channelPath } from '../resources';

/**
 * The variables with the channel's own lists after the generic LIST, read while `enabled` (the same
 * query as the Lists page, so a change to a list shows here too).
 */
export const useVariablesWithLists = (enabled: boolean): ReferenceEntry[] => {
  const channel = useContext(CurrentChannelContext);
  const path = channel ? channelPath(channel.id, 'lists') : '';
  const lists = useQuery({
    queryKey: channel ? [...channelResourceKey(channel.id, 'lists'), path] : ['no-channel-lists'],
    queryFn: () => apiRequest(path, listListSchema),
    enabled: enabled && channel !== undefined,
  });
  return useMemo(() => {
    const own = channelListEntries(lists.data ?? []);
    return VARIABLES.flatMap((entry) => (entry.name === 'LIST' ? [entry, ...own] : [entry]));
  }, [lists.data]);
};
