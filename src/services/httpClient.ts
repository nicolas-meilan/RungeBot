import axios from 'axios';
import { HttpClient, HttpRequestError } from '../domain/http';

/** The HttpClient of commands over axios: no redirects, every status resolves. */
export const createAxiosHttpClient = (): HttpClient => ({
  request: async ({ method, url, headers, body, timeoutMs, maxBytes }) => {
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
      });
      return { status: response.status, data: response.data };
    } catch (error) {
      const response = axios.isAxiosError(error) && error.response
        ? { status: error.response.status, data: error.response.data }
        : undefined;
      throw new HttpRequestError('Request failed', response);
    }
  },
});
