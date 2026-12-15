import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const f = (n: string) => fileURLToPath(new URL(`./tests/fake-firebase/${n}.ts`, import.meta.url));

/* Build khusus uji lokal: Firebase diganti penyimpanan lokal. Tidak pernah dikirim ke pengguna. */
export default defineConfig({
  base: './',
  build: { outDir: 'dist-fake', target: 'es2022' },
  resolve: { alias: { 'firebase/app': f('app'), 'firebase/auth': f('auth'), 'firebase/firestore': f('firestore') } },
  define: {
    'import.meta.env.VITE_FIREBASE_API_KEY': JSON.stringify('fake'),
    'import.meta.env.VITE_FIREBASE_PROJECT_ID': JSON.stringify('fake'),
    'import.meta.env.VITE_FIREBASE_AUTH_DOMAIN': JSON.stringify('fake'),
    'import.meta.env.VITE_FIREBASE_APP_ID': JSON.stringify('fake')
  }
});
