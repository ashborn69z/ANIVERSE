/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#080910',
        midnight: '#10121C',
        panel: '#151826',
        line: 'rgba(148,163,255,0.16)',
        brand: '#8B5CF6',
        neon: '#A855F7',
        electric: '#38BDF8',
        mist: '#F8FAFC',
        muted: '#9CA3AF',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-system, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial', 'sans-serif'],
        display: ['"Space Grotesk"', 'Inter', 'ui-sans-system, sans-serif'],
      },
      boxShadow: {
        poster: '0 18px 40px -18px rgba(0,0,0,0.85)',
        glow: '0 0 32px -8px rgba(139,92,246,0.55)',
      },
      keyframes: {
        shimmer: { '0%': { backgroundPosition: '-400px 0' }, '100%': { backgroundPosition: '400px 0' } },
        floaty: { '0%,100%': { transform: 'translateY(0)' }, '50%': { transform: 'translateY(-8px)' } },
      },
      animation: {
        shimmer: 'shimmer 1.6s linear infinite',
        floaty: 'floaty 7s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};
