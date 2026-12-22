import { GoogleGenAI } from '@google/genai';
import { extractSkillsFromText, normalizeSkill } from './skillTaxonomy.ts';

export interface AnalyzedJobDescription {
  mandatorySkills: string[];
  preferredSkills: string[];
  minExperience: number;
  maxExperience: number;
  educationRequirement: string;
  responsibilities: string[];
  technicalRequirements: string[];
  analysisMethod: 'deterministic_nlp' | 'gemini_enhanced';
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function analyzeJobDescriptionDeterministic(
  title: string,
  description: string,
  explicitRequired: string[] = [],
  explicitPreferred: string[] = [],
): AnalyzedJobDescription {
  const combined = `${title}\n${description}`;
  const lower = combined.toLowerCase();

  // Split text into mandatory vs preferred sections when present
  const preferredMarker = lower.search(/(preferred|nice to have|bonus|plus|good to have)/);
  const mandatorySlice = preferredMarker > -1 ? combined.slice(0, preferredMarker) : combined;
  const preferredSlice = preferredMarker > -1 ? combined.slice(preferredMarker) : '';

  const mandatorySet = new Map<string, string>();
  const preferredSet = new Map<string, string>();

  for (const raw of explicitRequired) {
    if (!raw.trim()) continue;
    const norm = normalizeSkill(raw);
    mandatorySet.set(norm.canonical, norm.display);
  }
  for (const raw of explicitPreferred) {
    if (!raw.trim()) continue;
    const norm = normalizeSkill(raw);
    if (!mandatorySet.has(norm.canonical)) {
      preferredSet.set(norm.canonical, norm.display);
    }
  }

  for (const skill of extractSkillsFromText(mandatorySlice)) {
    if (!mandatorySet.has(skill.canonical)) {
      mandatorySet.set(skill.canonical, skill.display);
    }
  }
  if (preferredSlice) {
    for (const skill of extractSkillsFromText(preferredSlice)) {
      if (!mandatorySet.has(skill.canonical) && !preferredSet.has(skill.canonical)) {
        preferredSet.set(skill.canonical, skill.display);
      }
    }
  }

  // Experience extraction
  let minExperience = 0;
  let maxExperience = 8;
  const rangeMatch = combined.match(/(\d+(?:\.\d+)?)\s*(?:-|to|–)\s*(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)/i);
  if (rangeMatch) {
    minExperience = Number.parseFloat(rangeMatch[1]);
    maxExperience = Number.parseFloat(rangeMatch[2]);
  } else {
    const minMatch = combined.match(/(\d+(?:\.\d+)?)\s*\+\s*(?:years?|yrs?)/i);
    if (minMatch) {
      minExperience = Number.parseFloat(minMatch[1]);
      maxExperience = minExperience + 4;
    }
  }

  // Education requirement
  let educationRequirement = "Bachelor's degree in Computer Science or related field";
  if (/ph\.?d|doctorate/i.test(combined)) {
    educationRequirement = "Ph.D. or Master's in a relevant technical discipline";
  } else if (/master'?s|m\.?\s?tech|m\.?\s?s\.?\b|mca\b/i.test(combined)) {
    educationRequirement = "Master's degree or equivalent practical experience";
  } else if (/bachelor|b\.?\s?tech|b\.?\s?e\.?\b|b\.?\s?s\.?\b|bca\b/i.test(combined)) {
    educationRequirement = "Bachelor's degree in Engineering, CS, or related field";
  } else if (/degree|diploma/i.test(combined)) {
    educationRequirement = 'Relevant degree or equivalent experience';
  }

  // Responsibilities & technical bullets
  const lines = description
    .split(/\r?\n/)
    .map((l) => l.replace(/^[\s•\-*·]+/, '').trim())
    .filter((l) => l.length >= 16 && l.length <= 200);

  const responsibilities = lines
    .filter((l) =>
      /^(design|build|develop|architect|implement|lead|collaborate|maintain|optimize|deploy|write|own|partner|create|manage|analyze|train|evaluate)/i.test(
        l,
      ),
    )
    .slice(0, 6);

  const technicalRequirements = lines
    .filter((l) =>
      /(experience with|proficiency|strong knowledge|familiarity|hands-on|expertise|understanding of|must have)/i.test(l),
    )
    .slice(0, 6);

  return {
    mandatorySkills: Array.from(mandatorySet.values()),
    preferredSkills: Array.from(preferredSet.values()),
    minExperience,
    maxExperience,
    educationRequirement,
    responsibilities: responsibilities.length > 0 ? responsibilities : lines.slice(0, 4),
    technicalRequirements: technicalRequirements.length > 0 ? technicalRequirements : lines.slice(0, 3),
    analysisMethod: 'deterministic_nlp',
  };
}

export async function analyzeJobDescription(
  title: string,
  description: string,
  explicitRequired: string[] = [],
  explicitPreferred: string[] = [],
  useAi = false,
): Promise<AnalyzedJobDescription> {
  const base = analyzeJobDescriptionDeterministic(title, description, explicitRequired, explicitPreferred);
  if (!useAi) return base;

  const ai = getGeminiClient();
  if (!ai) return base;

  try {
    const interaction = await Promise.race([
      ai.interactions.create({
        model: 'gemini-helium',
        system_instruction:
          'Extract structured hiring requirements from the job description. Never invent requirements that are not supported by the text. Return strictly JSON.',
        input: `Job Title: ${title}\n\nDescription:\n${description}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              mandatorySkills: { type: 'array', items: { type: 'string' } },
              preferredSkills: { type: 'array', items: { type: 'string' } },
              minExperience: { type: 'number' },
              maxExperience: { type: 'number' },
              educationRequirement: { type: 'string' },
              responsibilities: { type: 'array', items: { type: 'string' } },
              technicalRequirements: { type: 'array', items: { type: 'string' } },
            },
            required: ['mandatorySkills', 'preferredSkills', 'responsibilities'],
          },
        },
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('JD analysis timed out after 12s')), 12000),
      ),
    ]);
    const parsed = JSON.parse(interaction.output_text || '{}') as Partial<AnalyzedJobDescription>;
    return {
      mandatorySkills: Array.from(
        new Set([...(base.mandatorySkills || []), ...(parsed.mandatorySkills || [])]),
      ).slice(0, 20),
      preferredSkills: Array.from(
        new Set([...(base.preferredSkills || []), ...(parsed.preferredSkills || [])]),
      ).slice(0, 12),
      minExperience: typeof parsed.minExperience === 'number' ? parsed.minExperience : base.minExperience,
      maxExperience: typeof parsed.maxExperience === 'number' ? parsed.maxExperience : base.maxExperience,
      educationRequirement: parsed.educationRequirement || base.educationRequirement,
      responsibilities:
        parsed.responsibilities && parsed.responsibilities.length > 0
          ? parsed.responsibilities.slice(0, 8)
          : base.responsibilities,
      technicalRequirements:
        parsed.technicalRequirements && parsed.technicalRequirements.length > 0
          ? parsed.technicalRequirements.slice(0, 8)
          : base.technicalRequirements,
      analysisMethod: 'gemini_enhanced',
    };
  } catch {
    return base;
  }
}
