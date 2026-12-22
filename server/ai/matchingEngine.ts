import { GoogleGenAI } from '@google/genai';
import { normalizeSkill } from './skillTaxonomy.ts';
import type { StructuredResume } from './resumeParser.ts';

export interface ScoringWeights {
  skills: number;
  experience: number;
  projects: number;
  education: number;
  preferred: number;
}

export interface JobMatchInput {
  id: number;
  title: string;
  description: string;
  minExperience: number;
  maxExperience: number;
  educationRequirement: string;
  mandatorySkills: string[];
  preferredSkills: string[];
  weights: ScoringWeights;
  thresholdHigh: number;
  thresholdModerate: number;
}

export interface CandidateMatchInput {
  candidateId: number;
  resumeId: number;
  fullName: string;
  rawText: string;
  structured: StructuredResume;
}

export interface MatchExplanation {
  matchingSkills: string[];
  missingMandatorySkills: string[];
  preferredSkillsMatched: string[];
  relevantProjects: string[];
  experienceAssessment: string;
  educationAssessment: string;
  reasonsSupportingScore: string[];
  areasForVerification: string[];
  weightBreakdown: ScoringWeights;
}

export interface MatchOutput {
  candidateId: number;
  resumeId: number;
  overallScore: number;
  skillsScore: number;
  experienceScore: number;
  projectsScore: number;
  educationScore: number;
  preferredScore: number;
  tfidfSimilarity: number;
  semanticSimilarity: number;
  matchingMethod: 'tfidf_plus_skill_graph' | 'hybrid_gemini_embeddings_tfidf';
  category: 'highly_relevant' | 'moderately_relevant' | 'needs_manual_review';
  explanation: MatchExplanation;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'your', 'about',
  'are', 'was', 'were', 'been', 'being', 'into', 'over', 'such', 'than', 'then', 'them',
  'they', 'their', 'there', 'which', 'what', 'when', 'where', 'while', 'would', 'could',
  'should', 'must', 'shall', 'able', 'strong', 'using', 'used', 'work', 'working', 'team',
  'role', 'you', 'our', 'all', 'any', 'but', 'can', 'not', 'who', 'has', 'had', 'more',
]);

function tokenize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9+#.\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
  const bigrams: string[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    bigrams.push(`${words[i]}_${words[i + 1]}`);
  }
  return [...words, ...bigrams];
}

function buildTfIdfMatrix(documents: string[]): Map<string, number>[] {
  const tokenizedDocs = documents.map(tokenize);
  const docCount = tokenizedDocs.length;
  const df = new Map<string, number>();

  for (const tokens of tokenizedDocs) {
    const unique = new Set(tokens);
    for (const term of unique) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }

  return tokenizedDocs.map((tokens) => {
    const tf = new Map<string, number>();
    for (const term of tokens) {
      tf.set(term, (tf.get(term) || 0) + 1);
    }
    const vec = new Map<string, number>();
    const total = Math.max(tokens.length, 1);
    for (const [term, count] of tf.entries()) {
      const idf = Math.log((1 + docCount) / (1 + (df.get(term) || 0))) + 1;
      vec.set(term, (count / total) * idf);
    }
    return vec;
  });
}

function cosineSimilaritySparse(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [term, val] of a.entries()) {
    normA += val * val;
    const bv = b.get(term);
    if (bv !== undefined) dot += val * bv;
  }
  for (const val of b.values()) normB += val * val;
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

function cosineSimilarityDense(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))));
}

export function normalizeWeights(weights: ScoringWeights): ScoringWeights {
  const total =
    Math.max(0, weights.skills) +
    Math.max(0, weights.experience) +
    Math.max(0, weights.projects) +
    Math.max(0, weights.education) +
    Math.max(0, weights.preferred);
  if (total === 0) {
    return { skills: 40, experience: 25, projects: 20, education: 10, preferred: 5 };
  }
  return {
    skills: Math.round((Math.max(0, weights.skills) / total) * 1000) / 10,
    experience: Math.round((Math.max(0, weights.experience) / total) * 1000) / 10,
    projects: Math.round((Math.max(0, weights.projects) / total) * 1000) / 10,
    education: Math.round((Math.max(0, weights.education) / total) * 1000) / 10,
    preferred: Math.round((Math.max(0, weights.preferred) / total) * 1000) / 10,
  };
}

function evaluateEducationScore(candidateEdu: string[], requiredEdu: string): { score: number; assessment: string } {
  if (!requiredEdu || requiredEdu.trim().length === 0) {
    return { score: 85, assessment: 'No strict degree requirement specified.' };
  }
  const candText = candidateEdu.join(' ').toLowerCase();
  const reqText = requiredEdu.toLowerCase();

  if (!candText || candText === 'unavailable') {
    return {
      score: 40,
      assessment: 'Education section unavailable in parsed resume; manual verification recommended.',
    };
  }

  const hasPhd = /ph\.?d|doctorate/.test(candText);
  const hasMaster = hasPhd || /master|m\.?\s?tech|m\.?\s?s\.?\b|m\.?\s?e\.?\b|mca|mba/.test(candText);
  const hasBachelor = hasMaster || /bachelor|b\.?\s?tech|b\.?\s?e\.?\b|b\.?\s?s\.?\b|bca/.test(candText);

  if (/ph\.?d|doctorate/.test(reqText)) {
    if (hasPhd) return { score: 100, assessment: 'Meets doctoral requirement.' };
    if (hasMaster) return { score: 78, assessment: "Holds Master's; role prefers Doctorate." };
    return { score: 50, assessment: 'Below stated doctoral preference.' };
  }
  if (/master|m\.?\s?tech|m\.?\s?s\.?\b|mca/.test(reqText)) {
    if (hasMaster) return { score: 100, assessment: "Meets Master's degree requirement." };
    if (hasBachelor) return { score: 76, assessment: "Holds Bachelor's; role prefers Master's." };
    return { score: 45, assessment: 'Degree level requires recruiter verification.' };
  }
  if (hasBachelor) {
    return { score: 100, assessment: `Meets requirement (${candidateEdu.join(', ')}).` };
  }
  return { score: 55, assessment: 'Education credentials need manual review.' };
}

async function computeGeminiEmbeddings(texts: string[]): Promise<number[][] | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || texts.length === 0) return null;
  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const result = await Promise.race([
      ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: texts.map((t) => t.slice(0, 3500)),
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Embedding request timed out after 12s')), 12000),
      ),
    ]);
    const vectors = (result.embeddings || []).map((e) => e.values || []);
    if (vectors.length === texts.length && vectors.every((v) => v.length > 0)) {
      return vectors;
    }
    return null;
  } catch {
    return null;
  }
}

export async function runMatchingEngine(
  job: JobMatchInput,
  candidates: CandidateMatchInput[],
  enableSemanticEmbeddings = true,
): Promise<MatchOutput[]> {
  if (candidates.length === 0) return [];

  const weights = normalizeWeights(job.weights);
  const jobText = `${job.title}. ${job.description}. Required: ${job.mandatorySkills.join(', ')}. Preferred: ${job.preferredSkills.join(', ')}.`;

  // 1. TF-IDF + bigram cosine similarity across corpus
  const corpus = [
    jobText,
    ...candidates.map(
      (c) =>
        `${c.structured.skills.join(', ')}. ${c.structured.experienceHighlights.join(' ')}. ${c.structured.projects.join(' ')}. ${c.rawText}`,
    ),
  ];
  const tfidfVectors = buildTfIdfMatrix(corpus);
  const jobTfIdf = tfidfVectors[0];

  // 2. Real dense embeddings via Gemini when configured
  const denseVectors = enableSemanticEmbeddings ? await computeGeminiEmbeddings(corpus) : null;
  const usingDenseEmbeddings = denseVectors !== null;

  const mandatoryNorms = job.mandatorySkills.map((s) => normalizeSkill(s));
  const preferredNorms = job.preferredSkills.map((s) => normalizeSkill(s));

  const results: MatchOutput[] = candidates.map((cand, idx) => {
    const candSkillsMap = new Map<string, string>();
    for (const skill of cand.structured.skills) {
      const norm = normalizeSkill(skill);
      candSkillsMap.set(norm.canonical, norm.display);
    }

    const matchingSkills: string[] = [];
    const missingMandatorySkills: string[] = [];
    for (const req of mandatoryNorms) {
      if (candSkillsMap.has(req.canonical)) {
        matchingSkills.push(req.display);
      } else {
        missingMandatorySkills.push(req.display);
      }
    }

    const preferredSkillsMatched: string[] = [];
    for (const pref of preferredNorms) {
      if (candSkillsMap.has(pref.canonical)) {
        preferredSkillsMatched.push(pref.display);
      }
    }

    const tfidfSim = cosineSimilaritySparse(jobTfIdf, tfidfVectors[idx + 1]);
    const semanticSim = usingDenseEmbeddings
      ? cosineSimilarityDense(denseVectors[0], denseVectors[idx + 1])
      : 0;

    // 1. Technical Skills Score (0-100)
    const mandatoryCoverage =
      mandatoryNorms.length > 0 ? matchingSkills.length / mandatoryNorms.length : 0.7;
    const textBlend = usingDenseEmbeddings ? 0.5 * semanticSim + 0.5 * tfidfSim : tfidfSim;
    const scaledTextBlend = Math.min(1, textBlend * 1.45);
    const skillsScore = Math.round(Math.min(100, (mandatoryCoverage * 0.78 + scaledTextBlend * 0.22) * 100) * 10) / 10;

    // 2. Relevant Experience Score (0-100)
    const years = cand.structured.experienceYears || 0;
    let experienceScore = 0;
    let experienceAssessment = '';
    if (job.minExperience <= 0) {
      experienceScore = Math.min(100, 75 + years * 5);
      experienceAssessment = `${years} years detected; role welcomes entry-level and experienced candidates.`;
    } else if (years >= job.minExperience && years <= job.maxExperience) {
      experienceScore = 100;
      experienceAssessment = `${years} years aligns directly with the target ${job.minExperience}–${job.maxExperience} year range.`;
    } else if (years > job.maxExperience) {
      const over = years - job.maxExperience;
      experienceScore = Math.max(78, 96 - over * 2.5);
      experienceAssessment = `${years} years exceeds stated maximum (${job.maxExperience} yrs); senior profile worth reviewing.`;
    } else {
      const ratio = years / Math.max(job.minExperience, 1);
      experienceScore = Math.max(20, Math.round(ratio * 88 * 10) / 10);
      experienceAssessment = `${years} years detected vs. ${job.minExperience} years requested; verify internship/project depth.`;
    }

    // 3. Project Relevance Score (0-100)
    const projects = cand.structured.projects || [];
    const jobTerms = new Set(tokenize(`${job.title} ${job.mandatorySkills.join(' ')} ${job.preferredSkills.join(' ')}`));
    const scoredProjects = projects.map((proj) => {
      const tokens = tokenize(proj);
      const overlap = tokens.filter((t) => jobTerms.has(t)).length;
      return { proj, overlap };
    });
    const relevantProjects = scoredProjects
      .filter((p) => p.overlap > 0)
      .sort((a, b) => b.overlap - a.overlap)
      .map((p) => p.proj)
      .slice(0, 4);

    let projectsScore = 40;
    if (projects.length === 0) {
      projectsScore = 30;
    } else {
      const relRatio = relevantProjects.length / Math.max(1, Math.min(projects.length, 3));
      const baseSim = Math.min(1, scaledTextBlend);
      projectsScore = Math.round(Math.min(100, (relRatio * 0.55 + baseSim * 0.45) * 100) * 10) / 10;
    }

    // 4. Education Score (0-100)
    const { score: educationScore, assessment: educationAssessment } = evaluateEducationScore(
      cand.structured.education || [],
      job.educationRequirement,
    );

    // 5. Preferred Skills Score (0-100)
    const preferredScore =
      preferredNorms.length > 0
        ? Math.round((preferredSkillsMatched.length / preferredNorms.length) * 1000) / 10
        : 70;

    // Weighted overall score (0-100)
    const overallScore =
      Math.round(
        ((skillsScore * weights.skills +
          experienceScore * weights.experience +
          projectsScore * weights.projects +
          educationScore * weights.education +
          preferredScore * weights.preferred) /
          100) *
          10,
      ) / 10;

    const category: MatchOutput['category'] =
      overallScore >= job.thresholdHigh
        ? 'highly_relevant'
        : overallScore >= job.thresholdModerate
          ? 'moderately_relevant'
          : 'needs_manual_review';

    const reasonsSupportingScore: string[] = [];
    if (matchingSkills.length > 0) {
      reasonsSupportingScore.push(
        `Matched ${matchingSkills.length} of ${mandatoryNorms.length} mandatory skills (${matchingSkills.slice(0, 6).join(', ')}).`,
      );
    }
    if (preferredSkillsMatched.length > 0) {
      reasonsSupportingScore.push(
        `Demonstrates ${preferredSkillsMatched.length} preferred skill${preferredSkillsMatched.length === 1 ? '' : 's'} (${preferredSkillsMatched.join(', ')}).`,
      );
    }
    if (relevantProjects.length > 0) {
      reasonsSupportingScore.push(
        `Contains ${relevantProjects.length} project${relevantProjects.length === 1 ? '' : 's'} aligned with job terminology.`,
      );
    }
    reasonsSupportingScore.push(
      `Document similarity: TF-IDF cosine ${(tfidfSim * 100).toFixed(1)}%${
        usingDenseEmbeddings ? `, semantic embedding cosine ${(semanticSim * 100).toFixed(1)}%` : ''
      }.`,
    );

    const areasForVerification: string[] = [];
    if (missingMandatorySkills.length > 0) {
      areasForVerification.push(
        `Confirm hands-on experience with missing mandatory skills: ${missingMandatorySkills.join(', ')}.`,
      );
    }
    if (cand.structured.unavailableFields.length > 0) {
      areasForVerification.push(
        `Unparsed fields marked unavailable: ${cand.structured.unavailableFields.join(', ')}.`,
      );
    }
    if (years < job.minExperience) {
      areasForVerification.push(
        `Detected experience (${years} yrs) is below stated minimum (${job.minExperience} yrs); assess scope and impact directly.`,
      );
    }
    if (areasForVerification.length === 0) {
      areasForVerification.push('Verify depth of production ownership and system architecture during technical screening.');
    }

    return {
      candidateId: cand.candidateId,
      resumeId: cand.resumeId,
      overallScore,
      skillsScore,
      experienceScore,
      projectsScore,
      educationScore,
      preferredScore,
      tfidfSimilarity: Math.round(tfidfSim * 10000) / 10000,
      semanticSimilarity: Math.round(semanticSim * 10000) / 10000,
      matchingMethod: usingDenseEmbeddings ? 'hybrid_gemini_embeddings_tfidf' : 'tfidf_plus_skill_graph',
      category,
      explanation: {
        matchingSkills,
        missingMandatorySkills,
        preferredSkillsMatched,
        relevantProjects,
        experienceAssessment,
        educationAssessment,
        reasonsSupportingScore,
        areasForVerification,
        weightBreakdown: weights,
      },
    };
  });

  // Deterministic ranking: score desc, mandatory skills matched desc, experience desc, candidateId asc
  return results.sort((a, b) => {
    if (b.overallScore !== a.overallScore) return b.overallScore - a.overallScore;
    if (b.explanation.matchingSkills.length !== a.explanation.matchingSkills.length) {
      return b.explanation.matchingSkills.length - a.explanation.matchingSkills.length;
    }
    if (b.skillsScore !== a.skillsScore) return b.skillsScore - a.skillsScore;
    return a.candidateId - b.candidateId;
  });
}
