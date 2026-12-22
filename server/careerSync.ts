import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { db } from './db.ts';
import { extractSkillsFromText } from './ai/skillTaxonomy.ts';

function extractSkillNames(text: string): string[] {
  return extractSkillsFromText(text).map((s) => s.display);
}

export type SourceKey =
  | 'linkedin'
  | 'naukri'
  | 'internshala'
  | 'greenhouse'
  | 'lever'
  | 'company_career'
  | 'custom_json';

export type ConnectorType =
  | 'greenhouse_api'
  | 'lever_api'
  | 'json_feed'
  | 'rss_feed'
  | 'partner_oauth_pending';

export const SOURCE_LABELS: Record<string, string> = {
  direct: 'Meridian Direct',
  linkedin: 'LinkedIn',
  naukri: 'Naukri',
  internshala: 'Internshala',
  greenhouse: 'Greenhouse ATS',
  lever: 'Lever ATS',
  company_career: 'Company Career Page',
  custom_json: 'Authorized Feed',
  other: 'Other',
};

export interface NormalizedExternalJob {
  externalId: string | null;
  sourceUrl: string;
  companyName: string;
  title: string;
  department: string | null;
  location: string;
  employmentType: string;
  isInternship: boolean;
  isFresher: boolean;
  minExperience: number;
  maxExperience: number | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string;
  stipendMin: number | null;
  stipendMax: number | null;
  durationMonths: number | null;
  description: string;
  skills: string[];
  postedAt: string | null;
}

export function computeJobDedupeHash(companyName: string, title: string, location: string): string {
  const norm = (v: string) =>
    v
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const key = `${norm(companyName)}|${norm(title)}|${norm(location)}`;
  return crypto.createHash('sha256').update(key).digest('hex');
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  const lower = ip.toLowerCase();
  return (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80') ||
    lower.startsWith('::ffff:127.') ||
    lower.startsWith('::ffff:10.') ||
    lower.startsWith('::ffff:192.168.') ||
    lower.startsWith('::ffff:169.254.')
  );
}

/**
 * Validates that an external job feed URL uses HTTPS and never resolves to private/internal/metadata hosts.
 */
export async function assertSafeFeedUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid feed URL format.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Authorized job feed URLs must use HTTPS.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Internal or loopback hostnames are not permitted.');
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error('Private IP addresses are not permitted for feed synchronization.');
  }
  try {
    const records = await dns.lookup(hostname, { all: true });
    for (const r of records) {
      if (isPrivateIp(r.address)) {
        throw new Error('Feed URL resolves to a restricted internal IP address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted')) throw err;
    throw new Error(`Unable to resolve feed hostname "${hostname}".`);
  }
  return parsed;
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function detectInternshipAndFresher(title: string, description: string, employmentType: string) {
  const combined = `${title} ${employmentType} ${description.slice(0, 600)}`.toLowerCase();
  const isInternship = /\b(intern|internship|trainee|apprentice|co-op)\b/.test(combined);
  const isFresher =
    isInternship || /\b(fresher|entry[- ]level|graduate|junior|new grad|0[- ]1 year|0[- ]2 year)\b/.test(combined);
  return { isInternship, isFresher };
}

function parseDurationMonths(text: string): number | null {
  const m = text.match(/(\d{1,2})\s*(?:-\s*\d{1,2}\s*)?(month|months|mo)\b/i);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val >= 1 && val <= 24 ? val : null;
}

function parseExperienceYears(text: string, isInternship: boolean): { min: number; max: number | null } {
  if (isInternship) return { min: 0, max: 1 };
  const range = text.match(/(\d{1,2})\s*(?:-|to|–)\s*(\d{1,2})\s*\+?\s*(?:years?|yrs?)/i);
  if (range) return { min: Number(range[1]), max: Number(range[2]) };
  const single = text.match(/(\d{1,2})\s*\+?\s*(?:years?|yrs?)\s*(?:of)?\s*(?:experience)?/i);
  if (single) return { min: Number(single[1]), max: null };
  return { min: 0, max: null };
}

export function parseGreenhouseJobs(payload: unknown, companyName: string): NormalizedExternalJob[] {
  const obj = payload as { jobs?: Array<Record<string, any>> };
  if (!Array.isArray(obj?.jobs)) return [];
  const results: NormalizedExternalJob[] = [];
  for (const j of obj.jobs) {
    const title = String(j.title || '').trim();
    const sourceUrl = String(j.absolute_url || '').trim();
    if (!title || !/^https?:\/\//i.test(sourceUrl)) continue;
    const rawDesc = stripHtml(String(j.content || ''));
    const location = String(j.location?.name || 'Remote / Unspecified').trim();
    const dept = Array.isArray(j.departments) && j.departments[0]?.name ? String(j.departments[0].name) : null;
    const { isInternship, isFresher } = detectInternshipAndFresher(title, rawDesc, dept || '');
    const exp = parseExperienceYears(rawDesc, isInternship);
    results.push({
      externalId: j.id ? String(j.id) : null,
      sourceUrl,
      companyName,
      title,
      department: dept,
      location,
      employmentType: isInternship ? 'Internship' : 'Full-time',
      isInternship,
      isFresher,
      minExperience: exp.min,
      maxExperience: exp.max,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: 'USD',
      stipendMin: null,
      stipendMax: null,
      durationMonths: isInternship ? parseDurationMonths(rawDesc) : null,
      description: rawDesc.slice(0, 8000) || `${title} at ${companyName}`,
      skills: extractSkillNames(`${title} ${rawDesc}`),
      postedAt: typeof j.updated_at === 'string' ? j.updated_at : null,
    });
  }
  return results;
}

export function parseLeverJobs(payload: unknown, companyName: string): NormalizedExternalJob[] {
  if (!Array.isArray(payload)) return [];
  const results: NormalizedExternalJob[] = [];
  for (const j of payload as Array<Record<string, any>>) {
    const title = String(j.text || '').trim();
    const sourceUrl = String(j.hostedUrl || j.applyUrl || '').trim();
    if (!title || !/^https?:\/\//i.test(sourceUrl)) continue;
    const rawDesc = stripHtml(
      [j.descriptionPlain || j.description || '', j.additionalPlain || j.additional || ''].join(' '),
    );
    const location = String(j.categories?.location || 'Remote / Unspecified').trim();
    const dept = j.categories?.team || j.categories?.department || null;
    const commitment = String(j.categories?.commitment || 'Full-time');
    const { isInternship, isFresher } = detectInternshipAndFresher(title, rawDesc, commitment);
    const exp = parseExperienceYears(rawDesc, isInternship);
    results.push({
      externalId: j.id ? String(j.id) : null,
      sourceUrl,
      companyName,
      title,
      department: dept ? String(dept) : null,
      location,
      employmentType: isInternship ? 'Internship' : commitment,
      isInternship,
      isFresher,
      minExperience: exp.min,
      maxExperience: exp.max,
      salaryMin: typeof j.salaryRange?.min === 'number' ? Math.round(j.salaryRange.min) : null,
      salaryMax: typeof j.salaryRange?.max === 'number' ? Math.round(j.salaryRange.max) : null,
      salaryCurrency: typeof j.salaryRange?.currency === 'string' ? j.salaryRange.currency : 'USD',
      stipendMin: null,
      stipendMax: null,
      durationMonths: isInternship ? parseDurationMonths(rawDesc) : null,
      description: rawDesc.slice(0, 8000) || `${title} at ${companyName}`,
      skills: extractSkillNames(`${title} ${rawDesc}`),
      postedAt: typeof j.createdAt === 'number' ? new Date(j.createdAt).toISOString() : null,
    });
  }
  return results;
}

export function parseAuthorizedJsonFeed(payload: unknown, defaultCompany: string): NormalizedExternalJob[] {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray((payload as { jobs?: unknown[] })?.jobs)
      ? (payload as { jobs: unknown[] }).jobs
      : Array.isArray((payload as { data?: unknown[] })?.data)
        ? (payload as { data: unknown[] }).data
        : [];
  const results: NormalizedExternalJob[] = [];
  for (const item of list as Array<Record<string, any>>) {
    const title = String(item.title || item.role || '').trim();
    const sourceUrl = String(item.url || item.apply_url || item.source_url || '').trim();
    if (!title || !/^https?:\/\//i.test(sourceUrl)) continue;
    const companyName = String(item.company || item.company_name || defaultCompany).trim() || defaultCompany;
    const rawDesc = stripHtml(String(item.description || item.summary || ''));
    const location = String(item.location || 'Remote / Unspecified').trim();
    const empType = String(item.employment_type || item.type || 'Full-time').trim();
    const { isInternship, isFresher } = detectInternshipAndFresher(title, rawDesc, empType);
    const providedSkills = Array.isArray(item.skills)
      ? item.skills.map((s: unknown) => String(s).trim()).filter(Boolean)
      : [];
    const extracted = extractSkillNames(`${title} ${rawDesc}`);
    const skills = Array.from(new Set([...providedSkills, ...extracted])).slice(0, 30);
    const exp = parseExperienceYears(rawDesc, isInternship);

    results.push({
      externalId: item.id ? String(item.id) : null,
      sourceUrl,
      companyName,
      title,
      department: item.department ? String(item.department) : null,
      location,
      employmentType: isInternship ? 'Internship' : empType,
      isInternship: Boolean(item.is_internship) || isInternship,
      isFresher: Boolean(item.is_fresher) || isFresher,
      minExperience: typeof item.min_experience === 'number' ? item.min_experience : exp.min,
      maxExperience: typeof item.max_experience === 'number' ? item.max_experience : exp.max,
      salaryMin: typeof item.salary_min === 'number' ? Math.round(item.salary_min) : null,
      salaryMax: typeof item.salary_max === 'number' ? Math.round(item.salary_max) : null,
      salaryCurrency: typeof item.salary_currency === 'string' ? item.salary_currency : 'USD',
      stipendMin: typeof item.stipend_min === 'number' ? Math.round(item.stipend_min) : null,
      stipendMax: typeof item.stipend_max === 'number' ? Math.round(item.stipend_max) : null,
      durationMonths:
        typeof item.duration_months === 'number'
          ? Math.round(item.duration_months)
          : isInternship
            ? parseDurationMonths(rawDesc)
            : null,
      description: rawDesc.slice(0, 8000) || `${title} at ${companyName}`,
      skills,
      postedAt: typeof item.posted_at === 'string' ? item.posted_at : null,
    });
  }
  return results;
}

function parseRssFeed(xml: string, defaultCompany: string): NormalizedExternalJob[] {
  const results: NormalizedExternalJob[] = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>|<entry\b[\s\S]*?<\/entry>/gi) || [];
  const tag = (block: string, name: string) => {
    const m = block.match(new RegExp(`<${name}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${name}>`, 'i'));
    return m ? m[1].trim() : '';
  };
  for (const block of itemMatches.slice(0, 150)) {
    const title = stripHtml(tag(block, 'title'));
    let link = tag(block, 'link');
    if (!link) {
      const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["']/i);
      link = hrefMatch ? hrefMatch[1].trim() : '';
    }
    if (!title || !/^https?:\/\//i.test(link)) continue;
    const rawDesc = stripHtml(tag(block, 'description') || tag(block, 'content') || tag(block, 'summary'));
    const pubDate = tag(block, 'pubDate') || tag(block, 'updated') || null;
    const { isInternship, isFresher } = detectInternshipAndFresher(title, rawDesc, '');
    const exp = parseExperienceYears(rawDesc, isInternship);
    results.push({
      externalId: tag(block, 'guid') || tag(block, 'id') || null,
      sourceUrl: link,
      companyName: defaultCompany,
      title,
      department: null,
      location: 'Remote / Unspecified',
      employmentType: isInternship ? 'Internship' : 'Full-time',
      isInternship,
      isFresher,
      minExperience: exp.min,
      maxExperience: exp.max,
      salaryMin: null,
      salaryMax: null,
      salaryCurrency: 'USD',
      stipendMin: null,
      stipendMax: null,
      durationMonths: isInternship ? parseDurationMonths(rawDesc) : null,
      description: rawDesc.slice(0, 8000) || title,
      skills: extractSkillNames(`${title} ${rawDesc}`),
      postedAt: pubDate,
    });
  }
  return results;
}

async function fetchAuthorizedUrl(url: string): Promise<{ text: string; contentType: string }> {
  await assertSafeFeedUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'error',
      headers: {
        'User-Agent': 'MeridianHire-AuthorizedFeedSync/1.0',
        Accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Authorized feed returned HTTP ${res.status}.`);
    }
    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();
    if (text.length > 5 * 1024 * 1024) {
      throw new Error('Feed payload exceeds 5 MB safety limit.');
    }
    return { text, contentType };
  } finally {
    clearTimeout(timer);
  }
}

export async function syncJobSourceById(sourceId: number): Promise<{
  ok: boolean;
  fetchedCount: number;
  insertedCount: number;
  updatedCount: number;
  duplicateCount: number;
  error?: string;
}> {
  const source = db
    .prepare('SELECT * FROM job_sources WHERE id = ?')
    .get(sourceId) as
    | {
        id: number;
        name: string;
        source_key: SourceKey;
        connector_type: ConnectorType;
        feed_url: string | null;
        board_token: string | null;
      }
    | undefined;

  if (!source) {
    throw new Error('Job source not found.');
  }

  if (source.connector_type === 'partner_oauth_pending') {
    const errMsg =
      'Authorized partner API credentials/feed URL are required before syncing this source. No data was scraped or fabricated.';
    db.prepare(
      "UPDATE job_sources SET last_sync_status = 'requires_credentials', last_error = ?, updated_at = datetime('now') WHERE id = ?",
    ).run(errMsg, source.id);
    db.prepare(
      `INSERT INTO job_sync_logs (source_id, status, error_message) VALUES (?, 'failed', ?)`,
    ).run(source.id, errMsg);
    return { ok: false, fetchedCount: 0, insertedCount: 0, updatedCount: 0, duplicateCount: 0, error: errMsg };
  }

  try {
    let parsedJobs: NormalizedExternalJob[] = [];
    if (source.connector_type === 'greenhouse_api') {
      const token = (source.board_token || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      if (!token) throw new Error('Greenhouse board token is required.');
      const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`;
      const { text } = await fetchAuthorizedUrl(url);
      parsedJobs = parseGreenhouseJobs(JSON.parse(text), source.name);
    } else if (source.connector_type === 'lever_api') {
      const token = (source.board_token || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      if (!token) throw new Error('Lever company slug is required.');
      const url = `https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`;
      const { text } = await fetchAuthorizedUrl(url);
      parsedJobs = parseLeverJobs(JSON.parse(text), source.name);
    } else if (source.connector_type === 'json_feed') {
      if (!source.feed_url) throw new Error('Authorized HTTPS JSON feed URL is required.');
      const { text } = await fetchAuthorizedUrl(source.feed_url);
      parsedJobs = parseAuthorizedJsonFeed(JSON.parse(text), source.name);
    } else if (source.connector_type === 'rss_feed') {
      if (!source.feed_url) throw new Error('Authorized HTTPS RSS/Atom feed URL is required.');
      const { text } = await fetchAuthorizedUrl(source.feed_url);
      parsedJobs = parseRssFeed(text, source.name);
    }

    const label = SOURCE_LABELS[source.source_key] || source.name;

    // Collect dedupe hashes of direct recruiter jobs so cross-source duplicates are detected cleanly
    const directJobs = db
      .prepare(
        `SELECT j.title, j.location, COALESCE(r.company_name, 'Meridian Technologies') AS company_name
         FROM jobs j LEFT JOIN recruiters r ON r.id = j.recruiter_id WHERE j.status = 'open'`,
      )
      .all() as Array<{ title: string; location: string; company_name: string }>;
    const directHashes = new Set(
      directJobs.map((d) => computeJobDedupeHash(d.company_name, d.title, d.location)),
    );

    let insertedCount = 0;
    let updatedCount = 0;
    let duplicateCount = 0;
    const seenInBatch = new Set<string>();

    for (const j of parsedJobs) {
      const dedupeHash = computeJobDedupeHash(j.companyName, j.title, j.location);
      if (directHashes.has(dedupeHash) || seenInBatch.has(dedupeHash)) {
        duplicateCount += 1;
        continue;
      }
      seenInBatch.add(dedupeHash);

      const existing = db
        .prepare('SELECT id, source_id FROM external_jobs WHERE dedupe_hash = ?')
        .get(dedupeHash) as { id: number; source_id: number | null } | undefined;

      if (existing) {
        if (existing.source_id === source.id) {
          db.prepare(
            `UPDATE external_jobs
             SET source_url = ?, department = ?, employment_type = ?, is_internship = ?, is_fresher = ?,
                 min_experience = ?, max_experience = ?, salary_min = ?, salary_max = ?, salary_currency = ?,
                 stipend_min = ?, stipend_max = ?, duration_months = ?, description = ?, skills_json = ?,
                 is_active = 1, posted_at = ?, synced_at = datetime('now'), updated_at = datetime('now')
             WHERE id = ?`,
          ).run(
            j.sourceUrl,
            j.department,
            j.employmentType,
            j.isInternship ? 1 : 0,
            j.isFresher ? 1 : 0,
            j.minExperience,
            j.maxExperience,
            j.salaryMin,
            j.salaryMax,
            j.salaryCurrency,
            j.stipendMin,
            j.stipendMax,
            j.durationMonths,
            j.description,
            JSON.stringify(j.skills),
            j.postedAt,
            existing.id,
          );
          updatedCount += 1;
        } else {
          duplicateCount += 1;
        }
      } else {
        db.prepare(
          `INSERT INTO external_jobs (
             source_id, source_key, source_label, external_id, source_url, company_name, title,
             department, location, employment_type, is_internship, is_fresher, min_experience, max_experience,
             salary_min, salary_max, salary_currency, stipend_min, stipend_max, duration_months,
             description, skills_json, dedupe_hash, is_active, posted_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        ).run(
          source.id,
          source.source_key,
          label,
          j.externalId,
          j.sourceUrl,
          j.companyName,
          j.title,
          j.department,
          j.location,
          j.employmentType,
          j.isInternship ? 1 : 0,
          j.isFresher ? 1 : 0,
          j.minExperience,
          j.maxExperience,
          j.salaryMin,
          j.salaryMax,
          j.salaryCurrency,
          j.stipendMin,
          j.stipendMax,
          j.durationMonths,
          j.description,
          JSON.stringify(j.skills),
          dedupeHash,
          j.postedAt,
        );
        insertedCount += 1;
      }
    }

    db.prepare(
      `UPDATE job_sources
       SET last_synced_at = datetime('now'), last_sync_status = 'success', last_error = NULL,
           imported_count = imported_count + ?, duplicate_count = duplicate_count + ?, updated_at = datetime('now')
       WHERE id = ?`,
    ).run(insertedCount, duplicateCount, source.id);

    db.prepare(
      `INSERT INTO job_sync_logs (source_id, status, fetched_count, inserted_count, updated_count, duplicate_count)
       VALUES (?, 'success', ?, ?, ?, ?)`,
    ).run(source.id, parsedJobs.length, insertedCount, updatedCount, duplicateCount);

    return {
      ok: true,
      fetchedCount: parsedJobs.length,
      insertedCount,
      updatedCount,
      duplicateCount,
    };
  } catch (err) {
    const errMsg = (err instanceof Error ? err.message : 'Feed synchronization failed.').slice(0, 500);
    db.prepare(
      "UPDATE job_sources SET last_sync_status = 'failed', last_error = ?, updated_at = datetime('now') WHERE id = ?",
    ).run(errMsg, source.id);
    db.prepare(
      `INSERT INTO job_sync_logs (source_id, status, error_message) VALUES (?, 'failed', ?)`,
    ).run(source.id, errMsg);
    return {
      ok: false,
      fetchedCount: 0,
      insertedCount: 0,
      updatedCount: 0,
      duplicateCount: 0,
      error: errMsg,
    };
  }
}

let schedulerTimer: NodeJS.Timeout | null = null;

/**
 * Lightweight scheduled sync for enabled authorized feeds (never crashes server).
 */
export function startJobSyncScheduler(): void {
  if (schedulerTimer) return;
  schedulerTimer = setInterval(() => {
    try {
      const due = db
        .prepare(
          `SELECT id FROM job_sources
           WHERE is_enabled = 1
             AND connector_type != 'partner_oauth_pending'
             AND (last_synced_at IS NULL OR (strftime('%s','now') - strftime('%s', last_synced_at)) >= sync_interval_minutes * 60)
           LIMIT 3`,
        )
        .all() as Array<{ id: number }>;
      for (const s of due) {
        syncJobSourceById(s.id).catch((err) => {
          console.warn(`[SYNC] Scheduled sync failed for source #${s.id}:`, err);
        });
      }
    } catch (err) {
      console.warn('[SYNC] Scheduler tick error:', err);
    }
  }, 5 * 60 * 1000);
  if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}
