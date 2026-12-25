import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AnalyzeServiceError,
  analyzeBannerWithGemini,
} from './src/server/geminiAnalyze.ts';
import { translateBlocksWithGemini } from './src/server/geminiTranslate.ts';
import { runOcrOnCrops } from './src/server/geminiOcr.ts';
import type { TextBlock } from './src/shared/bannerSchema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();

  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/analyze', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Request body must be a JSON object.' });
        return;
      }

      const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl : '';
      const base64Marker = ';base64,';
      const markerIdx = imageDataUrl.indexOf(base64Marker);
      if (!imageDataUrl.startsWith('data:') || markerIdx === -1) {
        res.status(400).json({
          error: 'imageDataUrl must be a base64-encoded PNG or JPEG data URL.',
        });
        return;
      }

      const rawMime = imageDataUrl.slice(5, markerIdx).split(';')[0].toLowerCase();
      if (rawMime !== 'image/png' && rawMime !== 'image/jpeg' && rawMime !== 'image/jpg') {
        res.status(400).json({
          error: `Unsupported image MIME type "${rawMime}". Please upload a PNG or JPG banner.`,
        });
        return;
      }

      const mimeType: 'image/png' | 'image/jpeg' =
        rawMime === 'image/png' ? 'image/png' : 'image/jpeg';
      const base64Data = imageDataUrl.slice(markerIdx + base64Marker.length).trim();
      if (!base64Data) {
        res.status(400).json({ error: 'Uploaded image payload is empty.' });
        return;
      }

      const imageWidth = Number(body.imageWidth);
      const imageHeight = Number(body.imageHeight);
      if (
        !Number.isFinite(imageWidth) ||
        !Number.isFinite(imageHeight) ||
        imageWidth <= 0 ||
        imageHeight <= 0
      ) {
        res.status(400).json({
          error: 'imageWidth and imageHeight must be positive numbers.',
        });
        return;
      }

      const targetLanguage =
        typeof body.targetLanguage === 'string' ? body.targetLanguage.trim() : '';
      if (!targetLanguage) {
        res.status(400).json({ error: 'targetLanguage is required.' });
        return;
      }

      const brandNames = Array.isArray(body.brandNames)
        ? body.brandNames
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter(Boolean)
        : [];

      const result = await analyzeBannerWithGemini({
        mimeType,
        base64Data,
        imageWidth: Math.round(imageWidth),
        imageHeight: Math.round(imageHeight),
        targetLanguage,
        brandNames,
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('[/api/analyze] error:', err);
      if (err instanceof AnalyzeServiceError) {
        res.status(err.status).json({
          error: err.message,
          details: err.details,
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/translate', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object') {
        res.status(400).json({ error: 'Request body must be a JSON object.' });
        return;
      }

      const targetLanguage =
        typeof body.targetLanguage === 'string' ? body.targetLanguage.trim() : '';
      if (!targetLanguage) {
        res.status(400).json({ error: 'targetLanguage is required.' });
        return;
      }

      if (!Array.isArray(body.blocks)) {
        res.status(400).json({ error: 'blocks array is required.' });
        return;
      }

      const brandNames = Array.isArray(body.brandNames)
        ? body.brandNames
            .filter((item): item is string => typeof item === 'string')
            .map((item) => item.trim())
            .filter(Boolean)
        : [];

      const result = await translateBlocksWithGemini({
        blocks: body.blocks as TextBlock[],
        targetLanguage,
        brandNames,
      });

      res.json(result);
    } catch (err: unknown) {
      console.error('[/api/translate] error:', err);
      if (err instanceof AnalyzeServiceError) {
        res.status(err.status).json({
          error: err.message,
          details: err.details,
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/ocr', async (req, res) => {
    try {
      const body = req.body as Record<string, unknown> | undefined;
      if (!body || typeof body !== 'object' || !Array.isArray(body.crops)) {
        res.status(400).json({ error: 'crops array is required.' });
        return;
      }

      const crops = body.crops
        .filter(
          (c): c is { id: string; cropDataUrl: string; targetLanguage: string } =>
            Boolean(c) &&
            typeof c === 'object' &&
            typeof (c as { id?: unknown }).id === 'string' &&
            typeof (c as { cropDataUrl?: unknown }).cropDataUrl === 'string' &&
            typeof (c as { targetLanguage?: unknown }).targetLanguage === 'string'
        );

      const result = await runOcrOnCrops(crops);
      res.json(result);
    } catch (err: unknown) {
      console.error('[/api/ocr] error:', err);
      if (err instanceof AnalyzeServiceError) {
        res.status(err.status).json({
          error: err.message,
          details: err.details,
        });
        return;
      }
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Banner Localizer server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
