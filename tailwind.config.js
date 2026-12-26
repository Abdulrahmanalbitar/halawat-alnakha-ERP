/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}', '!./src/data/**'],
  theme: {
    extend: {
      fontFamily: { sans: ['"IBM Plex Sans Arabic"', 'system-ui', 'sans-serif'] },
      colors: {
        plum: {
          50: '#F7F1F6',
          100: '#EEE2EC',
          200: '#DCC3D8',
          300: '#BF94B8',
          400: '#985F8E',
          500: '#73386A',
          600: '#5A2652',
          700: '#4A1A43',
          800: '#3F1337',
          900: '#2A0C25',
        },
        lilac: { 50: '#F7F2FA', 100: '#EFE5F5', 200: '#E2D0EC', 300: '#C4A2D5', 400: '#AC82C2', 500: '#9465AE' },
        gold: { 50: '#FDF6EA', 100: '#FAEBCD', 300: '#EFC57A', 400: '#E0A645', 600: '#B07A1E', 700: '#8A5E14' },
        cream: '#F9F6EF',
        ink: { DEFAULT: '#1E1A21', 2: '#4D4652', 3: '#7A7380', 4: '#A49EAA' },
        line: { DEFAULT: '#ECE9EF', 2: '#E1DCE5' },
        canvas: '#F5F4F7',
        ok: { DEFAULT: '#14855A', bg: '#E6F4EC' },
        warn: { DEFAULT: '#B26A00', bg: '#FDF1DE' },
        bad: { DEFAULT: '#C83A3A', bg: '#FBE9E9' },
        info: { DEFAULT: '#2F64C9', bg: '#E8EFFB' },
        ai: { DEFAULT: '#6C3FC5', bg: '#F1ECFB', 2: '#8C66D9' },
      },
      boxShadow: {
        card: '0 1px 2px rgba(30,26,33,.04), 0 1px 1px rgba(30,26,33,.03)',
        pop: '0 12px 32px -8px rgba(42,12,37,.22), 0 2px 6px rgba(42,12,37,.08)',
      },
      fontSize: { '2xs': ['10.5px', '14px'], xs: ['11.5px', '16px'], sm: ['12.5px', '18px'], base: ['13.5px', '20px'] },
      borderRadius: { xl: '14px', '2xl': '18px' },
      keyframes: {
        stamp: {
          '0%': { transform: 'scale(2.2) rotate(-14deg)', opacity: '0' },
          '60%': { transform: 'scale(.92) rotate(-10deg)', opacity: '1' },
          '100%': { transform: 'scale(1) rotate(-10deg)', opacity: '1' },
        },
        fadeUp: { '0%': { transform: 'translateY(6px)', opacity: '0' }, '100%': { transform: 'none', opacity: '1' } },
        pulseRing: { '0%': { transform: 'scale(.6)', opacity: '.7' }, '100%': { transform: 'scale(2.4)', opacity: '0' } },
        shimmer: { '0%': { backgroundPosition: '200% 0' }, '100%': { backgroundPosition: '-200% 0' } },
      },
      animation: {
        stamp: 'stamp .45s cubic-bezier(.2,.9,.3,1.2) both',
        fadeUp: 'fadeUp .25s ease-out both',
        pulseRing: 'pulseRing 1.8s ease-out infinite',
        shimmer: 'shimmer 2.4s linear infinite',
      },
    },
  },
  plugins: [],
};
