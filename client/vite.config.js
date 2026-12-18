import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss(),{name:'studio-revision',transformIndexHtml(){
    const sha=process.env.VERCEL_GIT_COMMIT_SHA||process.env.RENDER_GIT_COMMIT;
    return [{tag:'meta',attrs:{name:'studio-revision',content:/^[a-f0-9]{40}$/i.test(sha||'')?sha:'local'}}];
  }}],
  server: { port: 5173 },
  build: {
    target: 'es2019',
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        // React and the router change rarely: keep them in their own long-cached file.
        manualChunks(id) {
          if (/node_modules[\/](react|react-dom|react-router|react-router-dom|scheduler)[\/]/.test(id)) return 'react';
          if (/node_modules[\/]lucide-react[\/]/.test(id)) return 'icons';
          return undefined;
        },
      },
    },
  },
});
