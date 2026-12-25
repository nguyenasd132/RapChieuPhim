const base = require('./assets/tailwind.config.js');

/** @type {import('tailwindcss').Config} */
module.exports = {
  ...base,
  content: [
    './*.html',
    './web/**/*.html',
    './mobile/**/*.html',
    './admin/**/*.{html,js,ts}',
    './staff/**/*.html',
    './assets/**/*.{js,ts}'
  ],
  plugins: [
    require('@tailwindcss/forms'),
    require('@tailwindcss/container-queries')
  ]
};
