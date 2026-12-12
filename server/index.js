import { env } from './config/env.js';
import { createApp } from './app.js';

const app = createApp();

app.listen(env.port, () => {
  console.log(`Parivaar Saathi API running at http://localhost:${env.port}`);
  console.log(`Swagger API docs available at http://localhost:${env.port}/api/docs`);
});
