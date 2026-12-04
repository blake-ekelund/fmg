/**
 * Turns every px length in the compiled stylesheet into rem (16px = 1rem).
 *
 * Why: the whole app is scaled from one knob, the root font-size in
 * app/globals.css ("UI scale"). Tailwind's own sizes are already rem, but the
 * app also has ~1,650 hand-written px sizes (text-[11px], w-[260px], …) that
 * would stay full size and look out of proportion. Converting them here means
 * nobody has to remember to write rem.
 *
 * Left alone: hairlines of 1px or less (a 0.8px border renders blurry), media
 * and container query conditions (not declarations, so never visited), and
 * anything inside url().
 */
const PX = /(-?\d*\.?\d+)px\b/g;

module.exports = () => ({
  postcssPlugin: "fmg-px-to-rem",
  Declaration(decl) {
    const v = decl.value;
    if (!v || v.indexOf("px") === -1 || v.indexOf("url(") !== -1) return;
    decl.value = v.replace(PX, (whole, n) => {
      const px = parseFloat(n);
      if (!isFinite(px) || Math.abs(px) <= 1) return whole;
      return `${+(px / 16).toFixed(5)}rem`;
    });
  },
});
module.exports.postcss = true;
