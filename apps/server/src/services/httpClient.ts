import http from 'http';
import https from 'https';
import { isIP } from 'net';
import axios from 'axios';
import { getPublicOrigin } from '@runge-bot/config/publicServer';
import { HttpClient, HttpRequestError } from '@runge-bot/core/domain/http';
import logger from '@runge-bot/core/utils/logger';
import { isInternalAddress, publicLookup } from './internalAddresses';

const publicAgents = {
  httpAgent: new http.Agent({ lookup: publicLookup }),
  httpsAgent: new https.Agent({ lookup: publicLookup }),
  // Through a proxy the address would be resolved somewhere else, unchecked.
  proxy: false as const,
};

/** Refuses what is not a web address of the public internet. A name is checked when it is resolved (publicLookup). */
const assertPublicUrl = (url: string): void => {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  const host = parsed?.hostname.replace(/^\[|\]$/g, '') ?? '';
  if (!parsed || !['http:', 'https:'].includes(parsed.protocol) || (isIP(host) && isInternalAddress(host))) {
    logger.warn('A request to an address that is not public was refused.');
    throw new HttpRequestError('Request failed');
  }
};

/**
 * The HttpClient of commands over axios: no redirects, every status resolves. The addresses come from each channel, so a
 * published server only requests public ones; on the streamer's own computer a local AI or API stays reachable.
 */
export const createAxiosHttpClient = (): HttpClient => ({
  request: async ({ method, url, headers, body, timeoutMs, maxBytes }) => {
    const published = !!getPublicOrigin();
    if (published) assertPublicUrl(url);
    try {
      const response = await axios.request<unknown>({
        method,
        url,
        headers,
        data: body,
        timeout: timeoutMs,
        maxRedirects: 0,
        maxContentLength: maxBytes,
        maxBodyLength: maxBytes,
        validateStatus: () => true,
        ...(published ? publicAgents : {}),
      });
      return { status: response.status, data: response.data };
    } catch (error) {
      const response = axios.isAxiosError(error) && error.response
        ? { status: error.response.status, data: error.response.data }
        : undefined;
      const timedOut = axios.isAxiosError(error) && (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT');
      throw new HttpRequestError(timedOut ? 'Request timed out' : 'Request failed', response, timedOut);
    }
  },
});
