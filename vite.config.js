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
            '/printer-aliases': 'http://localhost:63425',
            '/Visma-artiklar-03012025.xlsx': 'http://localhost:63425',
            '/preview': 'http://localhost:63425',
            '/print': 'http://localhost:63425',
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
