import type { Config } from 'tailwindcss';
const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        navy: { 50: '#eef3fb', 100: '#dbe6f5', 500: '#1a467f', 700: '#0B2A5B', 800: '#08234e', 900: '#061b3e' },
        teal: { 50: '#e9f9fa', 100: '#d1f1f3', 500: '#0FA3B1', 600: '#0b8794' },
        ink: '#17263c', muted: '#718097', line: '#e7edf4', canvas: '#f6f8fb'
      },
      boxShadow: {
        card: '0 10px 30px rgba(17, 39, 75, 0.055)',
        soft: '0 4px 16px rgba(17, 39, 75, 0.07)'
      },
      borderRadius: { '2xl': '1.25rem' },
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
      keyframes: {
        'fade-in': { from: { opacity: '0', transform: 'translateY(6px)' }, to: { opacity: '1', transform: 'translateY(0)' } }
      },
      animation: { 'fade-in': 'fade-in 350ms ease-out both' }
    }
  },
  plugins: []
};
export default config;
