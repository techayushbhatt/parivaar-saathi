import { env } from './config/env.js';
import { createApp } from './app.js';
import { startBackgroundWorkers, stopBackgroundWorkers } from './services/backgroundWorker.js';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`Parivaar Saathi API running at http://localhost:${env.port}`);
  console.log(`Swagger API docs available at http://localhost:${env.port}/api/docs`);
  startBackgroundWorkers();
});

function gracefulShutdown() {
  stopBackgroundWorkers();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', gracefulShutdown);
process.on('SIGTERM', gracefulShutdown);
