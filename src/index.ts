import { check, exitNow, jupiterSell, searchTokens, trendingPools, Unsupported, type Env } from './check';
import { NotFound, RateLimited } from './coingecko';

const ADDR = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

const json = (body: unknown, status = 200, cacheControl = 'no-store') =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': cacheControl,
      'access-control-allow-origin': '*',
    },
  });

// Link-preview crawlers get the check's own numbers in the title and description.
const PREVIEW_BOT = /bot|crawler|spider|twitter|facebookexternalhit|slack|discord|telegram|whatsapp|linkedin|embedly|preview/i;

const fmt = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: x >= 100 ? 0 : x >= 1 ? 2 : 3 });

async function withPreview(req: Request, url: URL, env: Env & { ASSETS?: Fetcher }): Promise<Response> {
  const page = await env.ASSETS!.fetch(new Request(new URL('/', url), req));
  const address = url.searchParams.get('t')!.trim();
  const spend = Number(url.searchParams.get('size') ?? '5');
  const limit = Number(url.searchParams.get('limit') ?? '10') / 100;
  if (!ADDR.test(address) || !(spend > 0) || !(limit > 0 && limit < 1)) return page;
  try {
    const d = await check(env, { address, spend, limit });
    const q = d.pool.quoteIsSol ? 'SOL' : (d.pool.name.split('/')[1] ?? 'USDC').trim();
    const title = `${d.token.symbol}: ${fmt(spend)} ${q} in, ${fmt(d.entry.exitValue)} back | exitq`;
    const desc =
      d.mode === 'curve' && d.queue.scenarios[0] && d.maxSize != null
        ? `Selling right away returns ${fmt(d.entry.exitValue)} ${q}. If the top 10 holders sell 10% first, ${fmt(d.queue.scenarios[0].back)} ${q}. Biggest buy within a ${Math.round(limit * 100)}% loss limit: ${fmt(d.maxSize)} ${q}.`
        : `Live Jupiter quote on ${d.pool.dex}: ${fmt(spend)} ${q} in returns ${fmt(d.entry.exitValue)} ${q} selling right away.`;
    const image = new URL('/og.png', url).toString();
    const set = (v: string) => ({ element: (el: Element) => { el.setAttribute('content', v); } });
    return new HTMLRewriter()
      .on('title', { element: (el) => { el.setInnerContent(title); } })
      .on('meta[property="og:title"]', set(title))
      .on('meta[property="og:description"]', set(desc))
      .on('meta[name="description"]', set(desc))
      .on('meta[property="og:image"]', set(image))
      .transform(page);
  } catch {
    return page;
  }
}

export default {
  async fetch(req: Request, env: Env & { ASSETS?: Fetcher }): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/api/check') {
      const address = (url.searchParams.get('address') ?? '').trim();
      const spend = Number(url.searchParams.get('size') ?? '1');
      const limit = Number(url.searchParams.get('limit') ?? '10') / 100;
      if (!ADDR.test(address)) return json({ error: 'Paste a Solana token or pool address.' }, 400);
      if (!(spend > 0 && spend < 1e7)) return json({ error: 'Size must be a positive number.' }, 400);
      if (!(limit > 0 && limit < 1)) return json({ error: 'Loss limit must be between 0 and 100%.' }, 400);
      try {
        const result = await check(env, { address, spend, limit });
        // Independent live check: Jupiter's quote for the same sale into the pool as it is now.
        let jupiter: { back: number | null; diff: number | null } = { back: null, diff: null };
        if (result.mode === 'curve' && result.crossCheck) {
          try {
            const back = await jupiterSell(
              result.token.mint,
              result.pool.quoteMint,
              result.crossCheck.tokens,
              result.token.decimals,
              result.pool.quoteIsSol ? 9 : 6,
            );
            if (back) jupiter = { back, diff: result.crossCheck.predicted / back - 1 };
          } catch {
            /* cross-check only */
          }
        } else if (result.mode === 'jupiter') {
          jupiter = { back: result.entry.exitValue, diff: 0 };
        }
        return json({ ...result, jupiter });
      } catch (e) {
        if (e instanceof RateLimited) return json({ error: e.message }, 429);
        if (e instanceof NotFound) return json({ error: e.message }, 404);
        if (e instanceof Unsupported) return json({ error: e.message }, 422);
        return json({ error: 'Something went wrong reading that token. Try again.' }, 502);
      }
    }
    if (url.pathname === '/api/exit') {
      const address = (url.searchParams.get('address') ?? '').trim();
      const tokens = Number(url.searchParams.get('tokens'));
      if (!ADDR.test(address)) return json({ error: 'Paste a Solana token or pool address.' }, 400);
      if (!(tokens > 0)) return json({ error: 'Token amount must be positive.' }, 400);
      try {
        const spend = Number(url.searchParams.get('spend') ?? '0');
        return json(await exitNow(env, address, tokens, spend > 0 ? spend : 0));
      } catch (e) {
        if (e instanceof RateLimited) return json({ error: e.message }, 429);
        if (e instanceof NotFound) return json({ error: e.message }, 404);
        if (e instanceof Unsupported) return json({ error: e.message }, 422);
        return json({ error: 'Could not price that position. Try again.' }, 502);
      }
    }
    if (url.pathname === '/api/trending') {
      try {
        const pools = await trendingPools(env);
        return json({ pools }, 200, 'public, max-age=120');
      } catch (e) {
        if (e instanceof RateLimited) return json({ error: e.message }, 429);
        return json({ pools: [] }, 200, 'no-store');
      }
    }
    if (url.pathname === '/api/search') {
      const q = (url.searchParams.get('q') ?? '').trim();
      if (q.length < 2 || q.length > 64) return json({ results: [] }, 200);
      try {
        const results = await searchTokens(env, q);
        return json({ results }, 200, 'public, max-age=60');
      } catch (e) {
        if (e instanceof RateLimited) return json({ error: e.message }, 429);
        return json({ results: [] }, 200, 'no-store');
      }
    }
    if (url.pathname === '/' && url.searchParams.get('t') && env.ASSETS && PREVIEW_BOT.test(req.headers.get('user-agent') ?? '')) {
      return withPreview(req, url, env);
    }
    if (env.ASSETS) return env.ASSETS.fetch(req);
    return new Response('Not found', { status: 404 });
  },
} satisfies ExportedHandler<Env & { ASSETS?: Fetcher }>;
