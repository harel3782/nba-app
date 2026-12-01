import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
	plugins: [
		react(),
		VitePWA({
			registerType: 'autoUpdate',
			includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg'],
			workbox: {
				// Team logos (ESPN) and the NBA logo are cross-origin, so cache them for offline use.
				runtimeCaching: [
					{
						urlPattern: ({ url }) => url.origin === 'https://a.espncdn.com' || url.origin === 'https://cdn.nba.com',
						handler: 'CacheFirst',
						options: {
							cacheName: 'logos',
							expiration: { maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 30 },
							cacheableResponse: { statuses: [0, 200] },
						},
					},
				],
			},
			manifest: {
				name: 'NBA Playoff Predictor',
				short_name: 'NBA Predictor',
				description: 'Predict the NBA Playoffs bracket!',
				theme_color: '#1D428A',
				background_color: '#0f172a',
				display: 'standalone',
				start_url: '/',
				scope: '/',
				icons: [
					{
						src: 'logo.png',
						sizes: '192x192',
						type: 'image/png',
						purpose: 'any',
					},
					{
						src: 'logo.png',
						sizes: '512x512',
						type: 'image/png',
						purpose: 'any maskable',
					},
				],
			},
		}),
	],
});
