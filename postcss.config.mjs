import path from "node:path";

// Plugins must be named by string here, and a relative path isn't resolved
// from this folder, so the local plugin is given by its full path. The build
// always runs from the project root (locally and on Vercel).
const pxToRem = path.join(process.cwd(), "postcss-px-to-rem.cjs");

const config = {
  plugins: {
    "@tailwindcss/postcss": {},
    // After Tailwind: px -> rem so the UI scale in globals.css reaches every size.
    [pxToRem]: {},
  },
};

export default config;
