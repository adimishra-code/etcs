/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        base:    '#0A0E1A',
        surface: '#111827',
        card:    '#1A2235',
        border:  '#1F2D42',
        cyan:    { DEFAULT: '#00E5FF', dim: '#00B3CC', muted: 'rgba(0,229,255,0.1)' },
        green:   { DEFAULT: '#00E676', dim: '#00B35A', muted: 'rgba(0,230,118,0.1)' },
        red:     { DEFAULT: '#FF1744', dim: '#CC1236', muted: 'rgba(255,23,68,0.1)' },
        amber:   { DEFAULT: '#FFAB00', dim: '#CC8800', muted: 'rgba(255,171,0,0.1)' },
        blue:    { DEFAULT: '#448AFF', muted: 'rgba(68,138,255,0.1)' },
        txt:     { primary: '#EFF4FF', secondary: '#8A9BC0', muted: '#4A5670' },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      animation: {
        'pulse-slow': 'pulse 3s cubic-bezier(0.4,0,0.6,1) infinite',
        'fade-in':    'fadeIn 0.2s ease-out',
        'slide-up':   'slideUp 0.25s cubic-bezier(0.34,1.56,0.64,1)',
      },
      keyframes: {
        fadeIn:  { from: { opacity: '0' }, to: { opacity: '1' } },
        slideUp: { from: { transform: 'translateY(8px)', opacity: '0' }, to: { transform: 'translateY(0)', opacity: '1' } },
      },
    },
  },
  plugins: [],
};
