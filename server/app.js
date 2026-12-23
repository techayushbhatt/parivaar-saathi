import fs from 'fs';
import path from 'path';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import prisma from './db/prisma.js';
import { env } from './config/env.js';
import { openApiSpec } from './docs/openapi.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import authRoutes from './routes/authRoutes.js';
import familyRoutes from './routes/familyRoutes.js';
import patientRoutes from './routes/patientRoutes.js';
import medicationRoutes from './routes/medicationRoutes.js';
import careTaskRoutes from './routes/careTaskRoutes.js';
import appointmentRoutes from './routes/appointmentRoutes.js';
import complaintReminderRoutes from './routes/complaintReminderRoutes.js';
import notificationActivityRoutes from './routes/notificationActivityRoutes.js';
import communicationInventoryRoutes from './routes/communicationInventoryRoutes.js';
import vitalRoutes from './routes/vitalRoutes.js';

export function createApp() {
  const app = express();

  if (env.isProd) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
      contentSecurityPolicy: false,
    })
  );

  app.use(
    cors({
      origin: env.clientOrigin,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  // Measure API response latency (Server-Timing header + slow-query warning)
  app.use('/api', (req, res, next) => {
    const startHr = process.hrtime.bigint();
    const origEnd = res.end;
    res.end = function patchedEnd(...args) {
      const durationMs = Number(process.hrtime.bigint() - startHr) / 1e6;
      if (!res.headersSent) {
        res.setHeader('Server-Timing', `app;dur=${durationMs.toFixed(1)}`);
      }
      if (durationMs > 2000 && !env.isTest && req.path !== '/events') {
        console.warn(`[Slow API] ${req.method} ${req.originalUrl} took ${durationMs.toFixed(0)}ms`);
      }
      return origEnd.apply(this, args);
    };
    next();
  });

  // Health Check
  app.get('/api/health', async (_req, res, next) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      res.json({
        success: true,
        status: 'ok',
        service: 'parivaar-saathi-api',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      next(err);
    }
  });

  // Swagger / OpenAPI Documentation
  app.get('/api/docs.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Mount API routes
  app.use('/api', authRoutes);
  app.use('/api', familyRoutes);
  app.use('/api', patientRoutes);
  app.use('/api', medicationRoutes);
  app.use('/api', careTaskRoutes);
  app.use('/api', appointmentRoutes);
  app.use('/api', complaintReminderRoutes);
  app.use('/api', notificationActivityRoutes);
  app.use('/api', communicationInventoryRoutes);
  app.use('/api', vitalRoutes);

  app.use('/api', notFoundHandler);

  // Serve built React frontend on the same origin in production (Single Render Service)
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  if (env.isProd && fs.existsSync(distIndex)) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        return res.sendFile(distIndex);
      }
      return next();
    });
  }

  app.use(errorHandler);

  return app;
}

export default createApp;
