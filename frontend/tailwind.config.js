/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eff6fc',
          600: '#1769aa',
          700: '#155789',
        },
      },
    },
  },
  plugins: [],
};

