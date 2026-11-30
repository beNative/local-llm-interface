import * as electron from 'electron';
import { request as httpRequest } from 'http';
import { request as httpsRequest } from 'https';
import type { ApiRequest, ApiResponse } from '../../types';

const API_REQUEST_TIMEOUT_MS = 30_000;
const MAX_API_REDIRECTS = 5;
const MAX_API_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB

export const executeHttpRequestWithLimits = (
  targetUrl: string,
  method: string,
  headers: Record<string, string>,
  body: string | null,
  redirectsRemaining: number = MAX_API_REDIRECTS,
): Promise<ApiResponse> => {
  return new Promise((resolve) => {
    let parsedUrl: URL;
    try {
      parsedUrl = new URL(targetUrl);
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
        resolve({
          status: 400,
          statusText: 'Unsupported Protocol',
          headers: {},
          body: `Unsupported URL protocol: ${parsedUrl.protocol}. Only http: and https: are allowed.`,
        });
        return;
      }
    } catch (e) {
      resolve({
        status: 400,
        statusText: 'Invalid URL',
        headers: {},
        body: e instanceof Error ? e.message : String(e),
      });
      return;
    }

    const requestModule = parsedUrl.protocol === 'https:' ? httpsRequest : httpRequest;
    let settled = false;
    const settle = (response: ApiResponse) => {
      if (!settled) {
        settled = true;
        resolve(response);
      }
    };

    try {
      const request = requestModule(
        parsedUrl,
        { method, headers, timeout: API_REQUEST_TIMEOUT_MS },
        (res) => {
          const statusCode = res.statusCode || 500;
          const location = res.headers.location;

          if (
            location &&
            [301, 302, 303, 307, 308].includes(statusCode) &&
            redirectsRemaining > 0
          ) {
            res.resume();
            try {
              const nextUrl = new URL(location, parsedUrl).toString();
              const nextMethod =
                statusCode === 303 || ((statusCode === 301 || statusCode === 302) && method === 'POST')
                  ? 'GET'
                  : method;
              const nextBody = nextMethod === 'GET' ? null : body;
              const nextHeaders = { ...headers };
              if (nextMethod === 'GET') {
                delete nextHeaders['Content-Length'];
                delete nextHeaders['content-length'];
              }
              void executeHttpRequestWithLimits(
                nextUrl,
                nextMethod,
                nextHeaders,
                nextBody,
                redirectsRemaining - 1,
              ).then(settle);
            } catch (redirectErr) {
              settle({
                status: 500,
                statusText: 'Redirect Error',
                headers: {},
                body: redirectErr instanceof Error ? redirectErr.message : String(redirectErr),
              });
            }
            return;
          }

          const chunks: Buffer[] = [];
          let receivedBytes = 0;
          let truncated = false;

          res.on('data', (chunk: Buffer | string) => {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            if (receivedBytes + buf.length > MAX_API_RESPONSE_BYTES) {
              const remaining = MAX_API_RESPONSE_BYTES - receivedBytes;
              if (remaining > 0) {
                chunks.push(buf.subarray(0, remaining));
                receivedBytes += remaining;
              }
              truncated = true;
              res.destroy();
              return;
            }
            chunks.push(buf);
            receivedBytes += buf.length;
          });

          const finishResponse = () => {
            let responseBody = Buffer.concat(chunks).toString('utf8');
            if (truncated) {
              responseBody += `\n\n[Response truncated — exceeded ${Math.round(MAX_API_RESPONSE_BYTES / (1024 * 1024))}MB limit]`;
            }
            settle({
              status: statusCode,
              statusText: res.statusMessage || 'Unknown Status',
              headers: res.headers,
              body: responseBody,
            });
          };

          res.on('end', finishResponse);
          res.on('close', () => {
            if (truncated) finishResponse();
          });
        },
      );

      request.on('timeout', () => {
        request.destroy();
        settle({
          status: 408,
          statusText: 'Request Timeout',
          headers: {},
          body: `Request timed out after ${API_REQUEST_TIMEOUT_MS / 1000} seconds.`,
        });
      });

      request.on('error', (e) => {
        settle({
          status: 500,
          statusText: 'Request Error',
          headers: {},
          body: e.message,
        });
      });

      if (body && method !== 'GET' && method !== 'HEAD') {
        request.write(body);
      }

      request.end();
    } catch (e) {
      settle({
        status: 500,
        statusText: 'Client Error',
        headers: {},
        body: e instanceof Error ? e.message : String(e),
      });
    }
  });
};

export const registerApiHandlers = () => {
  electron.ipcMain.handle('api:make-request', async (_, req: ApiRequest): Promise<ApiResponse> => {
    console.log('Making API request:', { method: req.method, url: req.url });
    return await executeHttpRequestWithLimits(
      req.url,
      req.method,
      req.headers || {},
      req.body ?? null,
      MAX_API_REDIRECTS,
    );
  });

  electron.ipcMain.handle('provider:health-check', async (_, baseUrl: string): Promise<boolean> => {
    return new Promise((resolve) => {
      try {
        const url = new URL(baseUrl);
        const requestModule = url.protocol === 'https:' ? httpsRequest : httpRequest;

        const req = requestModule(url, { method: 'HEAD', timeout: 3000 }, (res) => {
          res.resume();
          resolve(true);
        });

        req.on('timeout', () => {
          req.destroy();
          resolve(false);
        });

        req.on('error', () => resolve(false));
        req.end();
      } catch (e) {
        console.error(`Health check failed for invalid URL "${baseUrl}":`, e);
        resolve(false);
      }
    });
  });
};
