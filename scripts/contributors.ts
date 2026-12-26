/**
 * Write the Contributors table of the organization profile (profile/README.md) from GitHub's own record: every
 * author of a commit on the default branch of a public repository of the organization, as GitHub's contributors API
 * counts them, most commits first, then by name.
 *
 *   bun scripts/contributors.ts           rewrite the table between its two markers in profile/README.md
 *   bun scripts/contributors.ts --check   change nothing; exit 1 if the table is out of date
 *
 * The token comes from GITHUB_TOKEN or GH_TOKEN, else from `gh auth token`; without one GitHub allows 60 requests
 * an hour, about one per repository.
 *
 * Left out: the lead, bots, and web-flow (GitHub's committer for merges and edits made in the browser). A bot is also
 * left out when GitHub lists its commits under no account, only under the bot's noreply address: the workflow that
 * runs this script commits the table that way.
 * One person: a contributor with a second account, or with commits under an email no account claims, is folded into
 * one login in SAME_PERSON. An email no account claims and SAME_PERSON does not name stops the script, so nobody is
 * dropped or credited without a decision.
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

const repos = (await all<{ name: string; fork: boolean }>(`/orgs/${ORG}/repos?type=public&per_page=100`))
  .filter((r) => !r.fork)
  .map((r) => r.name)
  .sort();

/** A person, under their listed login: every account seen, commits per account, repositories. */
type Person = { login: string; accounts: Map<string, number>; repos: Set<string>; commits: number };
const people = new Map<string, Person>();
const unclaimed: string[] = [];

for (const repo of repos) {
  for (const c of await all<Contributor>(`/repos/${ORG}/${repo}/contributors?anon=1&per_page=100`)) {
    let account: string;
    if (c.type === 'Anonymous') {
      if (BOT_EMAIL.test(c.email)) continue;
      const login = SAME_PERSON[c.email.toLowerCase()];
      if (!login) {
        unclaimed.push(`  ${repo}: ${c.name} <${c.email}>, ${c.contributions} commit(s)`);
        continue;
      }
      account = login;
    } else {
      if (c.type === 'Bot' || c.login.endsWith('[bot]')) continue;
      account = c.login;
    }
    const login = SAME_PERSON[account.toLowerCase()] ?? account;
    if (LEFT_OUT.has(login.toLowerCase())) continue;

    const key = login.toLowerCase();
    const person = people.get(key) ?? { login, accounts: new Map(), repos: new Set(), commits: 0 };
    // The API's spelling of a login beats the one typed in SAME_PERSON.
    if (account.toLowerCase() === key && c.type !== 'Anonymous') person.login = account;
    const shown = account.toLowerCase() === key ? person.login : account;
    person.accounts.set(shown, (person.accounts.get(shown) ?? 0) + c.contributions);
    person.repos.add(repo);
    person.commits += c.contributions;
    people.set(key, person);
  }
}

if (unclaimed.length) {
  console.error(
    `Commits under an email no GitHub account claims. Add each to SAME_PERSON in scripts/contributors.ts,\n` +
      `mapped to the person's login (or to pierreneter to leave it out):\n${unclaimed.join('\n')}`,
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
