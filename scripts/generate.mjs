#!/usr/bin/env node
/**
 * 水人Morphling — GitHub Profile Telemetry & SVG Renderer
 * Visual Motif: Kamen Rider Ex-Aid Mighty Brothers XX (Amber / Cyan) × Underground Audio EQ
 *
 * Zero external npm dependencies (Node 20/22+ native fetch & fs/promises).
 *
 * Usage:
 *   Full GraphQL mode (GitHub Actions / local with PAT):
 *     GH_TOKEN=ghp_xxx GH_USER=your_github_login node scripts/generate.mjs
 *
 *   Quick public REST preview mode (no token needed — fetches your real public repos & profile):
 *     node scripts/generate.mjs --user your_github_login
 *
 *   Offline demo layout preview:
 *     node scripts/generate.mjs --demo
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const ASSETS_DIR = resolve(ROOT_DIR, 'assets');
const CONFIG_PATH = resolve(ROOT_DIR, 'profile.config.json');

const IS_DEMO = process.argv.includes('--demo');
const USER_ARG_IDX = process.argv.indexOf('--user');
const CLI_USER = USER_ARG_IDX !== -1 ? process.argv[USER_ARG_IDX + 1] : null;

const FONT_MONO =
  "'JetBrains Mono', 'Fira Code', 'SFMono-Regular', ui-monospace, Menlo, Consolas, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', monospace";
const FONT_DISPLAY =
  "'JetBrains Mono', 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";

const PALETTE = {
  bg0: '#05070e',
  bg1: '#0a0f1f',
  bg2: '#070a15',
  panel: '#0d1224',
  panelAlt: '#10172d',
  border: '#1c2645',
  borderHi: '#2a3963',
  xxR: '#FF8A00',
  xxRLight: '#FFD055',
  xxRDeep: '#D95D00',
  xxL: '#00E5FF',
  xxLLight: '#80F4FF',
  xxLDeep: '#0092C8',
  scarf: '#FF2A4B',
  scarfLight: '#FF7A90',
  hpGreen: '#39FF88',
  violet: '#A855F7',
  textHi: '#F2F6FF',
  textMid: '#C5D2EE',
  textDim: '#68799E',
};

const LANG_COLORS = {
  TypeScript: '#3178C6',
  JavaScript: '#F7DF1E',
  Python: '#3776AB',
  Rust: '#FF7043',
  Go: '#00ADD8',
  'C++': '#F34B7D',
  C: '#94A3B8',
  'C#': '#22C55E',
  Java: '#F59E0B',
  Kotlin: '#A855F7',
  Swift: '#FF6B4A',
  Vue: '#41B883',
  Svelte: '#FF3E00',
  HTML: '#FF6B35',
  CSS: '#38BDF8',
  SCSS: '#EC4899',
  Shell: '#39FF88',
  Dart: '#00D2B8',
  Lua: '#3B82F6',
  Ruby: '#EF4444',
  PHP: '#818CF8',
  'Jupyter Notebook': '#F97316',
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString('en-US');
}

function truncate(str, maxVisualUnits) {
  const s = String(str ?? '').trim();
  let units = 0;
  let out = '';
  for (const ch of s) {
    const w = /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/.test(ch) ? 1.8 : 1;
    if (units + w > maxVisualUnits) return `${out.trimEnd()}…`;
    units += w;
    out += ch;
  }
  return out;
}

function visualWidth(str, fontSize = 13) {
  let units = 0;
  for (const ch of String(str ?? '')) {
    if (/[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/.test(ch)) {
      units += 1.05;
    } else if (ch === ' ') {
      units += 0.42;
    } else {
      units += 0.62;
    }
  }
  return Math.ceil(units * fontSize);
}

async function loadConfig() {
  const raw = await readFile(CONFIG_PATH, 'utf8');
  return JSON.parse(raw);
}

async function loadLocalAvatarDataUri(relativePath) {
  try {
    const absPath = resolve(ROOT_DIR, relativePath);
    const buf = await readFile(absPath);
    const ext = absPath.toLowerCase().split('.').pop();
    const mime =
      ext === 'png'
        ? 'image/png'
        : ext === 'webp'
          ? 'image/webp'
          : ext === 'gif'
            ? 'image/gif'
            : 'image/jpeg';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

async function fetchImageAsDataUri(url) {
  if (!url) return null;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'morphling-profile-generator' },
    });
    if (!res.ok) return null;
    const mime = res.headers.get('content-type')?.split(';')[0] || 'image/png';
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

// ============================================================================
// GitHub GraphQL Queries (Full Mode — used in GitHub Actions)
// ============================================================================

const PROFILE_QUERY = `
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    id
    login
    name
    bio
    location
    createdAt
    avatarUrl(size: 320)
    followers { totalCount }
    following { totalCount }
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC) { totalCount }
    pullRequests { totalCount }
    issues { totalCount }
    organizations(first: 10) {
      nodes {
        login
        name
        description
        createdAt
        avatarUrl(size: 160)
        repositories(privacy: PUBLIC) { totalCount }
      }
    }
    pinnedItems(first: 4, types: [REPOSITORY]) {
      nodes {
        ... on Repository {
          name
          nameWithOwner
          description
          stargazerCount
          forkCount
          isFork
          primaryLanguage { name color }
          updatedAt
        }
      }
    }
    contributionsCollection(from: $from, to: $to) {
      totalCommitContributions
      totalPullRequestContributions
      totalIssueContributions
      totalRepositoryContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            weekday
            contributionCount
          }
        }
      }
    }
  }
}
`;

const REPOS_QUERY = `
query($login: String!, $cursor: String) {
  user(login: $login) {
    repositories(
      first: 50
      after: $cursor
      ownerAffiliations: OWNER
      privacy: PUBLIC
      orderBy: { field: PUSHED_AT, direction: DESC }
    ) {
      pageInfo { hasNextPage endCursor }
      nodes {
        name
        nameWithOwner
        description
        isFork
        isArchived
        stargazerCount
        forkCount
        pushedAt
        updatedAt
        primaryLanguage { name color }
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges {
            size
            node { name color }
          }
        }
        defaultBranchRef { name }
      }
    }
  }
}
`;

const HISTORY_QUERY = `
query($owner: String!, $name: String!, $authorId: ID!, $since: GitTimestamp!, $cursor: String) {
  repository(owner: $owner, name: $name) {
    defaultBranchRef {
      target {
        ... on Commit {
          history(first: 100, after: $cursor, author: { id: $authorId }, since: $since) {
            pageInfo { hasNextPage endCursor }
            nodes { committedDate }
          }
        }
      }
    }
  }
}
`;

const ORG_QUERY = `
query($login: String!) {
  organization(login: $login) {
    login
    name
    description
    createdAt
    avatarUrl(size: 160)
    repositories(privacy: PUBLIC) { totalCount }
  }
}
`;

async function graphql(token, query, variables) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'morphling-profile-generator',
    },
    body: JSON.stringify({ query, variables }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`GitHub GraphQL HTTP ${res.status}: ${text.slice(0, 300)}`);
  }

  const json = await res.json();
  if (json.errors?.length && !json.data) {
    throw new Error(`GitHub GraphQL Error: ${JSON.stringify(json.errors)}`);
  }
  return json.data;
}

function computeStreaks(days) {
  let longest = 0;
  let run = 0;
  let bestDay = { date: '', count: 0 };

  for (const d of days) {
    if (d.contributionCount > bestDay.count) {
      bestDay = { date: d.date, count: d.contributionCount };
    }
    if (d.contributionCount > 0) {
      run += 1;
      if (run > longest) longest = run;
    } else {
      run = 0;
    }
  }

  let current = 0;
  for (let i = days.length - 1; i >= 0; i -= 1) {
    if (days[i].contributionCount > 0) {
      current += 1;
    } else if (i === days.length - 1) {
      continue;
    } else {
      break;
    }
  }

  return { current, longest, bestDay };
}

function classifyChronotype(hourCounts) {
  const total = hourCounts.reduce((a, b) => a + b, 0);
  if (!total) return { label: 'STANDBY', accent: PALETTE.xxL };
  const buckets = {
    early: hourCounts.slice(5, 10).reduce((a, b) => a + b, 0),
    day: hourCounts.slice(10, 17).reduce((a, b) => a + b, 0),
    evening: hourCounts.slice(17, 22).reduce((a, b) => a + b, 0),
    night: [...hourCounts.slice(22, 24), ...hourCounts.slice(0, 5)].reduce((a, b) => a + b, 0),
  };
  const top = Object.entries(buckets).sort((a, b) => b[1] - a[1])[0][0];
  if (top === 'night') return { label: 'NIGHT OWL', accent: PALETTE.scarfLight };
  if (top === 'evening') return { label: 'EVENING CODER', accent: PALETTE.xxR };
  if (top === 'early') return { label: 'EARLY BIRD', accent: PALETTE.hpGreen };
  return { label: 'DAY RUNNER', accent: PALETTE.xxL };
}

async function fetchLiveData(config) {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  const login = CLI_USER || process.env.GH_USER || config.githubHandle;
  const tz = process.env.PROFILE_TZ || config.timezone || 'Asia/Shanghai';

  if (!token) {
    if (login) {
      return fetchPublicRestData(login, config, tz);
    }
    throw new Error(
      'Missing GH_TOKEN. Pass GH_TOKEN for full GraphQL telemetry, `--user <login>` for public REST preview, or `--demo` for offline preview.',
    );
  }
  if (!login) {
    throw new Error('Missing GH_USER environment variable or profile.config.json githubHandle.');
  }

  const now = new Date();
  const yearAgo = new Date(now.getTime() - 365 * 24 * 60 * 60 * 1000);

  const profileRes = await graphql(token, PROFILE_QUERY, {
    login,
    from: yearAgo.toISOString(),
    to: now.toISOString(),
  });

  const user = profileRes?.user;
  if (!user) throw new Error(`GitHub user "${login}" not found.`);

  const repos = [];
  let cursor = null;
  let pages = 0;
  while (pages < 10) {
    const repoRes = await graphql(token, REPOS_QUERY, { login, cursor });
    const conn = repoRes?.user?.repositories;
    if (!conn) break;
    repos.push(...(conn.nodes || []));
    if (!conn.pageInfo?.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
    pages += 1;
  }

  let totalStars = 0;
  let totalForksOfWork = 0;
  let sourceRepos = 0;
  let forkRepos = 0;
  const langBytes = new Map();
  const langColorMap = new Map();

  for (const r of repos) {
    if (r.isFork) {
      forkRepos += 1;
      continue;
    }
    sourceRepos += 1;
    totalStars += r.stargazerCount || 0;
    totalForksOfWork += r.forkCount || 0;
    for (const edge of r.languages?.edges || []) {
      const name = edge.node?.name;
      if (!name) continue;
      langBytes.set(name, (langBytes.get(name) || 0) + (edge.size || 0));
      if (edge.node?.color) langColorMap.set(name, edge.node.color);
    }
  }

  const totalLangBytes = [...langBytes.values()].reduce((a, b) => a + b, 0) || 1;
  const languages = [...langBytes.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 9)
    .map(([name, bytes]) => ({
      name,
      bytes,
      pct: (bytes / totalLangBytes) * 100,
      color: LANG_COLORS[name] || langColorMap.get(name) || PALETTE.xxL,
    }));

  const hourCounts = new Array(24).fill(0);
  const hourFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: '2-digit',
    hourCycle: 'h23',
  });

  const activeRepos = repos
    .filter((r) => !r.isFork && r.defaultBranchRef && new Date(r.pushedAt) >= yearAgo)
    .slice(0, 35);

  let indexedCommits = 0;
  for (const r of activeRepos) {
    let hCursor = null;
    let hPages = 0;
    while (hPages < 12) {
      try {
        const histRes = await graphql(token, HISTORY_QUERY, {
          owner: login,
          name: r.name,
          authorId: user.id,
          since: yearAgo.toISOString(),
          cursor: hCursor,
        });
        const hist = histRes?.repository?.defaultBranchRef?.target?.history;
        if (!hist) break;
        for (const c of hist.nodes || []) {
          if (!c.committedDate) continue;
          const h = Number(hourFmt.format(new Date(c.committedDate))) % 24;
          hourCounts[h] += 1;
          indexedCommits += 1;
        }
        if (!hist.pageInfo?.hasNextPage) break;
        hCursor = hist.pageInfo.endCursor;
        hPages += 1;
      } catch {
        break;
      }
    }
  }

  const weeks = user.contributionsCollection?.contributionCalendar?.weeks || [];
  const days = weeks.flatMap((w) => w.contributionDays || []);
  const weekdayTotals = new Array(7).fill(0);
  for (const d of days) {
    weekdayTotals[d.weekday] += d.contributionCount || 0;
  }
  const streaks = computeStreaks(days);

  const extraOrgs = [
    ...(config.orgs || []),
    ...(process.env.PROFILE_ORGS ? process.env.PROFILE_ORGS.split(',') : []),
  ]
    .map((s) => s.trim())
    .filter(Boolean);

  const orgMap = new Map();
  for (const org of user.organizations?.nodes || []) {
    if (org?.login) orgMap.set(org.login.toLowerCase(), org);
  }
  for (const orgLogin of extraOrgs) {
    if (orgMap.has(orgLogin.toLowerCase())) continue;
    try {
      const res = await graphql(token, ORG_QUERY, { login: orgLogin });
      if (res?.organization) orgMap.set(orgLogin.toLowerCase(), res.organization);
    } catch {
      // Ignore unavailable orgs
    }
  }

  const orgs = [];
  for (const org of [...orgMap.values()].slice(0, 4)) {
    const avatarDataUri = await fetchImageAsDataUri(org.avatarUrl);
    orgs.push({
      login: org.login,
      name: org.name || org.login,
      description: org.description || 'Public GitHub Organization',
      publicRepos: org.repositories?.totalCount || 0,
      sinceYear: org.createdAt ? new Date(org.createdAt).getUTCFullYear() : '',
      avatarDataUri,
    });
  }

  const pinned = (user.pinnedItems?.nodes || []).filter((r) => r?.name);
  const seenRepos = new Set(pinned.map((r) => r.nameWithOwner || r.name));
  const fallbackRepos = repos
    .filter((r) => !r.isFork && !r.isArchived && r.name.toLowerCase() !== login.toLowerCase())
    .sort((a, b) => b.stargazerCount - a.stargazerCount || new Date(b.pushedAt) - new Date(a.pushedAt));

  const featuredRepos = [...pinned];
  for (const r of fallbackRepos) {
    if (featuredRepos.length >= 4) break;
    const key = r.nameWithOwner || r.name;
    if (seenRepos.has(key)) continue;
    seenRepos.add(key);
    featuredRepos.push(r);
  }

  let avatarDataUri = null;
  if (config.useLocalAvatar && config.localAvatarPath) {
    avatarDataUri = await loadLocalAvatarDataUri(config.localAvatarPath);
  }
  if (!avatarDataUri) {
    avatarDataUri = await fetchImageAsDataUri(user.avatarUrl);
  }

  const createdDate = user.createdAt ? user.createdAt.slice(0, 10) : '2021-01-01';
  const daysOnGitHub = Math.max(
    1,
    Math.floor((now.getTime() - new Date(createdDate).getTime()) / (1000 * 60 * 60 * 24)),
  );
  const cc = user.contributionsCollection;

  return {
    tz,
    login: user.login,
    displayName: config.displayName || user.name || user.login,
    bio: user.bio || config.bioFallback || 'Developer',
    location: user.location || config.location || tz,
    createdDate,
    daysOnGitHub,
    avatarDataUri,
    stats: {
      publicRepos: user.repositories?.totalCount || repos.length,
      sourceRepos,
      forkRepos,
      totalStars,
      totalForksOfWork,
      contributionsYear: cc?.contributionCalendar?.totalContributions || 0,
      commitsYear: cc?.totalCommitContributions || 0,
      prsYear: cc?.totalPullRequestContributions || 0,
      prsAllTime: user.pullRequests?.totalCount || 0,
      issuesYear: cc?.totalIssueContributions || 0,
      issuesAllTime: user.issues?.totalCount || 0,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
      followers: user.followers?.totalCount || 0,
      following: user.following?.totalCount || 0,
    },
    activity: {
      hourCounts,
      indexedCommits,
      weekdayTotals,
      chronotype: classifyChronotype(hourCounts),
    },
    calendar: {
      weeks,
      totalContributions: cc?.contributionCalendar?.totalContributions || 0,
      bestDay: streaks.bestDay,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
    },
    languages,
    orgs,
    featuredRepos: featuredRepos.slice(0, 4).map((r) => ({
      name: r.name,
      nameWithOwner: r.nameWithOwner || `${login}/${r.name}`,
      description: r.description || 'No description provided.',
      stars: r.stargazerCount || 0,
      forks: r.forkCount || 0,
      language: r.primaryLanguage?.name || 'Code',
      languageColor:
        LANG_COLORS[r.primaryLanguage?.name] || r.primaryLanguage?.color || PALETTE.xxL,
    })),
  };
}

// ============================================================================
// Public GitHub REST API Mode (no token required — fetches real public repos!)
// ============================================================================

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'morphling-profile-generator',
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub REST HTTP ${res.status} for ${url}`);
  }
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'morphling-profile-generator',
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) return null;
  return res.text();
}

function parsePublicContributionsHtml(html) {
  if (!html) return null;
  // Extract tooltip counts keyed by element id: <tool-tip ... for="contribution-day-component-...">12 contributions on ...</tool-tip>
  const tipMap = new Map();
  const tipRe = /<tool-tip[^>]*\bfor="([^"]+)"[^>]*>([\s\S]*?)<\/tool-tip>/g;
  let tm;
  while ((tm = tipRe.exec(html)) !== null) {
    const id = tm[1];
    const body = tm[2].replace(/<[^>]+>/g, '').trim();
    const m = body.match(/^(\d[\d,]*)\s+contribution/i);
    tipMap.set(id, m ? Number(m[1].replace(/,/g, '')) : 0);
  }

  // Extract each day cell: <td ... id="..." data-date="YYYY-MM-DD" data-level="0..4" ...>
  const dayRe = /<td\b[^>]*\bdata-date="(\d{4}-\d{2}-\d{2})"[^>]*>/g;
  const cells = [];
  let dm;
  while ((dm = dayRe.exec(html)) !== null) {
    const tag = dm[0];
    const date = dm[1];
    const idMatch = tag.match(/\bid="([^"]+)"/);
    const lvlMatch = tag.match(/\bdata-level="(\d)"/);
    const level = lvlMatch ? Number(lvlMatch[1]) : 0;
    let count = idMatch && tipMap.has(idMatch[1]) ? tipMap.get(idMatch[1]) : null;
    if (count === null) {
      count = level === 0 ? 0 : level === 1 ? 1 : level === 2 ? 4 : level === 3 ? 8 : 15;
    }
    cells.push({ date, count });
  }
  if (!cells.length) return null;

  cells.sort((a, b) => a.date.localeCompare(b.date));
  const weeks = [];
  const weekdayTotals = new Array(7).fill(0);
  let currentWeek = [];
  for (const c of cells) {
    const wd = new Date(`${c.date}T00:00:00Z`).getUTCDay();
    if (wd === 0 && currentWeek.length) {
      weeks.push({ contributionDays: currentWeek });
      currentWeek = [];
    }
    const dayObj = { date: c.date, weekday: wd, contributionCount: c.count };
    currentWeek.push(dayObj);
    weekdayTotals[wd] += c.count;
  }
  if (currentWeek.length) weeks.push({ contributionDays: currentWeek });

  const allDays = weeks.flatMap((w) => w.contributionDays);
  const totalFromHeading = html.match(/([\d,]+)\s+contributions?\s+in\s+the\s+last\s+year/i);
  const sumCounts = allDays.reduce((a, d) => a + d.contributionCount, 0);
  const totalContributions = totalFromHeading
    ? Number(totalFromHeading[1].replace(/,/g, ''))
    : sumCounts;

  return { weeks, allDays, weekdayTotals, totalContributions };
}

function parsePinnedRepoNames(profileHtml, login) {
  if (!profileHtml) return [];
  const names = [];
  const pinSection = profileHtml.match(/class="js-pinned-items-reorder-list[\s\S]*?<\/ol>/i)?.[0] || '';
  const re = new RegExp(`href="/(${login.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/[^"/#?]+)"`, 'gi');
  let m;
  while ((m = re.exec(pinSection)) !== null) {
    const full = m[1];
    if (!names.includes(full)) names.push(full);
  }
  return names;
}

async function fetchPublicRestData(login, config, tz) {
  const [user, repos, rawOrgs, events, contribHtml, profileHtml] = await Promise.all([
    fetchJson(`https://api.github.com/users/${encodeURIComponent(login)}`),
    fetchJson(`https://api.github.com/users/${encodeURIComponent(login)}/repos?per_page=100&sort=pushed`),
    fetchJson(`https://api.github.com/users/${encodeURIComponent(login)}/orgs`).catch(() => []),
    fetchJson(`https://api.github.com/users/${encodeURIComponent(login)}/events/public?per_page=100`).catch(
      () => [],
    ),
    fetchText(`https://github.com/users/${encodeURIComponent(login)}/contributions`).catch(() => null),
    fetchText(`https://github.com/${encodeURIComponent(login)}`).catch(() => null),
  ]);

  let totalStars = 0;
  let totalForksOfWork = 0;
  let sourceRepos = 0;
  let forkRepos = 0;
  const langBytes = new Map();
  const nonForkRepos = [];

  for (const r of repos) {
    if (r.fork) {
      forkRepos += 1;
      continue;
    }
    sourceRepos += 1;
    nonForkRepos.push(r);
    totalStars += r.stargazers_count || 0;
    totalForksOfWork += r.forks_count || 0;
  }

  // Fetch accurate byte-level language stats for up to top 15 non-fork repos
  const langFetches = await Promise.all(
    nonForkRepos.slice(0, 15).map((r) => fetchJson(r.languages_url).catch(() => ({}))),
  );
  for (const obj of langFetches) {
    for (const [lang, bytes] of Object.entries(obj || {})) {
      langBytes.set(lang, (langBytes.get(lang) || 0) + Number(bytes || 0));
    }
  }
  if (!langBytes.size) {
    for (const r of nonForkRepos) {
      if (r.language) {
        langBytes.set(r.language, (langBytes.get(r.language) || 0) + Math.max(1, r.size || 1));
      }
    }
  }

  const totalLang = [...langBytes.values()].reduce((a, b) => a + b, 0) || 1;
  const languages = [...langBytes.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 9)
    .map(([name, size]) => ({
      name,
      pct: (size / totalLang) * 100,
      color: LANG_COLORS[name] || PALETTE.xxL,
    }));

  // Hourly distribution from recent public PushEvents + recent commits on active repos
  const hourCounts = new Array(24).fill(0);
  const hourFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: '2-digit', hourCycle: 'h23' });
  let indexedCommits = 0;
  let prsRecent = 0;
  let issuesRecent = 0;
  const seenShas = new Set();

  for (const ev of events) {
    if (!ev.created_at) continue;
    const h = Number(hourFmt.format(new Date(ev.created_at))) % 24;
    if (ev.type === 'PushEvent') {
      const commits = ev.payload?.commits || [];
      if (commits.length) {
        for (const c of commits) {
          if (c.sha) seenShas.add(c.sha);
          hourCounts[h] += 1;
          indexedCommits += 1;
        }
      } else {
        hourCounts[h] += 1;
        indexedCommits += 1;
      }
    } else if (ev.type === 'PullRequestEvent') {
      prsRecent += 1;
    } else if (ev.type === 'IssuesEvent') {
      issuesRecent += 1;
    }
  }

  // Supplement commit hours from recent commits on top 8 recently pushed non-fork repos
  const yearAgoIso = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString();
  const commitLists = await Promise.all(
    nonForkRepos
      .slice(0, 8)
      .map((r) =>
        fetchJson(
          `https://api.github.com/repos/${encodeURIComponent(r.full_name)}/commits?per_page=100&since=${encodeURIComponent(yearAgoIso)}`,
        ).catch(() => []),
      ),
  );
  for (const list of commitLists) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item?.sha || seenShas.has(item.sha)) continue;
      const authorLogin = item.author?.login?.toLowerCase();
      if (authorLogin && authorLogin !== login.toLowerCase()) continue;
      const dt = item.commit?.author?.date || item.commit?.committer?.date;
      if (!dt) continue;
      seenShas.add(item.sha);
      const h = Number(hourFmt.format(new Date(dt))) % 24;
      hourCounts[h] += 1;
      indexedCommits += 1;
    }
  }

  // Real 365-day contributions calendar (parsed from public GitHub contributions page)
  const parsedCal = parsePublicContributionsHtml(contribHtml);
  let weeks;
  let allDays;
  let weekdayTotals;
  let totalContributions;

  if (parsedCal) {
    ({ weeks, allDays, weekdayTotals, totalContributions } = parsedCal);
  } else {
    const dayMap = new Map();
    weekdayTotals = new Array(7).fill(0);
    for (const ev of events) {
      if (!ev.created_at) continue;
      const d = new Date(ev.created_at);
      const iso = ev.created_at.slice(0, 10);
      const weight = ev.type === 'PushEvent' ? ev.payload?.commits?.length || 1 : 1;
      dayMap.set(iso, (dayMap.get(iso) || 0) + weight);
      weekdayTotals[d.getDay()] += weight;
    }
    const today = new Date();
    const start = new Date(today);
    start.setDate(start.getDate() - 364);
    start.setDate(start.getDate() - start.getDay());
    weeks = [];
    allDays = [];
    for (let w = 0; w < 53; w += 1) {
      const contributionDays = [];
      for (let d = 0; d < 7; d += 1) {
        const cur = new Date(start);
        cur.setDate(start.getDate() + w * 7 + d);
        if (cur > today) continue;
        const iso = cur.toISOString().slice(0, 10);
        const count = dayMap.get(iso) || 0;
        const dayObj = { date: iso, weekday: d, contributionCount: count };
        contributionDays.push(dayObj);
        allDays.push(dayObj);
      }
      if (contributionDays.length) weeks.push({ contributionDays });
    }
    totalContributions = allDays.reduce((a, d) => a + d.contributionCount, 0);
  }

  const streaks = computeStreaks(allDays);

  const orgs = [];
  for (const o of (rawOrgs || []).slice(0, 4)) {
    const avatarDataUri = await fetchImageAsDataUri(o.avatar_url);
    orgs.push({
      login: o.login,
      name: o.login,
      description: o.description || 'Public GitHub Organization',
      publicRepos: 0,
      sinceYear: '',
      avatarDataUri,
    });
  }

  // Prefer actual pinned repositories, then top starred / recently pushed real repos
  const pinnedNames = parsePinnedRepoNames(profileHtml, login).map((s) => s.toLowerCase());
  const byFull = new Map(repos.map((r) => [r.full_name.toLowerCase(), r]));
  const picked = [];
  const seenFull = new Set();
  for (const pn of pinnedNames) {
    const found = byFull.get(pn);
    if (found && !seenFull.has(pn)) {
      picked.push(found);
      seenFull.add(pn);
    }
  }
  const sortedReal = repos
    .filter((r) => !r.archived && r.name.toLowerCase() !== login.toLowerCase())
    .sort(
      (a, b) =>
        Number(a.fork) - Number(b.fork) ||
        b.stargazers_count - a.stargazers_count ||
        new Date(b.pushed_at) - new Date(a.pushed_at),
    );
  for (const r of sortedReal) {
    if (picked.length >= 4) break;
    const key = r.full_name.toLowerCase();
    if (seenFull.has(key)) continue;
    seenFull.add(key);
    picked.push(r);
  }

  const featuredRepos = picked.slice(0, 4).map((r) => ({
    name: r.name,
    nameWithOwner: r.full_name,
    description: r.description || (r.fork ? 'Forked repository' : 'Public repository'),
    stars: r.stargazers_count || 0,
    forks: r.forks_count || 0,
    language: r.language || 'Code',
    languageColor: LANG_COLORS[r.language] || PALETTE.xxL,
  }));

  let avatarDataUri = null;
  if (config.useLocalAvatar && config.localAvatarPath) {
    avatarDataUri = await loadLocalAvatarDataUri(config.localAvatarPath);
  }
  if (!avatarDataUri) {
    avatarDataUri = await fetchImageAsDataUri(user.avatar_url);
  }

  const createdDate = user.created_at ? user.created_at.slice(0, 10) : '2021-01-01';
  const daysOnGitHub = Math.max(
    1,
    Math.floor((Date.now() - new Date(createdDate).getTime()) / (1000 * 60 * 60 * 24)),
  );

  return {
    tz,
    login: user.login,
    displayName: config.displayName || user.name || user.login,
    bio: user.bio || config.bioFallback || 'Developer',
    location: user.location || config.location || tz,
    createdDate,
    daysOnGitHub,
    avatarDataUri,
    stats: {
      publicRepos: user.public_repos ?? repos.length,
      sourceRepos,
      forkRepos,
      totalStars,
      totalForksOfWork,
      contributionsYear: totalContributions,
      commitsYear: indexedCommits || totalContributions,
      prsYear: prsRecent,
      prsAllTime: prsRecent,
      issuesYear: issuesRecent,
      issuesAllTime: issuesRecent,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
      followers: user.followers || 0,
      following: user.following || 0,
    },
    activity: {
      hourCounts,
      indexedCommits,
      weekdayTotals,
      chronotype: classifyChronotype(hourCounts),
    },
    calendar: {
      weeks,
      totalContributions,
      bestDay: streaks.bestDay,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
    },
    languages,
    orgs,
    featuredRepos,
  };
}

// ============================================================================
// Offline Demo Data (layout preview before binding your GitHub ID)
// ============================================================================

async function buildDemoData(config) {
  const tz = config.timezone || 'Asia/Shanghai';
  const avatarDataUri =
    (config.localAvatarPath && (await loadLocalAvatarDataUri(config.localAvatarPath))) || null;

  let seed = 20161002;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  const hourCounts = [
    142, 118, 86, 42, 18, 9, 12, 24, 38, 64, 98, 124, 116, 132, 158, 174, 162, 148, 136, 168, 214,
    246, 268, 312,
  ];
  const indexedCommits = hourCounts.reduce((a, b) => a + b, 0);

  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - start.getDay());

  const weeks = [];
  const weekdayTotals = new Array(7).fill(0);
  const allDays = [];

  for (let w = 0; w < 53; w += 1) {
    const contributionDays = [];
    for (let d = 0; d < 7; d += 1) {
      const cur = new Date(start);
      cur.setDate(start.getDate() + w * 7 + d);
      if (cur > today) continue;
      const iso = cur.toISOString().slice(0, 10);

      const wave = Math.sin(w * 0.28) * 0.5 + 0.5;
      const isRecent = w >= 48;
      let count = 0;
      const r = rand();
      if (isRecent && r > 0.12) {
        count = Math.floor(4 + r * 28);
      } else if (r < 0.22 - wave * 0.1) {
        count = 0;
      } else if (r < 0.58) {
        count = Math.floor(1 + rand() * 5);
      } else if (r < 0.84) {
        count = Math.floor(6 + rand() * 14);
      } else if (r < 0.96) {
        count = Math.floor(18 + rand() * 24);
      } else {
        count = Math.floor(45 + rand() * 48);
      }

      if (w === 42 && d === 6) count = 128;

      const dayObj = { date: iso, weekday: d, contributionCount: count };
      contributionDays.push(dayObj);
      allDays.push(dayObj);
      weekdayTotals[d] += count;
    }
    if (contributionDays.length) weeks.push({ contributionDays });
  }

  const totalContributions = allDays.reduce((acc, d) => acc + d.contributionCount, 0);
  const streaks = computeStreaks(allDays);

  return {
    tz,
    login: config.githubHandle || 'your-github-id',
    displayName: config.displayName || '水人Morphling',
    bio: config.bioFallback || 'Developer',
    location: config.location || 'Asia/Shanghai',
    createdDate: '2021-10-02',
    daysOnGitHub: 1901,
    avatarDataUri,
    stats: {
      publicRepos: 32,
      sourceRepos: 24,
      forkRepos: 8,
      totalStars: 128,
      totalForksOfWork: 19,
      contributionsYear: totalContributions,
      commitsYear: indexedCommits,
      prsYear: 94,
      prsAllTime: 162,
      issuesYear: 68,
      issuesAllTime: 115,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
      followers: 86,
      following: 42,
    },
    activity: {
      hourCounts,
      indexedCommits,
      weekdayTotals,
      chronotype: classifyChronotype(hourCounts),
    },
    calendar: {
      weeks,
      totalContributions,
      bestDay: streaks.bestDay,
      currentStreak: streaks.current,
      longestStreak: streaks.longest,
    },
    languages: [
      { name: 'TypeScript', pct: 48.2, color: LANG_COLORS.TypeScript },
      { name: 'JavaScript', pct: 20.1, color: LANG_COLORS.JavaScript },
      { name: 'Python', pct: 14.5, color: LANG_COLORS.Python },
      { name: 'Rust', pct: 8.8, color: LANG_COLORS.Rust },
      { name: 'CSS', pct: 5.3, color: LANG_COLORS.CSS },
      { name: 'Shell', pct: 3.1, color: LANG_COLORS.Shell },
    ],
    orgs: [],
    featuredRepos: [
      {
        name: 'your-pinned-repo-1',
        nameWithOwner: 'your-github-id/your-pinned-repo-1',
        description: '接入你的 GitHub ID 后，此处自动拉取你置顶或高星的真实项目。',
        stars: 64,
        forks: 11,
        language: 'TypeScript',
        languageColor: LANG_COLORS.TypeScript,
      },
      {
        name: 'your-pinned-repo-2',
        nameWithOwner: 'your-github-id/your-pinned-repo-2',
        description: '自动同步仓库简介、主要语言、Star 与 Fork 数量。',
        stars: 38,
        forks: 5,
        language: 'JavaScript',
        languageColor: LANG_COLORS.JavaScript,
      },
      {
        name: 'your-pinned-repo-3',
        nameWithOwner: 'your-github-id/your-pinned-repo-3',
        description: '如果你加入了公开 GitHub 组织，本模块会自动切换展示组织节点。',
        stars: 18,
        forks: 2,
        language: 'Python',
        languageColor: LANG_COLORS.Python,
      },
      {
        name: 'your-pinned-repo-4',
        nameWithOwner: 'your-github-id/your-pinned-repo-4',
        description: '可在 profile.config.json 中自由切换显示组织或置顶项目。',
        stars: 8,
        forks: 1,
        language: 'Rust',
        languageColor: LANG_COLORS.Rust,
      },
    ],
  };
}

// ============================================================================
// Shared HUD Frame
// ============================================================================

function commonDefs(prefix) {
  return `
  <defs>
    <linearGradient id="${prefix}-bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${PALETTE.bg0}" />
      <stop offset="50%" stop-color="${PALETTE.bg1}" />
      <stop offset="100%" stop-color="${PALETTE.bg2}" />
    </linearGradient>

    <linearGradient id="${prefix}-dual" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${PALETTE.xxR}" />
      <stop offset="35%" stop-color="${PALETTE.xxRLight}" />
      <stop offset="50%" stop-color="#F7FAFF" />
      <stop offset="68%" stop-color="${PALETTE.xxLLight}" />
      <stop offset="100%" stop-color="${PALETTE.xxL}" />
    </linearGradient>

    <linearGradient id="${prefix}-xxr" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${PALETTE.xxRDeep}" />
      <stop offset="55%" stop-color="${PALETTE.xxR}" />
      <stop offset="100%" stop-color="${PALETTE.xxRLight}" />
    </linearGradient>

    <linearGradient id="${prefix}-xxr-v" x1="0%" y1="100%" x2="0%" y2="0%">
      <stop offset="0%" stop-color="${PALETTE.xxRDeep}" />
      <stop offset="60%" stop-color="${PALETTE.xxR}" />
      <stop offset="100%" stop-color="${PALETTE.xxRLight}" />
    </linearGradient>

    <linearGradient id="${prefix}-xxl" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${PALETTE.xxLDeep}" />
      <stop offset="55%" stop-color="${PALETTE.xxL}" />
      <stop offset="100%" stop-color="${PALETTE.xxLLight}" />
    </linearGradient>

    <linearGradient id="${prefix}-xxl-v" x1="0%" y1="100%" x2="0%" y2="0%">
      <stop offset="0%" stop-color="${PALETTE.xxLDeep}" />
      <stop offset="60%" stop-color="${PALETTE.xxL}" />
      <stop offset="100%" stop-color="${PALETTE.xxLLight}" />
    </linearGradient>

    <linearGradient id="${prefix}-scarf-v" x1="0%" y1="100%" x2="0%" y2="0%">
      <stop offset="0%" stop-color="#B81430" />
      <stop offset="60%" stop-color="${PALETTE.scarf}" />
      <stop offset="100%" stop-color="${PALETTE.scarfLight}" />
    </linearGradient>

    <radialGradient id="${prefix}-halo-l" cx="10%" cy="22%" r="48%">
      <stop offset="0%" stop-color="${PALETTE.xxR}" stop-opacity="0.15" />
      <stop offset="100%" stop-color="${PALETTE.xxR}" stop-opacity="0" />
    </radialGradient>

    <radialGradient id="${prefix}-halo-r" cx="90%" cy="22%" r="48%">
      <stop offset="0%" stop-color="${PALETTE.xxL}" stop-opacity="0.15" />
      <stop offset="100%" stop-color="${PALETTE.xxL}" stop-opacity="0" />
    </radialGradient>

    <linearGradient id="${prefix}-scan" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${PALETTE.xxL}" stop-opacity="0" />
      <stop offset="50%" stop-color="${PALETTE.xxL}" stop-opacity="0.06" />
      <stop offset="100%" stop-color="${PALETTE.xxR}" stop-opacity="0" />
    </linearGradient>

    <pattern id="${prefix}-grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#7A93C9" stroke-opacity="0.06" stroke-width="1" />
    </pattern>

    <filter id="${prefix}-glow-r" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="${PALETTE.xxR}" flood-opacity="0.45" />
    </filter>

    <filter id="${prefix}-glow-l" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="${PALETTE.xxL}" flood-opacity="0.45" />
    </filter>

    <filter id="${prefix}-glow-s" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="0" stdDeviation="2.5" flood-color="${PALETTE.scarf}" flood-opacity="0.5" />
    </filter>
  </defs>`;
}

function miniHpGauge(x, y, segments = 6) {
  const colors = ['#39FF88', '#39FF88', '#00E5FF', '#00E5FF', '#FF8A00', '#FF2A4B'];
  let bars = `<text x="${x - 8}" y="${y + 9}" text-anchor="end" font-family="${FONT_MONO}" font-size="9.5" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="1">HP</text>`;
  for (let i = 0; i < segments; i += 1) {
    bars += `<rect x="${x + i * 9}" y="${y}" width="6.5" height="10" rx="1.5" fill="${colors[i % colors.length]}" fill-opacity="0.9" />`;
  }
  return bars;
}

function renderHudFrame({
  prefix,
  height,
  title = '',
  subtitle = '',
  liveLabel = 'LIVE',
  showHeader = true,
  showHp = true,
  extraDefs = '',
  extraCss = '',
  body = '',
}) {
  const clipId = `${prefix}-frame-clip`;
  const liveRightX = 1164;
  const liveTextW = Math.ceil(liveLabel.length * 8.4);
  const dotCx = liveRightX - liveTextW - 10;
  const hpStartX = dotCx - 74;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${height}" viewBox="0 0 1200 ${height}" role="img" aria-label="${esc(title || 'Morphling Profile')}">
  ${commonDefs(prefix)}
  <defs>
    <clipPath id="${clipId}">
      <rect x="0.5" y="0.5" width="1199" height="${height - 1}" rx="14" />
    </clipPath>
    ${extraDefs}
  </defs>
  <style>
    .mono { font-family: ${FONT_MONO}; }
    .disp { font-family: ${FONT_DISPLAY}; }
    @keyframes ${prefix}-blink {
      0%, 49% { opacity: 1; }
      50%, 100% { opacity: 0.25; }
    }
    @keyframes ${prefix}-fadein {
      0% { opacity: 0; transform: translateY(6px); }
      100% { opacity: 1; transform: translateY(0); }
    }
    .live-dot { animation: ${prefix}-blink 1.8s ease-in-out infinite; }
    ${extraCss}
  </style>

  <g clip-path="url(#${clipId})">
    <rect width="1200" height="${height}" fill="url(#${prefix}-bg)" />
    <rect width="1200" height="${height}" fill="url(#${prefix}-halo-l)" />
    <rect width="1200" height="${height}" fill="url(#${prefix}-halo-r)" />
    <rect width="1200" height="${height}" fill="url(#${prefix}-grid)" />

    <rect x="0" y="0" width="600" height="2" fill="url(#${prefix}-xxr)" opacity="0.85" />
    <rect x="600" y="0" width="600" height="2" fill="url(#${prefix}-xxl)" opacity="0.85" />

    <!-- Dual-polarity HUD corners (Left: Amber, Right: Cyan — lightweight halo strokes, zero filter overhead) -->
    <g fill="none" stroke-linecap="square">
      <path d="M 14 34 L 14 14 L 34 14" stroke="${PALETTE.xxR}" stroke-width="5" stroke-opacity="0.2" />
      <path d="M 14 34 L 14 14 L 34 14" stroke="${PALETTE.xxR}" stroke-width="2.2" />
      <path d="M 14 ${height - 34} L 14 ${height - 14} L 34 ${height - 14}" stroke="${PALETTE.xxR}" stroke-width="5" stroke-opacity="0.2" />
      <path d="M 14 ${height - 34} L 14 ${height - 14} L 34 ${height - 14}" stroke="${PALETTE.xxR}" stroke-width="2.2" />
      <path d="M 1186 34 L 1186 14 L 1166 14" stroke="${PALETTE.xxL}" stroke-width="5" stroke-opacity="0.2" />
      <path d="M 1186 34 L 1186 14 L 1166 14" stroke="${PALETTE.xxL}" stroke-width="2.2" />
      <path d="M 1186 ${height - 34} L 1186 ${height - 14} L 1166 ${height - 14}" stroke="${PALETTE.xxL}" stroke-width="5" stroke-opacity="0.2" />
      <path d="M 1186 ${height - 34} L 1186 ${height - 14} L 1166 ${height - 14}" stroke="${PALETTE.xxL}" stroke-width="2.2" />
    </g>

    ${
      showHeader
        ? `
    <g>
      <rect x="30" y="24" width="6" height="14" rx="1.5" fill="${PALETTE.xxR}" />
      <rect x="39" y="24" width="6" height="14" rx="1.5" fill="${PALETTE.xxL}" />
      <text x="56" y="35.5" class="mono" font-size="12.5" font-weight="700" fill="${PALETTE.textHi}" letter-spacing="2.2">${esc(title)}</text>
      ${
        subtitle
          ? `<text x="${56 + visualWidth(title, 12.5) + title.length * 2.1 + 14}" y="35.5" class="mono" font-size="11.5" fill="${PALETTE.textDim}" letter-spacing="1.2">// ${esc(subtitle)}</text>`
          : ''
      }
      ${showHp ? miniHpGauge(hpStartX, 26, 6) : ''}
      <circle cx="${dotCx}" cy="31" r="4" fill="${PALETTE.hpGreen}" class="live-dot" />
      <text x="${liveRightX}" y="35" text-anchor="end" class="mono" font-size="11" font-weight="700" fill="${PALETTE.textMid}" letter-spacing="1.5">${esc(liveLabel)}</text>
      <line x1="28" y1="48" x2="1172" y2="48" stroke="${PALETTE.border}" stroke-width="1" />
    </g>`
        : ''
    }

    ${body}
  </g>

  <rect x="0.75" y="0.75" width="1198.5" height="${height - 1.5}" rx="14" fill="none" stroke="${PALETTE.border}" stroke-width="1.2" />
</svg>`;
}

// ============================================================================
// 1. HERO BANNER (assets/hero.svg)
// ============================================================================

function renderHero(data, config) {
  const cx = 992;
  const cy = 150;
  const avatarR = 76;

  const extraDefs = `
    <clipPath id="hero-avatar-clip">
      <circle cx="${cx}" cy="${cy}" r="${avatarR}" />
    </clipPath>
    <radialGradient id="hero-av-glow-l" cx="38%" cy="50%" r="55%">
      <stop offset="0%" stop-color="${PALETTE.xxR}" stop-opacity="0.34" />
      <stop offset="100%" stop-color="${PALETTE.xxR}" stop-opacity="0" />
    </radialGradient>
    <radialGradient id="hero-av-glow-r" cx="62%" cy="50%" r="55%">
      <stop offset="0%" stop-color="${PALETTE.xxL}" stop-opacity="0.34" />
      <stop offset="100%" stop-color="${PALETTE.xxL}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="hero-divider" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${PALETTE.xxR}" stop-opacity="0.9" />
      <stop offset="48%" stop-color="${PALETTE.scarf}" stop-opacity="0.85" />
      <stop offset="100%" stop-color="${PALETTE.xxL}" stop-opacity="0.9" />
    </linearGradient>
  `;

  const extraCss = `
    @keyframes spin-cw { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    @keyframes spin-ccw { from { transform: rotate(360deg); } to { transform: rotate(0deg); } }
    @keyframes glitch-r {
      0%, 88%, 100% { transform: translate(0, 0); opacity: 0; }
      90% { transform: translate(-4px, 1px); opacity: 0.75; }
      92% { transform: translate(3px, -1px); opacity: 0.55; }
      94% { transform: translate(-2px, 0); opacity: 0.8; }
      96% { transform: translate(0, 0); opacity: 0; }
    }
    @keyframes glitch-l {
      0%, 88%, 100% { transform: translate(0, 0); opacity: 0; }
      90% { transform: translate(4px, -1px); opacity: 0.75; }
      92% { transform: translate(-3px, 1px); opacity: 0.55; }
      94% { transform: translate(2px, 0); opacity: 0.8; }
      96% { transform: translate(0, 0); opacity: 0; }
    }
    @keyframes cursor-blink {
      0%, 49% { opacity: 1; }
      50%, 100% { opacity: 0; }
    }
    .ring-cw { transform-origin: ${cx}px ${cy}px; animation: spin-cw 22s linear infinite; }
    .ring-ccw { transform-origin: ${cx}px ${cy}px; animation: spin-ccw 14s linear infinite; }
    .g-r { animation: glitch-r 3.8s infinite; }
    .g-l { animation: glitch-l 3.8s infinite; }
    .term-1 { opacity: 0; animation: hero-fadein 0.5s ease forwards 0.15s; }
    .term-2 { opacity: 0; animation: hero-fadein 0.5s ease forwards 0.35s; }
    .term-3 { opacity: 0; animation: hero-fadein 0.5s ease forwards 0.55s; }
    .term-4 { opacity: 0; animation: hero-fadein 0.5s ease forwards 0.75s; }
    .cursor { animation: cursor-blink 1s step-end infinite; }
  `;

  const displayName = config.displayName || data.displayName;
  const tagline = config.tagline || '俺がお前でお前が俺で · NO CONTINUE CODING';
  const handleText = data.login && data.login !== 'your-github-id' ? `@${data.login}` : displayName;

  const avatarMarkup = data.avatarDataUri
    ? `<circle cx="${cx}" cy="${cy}" r="${avatarR}" fill="#FFFFFF" />
       <image href="${data.avatarDataUri}" x="${cx - avatarR - 6}" y="${cy - avatarR - 14}" width="${(avatarR + 6) * 2}" height="${(avatarR + 6) * 2}" preserveAspectRatio="xMidYMid slice" clip-path="url(#hero-avatar-clip)" />`
    : `<circle cx="${cx}" cy="${cy}" r="${avatarR}" fill="${PALETTE.panelAlt}" />
       <text x="${cx}" y="${cy + 14}" text-anchor="middle" class="mono" font-size="34" font-weight="800" fill="url(#hero-dual)">XX</text>`;

  // Minimal 12-segment Ex-Aid HP bar centered under avatar
  const segCount = 12;
  const segW = 8.5;
  const segStep = 11;
  const barsTotalW = (segCount - 1) * segStep + segW;
  const hpBarStartX = cx - barsTotalW / 2;
  let hpBlocks = '';
  for (let i = 0; i < segCount; i += 1) {
    const col = i < 4 ? PALETTE.xxR : i < 8 ? PALETTE.scarf : PALETTE.xxL;
    hpBlocks += `<rect x="${(hpBarStartX + i * segStep).toFixed(1)}" y="286" width="${segW}" height="6.5" rx="1.5" fill="${col}" opacity="0.92" />`;
  }

  const locateStr = data.location || data.tz;
  const cursorX = Math.min(760, 150 + visualWidth(locateStr, 14) + 18);

  const body = `
    <!-- Clean Top Status Strip -->
    <g>
      <polygon points="44,34 52,34 48,46 40,46" fill="${PALETTE.xxR}" />
      <polygon points="56,34 64,34 60,46 52,46" fill="${PALETTE.scarf}" />
      <polygon points="68,34 76,34 72,46 64,46" fill="${PALETTE.xxL}" />
      <text x="88" y="44" class="mono" font-size="12.5" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="2.2">IDENTITY.MODULE</text>
      <text x="242" y="44" class="mono" font-size="12.5" fill="${PALETTE.textDim}">▸</text>
      <text x="258" y="44" class="mono" font-size="12.5" font-weight="700" fill="${PALETTE.xxL}" letter-spacing="2">LEVEL XX</text>
      <circle cx="356" cy="40" r="4" fill="${PALETTE.hpGreen}" class="live-dot" />
      <text x="367" y="44" class="mono" font-size="11.5" font-weight="700" fill="${PALETTE.hpGreen}" letter-spacing="1.8">ONLINE</text>
    </g>

    <!-- Main Glitching Dual-Gradient Title -->
    <g>
      <text x="44" y="114" class="disp g-r" font-size="52" font-weight="900" fill="${PALETTE.xxR}" letter-spacing="1">${esc(displayName)}</text>
      <text x="44" y="114" class="disp g-l" font-size="52" font-weight="900" fill="${PALETTE.xxL}" letter-spacing="1">${esc(displayName)}</text>
      <text x="44" y="114" class="disp" font-size="52" font-weight="900" fill="url(#hero-dual)" filter="url(#hero-glow-l)" letter-spacing="1">${esc(displayName)}</text>
    </g>

    <!-- Clean Ex-Aid Tagline -->
    <g>
      <rect x="44" y="135" width="4" height="20" rx="1.5" fill="${PALETTE.scarf}" />
      <text x="58" y="150" class="mono" font-size="14" font-weight="700" fill="${PALETTE.textHi}" letter-spacing="0.8">${esc(tagline)}</text>
    </g>

    <line x1="44" y1="174" x2="774" y2="174" stroke="url(#hero-divider)" stroke-width="1.3" opacity="0.5" />

    <!-- Clean, Human Terminal Lines -->
    <g class="mono" font-size="14">
      <g class="term-1">
        <text x="44" y="204" fill="${PALETTE.xxR}" font-weight="700">&gt; whoami</text>
        <text x="132" y="204" fill="${PALETTE.textDim}">▸</text>
        <text x="150" y="204" fill="${PALETTE.textHi}">${esc(truncate(data.bio, 54))}</text>
      </g>
      <g class="term-2">
        <text x="44" y="232" fill="${PALETTE.xxL}" font-weight="700">&gt; uptime</text>
        <text x="132" y="232" fill="${PALETTE.textDim}">▸</text>
        <text x="150" y="232" fill="${PALETTE.textMid}">on GitHub since <tspan fill="${PALETTE.textHi}" font-weight="700">${esc(data.createdDate)}</tspan> · <tspan fill="${PALETTE.xxLLight}" font-weight="700">${fmtNum(data.daysOnGitHub)} days</tspan></text>
      </g>
      <g class="term-3">
        <text x="44" y="260" fill="${PALETTE.xxR}" font-weight="700">&gt; repos</text>
        <text x="132" y="260" fill="${PALETTE.textDim}">▸</text>
        <text x="150" y="260" fill="${PALETTE.textMid}"><tspan fill="${PALETTE.textHi}" font-weight="700">${fmtNum(data.stats.publicRepos)}</tspan> public repositories · <tspan fill="${PALETTE.xxRLight}" font-weight="700">★ ${fmtNum(data.stats.totalStars)}</tspan> stars</text>
      </g>
      <g class="term-4">
        <text x="44" y="288" fill="${PALETTE.xxL}" font-weight="700">&gt; locate</text>
        <text x="132" y="288" fill="${PALETTE.textDim}">▸</text>
        <text x="150" y="288" fill="${PALETTE.textMid}">${esc(locateStr)}</text>
        <rect x="${cursorX}" y="275" width="8" height="15" rx="1" fill="${PALETTE.xxL}" class="cursor" />
      </g>
    </g>

    <!-- Right Avatar Portal -->
    <g>
      <circle cx="${cx - 26}" cy="${cy}" r="118" fill="url(#hero-av-glow-l)" />
      <circle cx="${cx + 26}" cy="${cy}" r="118" fill="url(#hero-av-glow-r)" />

      <g class="ring-cw" fill="none">
        <path d="M ${cx} ${cy - 104} A 104 104 0 0 0 ${cx} ${cy + 104}" stroke="${PALETTE.xxR}" stroke-width="6.5" stroke-opacity="0.2" stroke-dasharray="26 10 10 10" />
        <path d="M ${cx} ${cy - 104} A 104 104 0 0 0 ${cx} ${cy + 104}" stroke="${PALETTE.xxR}" stroke-width="3" stroke-dasharray="26 10 10 10" />
        <path d="M ${cx} ${cy - 104} A 104 104 0 0 1 ${cx} ${cy + 104}" stroke="${PALETTE.xxL}" stroke-width="6.5" stroke-opacity="0.2" stroke-dasharray="26 10 10 10" />
        <path d="M ${cx} ${cy - 104} A 104 104 0 0 1 ${cx} ${cy + 104}" stroke="${PALETTE.xxL}" stroke-width="3" stroke-dasharray="26 10 10 10" />
      </g>

      <g class="ring-ccw" fill="none">
        <circle cx="${cx}" cy="${cy}" r="91" stroke="${PALETTE.borderHi}" stroke-width="1.5" stroke-dasharray="6 8" />
        <line x1="${cx}" y1="${cy - 96}" x2="${cx}" y2="${cy - 86}" stroke="${PALETTE.scarf}" stroke-width="3" />
        <line x1="${cx}" y1="${cy + 86}" x2="${cx}" y2="${cy + 96}" stroke="${PALETTE.scarf}" stroke-width="3" />
        <line x1="${cx - 96}" y1="${cy}" x2="${cx - 86}" y2="${cy}" stroke="${PALETTE.xxR}" stroke-width="3" />
        <line x1="${cx + 86}" y1="${cy}" x2="${cx + 96}" y2="${cy}" stroke="${PALETTE.xxL}" stroke-width="3" />
      </g>

      <path d="M ${cx} ${cy - 80} A 80 80 0 0 0 ${cx} ${cy + 80}" fill="none" stroke="${PALETTE.xxR}" stroke-width="7" stroke-opacity="0.22" />
      <path d="M ${cx} ${cy - 80} A 80 80 0 0 0 ${cx} ${cy + 80}" fill="none" stroke="${PALETTE.xxR}" stroke-width="3.2" />
      <path d="M ${cx} ${cy - 80} A 80 80 0 0 1 ${cx} ${cy + 80}" fill="none" stroke="${PALETTE.xxL}" stroke-width="7" stroke-opacity="0.22" />
      <path d="M ${cx} ${cy - 80} A 80 80 0 0 1 ${cx} ${cy + 80}" fill="none" stroke="${PALETTE.xxL}" stroke-width="3.2" />

      <polygon points="${cx - 116},${cy - 8} ${cx - 106},${cy} ${cx - 116},${cy + 8}" fill="${PALETTE.xxR}" opacity="0.9" />
      <polygon points="${cx + 116},${cy - 8} ${cx + 106},${cy} ${cx + 116},${cy + 8}" fill="${PALETTE.xxL}" opacity="0.9" />

      ${avatarMarkup}
      <circle cx="${cx}" cy="${cy}" r="${avatarR}" fill="none" stroke="${PALETTE.bg0}" stroke-width="3" opacity="0.7" />

      <text x="${cx}" y="274" text-anchor="middle" class="mono" font-size="13" font-weight="700" fill="${PALETTE.textMid}">${esc(handleText)}</text>

      ${hpBlocks}
      <text x="${(hpBarStartX - 7).toFixed(1)}" y="292.5" text-anchor="end" class="mono" font-size="9" font-weight="700" fill="${PALETTE.textDim}">HP</text>
      <text x="${(hpBarStartX + barsTotalW + 7).toFixed(1)}" y="292.5" class="mono" font-size="9" font-weight="700" fill="${PALETTE.hpGreen}">MAX</text>
    </g>
  `;

  return renderHudFrame({
    prefix: 'hero',
    height: 326,
    title: `${displayName} — Profile Banner`,
    showHeader: false,
    extraDefs,
    extraCss,
    body,
  });
}

// ============================================================================
// 2. SELF-HOSTED STATUS TICKER (assets/ticker.svg)
// ============================================================================

function renderTicker(config) {
  const lines =
    config.tickerLines?.length >= 3
      ? config.tickerLines.slice(0, 3)
      : [
          '> booting profile.sys ...',
          '> 俺がお前でお前が俺で · NO CONTINUE CODING',
          '> status: online ✦',
        ];

  const miniEqLeft = [10, 18, 14, 22, 12]
    .map((h, i) => {
      const x = 66 + i * 8;
      const dur = (1.1 + i * 0.18).toFixed(2);
      return `<rect x="${x}" y="${36 - h}" width="4.5" height="${h}" rx="1.5" fill="${PALETTE.xxR}" class="eq-bar" style="transform-origin: ${x}px 36px; animation-duration: ${dur}s; animation-delay: ${(i * 0.12).toFixed(2)}s;" />`;
    })
    .join('');

  const miniEqRight = [12, 22, 14, 18, 10]
    .map((h, i) => {
      const x = 1094 + i * 8;
      const dur = (1.15 + i * 0.16).toFixed(2);
      return `<rect x="${x}" y="${36 - h}" width="4.5" height="${h}" rx="1.5" fill="${PALETTE.xxL}" class="eq-bar" style="transform-origin: ${x}px 36px; animation-duration: ${dur}s; animation-delay: ${(i * 0.14).toFixed(2)}s;" />`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="54" viewBox="0 0 1200 54" role="img" aria-label="Status ticker">
  <defs>
    <linearGradient id="tk-bg" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#140D09" />
      <stop offset="50%" stop-color="#0B1124" />
      <stop offset="100%" stop-color="#081520" />
    </linearGradient>
    <linearGradient id="tk-stroke" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${PALETTE.xxR}" stop-opacity="0.85" />
      <stop offset="50%" stop-color="${PALETTE.scarf}" stop-opacity="0.7" />
      <stop offset="100%" stop-color="${PALETTE.xxL}" stop-opacity="0.85" />
    </linearGradient>
  </defs>
  <style>
    .mono { font-family: ${FONT_MONO}; }
    @keyframes cycle1 {
      0%, 28% { opacity: 1; transform: translateY(0); }
      33%, 96% { opacity: 0; transform: translateY(-6px); }
      100% { opacity: 1; transform: translateY(0); }
    }
    @keyframes cycle2 {
      0%, 30% { opacity: 0; transform: translateY(6px); }
      34%, 61% { opacity: 1; transform: translateY(0); }
      66%, 100% { opacity: 0; transform: translateY(-6px); }
    }
    @keyframes cycle3 {
      0%, 63% { opacity: 0; transform: translateY(6px); }
      67%, 95% { opacity: 1; transform: translateY(0); }
      100% { opacity: 0; transform: translateY(-6px); }
    }
    .msg1 { animation: cycle1 12s ease-in-out infinite; }
    .msg2 { animation: cycle2 12s ease-in-out infinite; }
    .msg3 { animation: cycle3 12s ease-in-out infinite; }
    @keyframes eq-pulse {
      0%, 100% { transform: scaleY(0.45); }
      50% { transform: scaleY(1); }
    }
    .eq-bar { animation: eq-pulse 1.2s ease-in-out infinite; }
  </style>

  <rect x="1.5" y="1.5" width="1197" height="51" rx="11" fill="url(#tk-bg)" stroke="url(#tk-stroke)" stroke-width="1.5" />

  <rect x="18" y="15" width="38" height="24" rx="5" fill="${PALETTE.xxR}" fill-opacity="0.18" stroke="${PALETTE.xxR}" stroke-width="1" />
  <text x="37" y="31" text-anchor="middle" class="mono" font-size="10.5" font-weight="800" fill="${PALETTE.xxRLight}">XX-R</text>
  ${miniEqLeft}

  ${miniEqRight}
  <rect x="1144" y="15" width="38" height="24" rx="5" fill="${PALETTE.xxL}" fill-opacity="0.18" stroke="${PALETTE.xxL}" stroke-width="1" />
  <text x="1163" y="31" text-anchor="middle" class="mono" font-size="10.5" font-weight="800" fill="${PALETTE.xxLLight}">XX-L</text>

  <text x="600" y="32" text-anchor="middle" class="mono msg1" font-size="14" font-weight="600" fill="${PALETTE.xxLLight}" letter-spacing="0.6">${esc(lines[0])}</text>
  <text x="600" y="32" text-anchor="middle" class="mono msg2" font-size="14" font-weight="600" fill="${PALETTE.xxRLight}" letter-spacing="0.6">${esc(lines[1])}</text>
  <text x="600" y="32" text-anchor="middle" class="mono msg3" font-size="14" font-weight="600" fill="${PALETTE.textHi}" letter-spacing="0.6">${esc(lines[2])}</text>
</svg>`;
}

// ============================================================================
// 3. SYSTEM TELEMETRY STATS (assets/stats.svg)
// ============================================================================

function renderStats(data) {
  const s = data.stats;
  const cards = [
    {
      label: 'PUBLIC REPOS',
      value: fmtNum(s.publicRepos),
      sub: `${fmtNum(s.sourceRepos)} source · ${fmtNum(s.forkRepos)} forks`,
      accent: PALETTE.xxR,
    },
    {
      label: 'STARS EARNED',
      value: fmtNum(s.totalStars),
      sub: `${fmtNum(s.totalForksOfWork)} forks of my work`,
      accent: PALETTE.xxRLight,
    },
    {
      label: 'CONTRIBUTIONS',
      value: fmtNum(s.contributionsYear),
      sub: 'last 365 days',
      accent: PALETTE.xxL,
    },
    {
      label: 'COMMITS',
      value: fmtNum(s.commitsYear),
      sub: 'last 365 days',
      accent: PALETTE.hpGreen,
    },
    {
      label: 'PULL REQUESTS',
      value: fmtNum(s.prsYear),
      sub: `${fmtNum(s.prsAllTime)} all-time`,
      accent: PALETTE.scarf,
    },
    {
      label: 'ISSUES',
      value: fmtNum(s.issuesYear),
      sub: `${fmtNum(s.issuesAllTime)} all-time`,
      accent: '#FF6B35',
    },
    {
      label: 'CURRENT STREAK',
      value: `${fmtNum(s.currentStreak)}d`,
      sub: `longest ${fmtNum(s.longestStreak)} days`,
      accent: '#38BDF8',
    },
    {
      label: 'FOLLOWERS',
      value: fmtNum(s.followers),
      sub: `following ${fmtNum(s.following)}`,
      accent: PALETTE.violet,
    },
  ];

  const cardW = 272;
  const cardH = 100;
  const gapX = 18;
  const gapY = 16;
  const startX = 28;
  const startY = 64;

  let extraCss = '';
  const body = cards
    .map((c, idx) => {
      const col = idx % 4;
      const row = Math.floor(idx / 4);
      const x = startX + col * (cardW + gapX);
      const y = startY + row * (cardH + gapY);
      const delay = (idx * 0.06).toFixed(2);
      extraCss += `.sc-${idx} { opacity: 0; animation: stats-fadein 0.45s ease forwards ${delay}s; }\n`;

      return `
      <g class="sc-${idx}">
        <rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="10" fill="${PALETTE.panel}" stroke="${PALETTE.border}" stroke-width="1.1" />
        <rect x="${x}" y="${y + 10}" width="4" height="${cardH - 20}" rx="2" fill="${c.accent}" />
        <path d="M ${x + cardW - 14} ${y + 1} L ${x + cardW - 1} ${y + 1} L ${x + cardW - 1} ${y + 14}" fill="none" stroke="${c.accent}" stroke-opacity="0.45" stroke-width="1.4" />
        <text x="${x + 20}" y="${y + 28}" class="mono" font-size="11" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="1.6">${esc(c.label)}</text>
        <text x="${x + 20}" y="${y + 66}" class="mono" font-size="33" font-weight="800" fill="${PALETTE.textHi}">${esc(c.value)}</text>
        <text x="${x + 20}" y="${y + 87}" class="mono" font-size="11.5" fill="${c.accent}" opacity="0.9">${esc(c.sub)}</text>
      </g>`;
    })
    .join('');

  return renderHudFrame({
    prefix: 'stats',
    height: 304,
    title: 'TELEMETRY',
    subtitle: 'PUBLIC CONTRIBUTION DATA',
    liveLabel: 'LIVE',
    extraCss,
    body,
  });
}

// ============================================================================
// 4. ACTIVITY LOG (assets/activity.svg)
// ============================================================================

function renderActivity(data) {
  const { hourCounts, indexedCommits, weekdayTotals, chronotype } = data.activity;
  const maxHour = Math.max(...hourCounts, 1);
  const peakHour = hourCounts.indexOf(Math.max(...hourCounts));
  const peakHourStr = `${String(peakHour).padStart(2, '0')}:00`;

  const chartX = 28;
  const chartY = 62;
  const chartW = 726;
  const chartH = 304;

  const plotBaseY = 326;
  const plotMaxH = 190;
  const barW = 20;
  const barGap = 8.4;
  const barsStartX = 54;

  let gridLines = '';
  for (let i = 0; i <= 4; i += 1) {
    const gy = plotBaseY - (plotMaxH / 4) * i;
    gridLines += `<line x1="${barsStartX - 6}" y1="${gy}" x2="${barsStartX + 24 * (barW + barGap) - 4}" y2="${gy}" stroke="${PALETTE.border}" stroke-dasharray="${i === 0 ? '' : '3 5'}" stroke-width="1" />`;
  }

  const hourBars = hourCounts
    .map((count, h) => {
      const bx = barsStartX + h * (barW + barGap);
      const rawH = count > 0 ? Math.max(6, Math.round((count / maxHour) * plotMaxH)) : 3;
      const by = plotBaseY - rawH;
      const isPeak = h === peakHour && count > 0;
      const fill = isPeak
        ? 'url(#act-scarf-v)'
        : h < 12
          ? 'url(#act-xxl-v)'
          : 'url(#act-xxr-v)';
      const glow = isPeak ? ' filter="url(#act-glow-s)"' : '';
      const dur = (0.45 + h * 0.025).toFixed(2);
      const capColor = isPeak ? PALETTE.scarfLight : h < 12 ? PALETTE.xxLLight : PALETTE.xxRLight;
      const showTick = h % 3 === 0 || isPeak;
      const label = showTick
        ? `<text x="${bx + barW / 2}" y="${plotBaseY + 20}" text-anchor="middle" class="mono" font-size="10.5" font-weight="${isPeak ? '800' : '500'}" fill="${isPeak ? '#FF8599' : PALETTE.textDim}">${String(h).padStart(2, '0')}</text>`
        : '';
      const peakBadge = isPeak
        ? `<rect x="${bx - 9}" y="${by - 24}" width="${barW + 18}" height="15" rx="3.5" fill="${PALETTE.bg0}" stroke="${PALETTE.scarf}" stroke-width="0.9" />
           <text x="${bx + barW / 2}" y="${by - 13}" text-anchor="middle" class="mono" font-size="9.5" font-weight="800" fill="#FF8599">${count}</text>`
        : '';

      return `
      <g>
        <rect x="${bx}" y="${by}" width="${barW}" height="${rawH}" rx="3" fill="${fill}"${glow}>
          <animate attributeName="height" from="0" to="${rawH}" dur="${dur}s" fill="freeze" />
          <animate attributeName="y" from="${plotBaseY}" to="${by}" dur="${dur}s" fill="freeze" />
        </rect>
        <rect x="${bx}" y="${Math.max(plotBaseY - plotMaxH - 6, by - 5)}" width="${barW}" height="2.4" rx="1" fill="${capColor}" opacity="0.9" />
        ${peakBadge}
        ${label}
      </g>`;
    })
    .join('');

  let ledSlices = '';
  for (let y = plotBaseY - 10; y > plotBaseY - plotMaxH; y -= 10) {
    ledSlices += `<line x1="${barsStartX - 2}" y1="${y}" x2="${barsStartX + 24 * (barW + barGap)}" y2="${y}" stroke="${PALETTE.panel}" stroke-width="1.5" opacity="0.65" />`;
  }

  const rightX = 772;
  const rightW = 400;
  const dayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const maxDay = Math.max(...weekdayTotals, 1);
  const peakDayIdx = weekdayTotals.indexOf(Math.max(...weekdayTotals));

  const weekdayBars = dayNames
    .map((name, i) => {
      const val = weekdayTotals[i];
      const y = 112 + i * 28;
      const trackX = rightX + 64;
      const trackW = 248;
      const fillW = val > 0 ? Math.max(6, Math.round((val / maxDay) * trackW)) : 0;
      const isPeak = i === peakDayIdx && val > 0;
      const barFill = isPeak
        ? 'url(#act-scarf-v)'
        : i % 2 === 0
          ? 'url(#act-xxl)'
          : 'url(#act-xxr)';

      return `
      <g>
        <text x="${rightX + 22}" y="${y + 11}" class="mono" font-size="11.5" font-weight="${isPeak ? '800' : '600'}" fill="${isPeak ? PALETTE.scarfLight : PALETTE.textDim}">${name}</text>
        <rect x="${trackX}" y="${y}" width="${trackW}" height="13" rx="3.5" fill="#131B33" />
        ${
          fillW > 0
            ? `<rect x="${trackX}" y="${y}" width="${fillW}" height="13" rx="3.5" fill="${barFill}"${isPeak ? ' filter="url(#act-glow-s)"' : ''}>
                 <animate attributeName="width" from="0" to="${fillW}" dur="${(0.55 + i * 0.06).toFixed(2)}s" fill="freeze" />
               </rect>`
            : ''
        }
        <text x="${rightX + rightW - 20}" y="${y + 11}" text-anchor="end" class="mono" font-size="11.5" font-weight="${isPeak ? '800' : '600'}" fill="${isPeak ? PALETTE.textHi : PALETTE.textMid}">${fmtNum(val)}</text>
      </g>`;
    })
    .join('');

  const body = `
    <rect x="${chartX}" y="${chartY}" width="${chartW}" height="${chartH}" rx="10" fill="${PALETTE.panel}" stroke="${PALETTE.border}" stroke-width="1.1" />
    <text x="${chartX + 20}" y="${chartY + 28}" class="mono" font-size="11.5" font-weight="700" fill="${PALETTE.textMid}" letter-spacing="1.4">COMMITS BY HOUR <tspan fill="${PALETTE.textDim}" font-weight="500">(${esc(data.tz)} · ${fmtNum(indexedCommits)} commits)</tspan></text>

    <rect x="${chartX + chartW - 146}" y="${chartY + 13}" width="128" height="22" rx="4" fill="${PALETTE.scarf}" fill-opacity="0.18" stroke="${PALETTE.scarf}" stroke-width="1" />
    <text x="${chartX + chartW - 82}" y="${chartY + 27.5}" text-anchor="middle" class="mono" font-size="10.5" font-weight="800" fill="#FF8599" letter-spacing="1.2">PEAK ${peakHourStr}</text>

    ${gridLines}
    ${hourBars}
    ${ledSlices}

    <rect x="${barsStartX}" y="${chartY + chartH - 15}" width="10" height="4" rx="1" fill="${PALETTE.xxL}" />
    <text x="${barsStartX + 16}" y="${chartY + chartH - 10}" class="mono" font-size="9.5" fill="${PALETTE.textDim}">00–11</text>
    <rect x="${barsStartX + 68}" y="${chartY + chartH - 15}" width="10" height="4" rx="1" fill="${PALETTE.xxR}" />
    <text x="${barsStartX + 84}" y="${chartY + chartH - 10}" class="mono" font-size="9.5" fill="${PALETTE.textDim}">12–23</text>

    <rect x="${rightX}" y="${chartY}" width="${rightW}" height="${chartH}" rx="10" fill="${PALETTE.panel}" stroke="${PALETTE.border}" stroke-width="1.1" />
    <text x="${rightX + 22}" y="${chartY + 28}" class="mono" font-size="11.5" font-weight="700" fill="${PALETTE.textMid}" letter-spacing="1.4">CONTRIBUTIONS BY WEEKDAY</text>

    ${weekdayBars}

    <line x1="${rightX + 20}" y1="316" x2="${rightX + rightW - 20}" y2="316" stroke="${PALETTE.border}" stroke-width="1" />
    <text x="${rightX + 22}" y="344" class="mono" font-size="11" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="1.4">CHRONOTYPE ▸</text>
    <rect x="${rightX + rightW - 174}" y="328" width="154" height="24" rx="5" fill="${chronotype.accent}" fill-opacity="0.15" stroke="${chronotype.accent}" stroke-width="1.1" />
    <text x="${rightX + rightW - 97}" y="344" text-anchor="middle" class="mono" font-size="11.5" font-weight="800" fill="${chronotype.accent}" letter-spacing="1.4">${esc(chronotype.label)}</text>
  `;

  return renderHudFrame({
    prefix: 'act',
    height: 392,
    title: 'ACTIVITY.LOG',
    subtitle: 'WHEN I SHIP CODE',
    liveLabel: 'LIVE',
    body,
  });
}

// ============================================================================
// 5. 365-DAY CONTRIBUTION MATRIX (assets/contributions.svg)
// ============================================================================

function renderContributions(data) {
  const { weeks, totalContributions, bestDay, currentStreak, longestStreak } = data.calendar;
  const counts = weeks
    .flatMap((w) => w.contributionDays || [])
    .map((d) => d.contributionCount)
    .filter((c) => c > 0)
    .sort((a, b) => a - b);

  const q = (p) => (counts.length ? counts[Math.min(counts.length - 1, Math.floor(counts.length * p))] : 1);
  const t1 = q(0.28);
  const t2 = q(0.62);
  const t3 = q(0.88);

  const levelColors = ['#12192E', '#0D4D6B', '#00CCF5', '#FF8A00', '#FFE066'];
  const getLevel = (c) => {
    if (c <= 0) return 0;
    if (c <= t1) return 1;
    if (c <= t2) return 2;
    if (c <= t3) return 3;
    return 4;
  };

  const startX = 56;
  const startY = 92;
  const cell = 12.6;
  const pitch = 15.8;

  const monthNames = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  let lastMonth = -1;
  let monthLabels = '';
  let cells = '';

  const sliceWeeks = weeks.slice(-53);
  sliceWeeks.forEach((week, wi) => {
    const firstDay = week.contributionDays?.[0];
    if (firstDay?.date) {
      const m = Number(firstDay.date.slice(5, 7)) - 1;
      if (m !== lastMonth && wi < 51) {
        monthLabels += `<text x="${startX + wi * pitch}" y="${startY - 12}" class="mono" font-size="10" font-weight="600" fill="${PALETTE.textDim}">${monthNames[m]}</text>`;
        lastMonth = m;
      }
    }

    for (const d of week.contributionDays || []) {
      const cx = startX + wi * pitch;
      const cy = startY + d.weekday * pitch;
      const lvl = getLevel(d.contributionCount);
      const glow = lvl === 4 ? ' filter="url(#mat-glow-r)"' : '';
      cells += `<rect x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" width="${cell}" height="${cell}" rx="2.6" fill="${levelColors[lvl]}"${glow} />`;
    }
  });

  const legX = 768;
  const legY = 224;
  let legend = `<text x="${legX - 8}" y="${legY + 10}" text-anchor="end" class="mono" font-size="10" fill="${PALETTE.textDim}" letter-spacing="1">LESS</text>`;
  levelColors.forEach((col, i) => {
    legend += `<rect x="${legX + i * 17}" y="${legY}" width="12.5" height="12.5" rx="2.5" fill="${col}" />`;
  });
  legend += `<text x="${legX + 5 * 17 + 6}" y="${legY + 10}" class="mono" font-size="10" fill="${PALETTE.textDim}" letter-spacing="1">MORE</text>`;

  const boxX = 922;
  const boxY = 66;
  const boxW = 250;
  const boxH = 174;
  const bestDateShort = bestDay?.date ? bestDay.date.slice(5) : '--';

  const body = `
    <g class="mono" font-size="10" fill="${PALETTE.textDim}">
      <text x="26" y="${startY + 1 * pitch + 10}">MON</text>
      <text x="26" y="${startY + 3 * pitch + 10}">WED</text>
      <text x="26" y="${startY + 5 * pitch + 10}">FRI</text>
    </g>

    ${monthLabels}
    ${cells}
    ${legend}

    <rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="10" fill="${PALETTE.panel}" stroke="${PALETTE.border}" stroke-width="1.1" />
    <rect x="${boxX}" y="${boxY + 12}" width="3.5" height="${boxH - 24}" rx="1.5" fill="url(#mat-xxr-v)" />

    <g class="mono">
      <text x="${boxX + 20}" y="${boxY + 28}" font-size="10" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="1.4">TOTAL / 1Y</text>
      <text x="${boxX + 20}" y="${boxY + 52}" font-size="22" font-weight="800" fill="${PALETTE.xxLLight}">${fmtNum(totalContributions)}</text>

      <text x="${boxX + 20}" y="${boxY + 80}" font-size="10" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="1.4">BEST DAY</text>
      <text x="${boxX + 20}" y="${boxY + 103}" font-size="19" font-weight="800" fill="${PALETTE.xxRLight}">${fmtNum(bestDay?.count || 0)} <tspan font-size="11.5" font-weight="600" fill="${PALETTE.textDim}">· ${esc(bestDateShort)}</tspan></text>

      <line x1="${boxX + 20}" y1="${boxY + 118}" x2="${boxX + boxW - 20}" y2="${boxY + 118}" stroke="${PALETTE.border}" stroke-width="1" />

      <text x="${boxX + 20}" y="${boxY + 139}" font-size="10" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="1.2">STREAK NOW</text>
      <text x="${boxX + 20}" y="${boxY + 160}" font-size="17" font-weight="800" fill="${PALETTE.hpGreen}">${fmtNum(currentStreak)}d</text>

      <text x="${boxX + 134}" y="${boxY + 139}" font-size="10" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="1.2">LONGEST</text>
      <text x="${boxX + 134}" y="${boxY + 160}" font-size="17" font-weight="800" fill="${PALETTE.scarfLight}">${fmtNum(longestStreak)}d</text>
    </g>
  `;

  return renderHudFrame({
    prefix: 'mat',
    height: 262,
    title: 'CONTRIB.MATRIX',
    subtitle: 'LAST 365 DAYS',
    liveLabel: 'LIVE',
    body,
  });
}

// ============================================================================
// 6. LANGUAGE STACK SCAN (assets/languages.svg)
// ============================================================================

function renderLanguages(data) {
  const langs = data.languages.length
    ? data.languages
    : [{ name: 'TypeScript', pct: 100, color: PALETTE.xxL }];

  const barX = 28;
  const barY = 70;
  const barW = 1144;
  const barH = 20;

  let curX = barX;
  const segs = langs
    .map((l, idx) => {
      const isLast = idx === langs.length - 1;
      const w = isLast ? Math.max(0, barX + barW - curX) : Math.max(4, Math.round((l.pct / 100) * barW));
      const drawW = isLast ? w : Math.max(1, w - 2);
      const rect = `<rect x="${curX}" y="${barY}" width="${drawW}" height="${barH}" fill="${l.color}" />`;
      curX += w;
      return rect;
    })
    .join('');

  const rows = Math.ceil(langs.length / 3);
  const colW = 374;
  const gapX = 11;

  const legendItems = langs
    .map((l, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      const x = 28 + col * (colW + gapX);
      const y = 116 + row * 34;

      return `
      <g>
        <rect x="${x}" y="${y - 14}" width="${colW}" height="28" rx="6" fill="${PALETTE.panel}" stroke="${PALETTE.border}" stroke-width="0.9" />
        <circle cx="${x + 16}" cy="${y}" r="5" fill="${l.color}" />
        <text x="${x + 30}" y="${y + 4}" class="mono" font-size="12.5" font-weight="700" fill="${PALETTE.textHi}">${esc(l.name)}</text>
        <text x="${x + colW - 14}" y="${y + 4}" text-anchor="end" class="mono" font-size="12" font-weight="700" fill="${PALETTE.textMid}">${l.pct.toFixed(1)}%</text>
      </g>`;
    })
    .join('');

  const height = 118 + rows * 34 + 22;

  const body = `
    <clipPath id="lang-bar-clip">
      <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6" />
    </clipPath>
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6" fill="#12182E" />
    <g clip-path="url(#lang-bar-clip)">
      ${segs}
    </g>
    <rect x="${barX}" y="${barY}" width="${barW}" height="${barH}" rx="6" fill="none" stroke="${PALETTE.borderHi}" stroke-width="1" />

    ${legendItems}
  `;

  return renderHudFrame({
    prefix: 'lang',
    height,
    title: 'STACK.SCAN',
    subtitle: 'LANGUAGES ACROSS PUBLIC REPOSITORIES',
    liveLabel: 'LIVE',
    body,
  });
}

// ============================================================================
// 7. NETWORK NODES / REAL REPOSITORIES (assets/network.svg)
// ============================================================================

function renderNetwork(data, config) {
  const mode = config.networkMode || 'auto';
  const showOrgs = (mode === 'orgs' || (mode === 'auto' && data.orgs.length > 0)) && data.orgs.length > 0;

  if (showOrgs) {
    const rowH = 88;
    const gapY = 14;
    const startY = 66;
    const height = startY + data.orgs.length * rowH + (data.orgs.length - 1) * gapY + 26;

    const defs = data.orgs
      .map(
        (_, i) =>
          `<clipPath id="net-org-${i}"><rect x="46" y="${startY + i * (rowH + gapY) + 16}" width="56" height="56" rx="10" /></clipPath>`,
      )
      .join('');

    const cards = data.orgs
      .map((org, i) => {
        const y = startY + i * (rowH + gapY);
        const accent = i % 2 === 0 ? PALETTE.xxR : PALETTE.xxL;
        const av = org.avatarDataUri
          ? `<image href="${org.avatarDataUri}" x="46" y="${y + 16}" width="56" height="56" clip-path="url(#net-org-${i})" />`
          : `<rect x="46" y="${y + 16}" width="56" height="56" rx="10" fill="${PALETTE.panelAlt}" />
             <text x="74" y="${y + 50}" text-anchor="middle" class="mono" font-size="18" font-weight="800" fill="${accent}">${esc(org.login.slice(0, 2).toUpperCase())}</text>`;

        return `
        <g>
          <rect x="28" y="${y}" width="1144" height="${rowH}" rx="10" fill="${PALETTE.panel}" stroke="${PALETTE.border}" stroke-width="1.1" />
          <rect x="28" y="${y + 10}" width="4" height="${rowH - 20}" rx="2" fill="${accent}" />
          ${av}
          <rect x="46" y="${y + 16}" width="56" height="56" rx="10" fill="none" stroke="${accent}" stroke-opacity="0.7" stroke-width="1.3" />
          <text x="118" y="${y + 38}" class="disp" font-size="18" font-weight="800" fill="${PALETTE.textHi}">${esc(truncate(org.name, 40))} <tspan class="mono" font-size="12.5" font-weight="600" fill="${accent}">@${esc(org.login)}</tspan></text>
          <text x="118" y="${y + 62}" class="mono" font-size="12.5" fill="${PALETTE.textMid}">${esc(truncate(org.description, 72))}</text>
          ${
            org.publicRepos
              ? `<text x="1152" y="${y + 38}" text-anchor="end" class="mono" font-size="14" font-weight="800" fill="${PALETTE.textHi}">${fmtNum(org.publicRepos)} <tspan font-size="11.5" font-weight="500" fill="${PALETTE.textDim}">public repos</tspan></text>`
              : ''
          }
          <text x="1152" y="${y + 60}" text-anchor="end" class="mono" font-size="11.5" fill="${PALETTE.textDim}">${org.sinceYear ? `since ${org.sinceYear}` : 'PUBLIC ORG'}</text>
        </g>`;
      })
      .join('');

    return renderHudFrame({
      prefix: 'net',
      height,
      title: 'NETWORK.NODES',
      subtitle: 'ORGANIZATIONS',
      liveLabel: 'LIVE',
      extraDefs: defs,
      body: cards,
    });
  }

  // Real pinned / top public repositories (clean, zero gimmicky jargon)
  const repos = data.featuredRepos.slice(0, 4);
  const cols = 2;
  const rows = Math.max(1, Math.ceil(repos.length / cols));
  const cardW = 562;
  const cardH = 108;
  const gapX = 20;
  const gapY = 16;
  const startX = 28;
  const startY = 66;
  const height = startY + rows * cardH + (rows - 1) * gapY + 26;

  const cards = repos
    .map((repo, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = startX + col * (cardW + gapX);
      const y = startY + row * (cardH + gapY);
      const accent = col === 0 ? PALETTE.xxR : PALETTE.xxL;

      return `
      <g>
        <rect x="${x}" y="${y}" width="${cardW}" height="${cardH}" rx="10" fill="${PALETTE.panel}" stroke="${PALETTE.border}" stroke-width="1.1" />
        <rect x="${x}" y="${y + 10}" width="4.5" height="${cardH - 20}" rx="2" fill="${accent}" />

        <text x="${x + 20}" y="${y + 33}" class="mono" font-size="16" font-weight="800" fill="${PALETTE.textHi}">${esc(truncate(repo.name, 42))}</text>
        <text x="${x + 20}" y="${y + 58}" class="mono" font-size="12" fill="${PALETTE.textMid}">${esc(truncate(repo.description, 56))}</text>

        <circle cx="${x + 25}" cy="${y + 86}" r="4.5" fill="${repo.languageColor}" />
        <text x="${x + 36}" y="${y + 90}" class="mono" font-size="11.5" font-weight="600" fill="${PALETTE.textMid}">${esc(repo.language)}</text>

        <text x="${x + cardW - 76}" y="${y + 90}" text-anchor="end" class="mono" font-size="12" font-weight="700" fill="${PALETTE.xxRLight}">★ ${fmtNum(repo.stars)}</text>
        <g transform="translate(${x + cardW - 60}, ${y + 79})" stroke="${PALETTE.textMid}" stroke-width="1.3" fill="none" stroke-linecap="round">
          <circle cx="3" cy="2.5" r="1.6" />
          <circle cx="9.5" cy="2.5" r="1.6" />
          <circle cx="6.25" cy="10.5" r="1.6" />
          <path d="M 3 4.2 C 3 7, 6.25 6.8, 6.25 8.8 M 9.5 4.2 C 9.5 7, 6.25 6.8, 6.25 8.8" />
        </g>
        <text x="${x + cardW - 18}" y="${y + 90}" text-anchor="end" class="mono" font-size="12" font-weight="700" fill="${PALETTE.textMid}">${fmtNum(repo.forks)}</text>
      </g>`;
    })
    .join('');

  return renderHudFrame({
    prefix: 'net',
    height,
    title: 'REPOSITORIES',
    subtitle: 'PINNED & TOP PUBLIC PROJECTS',
    liveLabel: 'LIVE',
    body: cards,
  });
}

// ============================================================================
// 8. PURE-VISUAL FOOTER CENTERPIECE (assets/footer.svg)
//    Mighty Brothers XX 3×3 Core + Dual Wings + Stereo Audio Spectrum
// ============================================================================

function renderFooter() {
  const cx = 600;
  const cy = 128;

  const leftHeights = [24, 46, 70, 96, 62, 114, 84, 122, 88, 66, 102, 72, 44, 30];
  const rightHeights = [...leftHeights].reverse();
  const eqBaseY = 204;
  const barW = 14;
  const barStep = 23.5;

  const leftEq = leftHeights
    .map((h, i) => {
      const bx = 56 + i * barStep;
      const dur = (1.15 + ((i * 7) % 7) * 0.14).toFixed(2);
      const delay = ((i * 0.11) % 0.9).toFixed(2);
      return `
      <rect x="${bx}" y="${eqBaseY - h}" width="${barW}" height="${h}" rx="3" fill="url(#ft-xxr-v)" opacity="0.92" class="ft-eq" style="transform-origin: ${bx}px ${eqBaseY}px; animation-duration: ${dur}s; animation-delay: ${delay}s;" />
      <rect x="${bx}" y="${eqBaseY - h - 6}" width="${barW}" height="2.4" rx="1" fill="${PALETTE.xxRLight}" opacity="0.8" />`;
    })
    .join('');

  const rightEq = rightHeights
    .map((h, i) => {
      const bx = 816 + i * barStep;
      const dur = (1.2 + ((i * 5) % 7) * 0.14).toFixed(2);
      const delay = ((i * 0.13) % 0.9).toFixed(2);
      return `
      <rect x="${bx}" y="${eqBaseY - h}" width="${barW}" height="${h}" rx="3" fill="url(#ft-xxl-v)" opacity="0.92" class="ft-eq" style="transform-origin: ${bx}px ${eqBaseY}px; animation-duration: ${dur}s; animation-delay: ${delay}s;" />
      <rect x="${bx}" y="${eqBaseY - h - 6}" width="${barW}" height="2.4" rx="1" fill="${PALETTE.xxLLight}" opacity="0.8" />`;
    })
    .join('');

  let eqSlices = '';
  for (let y = eqBaseY - 8; y > 68; y -= 9) {
    eqSlices += `<line x1="50" y1="${y}" x2="390" y2="${y}" stroke="${PALETTE.bg1}" stroke-width="1.5" opacity="0.7" />`;
    eqSlices += `<line x1="810" y1="${y}" x2="1150" y2="${y}" stroke="${PALETTE.bg1}" stroke-width="1.5" opacity="0.7" />`;
  }

  // 3×3 Orange / Crimson / Cyan Core matching avatar weapon dial
  const padPattern = [
    { col: PALETTE.xxRLight, delay: '0.0s' },
    { col: PALETTE.xxR, delay: '0.2s' },
    { col: PALETTE.xxR, delay: '0.4s' },
    { col: PALETTE.xxR, delay: '0.6s' },
    { col: PALETTE.scarf, delay: '0.1s' },
    { col: PALETTE.xxL, delay: '0.5s' },
    { col: PALETTE.xxL, delay: '0.3s' },
    { col: PALETTE.xxL, delay: '0.7s' },
    { col: PALETTE.xxLLight, delay: '0.25s' },
  ];
  const tileSize = 19;
  const tileGap = 4.5;
  const gridTotal = 3 * tileSize + 2 * tileGap;
  const gridX0 = cx - gridTotal / 2;
  const gridY0 = cy - gridTotal / 2;

  const coreTiles = padPattern
    .map((t, idx) => {
      const c = idx % 3;
      const r = Math.floor(idx / 3);
      const tx = gridX0 + c * (tileSize + tileGap);
      const ty = gridY0 + r * (tileSize + tileGap);
      return `<rect x="${tx}" y="${ty}" width="${tileSize}" height="${tileSize}" rx="3.5" fill="${t.col}" class="pad-tile" style="animation-delay: ${t.delay};" />`;
    })
    .join('');

  const extraCss = `
    @keyframes deck-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
    @keyframes deck-spin-rev { from { transform: rotate(360deg); } to { transform: rotate(0deg); } }
    @keyframes pad-pulse {
      0%, 100% { opacity: 0.95; }
      50% { opacity: 0.45; }
    }
    @keyframes eq-bounce {
      0%, 100% { transform: scaleY(0.38); }
      50% { transform: scaleY(1); }
    }
    .deck-cw { transform-origin: ${cx}px ${cy}px; animation: deck-spin 22s linear infinite; }
    .deck-ccw { transform-origin: ${cx}px ${cy}px; animation: deck-spin-rev 15s linear infinite; }
    .pad-tile { animation: pad-pulse 1.8s ease-in-out infinite; }
    .ft-eq { animation: eq-bounce 1.4s ease-in-out infinite; }
  `;

  const body = `
    <!-- Minimal top-left corner caption -->
    <g>
      <rect x="30" y="24" width="6" height="13" rx="1.5" fill="${PALETTE.xxR}" />
      <rect x="39" y="24" width="6" height="13" rx="1.5" fill="${PALETTE.xxL}" />
      <text x="56" y="34.5" class="mono" font-size="11.5" font-weight="700" fill="${PALETTE.textDim}" letter-spacing="2">MIGHTY BROTHERS XX // NO CONTINUE</text>
    </g>

    <!-- Stylized Left Devil Wing Backdrop (Amber) -->
    <g opacity="0.24">
      <path d="M 498 130 C 450 80, 360 62, 270 82 C 308 102, 328 120, 312 146 C 346 140, 378 148, 398 174 C 426 156, 460 154, 498 158 Z"
            fill="${PALETTE.xxR}" fill-opacity="0.25" stroke="${PALETTE.xxR}" stroke-width="1.6" />
      <path d="M 492 132 L 334 94 M 490 140 L 370 140 M 488 148 L 414 164"
            stroke="${PALETTE.xxRLight}" stroke-width="1" stroke-dasharray="4 4" />
    </g>

    <!-- Stylized Right Angel Wing Backdrop (Cyan) -->
    <g opacity="0.24">
      <path d="M 702 130 C 750 80, 840 62, 930 82 C 894 102, 876 118, 896 138 C 860 136, 834 146, 820 168 C 786 156, 746 154, 702 158 Z"
            fill="${PALETTE.xxL}" fill-opacity="0.25" stroke="${PALETTE.xxL}" stroke-width="1.6" />
      <path d="M 708 132 L 866 94 M 710 140 L 830 140 M 712 148 L 786 164"
            stroke="${PALETTE.xxLLight}" stroke-width="1" stroke-dasharray="4 4" />
    </g>

    <!-- Pure Visual Stereo EQ Bars -->
    ${leftEq}
    ${rightEq}
    ${eqSlices}
    <line x1="50" y1="${eqBaseY + 2}" x2="390" y2="${eqBaseY + 2}" stroke="${PALETTE.xxR}" stroke-opacity="0.45" stroke-width="1.2" />
    <line x1="810" y1="${eqBaseY + 2}" x2="1150" y2="${eqBaseY + 2}" stroke="${PALETTE.xxL}" stroke-opacity="0.45" stroke-width="1.2" />

    <!-- Center 3×3 Mighty Brothers XX Core -->
    <g>
      <circle cx="${cx}" cy="${cy}" r="74" fill="${PALETTE.panel}" stroke="${PALETTE.borderHi}" stroke-width="1.2" />

      <g class="deck-cw" fill="none">
        <path d="M ${cx} ${cy - 74} A 74 74 0 0 0 ${cx} ${cy + 74}" stroke="${PALETTE.xxR}" stroke-width="7" stroke-opacity="0.2" stroke-dasharray="30 10 14 10" />
        <path d="M ${cx} ${cy - 74} A 74 74 0 0 0 ${cx} ${cy + 74}" stroke="${PALETTE.xxR}" stroke-width="3.4" stroke-dasharray="30 10 14 10" />
        <path d="M ${cx} ${cy - 74} A 74 74 0 0 1 ${cx} ${cy + 74}" stroke="${PALETTE.xxL}" stroke-width="7" stroke-opacity="0.2" stroke-dasharray="30 10 14 10" />
        <path d="M ${cx} ${cy - 74} A 74 74 0 0 1 ${cx} ${cy + 74}" stroke="${PALETTE.xxL}" stroke-width="3.4" stroke-dasharray="30 10 14 10" />
      </g>

      <g class="deck-ccw" fill="none">
        <circle cx="${cx}" cy="${cy}" r="60" stroke="${PALETTE.scarf}" stroke-opacity="0.65" stroke-width="1.5" stroke-dasharray="8 10" />
      </g>

      <rect x="${gridX0 - 7}" y="${gridY0 - 7}" width="${gridTotal + 14}" height="${gridTotal + 14}" rx="8" fill="#070A14" stroke="${PALETTE.borderHi}" stroke-width="1.2" />
      ${coreTiles}

      <text x="${cx}" y="226" text-anchor="middle" class="mono" font-size="12" font-weight="700" fill="url(#ft-dual)" letter-spacing="1.8">俺がお前でお前が俺で</text>
    </g>
  `;

  return renderHudFrame({
    prefix: 'ft',
    height: 252,
    title: 'MIGHTY BROTHERS XX',
    showHeader: false,
    extraCss,
    body,
  });
}

// ============================================================================
// Main Entrypoint
// ============================================================================

async function main() {
  const config = await loadConfig();
  await mkdir(ASSETS_DIR, { recursive: true });

  let data;
  if (IS_DEMO) {
    console.log('⚡ Running in --demo preview mode...');
    data = await buildDemoData(config);
  } else if (CLI_USER && !process.env.GH_TOKEN && !process.env.GITHUB_TOKEN) {
    console.log(`⚡ Fetching real public GitHub profile & repos for @${CLI_USER}...`);
    data = await fetchPublicRestData(CLI_USER, config, process.env.PROFILE_TZ || config.timezone || 'Asia/Shanghai');
  } else {
    console.log(`⚡ Fetching live GitHub telemetry for @${CLI_USER || process.env.GH_USER || config.githubHandle}...`);
    data = await fetchLiveData(config);
  }

  const outputs = [
    ['hero.svg', renderHero(data, config)],
    ['ticker.svg', renderTicker(config)],
    ['stats.svg', renderStats(data)],
    ['activity.svg', renderActivity(data)],
    ['contributions.svg', renderContributions(data)],
    ['languages.svg', renderLanguages(data)],
    ['network.svg', renderNetwork(data, config)],
    ['footer.svg', renderFooter()],
  ];

  await Promise.all(
    outputs.map(async ([filename, svg]) => {
      const target = resolve(ASSETS_DIR, filename);
      await writeFile(target, svg, 'utf8');
      console.log(`  ✓ generated assets/${filename} (${(Buffer.byteLength(svg) / 1024).toFixed(1)} KB)`);
    }),
  );

  console.log('✦ All profile SVGs rendered successfully.');
}

main().catch((err) => {
  console.error('✗ Generation failed:', err.message);
  process.exit(1);
});
