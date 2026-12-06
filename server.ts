import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import type { TutorRequestPayload } from './src/types/mechsim.ts';
import { extractStudyMaterialWithGemini, runTutorTurn } from './server/gemini.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '2mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024,
  },
});

function formatApiError(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : 'An unexpected server error occurred.';
  if (msg.includes('GEMINI_API_KEY is not configured') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 400,
      message: 'Gemini API key is missing or invalid. Please verify it in Settings > Secrets.',
    };
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 403,
      message: 'Gemini API access was denied. Check your API key in Settings > Secrets.',
    };
  }
  if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
    return {
      status: 429,
      message: 'Gemini rate limit reached. Please wait a few seconds and try again.',
    };
  }
  return { status: 500, message: msg };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/tutor', async (req, res) => {
  try {
    const body = req.body as Partial<TutorRequestPayload> | undefined;
    if (!body || !body.activity) {
      res.status(400).json({ error: 'Missing required field: activity.' });
      return;
    }

    const validActivities = new Set(['homework_help', 'practice_questions', 'learn_concept']);
    if (!validActivities.has(body.activity)) {
      res.status(400).json({ error: 'Invalid study activity selected.' });
      return;
    }

    const payload: TutorRequestPayload = {
      activity: body.activity,
      messages: Array.isArray(body.messages) ? body.messages : [],
      userMessage: typeof body.userMessage === 'string' ? body.userMessage : undefined,
      action: body.action,
      topic: typeof body.topic === 'string' ? body.topic : undefined,
      presetTopics: Array.isArray(body.presetTopics)
        ? body.presetTopics.filter((t): t is string => typeof t === 'string')
        : undefined,
      difficulty: body.difficulty,
      materials: Array.isArray(body.materials) ? body.materials : [],
    };

    const result = await runTutorTurn(payload);
    res.json(result);
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.post('/api/materials/extract', upload.single('file'), async (req, res) => {
  try {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'No file was uploaded.' });
      return;
    }

    const result = await extractStudyMaterialWithGemini({
      fileName: file.originalname,
      mimeType: file.mimetype,
      buffer: file.buffer,
    });

    res.json({
      name: file.originalname,
      mimeType: file.mimetype,
      sizeBytes: file.size,
      extractedText: result.extractedText,
      topics: result.topics,
    });
  } catch (err) {
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
});

app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'File exceeds the 15 MB upload limit.' });
        return;
      }
      res.status(400).json({ error: err.message });
      return;
    }
    const { status, message } = formatApiError(err);
    res.status(status).json({ error: message });
  }
);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`MechSim AI server listening on port ${port}`);
  });
}

startServer();
