import crypto from 'node:crypto';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import { GoogleGenAI } from '@google/genai';
import { extractSkillsFromText } from './skillTaxonomy.ts';

export interface StructuredResume {
  name: string;
  email: string;
  phone: string;
  location: string;
  skills: string[];
  programmingLanguages: string[];
  frameworks: string[];
  databases: string[];
  aiMlSkills: string[];
  cloudDevops: string[];
  experienceYears: number;
  experienceHighlights: string[];
  internships: string[];
  education: string[];
  college: string;
  projects: string[];
  certifications: string[];
  achievements: string[];
  summary: string;
  unavailableFields: string[];
}

export interface ParsedResumeResult {
  rawText: string;
  sha256Hash: string;
  parseStatus: 'parsed' | 'partial' | 'needs_ocr' | 'failed';
  parseMethod: string;
  parseNotes: string;
  structured: StructuredResume;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function extractSection(text: string, headingRegex: RegExp): string {
  const lines = text.split(/\r?\n/);
  const startIdx = lines.findIndex((l) => headingRegex.test(l.trim()));
  if (startIdx === -1) return '';

  const endHeadingRegex =
    /^(summary|objective|profile|experience|work experience|employment|internships?|education|academic|projects?|technical skills|skills|certifications?|licenses?|achievements?|awards?|publications?|references?|languages?)\s*:?\s*$/i;

  const collected: string[] = [];
  for (let i = startIdx + 1; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.length > 0 && trimmed.length <= 42 && endHeadingRegex.test(trimmed)) {
      break;
    }
    if (trimmed.length > 0) collected.push(trimmed);
    if (collected.length >= 25) break;
  }
  return collected.join('\n');
}

function toBulletItems(sectionText: string, maxItems = 8): string[] {
  if (!sectionText) return [];
  return sectionText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\s•\-*·▪►]+/, '').trim())
    .filter((line) => line.length >= 8 && line.length <= 220)
    .slice(0, maxItems);
}

function inferYearsExperience(text: string): number {
  const explicitMatch = text.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:experience|exp|working)/i);
  if (explicitMatch) {
    const val = Number.parseFloat(explicitMatch[1]);
    if (Number.isFinite(val) && val >= 0 && val <= 45) return Math.round(val * 10) / 10;
  }

  // Fallback: scan year ranges inside experience section
  const expText = extractSection(text, /^(?:work\s+)?experience|employment/i) || text;
  const rangeRegex = /(20\d{2}|19\d{2})\s*[-–—to]+\s*(20\d{2}|present|current|now)/gi;
  let totalMonths = 0;
  const currentYear = new Date().getFullYear();
  let match: RegExpExecArray | null;
  while ((match = rangeRegex.exec(expText)) !== null) {
    const start = Number.parseInt(match[1], 10);
    const endRaw = match[2].toLowerCase();
    const end = endRaw === 'present' || endRaw === 'current' || endRaw === 'now' ? currentYear : Number.parseInt(endRaw, 10);
    if (end >= start && end - start <= 25) {
      totalMonths += Math.max(6, (end - start) * 12);
    }
  }
  if (totalMonths > 0) {
    return Math.min(35, Math.round((totalMonths / 12) * 10) / 10);
  }
  return 0;
}

export function extractStructuredResume(rawText: string, filenameHint = ''): StructuredResume {
  const cleaned = rawText.replace(/\u0000/g, '').trim();
  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Email
  const emailMatch = cleaned.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0].toLowerCase() : 'Unavailable';

  // Phone
  const phoneMatch = cleaned.match(/(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/);
  const phone = phoneMatch ? phoneMatch[0].trim() : 'Unavailable';

  // Candidate name heuristic (top lines excluding email/phone/headings)
  let name = 'Unavailable';
  for (const line of lines.slice(0, 5)) {
    if (/@|http|www\.|resume|curriculum|linkedin|github|\d{4}/i.test(line)) continue;
    const words = line.split(/\s+/).filter((w) => /^[A-Za-z.'-]+$/.test(w));
    if (words.length >= 2 && words.length <= 4 && line.length <= 50) {
      name = words.join(' ');
      break;
    }
  }
  if (name === 'Unavailable' && filenameHint) {
    const stem = filenameHint
      .replace(/\.(pdf|docx|txt)$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\b(resume|cv|final|updated|v\d+)\b/gi, '')
      .trim();
    if (stem.length >= 3 && stem.length <= 45) {
      name = stem
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join(' ');
    }
  }

  // Skills extraction via canonical taxonomy
  const extractedSkills = extractSkillsFromText(cleaned);
  const skills = extractedSkills.map((s) => s.display);
  const programmingLanguages = extractedSkills
    .filter((s) => s.category === 'programming_language')
    .map((s) => s.display);
  const frameworks = extractedSkills
    .filter((s) => s.category === 'framework')
    .map((s) => s.display);
  const databases = extractedSkills
    .filter((s) => s.category === 'database')
    .map((s) => s.display);
  const aiMlSkills = extractedSkills
    .filter((s) => s.category === 'ai_ml')
    .map((s) => s.display);
  const cloudDevops = extractedSkills
    .filter((s) => s.category === 'cloud_devops')
    .map((s) => s.display);

  // Education & College
  const eduSection = extractSection(cleaned, /^education|academic/i);
  const degreeRegex =
    /(Bachelor(?:\s+of\s+[A-Za-z\s]+)?|Master(?:\s+of\s+[A-Za-z\s]+)?|B\.?\s?Tech|M\.?\s?Tech|B\.?\s?E\.?|M\.?\s?E\.?|B\.?\s?S\.?|M\.?\s?S\.?|Ph\.?\s?D\.?|MBA|BCA|MCA)/gi;
  const degreeMatches = Array.from(new Set((eduSection || cleaned).match(degreeRegex) || []))
    .map((d) => d.trim())
    .slice(0, 4);

  const collegeMatch = (eduSection || cleaned).match(
    /([A-Z][A-Za-z&.,'\s]{3,60}(?:University|Institute of Technology|College of Engineering|College|Institute|School of Computing))/,
  );
  const college = collegeMatch ? collegeMatch[1].trim() : 'Unavailable';

  // Sections
  const expSection = extractSection(cleaned, /^(?:work\s+)?experience|employment/i);
  const internSection = extractSection(cleaned, /^internships?/i);
  const projectSection = extractSection(cleaned, /^(?:key\s+)?projects?/i);
  const certSection = extractSection(cleaned, /^certifications?|licenses?/i);
  const achieveSection = extractSection(cleaned, /^achievements?|awards?|honors?/i);
  const summarySection = extractSection(cleaned, /^(?:professional\s+)?summary|objective|profile/i);

  const experienceHighlights = toBulletItems(expSection, 6);
  const internships = toBulletItems(internSection, 4);
  const projects = toBulletItems(projectSection, 6);
  const certifications = toBulletItems(certSection, 6);
  const achievements = toBulletItems(achieveSection, 5);

  const experienceYears = inferYearsExperience(cleaned);

  // Location heuristic
  const locationMatch = cleaned.match(
    /\b(San Francisco|New York|Seattle|Austin|Boston|Chicago|London|Berlin|Toronto|Bengaluru|Bangalore|Pune|Mumbai|Hyderabad|Chennai|Delhi|Remote)(?:,\s*[A-Z]{2})?\b/,
  );
  const location = locationMatch ? locationMatch[0] : 'Unavailable';

  const unavailableFields: string[] = [];
  if (name === 'Unavailable') unavailableFields.push('name');
  if (email === 'Unavailable') unavailableFields.push('email');
  if (phone === 'Unavailable') unavailableFields.push('phone');
  if (college === 'Unavailable') unavailableFields.push('college');
  if (degreeMatches.length === 0) unavailableFields.push('education');
  if (skills.length === 0) unavailableFields.push('skills');
  if (projects.length === 0) unavailableFields.push('projects');

  return {
    name,
    email,
    phone,
    location,
    skills,
    programmingLanguages,
    frameworks,
    databases,
    aiMlSkills,
    cloudDevops,
    experienceYears,
    experienceHighlights,
    internships,
    education: degreeMatches,
    college,
    projects,
    certifications,
    achievements,
    summary: summarySection ? summarySection.slice(0, 420) : lines.slice(0, 4).join(' ').slice(0, 320),
    unavailableFields,
  };
}

export async function parseResumeBuffer(
  buffer: Buffer,
  originalFilename: string,
  mimeType: string,
): Promise<ParsedResumeResult> {
  const sha256Hash = crypto.createHash('sha256').update(buffer).digest('hex');
  const ext = originalFilename.toLowerCase().split('.').pop() || '';
  let rawText = '';
  let parseMethod = 'text_extraction';
  let parseNotes = '';

  if (buffer.length === 0) {
    return {
      rawText: '',
      sha256Hash,
      parseStatus: 'failed',
      parseMethod: 'validation',
      parseNotes: 'Uploaded file is empty (0 bytes).',
      structured: extractStructuredResume('', originalFilename),
    };
  }

  try {
    if (ext === 'pdf' || mimeType === 'application/pdf') {
      // Check PDF magic bytes (%PDF-)
      if (buffer.slice(0, 5).toString('ascii') !== '%PDF-') {
        return {
          rawText: '',
          sha256Hash,
          parseStatus: 'failed',
          parseMethod: 'magic_byte_check',
          parseNotes: 'Invalid PDF header. File may be corrupted or renamed.',
          structured: extractStructuredResume('', originalFilename),
        };
      }
      parseMethod = 'unpdf_extractor';
      try {
        const result = await extractText(new Uint8Array(buffer), { mergePages: true });
        rawText = typeof result.text === 'string' ? result.text.trim() : '';
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/password|encrypt/i.test(msg)) {
          return {
            rawText: '',
            sha256Hash,
            parseStatus: 'failed',
            parseMethod: 'unpdf_extractor',
            parseNotes: 'Password-protected or encrypted PDF cannot be read automatically.',
            structured: extractStructuredResume('', originalFilename),
          };
        }
        throw err;
      }

      // Scanned PDF OCR fallback via server-side Gemini multimodal if available
      if (rawText.length < 40) {
        const ai = getGeminiClient();
        if (ai) {
          try {
            const interaction = await Promise.race([
              ai.interactions.create({
                model: 'gemini-helium',
                input: [
                  {
                    type: 'document',
                    mime_type: 'application/pdf',
                    data: buffer.toString('base64'),
                  },
                  {
                    type: 'text',
                    text: 'Extract all legible text verbatim from this resume PDF. Do not invent or summarize any missing information.',
                  },
                ],
                store: false,
              }),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('OCR request timed out after 15s')), 15000),
              ),
            ]);
            rawText = interaction.output_text?.trim() || '';
            parseMethod = 'gemini_ocr_fallback';
            parseNotes = rawText.length > 40 ? 'Extracted via multimodal OCR fallback.' : 'No legible text found in scanned PDF.';
          } catch (ocrErr) {
            parseNotes = `Scanned PDF detected; OCR fallback failed: ${ocrErr instanceof Error ? ocrErr.message : 'unknown error'}`;
          }
        } else {
          return {
            rawText: '',
            sha256Hash,
            parseStatus: 'needs_ocr',
            parseMethod: 'unpdf_extractor',
            parseNotes: 'Scanned or image-only PDF detected. Enable OCR (GEMINI_API_KEY) or upload a searchable PDF/DOCX.',
            structured: extractStructuredResume('', originalFilename),
          };
        }
      }
    } else if (
      ext === 'docx' ||
      mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ) {
      // Check ZIP/DOCX magic bytes (PK)
      if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        return {
          rawText: '',
          sha256Hash,
          parseStatus: 'failed',
          parseMethod: 'magic_byte_check',
          parseNotes: 'Invalid DOCX archive header.',
          structured: extractStructuredResume('', originalFilename),
        };
      }
      parseMethod = 'mammoth_docx_extractor';
      const result = await mammoth.extractRawText({ buffer });
      rawText = (result.value || '').trim();
    } else if (ext === 'txt' || mimeType === 'text/plain') {
      parseMethod = 'utf8_text';
      rawText = buffer.toString('utf8').trim();
    } else {
      return {
        rawText: '',
        sha256Hash,
        parseStatus: 'failed',
        parseMethod: 'validation',
        parseNotes: `Unsupported file type (.${ext}). Allowed: PDF, DOCX, TXT.`,
        structured: extractStructuredResume('', originalFilename),
      };
    }
  } catch (err) {
    return {
      rawText: '',
      sha256Hash,
      parseStatus: 'failed',
      parseMethod,
      parseNotes: `Extraction error: ${err instanceof Error ? err.message : 'Unknown error'}`,
      structured: extractStructuredResume('', originalFilename),
    };
  }

  if (rawText.length < 20) {
    return {
      rawText,
      sha256Hash,
      parseStatus: 'needs_ocr',
      parseMethod,
      parseNotes: parseNotes || 'Insufficient extractable text found in document.',
      structured: extractStructuredResume(rawText, originalFilename),
    };
  }

  const structured = extractStructuredResume(rawText, originalFilename);
  const parseStatus = structured.unavailableFields.length >= 4 ? 'partial' : 'parsed';
  return {
    rawText,
    sha256Hash,
    parseStatus,
    parseMethod,
    parseNotes:
      parseNotes ||
      (parseStatus === 'partial'
        ? `Extracted text; missing fields marked unavailable: ${structured.unavailableFields.join(', ')}.`
        : 'All core sections parsed cleanly.'),
    structured,
  };
}
