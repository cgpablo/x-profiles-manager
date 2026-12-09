import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  base: './',
  // Variables VITE_* del .env de la raíz del repo (solo claves públicas)
  envDir: '../../',
  // La UI vive en otro paquete del workspace: que React sea uno solo
  resolve: { dedupe: ['react', 'react-dom'] },
  build: {
    outDir: 'www',
    emptyOutDir: true,
    target: 'es2020',
  },
});
