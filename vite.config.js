import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
    root: 'client',
    base: '/',
    publicDir: false,
    plugins: [react()],
    server: {
        proxy: {
            '/Visma-artiklar-03012025.xlsx': 'http://localhost:55000',
            '/preview': 'http://localhost:55000',
            '/print': 'http://localhost:55000',
        },
    },
    build: {
        outDir: '../public',
        emptyOutDir: false,
        rollupOptions: {
            input: {
                index: resolve(process.cwd(), 'client/index.html'),
            },
        },
    },
});
