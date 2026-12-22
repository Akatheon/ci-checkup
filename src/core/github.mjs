import { execFile } from "node:child_process";

/**
 * A small client for api.github.com: read-only GET requests, with pagination and the rate limit kept in view.
 * The token is held in memory for the requests and never printed, logged or written anywhere.
 */

export class GitHubError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

/**
 * A token for api.github.com, in this order: GH_TOKEN, GITHUB_TOKEN, then the GitHub CLI's own login (`gh auth token`).
 * Returns null when there is none: public repositories can still be read, under GitHub's low anonymous limit.
 */
export async function resolveToken(env = process.env) {
  if (env.GH_TOKEN) return env.GH_TOKEN;
  if (env.GITHUB_TOKEN) return env.GITHUB_TOKEN;
  return await new Promise((resolve) => {
    execFile("gh", ["auth", "token"], { timeout: 10_000 }, (error, stdout) => {
      const token = error ? "" : String(stdout).trim();
      resolve(token || null);
    });
  });
}

const toNumber = (value) => (value === null || value === undefined || value === "" ? null : Number(value));

/** The URL of the next page in a `link` header, or null. */
export function nextLink(header) {
  if (!header) return null;
  for (const part of header.split(",")) {
    const m = part.match(/<([^>]+)>\s*;\s*rel="next"/);
    if (m) return m[1];
  }
  return null;
}

export function createClient({ token = null, baseUrl = "https://api.github.com", fetchImpl = globalThis.fetch, userAgent = "ci-checkup", retryDelay = 1500 } = {}) {
  let requests = 0;
  let remaining = null;
  let resetAt = null;

  const pause = (ms) => new Promise((r) => setTimeout(r, ms));

  /** A dropped connection, before the answer or halfway through its body (`terminated`). */
  const isDrop = (error) =>
    !(error instanceof GitHubError) &&
    (error.retry || error.name === "TypeError" || /fetch failed|terminated|aborted|ECONNRESET|ETIMEDOUT|EAI_AGAIN|UND_ERR|socket/i.test(`${error.message} ${error.cause?.code ?? ""}`));

  /**
   * Runs `work` again on a dropped connection or a server error, a few times, a little later each time: a checkup makes
   * hundreds of requests, and one network blip should not end it. The whole exchange is repeated, body included, since
   * a connection can drop while the answer is being read.
   */
  async function steady(work, tries = 4) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await work(attempt < tries);
      } catch (error) {
        if (!isDrop(error) || attempt >= tries) throw error;
        await pause(retryDelay * attempt);
      }
    }
  }

  async function send(url, init, mayRetry) {
    const res = await fetchImpl(url, init);
    if (mayRetry && [502, 503, 504].includes(res.status)) throw Object.assign(new Error(`GitHub answered ${res.status}`), { retry: true });
    // GitHub's short "slow down" limit: it says how many seconds to wait, and the hourly allowance is not used up.
    const wait = Number(res.headers.get("retry-after"));
    if (mayRetry && (res.status === 403 || res.status === 429) && wait > 0 && wait <= 90) {
      await pause(wait * 1000);
      throw Object.assign(new Error("GitHub asked for a pause"), { retry: true });
    }
    return res;
  }

  /** One GET, its body read by `read(res)`. */
  async function request(pathOrUrl, params, read) {
    return await steady(async (mayRetry) => await read(await open(pathOrUrl, params, mayRetry)));
  }

  async function open(pathOrUrl, params, mayRetry) {
    const url = new URL(/^https?:/.test(pathOrUrl) ? pathOrUrl : baseUrl + pathOrUrl);
    for (const [key, value] of Object.entries(params ?? {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    const headers = { accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "user-agent": userAgent };
    if (token) headers.authorization = `Bearer ${token}`;
    const apiOrigin = new URL(baseUrl).origin;
    let res = await send(url, { headers, redirect: "manual" }, mayRetry);
    requests += 1;
    remaining = toNumber(res.headers.get("x-ratelimit-remaining"));
    resetAt = toNumber(res.headers.get("x-ratelimit-reset"));
    // Redirects are followed by hand so the token never leaves GitHub's API: an artifact's zip redirects to a signed
    // storage address, which gets no Authorization header (and needs none).
    let current = url;
    for (let hop = 0; hop < 5 && res.status >= 300 && res.status < 400 && res.headers.get("location"); hop += 1) {
      current = new URL(res.headers.get("location"), current);
      const sameApi = current.origin === apiOrigin;
      res = await send(current, { headers: sameApi ? headers : { "user-agent": userAgent }, redirect: "manual" }, mayRetry);
    }
    if (!res.ok) {
      let message = `GitHub answered ${res.status} for ${url.pathname}`;
      if ((res.status === 403 || res.status === 429) && remaining === 0) {
        message = token
          ? `GitHub's rate limit for this login is used up until ${new Date((resetAt ?? 0) * 1000).toISOString()}`
          : `GitHub's limit without a login (60 requests an hour) is used up until ${new Date((resetAt ?? 0) * 1000).toISOString()}. Sign in with \`gh auth login\`, or set GH_TOKEN, and run it again.`;
      } else if (res.status === 404) {
        message = `Not found, or not visible to this login: ${url.pathname}`;
      } else if (res.status === 401) {
        message = "GitHub refused the token (401). Sign in again with `gh auth login`, or set GH_TOKEN.";
      }
      throw new GitHubError(message, res.status);
    }
    return res;
  }

  async function get(path, params) {
    return await request(path, params, (res) => res.json());
  }

  /** Every item of a paginated list, page by page. `key` names the array in an object response (`workflow_runs`, `jobs`). */
  async function* pages(path, params, key) {
    let next = path;
    let query = params;
    while (next) {
      const { body, link } = await request(next, query, async (res) => ({ body: await res.json(), link: res.headers.get("link") }));
      yield key ? (body[key] ?? []) : body;
      next = nextLink(link);
      query = undefined; // the next link carries the query
    }
  }

  async function all(path, params, key, limit = Infinity) {
    const out = [];
    for await (const page of pages(path, params, key)) {
      for (const item of page) {
        out.push(item);
        if (out.length >= limit) return out;
      }
    }
    return out;
  }

  /** The raw bytes at a path (an artifact's zip, for example). */
  async function bytes(path, params) {
    return await request(path, params, async (res) => Buffer.from(await res.arrayBuffer()));
  }

  return {
    get,
    pages,
    all,
    bytes,
    authenticated: Boolean(token),
    stats: () => ({ requests, remaining, resetAt }),
  };
}

/** `owner/repo` from `owner/repo`, a github.com URL, or a git remote. */
export function parseRepo(input) {
  const text = String(input ?? "").trim();
  const m =
    text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i) ||
    text.match(/^git@github\.com:([\w.-]+)\/([\w.-]+?)(?:\.git)?$/i) ||
    text.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (!m) return null;
  return `${m[1]}/${m[2]}`;
}
