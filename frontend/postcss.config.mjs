/**
 * The frontend ships its own PostCSS config on purpose.
 * Without this file, Next walks up to the backend repo root and loads
 * its Tailwind config, which then fails inside this app.
 * This app uses hand-written CSS (no Tailwind), so no plugins are needed.
 */
const config = {
  plugins: {},
};

export default config;
