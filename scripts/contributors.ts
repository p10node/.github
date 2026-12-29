/**
 * Write the Contributors table of the organization profile (profile/README.md) from GitHub's own record: every
 * author of a commit on the default branch of a public repository of the organization, as GitHub's contributors API
 * counts them, most commits first, then by name.
 *
 *   bun scripts/contributors.ts           rewrite the table between its two markers in profile/README.md
 *   bun scripts/contributors.ts --check   change nothing; exit 1 if the table is out of date
 *
 * The token comes from GITHUB_TOKEN or GH_TOKEN, else from `gh auth token`; without one GitHub allows 60 requests
 * an hour, about one per repository, and does not say whose pull request holds a commit of a tool.
 *
 * Left out: the lead, bots, and web-flow (GitHub's committer for merges and edits made in the browser). A bot is also
 * left out when GitHub lists its commits under no account, only under the bot's noreply address: the workflow that
 * runs this script commits the table that way.
 * One person: a contributor with a second account, or with commits under an email no account claims, is folded into
 * one login in SAME_PERSON. An email no account claims and SAME_PERSON does not name stops the script, so nobody is
 * dropped or credited without a decision. The script then says who opened the pull requests that hold those commits,
 * and writes the line to add when that is one person.
 * A tool: an agent that commits under its own name for whoever runs it, named in TOOLS. Each of its commits counts
 * for who opened the pull request that holds it, and for nobody when only the lead's pull requests hold it.
 * Not seen: Co-authored-by trailers, forks, private repositories, and commits off the default branch. GitHub also
 * caches the count, so a commit can take a few hours to show.
 */
import { join, resolve } from 'node:path';

const ORG = 'p10node';
const README = join(resolve(import.meta.dir, '..'), 'profile/README.md');
const START = '<!-- contributors: written by scripts/contributors.ts, edit SAME_PERSON or LEFT_OUT there -->';
const END = '<!-- /contributors -->';
const PER_ROW = 6;

/** Accounts never listed, lowercase: the lead under both accounts, and GitHub's web committer. */
const LEFT_OUT = new Set(['pierreneter', 'lptenoss', 'web-flow']);

/** A second account (lowercase login) or an email no account claims → the login the person is listed under. */
const SAME_PERSON: Readonly<Record<string, string>> = {
  'markus-kroemer': 'mkroemer',
  '414082+barble@user.noreply.gitee.com': 'barble',
  'persephone@dosilva.net': 'p3rsephone',
};

/**
 * Tools that write commits for whoever runs them, lowercase: the login GitHub counts their commits under, or the
 * email when no account claims it. A tool is never listed; who its commits count for is in writtenFor.
 * GitHub calls the first three a user, not a bot, so without their names here they would be listed as people.
 */
const TOOLS = new Set([
  'claude', // Claude <noreply@anthropic.com>, Claude Code on the web
  'cursoragent', // Cursor Agent <cursoragent@cursor.com>
  'openhands-agent', // openhands <openhands@all-hands.dev>
  'pr-ai@users.noreply.github.com', // PR-AI; GitHub shows its commits under an organization of that name, not its own
]);

/**
 * The noreply address of a GitHub App's bot account, such as 41898569+github-actions[bot]@users.noreply.github.com.
 * A person's login cannot contain `[bot]`, so no person's commits are dropped by this.
 */
const BOT_EMAIL = /^(\d+\+)?[a-z0-9-]+\[bot\]@users\.noreply\.github\.com$/i;

type Contributor =
  | { type: 'User' | 'Bot' | 'Organization'; login: string; contributions: number }
  | { type: 'Anonymous'; name: string; email: string; contributions: number };

async function token(): Promise<string | undefined> {
  const env = process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
  if (env) return env;
  try {
    const gh = Bun.spawnSync(['gh', 'auth', 'token']);
    const out = gh.stdout.toString().trim();
    return gh.exitCode === 0 && out ? out : undefined;
  } catch {
    return undefined; // no gh on this machine
  }
}

const auth = await token();
const headers: Record<string, string> = {
  accept: 'application/vnd.github+json',
  'x-github-api-version': '2022-11-28',
  ...(auth ? { authorization: `Bearer ${auth}` } : {}),
};

/** Every page of a GitHub list. An empty repository answers 204, an empty list. */
async function all<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  let url: string | undefined = `https://api.github.com${path}`;
  while (url) {
    const res = await fetch(url, { headers });
    if (res.status === 204) break;
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${url}\n${await res.text()}`);
    out.push(...((await res.json()) as T[]));
    url = res.headers.get('link')?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
  }
  return out;
}

/**
 * The answer to a GraphQL query, asked up to three times. An answer that carries errors is no answer: half of one
 * would count commits for the wrong people.
 */
async function graphql<T>(query: string): Promise<T> {
  if (!auth) throw new Error('GitHub answers GraphQL to a token only: set GITHUB_TOKEN, or sign in with gh');
  for (let attempt = 1; ; attempt++) {
    let said: string;
    let wait = 5_000 * attempt;
    try {
      const res = await fetch('https://api.github.com/graphql', {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify({ query }),
      });
      const text = await res.text();
      const body = (() => {
        try {
          return JSON.parse(text) as { data?: T; errors?: unknown };
        } catch {
          return {};
        }
      })();
      if (res.ok && body.data && !body.errors) return body.data;
      said = `GitHub answered ${res.status} for a GraphQL query\n${text.slice(0, 2000)}`;
      wait = Math.max(wait, Number(res.headers.get('retry-after') ?? 0) * 1000);
    } catch (e) {
      said = `GitHub did not answer a GraphQL query: ${e instanceof Error ? e.message : e}`;
    }
    if (attempt === 3 || wait > 120_000) throw new Error(said);
    await Bun.sleep(wait);
  }
}

/** Searches, or pull requests, asked for in one GraphQL query: enough to be quick, few enough to be answered. */
const AT_ONCE = 25;

function groups<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The lead under either account, or a tool: whose pull request says nothing about whose a commit is. */
function nobodys(login: string): boolean {
  return LEFT_OUT.has((SAME_PERSON[login.toLowerCase()] ?? login).toLowerCase()) || TOOLS.has(login.toLowerCase());
}

/**
 * Who the commits under one name count for, when the name is not a person's: a tool, or an email no account claims.
 * A commit counts for who opened the earliest pull request that holds it. The lead's pull requests do not count:
 * they gather other people's commits to merge them. A commit no other pull request holds is the lead's, or was
 * pushed without one, and counts for nobody.
 *
 * GitHub's search finds a pull request by a commit in it, also when the commit reached the default branch inside a
 * later pull request, which the commit's own record of its pull requests does not show. The search finds a pull
 * request that only names the commit too, so the commits of each pull request are read to be sure. GitHub lists 250
 * of them at most: a longer pull request is taken at the search's word.
 */
async function writtenFor(repo: string, name: string): Promise<{ commits: number; by: Map<string, number> }> {
  const shas = (
    await all<{ sha: string }>(`/repos/${ORG}/${repo}/commits?author=${encodeURIComponent(name)}&per_page=100`)
  ).map((c) => c.sha);
  // Both are written into a query.
  if (!/^[\w.-]+$/.test(repo)) throw new Error(`a repository named ${repo}`);
  for (const sha of shas) if (!/^[0-9a-f]{40,64}$/.test(sha)) throw new Error(`a commit named ${sha}`);

  // The pull requests of people that the search finds for each commit, the earliest first.
  type Found = { nodes: { number?: number; author?: { login: string; __typename: string } | null }[] };
  const found = new Map<string, { number: number; login: string }[]>();
  for (const some of groups(shas, AT_ONCE)) {
    const asked = some.map(
      (sha, i) =>
        `c${i}: search(type: ISSUE, first: 100, query: "${sha} repo:${ORG}/${repo} is:pr sort:created-asc") ` +
        `{ nodes { ... on PullRequest { number author { login __typename } } } }`,
    );
    const data = await graphql<Record<string, Found>>(`{ ${asked.join('\n')} }`);
    some.forEach((sha, i) => {
      const prs = data[`c${i}`].nodes.flatMap((pr) =>
        pr.number && pr.author?.__typename === 'User' && !nobodys(pr.author.login)
          ? [{ number: pr.number, login: pr.author.login }]
          : [],
      );
      found.set(sha, prs.sort((a, b) => a.number - b.number));
    });
  }

  // The commits of each of those pull requests, and whether GitHub gave them all.
  type Held = { commits: { totalCount: number; nodes: { commit: { oid: string } }[] } };
  const held = new Map<number, { shas: Set<string>; whole: boolean }>();
  const numbers = [...new Set([...found.values()].flat().map((pr) => pr.number))];
  for (const some of groups(numbers, AT_ONCE)) {
    const asked = some.map(
      (n) => `p${n}: pullRequest(number: ${n}) { commits(first: 100) { totalCount nodes { commit { oid } } } }`,
    );
    const data = await graphql<{ repository: Record<string, Held> }>(
      `{ repository(owner: "${ORG}", name: "${repo}") { ${asked.join('\n')} } }`,
    );
    for (const n of some) {
      const { totalCount, nodes } = data.repository[`p${n}`].commits;
      let list = nodes.map((node) => node.commit.oid);
      if (totalCount > list.length) {
        list = (await all<{ sha: string }>(`/repos/${ORG}/${repo}/pulls/${n}/commits?per_page=100`)).map((c) => c.sha);
      }
      held.set(n, { shas: new Set(list), whole: list.length >= totalCount });
    }
  }

  const by = new Map<string, number>();
  for (const sha of shas) {
    const pr = found.get(sha)?.find((p) => held.get(p.number)?.shas.has(sha) || held.get(p.number)?.whole === false);
    if (pr) by.set(pr.login, (by.get(pr.login) ?? 0) + 1);
  }
  return { commits: shas.length, by };
}

const repos = (await all<{ name: string; fork: boolean }>(`/orgs/${ORG}/repos?type=public&per_page=100`))
  .filter((r) => !r.fork)
  .map((r) => r.name)
  .sort();

/** A person, under their listed login: every account seen, commits per account, repositories. */
type Person = { login: string; accounts: Map<string, number>; repos: Set<string>; commits: number };
const people = new Map<string, Person>();
const unclaimed: { repo: string; name: string; email: string; commits: number }[] = [];
const tools: string[] = [];

/** Count commits in a repository for an account. `spelled`: the login is as GitHub spells it, not as typed here. */
function credit(repo: string, account: string, commits: number, spelled: boolean): void {
  const login = SAME_PERSON[account.toLowerCase()] ?? account;
  if (LEFT_OUT.has(login.toLowerCase())) return;

  const key = login.toLowerCase();
  const person = people.get(key) ?? { login, accounts: new Map(), repos: new Set(), commits: 0 };
  // The API's spelling of a login beats the one typed in SAME_PERSON.
  if (account.toLowerCase() === key && spelled) person.login = account;
  const shown = account.toLowerCase() === key ? person.login : account;
  person.accounts.set(shown, (person.accounts.get(shown) ?? 0) + commits);
  person.repos.add(repo);
  person.commits += commits;
  people.set(key, person);
}

for (const repo of repos) {
  for (const c of await all<Contributor>(`/repos/${ORG}/${repo}/contributors?anon=1&per_page=100`)) {
    const name = (c.type === 'Anonymous' ? c.email : c.login).toLowerCase();
    if (TOOLS.has(name)) {
      const { commits, by } = await writtenFor(repo, name);
      const nobody = commits - [...by.values()].reduce((sum, n) => sum + n, 0);
      const counted = [...by].map(([login, n]) => `${login} ${n}`);
      if (nobody) counted.push(`nobody ${nobody}`);
      tools.push(`       ${name} in ${repo}, ${commits} commit(s): ${counted.join(', ') || 'none'}`);
      for (const [login, n] of by) credit(repo, login, n, true);
    } else if (c.type === 'Anonymous') {
      if (BOT_EMAIL.test(c.email)) continue;
      const login = SAME_PERSON[name];
      if (login) credit(repo, login, c.contributions, false);
      else unclaimed.push({ repo, name: c.name, email: c.email, commits: c.contributions });
    } else if (c.type !== 'Bot' && !c.login.endsWith('[bot]')) {
      credit(repo, c.login, c.contributions, true);
    }
  }
}

if (unclaimed.length) {
  const lines: string[] = [];
  for (const u of unclaimed) {
    const who = `${u.repo}: ${u.name} <${u.email}>, ${u.commits} commit(s)`;
    let held: string;
    let line = '';
    try {
      const by = [...(await writtenFor(u.repo, u.email)).by];
      held = by.length
        ? `in pull requests of ${by.map(([login, n]) => `${login} (${n})`).join(', ')}`
        : `in no pull request but the lead's`;
      if (by.length === 1) line = `'${u.email.toLowerCase()}': '${by[0][0]}',`;
    } catch (e) {
      const why = String(e instanceof Error ? e.message : e).split('\n')[0];
      held = `whose pull requests hold them was not found: ${why}`;
    }
    lines.push(`  ${who}\n    ${held}${line && `\n    ${line}`}`);
    // On the page of a failed run of the workflow, so the reason is read without opening the log.
    if (process.env.GITHUB_ACTIONS) {
      const person = line ? `the line ${line}` : `the email, mapped to the person's login`;
      const text = `${who}, ${held}. A tool's address goes in TOOLS. A person's goes in SAME_PERSON: ${person}`;
      const data = text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
      console.log(`::error file=scripts/contributors.ts,title=An email no GitHub account claims::${data}`);
    }
  }
  console.error(
    `Commits under an email no GitHub account claims. Add each in scripts/contributors.ts: to SAME_PERSON, mapped\n` +
      `to the person's login (or to pierreneter to leave it out), or to TOOLS when a tool commits under it for\n` +
      `whoever runs it:\n${lines.join('\n')}`,
  );
  process.exit(1);
}

const listed = [...people.values()].sort(
  (a, b) => b.commits - a.commits || a.login.localeCompare(b.login, 'en', { sensitivity: 'base' }),
);

/** The login the avatar shows first, then any other account of the same person, most commits first. */
function cell(p: Person): string {
  const others = [...p.accounts]
    .filter(([a]) => a.toLowerCase() !== p.login.toLowerCase())
    .sort((a, b) => b[1] - a[1])
    .map(([a]) => a);
  const url = (login: string) => `https://github.com/${login}`;
  const avatar = `<img src="${url(p.login)}.png?size=96" width="48" height="48" alt="${p.login}">`;
  if (!others.length) return `<td align="center"><a href="${url(p.login)}">${avatar}<br><sub>${p.login}</sub></a></td>`;
  const names = [p.login, ...others].map((a) => `<a href="${url(a)}">${a}</a>`).join(',<br>');
  return `<td align="center"><a href="${url(p.login)}">${avatar}</a><br><sub>${names}</sub></td>`;
}

const rows: string[] = [];
for (let i = 0; i < listed.length; i += PER_ROW) {
  rows.push(`  <tr>\n${listed.slice(i, i + PER_ROW).map((p) => `    ${cell(p)}`).join('\n')}\n  </tr>`);
}
const table = `${START}\n<table>\n${rows.join('\n')}\n</table>\n${END}`;

const readme = await Bun.file(README).text();
const from = readme.indexOf(START);
const to = readme.indexOf(END);
if (from < 0 || to < from) throw new Error(`profile/README.md has lost its markers:\n${START}\n${END}`);
const next = readme.slice(0, from) + table + readme.slice(to + END.length);

for (const p of listed) console.log(`${String(p.commits).padStart(5)}  ${p.login.padEnd(20)} ${[...p.repos].join(' ')}`);
console.log(`${listed.length} contributors across ${repos.length} public repositories of ${ORG}`);
if (tools.length) {
  console.log(`Commits of tools, counted for who opened the pull request that holds them:\n${tools.join('\n')}`);
}

// Who the new table adds and drops, by the avatar each cell shows. The workflow puts these lines in its commit message.
const shown = (block: string) => [...block.matchAll(/github\.com\/([A-Za-z0-9-]+)\.png/g)].map((m) => m[1]);
const before = shown(readme.slice(from, to));
const after = listed.map((p) => p.login);
const has = (logins: string[], login: string) => logins.some((l) => l.toLowerCase() === login.toLowerCase());
const added = after.filter((l) => !has(before, l));
const dropped = before.filter((l) => !has(after, l));
if (added.length) console.log(`new: ${added.join(', ')}`);
if (dropped.length) console.log(`gone: ${dropped.join(', ')}`);

if (next === readme) {
  console.log('profile/README.md is up to date');
} else if (process.argv.includes('--check')) {
  console.error('profile/README.md is out of date: run bun scripts/contributors.ts');
  process.exit(1);
} else {
  await Bun.write(README, next);
  console.log('profile/README.md rewritten');
}
