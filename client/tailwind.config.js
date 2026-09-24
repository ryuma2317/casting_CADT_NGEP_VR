/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f0f5ff',
          100: '#e0ecff',
          200: '#c7dcfe',
          300: '#a1c4fd',
          400: '#72a2fa',
          500: '#487cf5',
          600: '#2b5aeb',
          700: '#1d43d8',
          800: '#1937af',
          900: '#152b82',
          950: '#0c174b',
        },
        vr: {
          cyan: '#00f5d4',
          magenta: '#f72585',
          yellow: '#fee440',
          blue: '#4cc9f0',
          purple: '#7209b7',
          green: '#10b981',
          orange: '#f97316',
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4, 0, 0.6, 1) infinite',
        'spin-slow': 'spin 8s linear infinite',
      }
    },
  },
  plugins: [],
}
