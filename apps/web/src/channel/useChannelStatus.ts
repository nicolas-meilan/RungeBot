import { useQuery } from '@tanstack/react-query';
import { channelStatusSchema } from '@runge-bot/contracts/channels';
import { apiRequest } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';

/** The bot's status in the channel: the same the channel's home reads (panel events keep it current). */
export const useChannelStatus = (channelId: string) => useQuery({
  queryKey: channelResourceKey(channelId, 'status'),
  queryFn: () => apiRequest(`/api/channels/${channelId}/status`, channelStatusSchema),
});
