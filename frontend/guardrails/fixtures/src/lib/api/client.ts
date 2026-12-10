// The typed API client is the one place allowed to touch fetch.
export const send = (request: Request) => globalThis.fetch(request);
export const sendDirect = (url: string) => fetch(url);
