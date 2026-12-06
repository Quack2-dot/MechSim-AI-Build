import { GoogleGenAI, Type } from '@google/genai';
import type {
  PracticeOutcome,
  SimulationKind,
  SimulationParams,
  TutorRequestPayload,
  TutorResponsePayload,
} from '../src/types/mechsim.ts';
import { buildActivityInstruction } from './prompts.ts';

const MODEL_NAME = 'gemini-4-hydrogen';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const message = err instanceof Error ? err.message : String(err);
      const isTransient =
        message.includes('503') ||
        message.includes('500') ||
        message.includes('UNAVAILABLE') ||
        message.includes('ETIMEDOUT');
      if (!isTransient || attempt === maxAttempts) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, 600 * attempt));
    }
  }
  throw lastError;
}

function sanitizeSimulationSuggestion(raw: unknown): SimulationKind | null {
  if (raw === 'inclined_plane' || raw === 'kinematics_1d') {
    return raw;
  }
  return null;
}

function sanitizePracticeOutcome(raw: unknown): PracticeOutcome {
  if (
    raw === 'new_question' ||
    raw === 'correct' ||
    raw === 'incorrect' ||
    raw === 'revealed' ||
    raw === 'none'
  ) {
    return raw;
  }
  return 'none';
}

function clampNumber(val: unknown, min: number, max: number): number | undefined {
  if (typeof val !== 'number' || !Number.isFinite(val)) return undefined;
  return Math.min(max, Math.max(min, val));
}

function sanitizeSimulationParams(
  raw: unknown,
  sim: SimulationKind | null
): SimulationParams | null {
  if (!sim || !raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const cleaned: SimulationParams = {};

  if (sim === 'inclined_plane') {
    const massKg = clampNumber(obj.massKg, 0.5, 200);
    const angleDeg = clampNumber(obj.angleDeg, 1, 85);
    const muK = clampNumber(obj.muK, 0, 1.5);
    const muS = clampNumber(obj.muS, 0, 1.5);
    const v0 = clampNumber(obj.v0, -50, 50);
    if (massKg !== undefined) cleaned.massKg = massKg;
    if (angleDeg !== undefined) cleaned.angleDeg = angleDeg;
    if (muK !== undefined) cleaned.muK = muK;
    if (muS !== undefined) cleaned.muS = muS;
    if (v0 !== undefined) cleaned.v0 = v0;
  } else if (sim === 'kinematics_1d') {
    const x0 = clampNumber(obj.x0, -100, 100);
    const v0 = clampNumber(obj.v0, -50, 50);
    const accel = clampNumber(obj.accel, -30, 30);
    if (x0 !== undefined) cleaned.x0 = x0;
    if (v0 !== undefined) cleaned.v0 = v0;
    if (accel !== undefined) cleaned.accel = accel;
  }

  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

function parseNumMatch(text: string, patterns: RegExp[]): number | undefined {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1] !== undefined) {
      const n = Number(m[1]);
      if (Number.isFinite(n)) return n;
    }
  }
  return undefined;
}

function reconcileSimulationParams(
  sim: SimulationKind | null,
  modelParams: SimulationParams | null,
  problemText: string,
  strictSourceCheck: boolean
): SimulationParams | null {
  if (!sim) return null;
  const merged: SimulationParams = modelParams ? { ...modelParams } : {};
  const text = problemText;

  if (sim === 'inclined_plane') {
    const massKg = parseNumMatch(text, [
      /\b(\d+(?:\.\d+)?)\s*(?:-\s*)?kg\b/i,
      /\bmass(?:\s+of)?\s*(?:=|is)?\s*(\d+(?:\.\d+)?)\s*kg\b/i,
    ]);
    const angleDeg = parseNumMatch(text, [
      /\b(\d+(?:\.\d+)?)\s*(?:°|\^\\circ|\^\{\\circ\}|deg(?:rees?)?)\b/i,
      /\binclined?\s+at\s+(?:an\s+angle\s+of\s+)?(\d+(?:\.\d+)?)\b/i,
      /(?:\\theta|theta)\s*=\s*(\d+(?:\.\d+)?)/i,
    ]);
    const isFrictionless = /\b(?:frictionless|no\s+friction|smooth\s+(?:incline|ramp|slope))\b/i.test(
      text
    );
    const muK = parseNumMatch(text, [
      /(?:μ_?\{?k\}?|\\mu_?\{?k\}?|mu_?k)\s*(?:=|is|of|:)?\s*(\d+(?:\.\d+)?)/i,
      /kinetic\s+(?:coefficient\s+of\s+)?friction(?:\s*\([^)]*\))?\s*(?:=|is|of|:)?\s*(\d+(?:\.\d+)?)/i,
      /(\d+(?:\.\d+)?)\s*\(\s*kinetic\s*\)/i,
    ]);
    const muS = parseNumMatch(text, [
      /(?:μ_?\{?s\}?|\\mu_?\{?s\}?|mu_?s)\s*(?:=|is|of|:)?\s*(\d+(?:\.\d+)?)/i,
      /static\s+(?:coefficient\s+of\s+)?friction(?:\s*\([^)]*\))?\s*(?:=|is|of|:)?\s*(\d+(?:\.\d+)?)/i,
      /(\d+(?:\.\d+)?)\s*\(\s*static\s*\)/i,
    ]);
    const hasAtRest = /\b(?:from\s+rest|at\s+rest|starts?\s+from\s+rest|initially\s+(?:stationary|at\s+rest))\b/i.test(
      text
    );
    const v0Explicit = parseNumMatch(text, [
      /(?:initial\s+(?:velocity|speed)|v_?\{?0\}?)\s*(?:=|is|of|:)?\s*([+-]?\d+(?:\.\d+)?)\s*m\/s/i,
    ]);

    if (massKg !== undefined) merged.massKg = massKg;
    if (angleDeg !== undefined) merged.angleDeg = angleDeg;
    if (muK !== undefined) {
      merged.muK = muK;
    } else if (isFrictionless && merged.muK === undefined) {
      merged.muK = 0;
    }
    if (muS !== undefined) {
      merged.muS = muS;
    } else if (
      strictSourceCheck &&
      !/\bstatic\b|μ_?\{?s\}?|\\mu_?\{?s\}?|mu_?s/i.test(text)
    ) {
      delete merged.muS;
    }
    if (v0Explicit !== undefined) {
      merged.v0 = v0Explicit;
    } else if (hasAtRest && merged.v0 === undefined) {
      merged.v0 = 0;
    }
  } else if (sim === 'kinematics_1d') {
    const x0Explicit = parseNumMatch(text, [
      /(?:initial\s+position|x_?0)\s*(?:=|is|at|:)?\s*([+-]?\d+(?:\.\d+)?)\s*m\b/i,
    ]);
    const hasAtRest = /\b(?:from\s+rest|starts?\s+from\s+rest|initially\s+at\s+rest)\b/i.test(
      text
    );
    const v0Explicit = parseNumMatch(text, [
      /(?:initial\s+(?:velocity|speed)|v_?0|enters?[^.\n]*?\bat|travels?[^.\n]*?\bat)\s*(?:=|is|of|:)?\s*([+-]?\d+(?:\.\d+)?)\s*m\/s/i,
    ]);
    const accelExplicit = parseNumMatch(text, [
      /(?:accelerates?|acceleration|a)\s*(?:uniformly|constantly)?\s*(?:at|of|=|is|:)?\s*([+-]?\d+(?:\.\d+)?)\s*m\/s(?:\^2|²)/i,
    ]);
    const decelExplicit = parseNumMatch(text, [
      /decelerates?\s*(?:uniformly|constantly)?\s*(?:at|of|=|is|:)?\s*([+-]?\d+(?:\.\d+)?)\s*m\/s(?:\^2|²)/i,
    ]);

    if (x0Explicit !== undefined) merged.x0 = x0Explicit;
    if (v0Explicit !== undefined) {
      merged.v0 = v0Explicit;
    } else if (hasAtRest && merged.v0 === undefined) {
      merged.v0 = 0;
    }
    if (accelExplicit !== undefined) {
      merged.accel = accelExplicit;
    } else if (decelExplicit !== undefined) {
      merged.accel = decelExplicit > 0 ? -decelExplicit : decelExplicit;
    }
  }

  return sanitizeSimulationParams(merged, sim);
}

export async function runTutorTurn(payload: TutorRequestPayload): Promise<TutorResponsePayload> {
  const ai = getAiClient();

  const materialsText = (payload.materials ?? [])
    .slice(0, 6)
    .map((m) => `--- Source: ${m.name} ---\n${m.extractedText.slice(0, 12000)}`)
    .join('\n\n');

  const systemInstruction = buildActivityInstruction({
    activity: payload.activity,
    action: payload.action,
    topic: payload.topic,
    presetTopics: payload.presetTopics,
    difficulty: payload.difficulty,
    materialsText,
  });

  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  for (const msg of payload.messages.slice(-20)) {
    const trimmed = msg.content.trim();
    if (!trimmed) continue;
    contents.push({
      role: msg.role === 'tutor' ? 'model' : 'user',
      parts: [{ text: trimmed }],
    });
  }

  const actionLabelMap: Record<string, string> = {
    hint: '[Student clicked: Request Hint for the current step]',
    skip_explanation: '[Student clicked: Skip Explanation and move to next step]',
    full_solution: '[Student clicked: Show Full Solution]',
    generate_question: `[Student requested a new ${payload.difficulty ?? 'medium'} practice question on "${payload.topic ?? 'Kinematics & Dynamics'}"]`,
    explain_concept: `[Student selected concept to learn: "${payload.topic ?? 'Kinematics & Dynamics'}"]`,
    try_practice_from_concept: `[Student opted to try an optional practice question on ${
      payload.topic ? `"${payload.topic}"` : 'the concept discussed in this conversation'
    }]`,
  };

  const finalTurnText =
    payload.userMessage?.trim() ||
    (payload.action && actionLabelMap[payload.action]) ||
    'Please help me get started.';

  contents.push({
    role: 'user',
    parts: [{ text: finalTurnText }],
  });

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: MODEL_NAME,
      contents,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'Concise, conversational tutoring reply for the student.',
            },
            simulationSuggestion: {
              type: Type.STRING,
              description:
                "Must be 'inclined_plane', 'kinematics_1d', or 'none'. Never suggest unimplemented simulations.",
            },
            simulationParams: {
              type: Type.OBJECT,
              description:
                'Include EVERY numeric parameter explicitly stated in the current active problem (e.g., massKg, angleDeg, muK, muS, x0, v0, accel). Omit unstated parameters—never invent missing values or reuse numbers from older problems.',
              properties: {
                massKg: {
                  type: Type.NUMBER,
                  description: 'Mass in kg if explicitly stated in the active problem; otherwise omit.',
                },
                angleDeg: {
                  type: Type.NUMBER,
                  description: 'Incline angle in degrees if explicitly stated in the active problem; otherwise omit.',
                },
                muK: {
                  type: Type.NUMBER,
                  description: 'Coefficient of kinetic friction if explicitly stated; otherwise omit.',
                },
                muS: {
                  type: Type.NUMBER,
                  description: 'Coefficient of static friction ONLY if explicitly stated; never guess or invent it.',
                },
                x0: {
                  type: Type.NUMBER,
                  description: 'Initial position in meters if explicitly stated; otherwise omit.',
                },
                v0: {
                  type: Type.NUMBER,
                  description: 'Initial velocity in m/s (0 if starting from rest) if stated; otherwise omit.',
                },
                accel: {
                  type: Type.NUMBER,
                  description: 'Constant 1D acceleration in m/s^2 if explicitly stated; otherwise omit.',
                },
              },
            },
            practiceOutcome: {
              type: Type.STRING,
              description:
                "For practice_questions: 'new_question', 'correct', 'incorrect', 'revealed', or 'none'.",
            },
            matchedTopic: {
              type: Type.STRING,
              description:
                "For learn_concept: exact matching topic string from presetTopics if the student's request matches one, 'Custom topic' if it is another mechanics concept not in presetTopics, or 'none' if not applicable.",
            },
          },
          required: ['reply', 'simulationSuggestion', 'practiceOutcome'],
        },
      },
    })
  );

  const rawText = (response.text ?? '').trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response. Please try again.');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    return {
      reply: rawText,
      simulationSuggestion: null,
      simulationParams: null,
      practiceOutcome: 'none',
      matchedTopic: null,
    };
  }

  const sim = sanitizeSimulationSuggestion(parsed.simulationSuggestion);
  const rawModelParams = sanitizeSimulationParams(parsed.simulationParams, sim);
  const practiceOutcome = sanitizePracticeOutcome(parsed.practiceOutcome);
  const reply =
    typeof parsed.reply === 'string' && parsed.reply.trim().length > 0
      ? parsed.reply.trim()
      : 'Let us work through this step by step. What quantities are given in the problem?';

  let matchedTopic: string | null = null;
  if (payload.activity === 'learn_concept' && typeof parsed.matchedTopic === 'string') {
    const rawMatch = parsed.matchedTopic.trim();
    if (rawMatch && rawMatch.toLowerCase() !== 'none') {
      const exactPreset = (payload.presetTopics ?? []).find(
        (t) => t.toLowerCase() === rawMatch.toLowerCase()
      );
      matchedTopic = exactPreset ?? 'Custom topic';
    }
  }

  const isFreshProblemTurn =
    practiceOutcome === 'new_question' ||
    payload.action === 'generate_question' ||
    (payload.activity === 'homework_help' && payload.messages.length === 0) ||
    (payload.activity === 'homework_help' &&
      /\d/.test(payload.userMessage ?? '') &&
      /(?:kg|deg|°|incline|ramp|friction|m\/s|acceler|deceler)/i.test(
        payload.userMessage ?? ''
      )) ||
    (payload.activity === 'learn_concept' &&
      (payload.action === 'message' || payload.action === 'explain_concept'));

  const reconciliationSource =
    practiceOutcome === 'new_question' || payload.action === 'generate_question'
      ? reply
      : isFreshProblemTurn
        ? `${payload.userMessage ?? ''}\n${reply}`
        : reply;

  const simParams = reconcileSimulationParams(
    sim,
    rawModelParams,
    reconciliationSource,
    isFreshProblemTurn
  );

  return {
    reply,
    simulationSuggestion: sim,
    simulationParams: simParams,
    practiceOutcome,
    matchedTopic,
  };
}

export interface ExtractedMaterialResult {
  extractedText: string;
  topics: string[];
}

export async function extractStudyMaterialWithGemini(params: {
  fileName: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<ExtractedMaterialResult> {
  const { fileName, mimeType, buffer } = params;

  const textMimeTypes = new Set([
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/json',
    'text/x-tex',
  ]);
  const isTextExt = /\.(txt|md|csv|tex)$/i.test(fileName);

  if (textMimeTypes.has(mimeType) || isTextExt) {
    const rawText = buffer.toString('utf8').replace(/\0/g, '').trim();
    if (!rawText || rawText.length < 10) {
      throw new Error(
        `The file "${fileName}" appears to be empty or contains no readable study content.`
      );
    }

    const ai = getAiClient();
    const topicResp = await withRetry(() =>
      ai.models.generateContent({
        model: MODEL_NAME,
        contents: `Identify up to 5 concise first-year kinematics/dynamics topics actually present in this student note. Do not invent topics not found in the text.\n\n${rawText.slice(0, 12000)}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              topics: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['topics'],
          },
        },
      })
    );

    let topics: string[] = [];
    try {
      const parsed = JSON.parse(topicResp.text ?? '{}') as { topics?: unknown };
      if (Array.isArray(parsed.topics)) {
        topics = parsed.topics
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, 5);
      }
    } catch {
      topics = [];
    }

    return {
      extractedText: rawText.slice(0, 30000),
      topics,
    };
  }

  const supportedBinaryTypes = new Set([
    'application/pdf',
    'image/png',
    'image/jpeg',
    'image/webp',
  ]);

  if (!supportedBinaryTypes.has(mimeType)) {
    throw new Error(
      `Unsupported file type (${mimeType || 'unknown'}). Please upload a PDF, image (PNG/JPG/WEBP), or text/markdown note (.txt, .md).`
    );
  }

  const ai = getAiClient();
  const base64Data = buffer.toString('base64');

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: MODEL_NAME,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text: `Extract all readable study material, lecture definitions, equations, and homework/practice problems from this document ("${fileName}").
STRICT RULES:
- Use ONLY content actually visible and readable in the file.
- Do NOT invent, guess, or fabricate formulas, problem statements, or notes if the document is blank, illegible, corrupted, or unrelated.
- If the file cannot be read or contains no legible content, set readable = false and explain why in errorReason.
- Otherwise set readable = true, provide clean structured text in extractedText preserving equations and problem statements verbatim where possible, and list up to 5 concise mechanics topics present in topics.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            readable: { type: Type.BOOLEAN },
            errorReason: { type: Type.STRING },
            extractedText: { type: Type.STRING },
            topics: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['readable', 'extractedText', 'topics'],
        },
      },
    })
  );

  const rawJson = (response.text ?? '').trim();
  if (!rawJson) {
    throw new Error(`Could not extract readable content from "${fileName}".`);
  }

  const parsed = JSON.parse(rawJson) as {
    readable?: boolean;
    errorReason?: string;
    extractedText?: string;
    topics?: unknown;
  };

  if (!parsed.readable || !parsed.extractedText || parsed.extractedText.trim().length < 10) {
    throw new Error(
      parsed.errorReason?.trim() ||
        `Could not read usable study content from "${fileName}". Please try a clearer PDF, image, or text note.`
    );
  }

  const topics = Array.isArray(parsed.topics)
    ? parsed.topics
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .slice(0, 5)
    : [];

  return {
    extractedText: parsed.extractedText.trim().slice(0, 30000),
    topics,
  };
}
