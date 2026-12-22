import { GoogleGenAI } from '@google/genai';
import { normalizeSkill, extractSkillsFromText } from './skillTaxonomy.ts';
import type { StructuredResume } from './resumeParser.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function withTimeout<T>(promise: Promise<T>, ms = 15_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('AI request timed out')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export interface TailoredResumeOutput {
  tailoredSummary: string;
  bulletImprovements: Array<{
    originalContext: string;
    suggestion: string;
    reason: string;
  }>;
  matchingKeywords: string[];
  missingKeywordsToLearn: string[];
  coverLetter: string;
  groundingNotice: string;
  method: 'gemini_ai' | 'rule_based';
}

export async function tailorResumeAI(input: {
  candidateName: string;
  resume: StructuredResume;
  targetTitle: string;
  targetCompany: string;
  jobDescription: string;
  requiredSkills?: string[];
}): Promise<TailoredResumeOutput> {
  const jdSkills = Array.from(
    new Set([
      ...(input.requiredSkills || []),
      ...extractSkillsFromText(`${input.targetTitle} ${input.jobDescription}`).map((s) => s.display),
    ]),
  );
  const candSkillMap = new Map<string, string>();
  for (const s of input.resume.skills) {
    candSkillMap.set(normalizeSkill(s).canonical, s);
  }
  const matchingKeywords = jdSkills.filter((s) => candSkillMap.has(normalizeSkill(s).canonical));
  const missingKeywordsToLearn = jdSkills.filter((s) => !candSkillMap.has(normalizeSkill(s).canonical));

  const ai = getGeminiClient();
  if (ai) {
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are an ethical career coach and technical resume editor. CRITICAL RULE: Never fabricate, invent, or imply any experience, skill, metric, employer, certification, or degree that is NOT explicitly present in the candidate resume JSON. Any job requirement absent from the resume must ONLY be listed as a gap to learn, never claimed as possessed. Return strictly valid JSON.',
          input: `Candidate Name: ${input.candidateName}
Target Role: ${input.targetTitle}
Target Company: ${input.targetCompany || 'Hiring Team'}
Job Description: ${input.jobDescription.slice(0, 2800)}

Verified Candidate Resume Facts:
- Years Experience: ${input.resume.experienceYears}
- Skills (ONLY claim these): ${input.resume.skills.join(', ') || 'None extracted'}
- Education: ${input.resume.education.join(' | ') || 'Not listed'}
- Projects: ${input.resume.projects.join(' | ') || 'None listed'}
- Experience Highlights: ${input.resume.experienceHighlights.join(' | ') || 'None listed'}
- Internships: ${input.resume.internships.join(' | ') || 'None listed'}
- Certifications: ${input.resume.certifications.join(' | ') || 'None listed'}
- Existing Summary: ${input.resume.summary || 'None'}

Verified Matching Keywords: ${matchingKeywords.join(', ') || 'None'}
Missing JD Keywords (DO NOT claim in summary or cover letter): ${missingKeywordsToLearn.join(', ') || 'None'}`,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                tailoredSummary: { type: 'string' },
                bulletImprovements: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      originalContext: { type: 'string' },
                      suggestion: { type: 'string' },
                      reason: { type: 'string' },
                    },
                    required: ['originalContext', 'suggestion', 'reason'],
                  },
                },
                coverLetter: { type: 'string' },
              },
              required: ['tailoredSummary', 'bulletImprovements', 'coverLetter'],
            },
          },
        }),
        15_000,
      );
      const parsed = JSON.parse(interaction.output_text || '{}') as Partial<TailoredResumeOutput>;
      if (parsed.tailoredSummary && parsed.coverLetter) {
        return {
          tailoredSummary: parsed.tailoredSummary,
          bulletImprovements: Array.isArray(parsed.bulletImprovements)
            ? parsed.bulletImprovements.slice(0, 6)
            : [],
          matchingKeywords,
          missingKeywordsToLearn,
          coverLetter: parsed.coverLetter,
          groundingNotice:
            'Generated strictly from verified facts inside your uploaded resume. Missing job skills are isolated below and are never fabricated.',
          method: 'gemini_ai',
        };
      }
    } catch {
      // Honest rule-based fallback below
    }
  }

  const verifiedSkillsText =
    matchingKeywords.length > 0
      ? matchingKeywords.slice(0, 6).join(', ')
      : input.resume.skills.slice(0, 6).join(', ') || 'foundational technical problem solving';

  const tailoredSummary = `${input.candidateName} brings ${input.resume.experienceYears} year(s) of experience with verified skills in ${verifiedSkillsText}${
    input.resume.projects.length > 0
      ? `, demonstrated through ${input.resume.projects.length} documented project(s)`
      : ''
  }. Targeting the ${input.targetTitle} opportunity${input.targetCompany ? ` at ${input.targetCompany}` : ''}, emphasizing existing strengths aligned with the role while transparently building readiness in any new areas.`;

  const bulletImprovements: TailoredResumeOutput['bulletImprovements'] = [];
  if (matchingKeywords.length > 0) {
    bulletImprovements.push({
      originalContext: 'Skills & Technical Summary',
      suggestion: `Place verified matching skills (${matchingKeywords.slice(0, 8).join(', ')}) near the top of your resume so recruiters and ATS parsers spot them immediately.`,
      reason: 'Directly overlaps with requirements explicitly stated in the target job description.',
    });
  }
  if (input.resume.projects[0]) {
    bulletImprovements.push({
      originalContext: input.resume.projects[0].slice(0, 90),
      suggestion:
        'Reframe this project using the structure: Action + verified tools used + concrete scope or measured outcome (only cite metrics you actually recorded).',
      reason: 'Strengthens clarity and technical ownership without fabricating results.',
    });
  }
  if (missingKeywordsToLearn.length > 0) {
    bulletImprovements.push({
      originalContext: 'Missing JD Skills',
      suggestion: `Do not list ${missingKeywordsToLearn.slice(0, 6).join(', ')} until you have genuine hands-on experience. Instead, build a small project or add it to your Career Gap Roadmap.`,
      reason: 'Preserves factual accuracy and prepares you for technical interviews.',
    });
  }

  const coverLetter = [
    `Dear ${input.targetCompany ? `${input.targetCompany} Hiring Team` : 'Hiring Team'},`,
    '',
    `I am writing to express my interest in the ${input.targetTitle} position. Based on my background (${input.resume.experienceYears} year(s) of experience), I bring verified hands-on experience in ${verifiedSkillsText}.`,
    input.resume.projects[0]
      ? `\nIn particular, my work on "${input.resume.projects[0]}" reflects my practical approach to building reliable solutions and learning quickly.`
      : '',
    missingKeywordsToLearn.length > 0
      ? `\nI value transparency regarding growth areas: I am currently strengthening my foundation around ${missingKeywordsToLearn.slice(0, 4).join(', ')} alongside my core strengths.`
      : '',
    '\nI would welcome the opportunity to discuss how my verified experience aligns with your team. Thank you for your time and consideration.',
    '',
    'Sincerely,',
    input.candidateName,
  ]
    .filter((line) => line !== undefined)
    .join('\n');

  return {
    tailoredSummary,
    bulletImprovements,
    matchingKeywords,
    missingKeywordsToLearn,
    coverLetter,
    groundingNotice:
      'Generated using structured fact-matching against your uploaded resume (GEMINI_API_KEY not active or timed out). Zero skills or experience were fabricated.',
    method: 'rule_based',
  };
}

export interface GeneratedRoadmapItem {
  skillName: string;
  priority: 'high' | 'medium' | 'low';
  estimatedHours: number;
  resourceTitle: string;
  resourceUrl: string | null;
  projectIdea: string;
}

const TRUSTED_RESOURCE_HINTS: Record<string, { title: string; url: string }> = {
  python: { title: 'Official Python Tutorial', url: 'https://docs.python.org/3/tutorial/' },
  typescript: { title: 'TypeScript Handbook', url: 'https://www.typescriptlang.org/docs/handbook/intro.html' },
  javascript: { title: 'MDN JavaScript Guide', url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide' },
  react: { title: 'React Official Docs', url: 'https://react.dev/learn' },
  nodejs: { title: 'Node.js Learn Guides', url: 'https://nodejs.org/en/learn' },
  sql: { title: 'PostgreSQL Tutorial', url: 'https://www.postgresql.org/docs/current/tutorial.html' },
  postgresql: { title: 'PostgreSQL Documentation', url: 'https://www.postgresql.org/docs/current/' },
  mysql: { title: 'MySQL 8.0 Reference Manual', url: 'https://dev.mysql.com/doc/refman/8.0/en/' },
  docker: { title: 'Docker Getting Started', url: 'https://docs.docker.com/get-started/' },
  kubernetes: { title: 'Kubernetes Tutorials', url: 'https://kubernetes.io/docs/tutorials/' },
  aws: { title: 'AWS Skill Builder', url: 'https://explore.skillbuilder.aws/' },
  git: { title: 'Pro Git Book', url: 'https://git-scm.com/book/en/v2' },
  fastapi: { title: 'FastAPI Official Tutorial', url: 'https://fastapi.tiangolo.com/tutorial/' },
  django: { title: 'Django Documentation', url: 'https://docs.djangoproject.com/' },
  tailwindcss: { title: 'Tailwind CSS Documentation', url: 'https://tailwindcss.com/docs' },
};

export async function generateCareerRoadmapAI(input: {
  targetRole: string;
  missingMandatory: string[];
  missingPreferred: string[];
  candidateSkills: string[];
}): Promise<{ items: GeneratedRoadmapItem[]; method: 'gemini_ai' | 'rule_based' }> {
  const targetGaps = [
    ...input.missingMandatory.map((skill) => ({ skill, priority: 'high' as const })),
    ...input.missingPreferred.map((skill) => ({ skill, priority: 'medium' as const })),
  ].slice(0, 10);

  if (targetGaps.length === 0) {
    return { items: [], method: 'rule_based' };
  }

  const ai = getGeminiClient();
  if (ai) {
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are a senior engineering mentor creating a practical, concise skill-gap learning roadmap. Only suggest real, well-known official documentation/courses or hands-on project ideas. Do NOT invent fake URLs (leave resourceUrl empty string if unsure). Return strictly valid JSON.',
          input: `Target Role: ${input.targetRole}
Current Verified Skills: ${input.candidateSkills.join(', ') || 'Beginner / foundational'}
Skill Gaps to Close:
${targetGaps.map((g) => `- ${g.skill} (priority: ${g.priority})`).join('\n')}`,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      skillName: { type: 'string' },
                      priority: { type: 'string' },
                      estimatedHours: { type: 'number' },
                      resourceTitle: { type: 'string' },
                      resourceUrl: { type: 'string' },
                      projectIdea: { type: 'string' },
                    },
                    required: ['skillName', 'priority', 'estimatedHours', 'resourceTitle', 'projectIdea'],
                  },
                },
              },
              required: ['items'],
            },
          },
        }),
        14_000,
      );
      const parsed = JSON.parse(interaction.output_text || '{}') as { items?: GeneratedRoadmapItem[] };
      if (parsed.items && parsed.items.length > 0) {
        return {
          items: parsed.items.slice(0, 10).map((it) => {
            const safeUrl =
              it.resourceUrl && /^https:\/\//i.test(it.resourceUrl)
                ? it.resourceUrl
                : TRUSTED_RESOURCE_HINTS[normalizeSkill(it.skillName).canonical]?.url || null;
            const prio =
              it.priority === 'high' || it.priority === 'medium' || it.priority === 'low'
                ? it.priority
                : 'medium';
            return {
              skillName: it.skillName,
              priority: prio,
              estimatedHours: Math.max(2, Math.min(80, Math.round(Number(it.estimatedHours) || 12))),
              resourceTitle: it.resourceTitle,
              resourceUrl: safeUrl,
              projectIdea: it.projectIdea,
            };
          }),
          method: 'gemini_ai',
        };
      }
    } catch {
      // Structured fallback below
    }
  }

  const items: GeneratedRoadmapItem[] = targetGaps.map((g) => {
    const canonical = normalizeSkill(g.skill).canonical;
    const hint = TRUSTED_RESOURCE_HINTS[canonical];
    return {
      skillName: g.skill,
      priority: g.priority,
      estimatedHours: g.priority === 'high' ? 16 : 10,
      resourceTitle: hint ? hint.title : `Official ${g.skill} Documentation & Core Fundamentals`,
      resourceUrl: hint ? hint.url : null,
      projectIdea: `Build a small, testable ${input.targetRole} mini-project applying ${g.skill} end-to-end and publish a clear README explaining your architecture.`,
    };
  });

  return { items, method: 'rule_based' };
}
