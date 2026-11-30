// Run the FastAPI origin with the same access control as this gateway.
export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (!['/models','/run'].includes(url.pathname)) return new Response('Unknown endpoint',{status:404})
    return fetch(new Request(new URL(url.pathname,env.FASTAPI_ORIGIN),request))
  }
}
