/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#090D0B",
        sidebar: "#0C110E",
        surface: "#121915",
        surfaceAlt: "#0F1512",
        surfaceHover: "#18221D",
        line: "#1E2B24",
        lineStrong: "#2B3D33",
        accent: "#52D160",
        accentHover: "#6BE078",
        accentMuted: "#162A1B",
        tealAccent: "#2A9D8F",
        ink: "#F1F5F3",
        inkMuted: "#9BAEA3",
        inkDim: "#7D9186",
        warn: "#E5A93C",
        danger: "#E06C65"
      },
      fontFamily: {
        sans: ['"Inter"', "system-ui", "-apple-system", "sans-serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"]
      },
      boxShadow: {
        card: "0 4px 20px rgba(0, 0, 0, 0.35)"
      }
    }
  },
  plugins: []
};
