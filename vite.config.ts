import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

// „npm run build:app“ baut die eigenständige Web-App für die Produktseite (siehe src/variante.ts).
export default defineConfig(({ mode }) => {
  const base = mode === "eigenstaendig" ? "/mb-logistics/app/" : "/";
  return {
    base,
    build: { outDir: mode === "eigenstaendig" ? "dist-app" : "dist" },
    plugins: [
      react(),
      VitePWA({
        registerType: "prompt",
        includeAssets: ["apple-touch-icon.png", "favicon.png"],
        manifest: {
          name: "MB Logistics – Lagerverwaltung",
          short_name: "MB Logistics",
          description: "Offlinefähige lokale Lagerverwaltung",
          lang: "de-DE",
          start_url: base,
          scope: base,
          display: "standalone",
          orientation: "any",
          background_color: "#13231a",
          theme_color: "#203d31",
          icons: [
            { src: `${base}pwa-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
            { src: `${base}pwa-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
            { src: `${base}pwa-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        workbox: {
          navigateFallback: "index.html",
          navigateFallbackDenylist: [/^\/api\//, /\.crt$/, /\/handbuch\//, /\/THIRD-PARTY-NOTICES\.txt$/],
          // Handbuch (Seite und Bilder) offline lesbar; das PDF wird nur bei Bedarf geladen
          globPatterns: [
            "**/*.{js,css,html,ico,png,webp,svg,woff2}",
            "handbuch/bilder/*.jpg",
            "THIRD-PARTY-NOTICES.txt",
          ],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
  };
});
