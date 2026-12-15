/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        rail: {
          navy: '#102A43',
          orange: '#F97316',
          green: '#15803D',
        },
      },
    },
  },
  plugins: [],
}
