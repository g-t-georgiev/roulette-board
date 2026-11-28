import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFile = fileURLToPath(import.meta.url);
const currentDir = path.dirname(currentFile);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const distDir = path.join(currentDir, 'dist');

app.use(express.static(distDir, { dotfiles: 'ignore' }));

app.get('/', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.info(`Server listening on http://${HOST}:${PORT}`);
});
