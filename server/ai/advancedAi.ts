import { GoogleGenAI } from '@google/genai';
import { normalizeSkill } from './skillTaxonomy.ts';
import type { StructuredResume } from './resumeParser.ts';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function withTimeout<T>(promise: Promise<T>, ms = 12000): Promise<T> {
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

export interface GeneratedJobDescription {
  description: string;
  mandatorySkills: string[];
  preferredSkills: string[];
  educationRequirement: string;
  responsibilities: string[];
  technicalRequirements: string[];
  method: 'gemini_ai' | 'structured_template';
}

export async function generateJobDescriptionAI(input: {
  title: string;
  department: string;
  location: string;
  employmentType: string;
  minExperience: number;
  maxExperience: number;
  keySkills: string[];
}): Promise<GeneratedJobDescription> {
  const ai = getGeminiClient();
  if (ai) {
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'You are an experienced technical recruiter. Write a clear, concise, bias-free enterprise job description grounded strictly in the provided role inputs. Do not use gendered language or protected attributes. Return strictly valid JSON.',
          input: `Title: ${input.title}
Department: ${input.department}
Location: ${input.location}
Employment Type: ${input.employmentType}
Experience Range: ${input.minExperience}-${input.maxExperience} years
Seed Skills: ${input.keySkills.join(', ') || 'General engineering / domain relevant skills'}`,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                description: { type: 'string' },
                mandatorySkills: { type: 'array', items: { type: 'string' } },
                preferredSkills: { type: 'array', items: { type: 'string' } },
                educationRequirement: { type: 'string' },
                responsibilities: { type: 'array', items: { type: 'string' } },
                technicalRequirements: { type: 'array', items: { type: 'string' } },
              },
              required: ['description', 'mandatorySkills', 'preferredSkills', 'responsibilities'],
            },
          },
        }),
        12000,
      );
      const parsed = JSON.parse(interaction.output_text || '{}') as Partial<GeneratedJobDescription>;
      if (parsed.description && parsed.mandatorySkills?.length) {
        return {
          description: parsed.description,
          mandatorySkills: parsed.mandatorySkills.slice(0, 12),
          preferredSkills: (parsed.preferredSkills || []).slice(0, 8),
          educationRequirement:
            parsed.educationRequirement || "Bachelor's degree in Computer Science or equivalent practical experience",
          responsibilities: (parsed.responsibilities || []).slice(0, 6),
          technicalRequirements: (parsed.technicalRequirements || []).slice(0, 5),
          method: 'gemini_ai',
        };
      }
    } catch {
      // Explicit structured fallback below (clearly labeled)
    }
  }

  const baseSkills =
    input.keySkills.length > 0 ? input.keySkills : ['SQL', 'Git', 'REST API', 'Problem Solving'];
  const mandatory = baseSkills.slice(0, Math.max(3, Math.ceil(baseSkills.length * 0.7)));
  const preferred = baseSkills.slice(mandatory.length);
  const responsibilities = [
    `Design, build, and maintain production systems for the ${input.department} team.`,
    `Collaborate cross-functionally to deliver reliable features aligned with ${input.title} objectives.`,
    `Apply automated testing, code reviews, and performance optimization practices.`,
    `Document architecture decisions and mentor teammates through structured feedback.`,
  ];
  const technicalRequirements = [
    `${input.minExperience}–${input.maxExperience} years of hands-on experience relevant to ${input.title}.`,
    `Practical proficiency in ${mandatory.join(', ')}.`,
    preferred.length > 0
      ? `Preferred exposure to ${preferred.join(', ')}.`
      : 'Comfort working in collaborative agile delivery workflows.',
  ];
  const description = [
    `We are seeking a ${input.title} (${input.employmentType}) to join our ${input.department} team in ${input.location}.`,
    '',
    'Key Responsibilities:',
    ...responsibilities.map((r) => `- ${r}`),
    '',
    'Required Qualifications:',
    ...technicalRequirements.map((t) => `- ${t}`),
  ].join('\n');

  return {
    description,
    mandatorySkills: mandatory,
    preferredSkills: preferred,
    educationRequirement: "Bachelor's degree in a related field or equivalent practical experience",
    responsibilities,
    technicalRequirements,
    method: 'structured_template',
  };
}

export interface InterviewQuestion {
  category: 'Technical' | 'Project Deep-Dive' | 'Experience' | 'Gap Verification' | 'Behavioral';
  difficulty: 'Core' | 'Intermediate' | 'Advanced';
  question: string;
  whatToLookFor: string;
}

export async function generateInterviewQuestionsAI(input: {
  candidateName: string;
  jobTitle: string;
  jobDescription: string;
  mandatorySkills: string[];
  missingSkills: string[];
  resume: StructuredResume;
}): Promise<{ questions: InterviewQuestion[]; method: 'gemini_ai' | 'rule_based' }> {
  const ai = getGeminiClient();
  if (ai) {
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'Generate targeted, fair, evidence-based interview questions strictly grounded in the candidate resume and job requirements. Never ask about protected personal characteristics. Return strictly JSON.',
          input: `Job Title: ${input.jobTitle}
Mandatory Skills: ${input.mandatorySkills.join(', ')}
Missing Mandatory Skills to Probe: ${input.missingSkills.join(', ') || 'None'}
Job Summary: ${input.jobDescription.slice(0, 1200)}

Candidate Experience: ${input.resume.experienceYears} years
Candidate Skills: ${input.resume.skills.join(', ')}
Projects: ${input.resume.projects.join(' | ') || 'None listed'}
Experience Highlights: ${input.resume.experienceHighlights.join(' | ') || 'None listed'}`,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                questions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      category: { type: 'string' },
                      difficulty: { type: 'string' },
                      question: { type: 'string' },
                      whatToLookFor: { type: 'string' },
                    },
                    required: ['category', 'difficulty', 'question', 'whatToLookFor'],
                  },
                },
              },
              required: ['questions'],
            },
          },
        }),
        12000,
      );
      const parsed = JSON.parse(interaction.output_text || '{}') as { questions?: InterviewQuestion[] };
      if (parsed.questions && parsed.questions.length > 0) {
        return { questions: parsed.questions.slice(0, 10), method: 'gemini_ai' };
      }
    } catch {
      // Fallback below
    }
  }

  const questions: InterviewQuestion[] = [];
  for (const skill of input.mandatorySkills.slice(0, 3)) {
    questions.push({
      category: 'Technical',
      difficulty: 'Intermediate',
      question: `Walk through a production challenge where you used ${skill}. What trade-offs did you make and how did you measure success?`,
      whatToLookFor: `Depth of hands-on ownership, concrete debugging or architectural reasoning with ${skill}.`,
    });
  }
  if (input.resume.projects[0]) {
    questions.push({
      category: 'Project Deep-Dive',
      difficulty: 'Advanced',
      question: `Regarding your project "${input.resume.projects[0]}", what was the hardest bottleneck you hit and what would you redesign today?`,
      whatToLookFor: 'Clear ownership, measurable outcomes, and pragmatic reflection on architecture choices.',
    });
  }
  for (const gap of input.missingSkills.slice(0, 2)) {
    questions.push({
      category: 'Gap Verification',
      difficulty: 'Core',
      question: `Your resume does not list ${gap}. Have you worked with ${gap} or an equivalent tool, and how would you ramp up on it quickly?`,
      whatToLookFor: 'Transferable fundamentals, honesty about experience level, and structured learning plan.',
    });
  }
  questions.push({
    category: 'Behavioral',
    difficulty: 'Core',
    question: `Describe a time you disagreed with a technical decision for a ${input.jobTitle} deliverable. How did you resolve it?`,
    whatToLookFor: 'Evidence-based communication, openness to feedback, and focus on team outcomes.',
  });
  return { questions, method: 'rule_based' };
}

export interface ResumeSuggestion {
  area: string;
  priority: 'High' | 'Medium' | 'Low';
  recommendation: string;
}

export async function generateResumeSuggestionsAI(input: {
  resume: StructuredResume;
  targetJobTitle?: string;
  missingMandatorySkills?: string[];
}): Promise<{ suggestions: ResumeSuggestion[]; method: 'gemini_ai' | 'rule_based' }> {
  const ai = getGeminiClient();
  if (ai) {
    try {
      const interaction = await withTimeout(
        ai.interactions.create({
          model: 'gemini-helium',
          system_instruction:
            'Provide practical, concrete resume improvement suggestions grounded strictly in the parsed resume facts. Never tell candidates to fabricate credentials or experience. Return strictly JSON.',
          input: `Target Role: ${input.targetJobTitle || 'General software / technical role'}
Missing Skills for Target Role: ${(input.missingMandatorySkills || []).join(', ') || 'None specified'}
Parsed Unavailable Fields: ${input.resume.unavailableFields.join(', ') || 'None'}
Extracted Skills (${input.resume.skills.length}): ${input.resume.skills.join(', ')}
Projects Count: ${input.resume.projects.length}
Experience Years: ${input.resume.experienceYears}
Certifications Count: ${input.resume.certifications.length}
Summary: ${input.resume.summary}`,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                suggestions: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      area: { type: 'string' },
                      priority: { type: 'string' },
                      recommendation: { type: 'string' },
                    },
                    required: ['area', 'priority', 'recommendation'],
                  },
                },
              },
              required: ['suggestions'],
            },
          },
        }),
        12000,
      );
      const parsed = JSON.parse(interaction.output_text || '{}') as { suggestions?: ResumeSuggestion[] };
      if (parsed.suggestions && parsed.suggestions.length > 0) {
        return { suggestions: parsed.suggestions.slice(0, 8), method: 'gemini_ai' };
      }
    } catch {
      // Fallback below
    }
  }

  const suggestions: ResumeSuggestion[] = [];
  if (input.resume.unavailableFields.length > 0) {
    suggestions.push({
      area: 'Completeness',
      priority: 'High',
      recommendation: `Add clearly labeled sections for missing fields detected by the parser: ${input.resume.unavailableFields.join(', ')}.`,
    });
  }
  if (input.missingMandatorySkills && input.missingMandatorySkills.length > 0) {
    suggestions.push({
      area: 'Skill Alignment',
      priority: 'High',
      recommendation: `If you have genuine hands-on experience with ${input.missingMandatorySkills.join(', ')}, highlight it explicitly in your skills and project bullets.`,
    });
  }
  if (input.resume.projects.length < 2) {
    suggestions.push({
      area: 'Project Evidence',
      priority: 'Medium',
      recommendation: 'Include at least 2–3 structured project bullets stating the stack, problem solved, and measurable outcome.',
    });
  }
  if (input.resume.certifications.length === 0) {
    suggestions.push({
      area: 'Credentials',
      priority: 'Low',
      recommendation: 'Add any relevant certifications, publications, or completed technical coursework to strengthen credibility.',
    });
  }
  if (suggestions.length === 0) {
    suggestions.push({
      area: 'Impact Quantification',
      priority: 'Medium',
      recommendation: 'Quantify key achievements (latency reduced, users served, accuracy gained) to make technical ownership immediately verifiable.',
    });
  }
  return { suggestions, method: 'rule_based' };
}

export function computeSkillGap(
  candidateSkills: string[],
  mandatorySkills: string[],
  preferredSkills: string[],
) {
  const candSet = new Set(candidateSkills.map((s) => normalizeSkill(s).canonical));
  const matchedMandatory = mandatorySkills.filter((s) => candSet.has(normalizeSkill(s).canonical));
  const missingMandatory = mandatorySkills.filter((s) => !candSet.has(normalizeSkill(s).canonical));
  const matchedPreferred = preferredSkills.filter((s) => candSet.has(normalizeSkill(s).canonical));
  const missingPreferred = preferredSkills.filter((s) => !candSet.has(normalizeSkill(s).canonical));
  const mandatoryCoveragePct =
    mandatorySkills.length > 0 ? Math.round((matchedMandatory.length / mandatorySkills.length) * 100) : 100;
  const preferredCoveragePct =
    preferredSkills.length > 0 ? Math.round((matchedPreferred.length / preferredSkills.length) * 100) : 100;

  return {
    matchedMandatory,
    missingMandatory,
    matchedPreferred,
    missingPreferred,
    mandatoryCoveragePct,
    preferredCoveragePct,
  };
}
