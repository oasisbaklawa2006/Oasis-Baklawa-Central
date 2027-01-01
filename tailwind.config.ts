import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

/**
 * Alpha-compatible colour for the Operations design pack (see the note at the `ops` palette below). Tailwind calls
 * this with the opacity it wants applied; the *-channel CSS variables hold space-separated RGB (src/index.css).
 * Expressed as a function rather than a Tailwind placeholder template string, so static analysers do not read the
 * placeholder text as HTML.
 */
const opsColor =
  (name: string) =>
  ({ opacityValue }: { opacityValue?: string }): string =>
    opacityValue === undefined ? `rgb(var(--ops-${name}-channel))` : `rgb(var(--ops-${name}-channel) / ${opacityValue})`;

export default {
  darkMode: ["class"],
  content: ["./pages/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      // Champagne stays the fill and border colour; as words it needs the darker gold to be readable.
      textColor: {
        primary: { DEFAULT: "hsl(var(--primary-text))", foreground: "hsl(var(--primary-foreground))" },
      },
      fontFamily: {
        display: ["var(--font-display)", "Georgia", "serif"],
        body: ["var(--font-body)", "sans-serif"],
        ui: ["var(--font-ui)", "sans-serif"],
        serif: ["var(--font-serif)", "Georgia", "serif"],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
        // Operations design pack named palette (Olive/Earth "Quiet Arabian
        // Luxury"). Only meaningful inside .appverse-shell, where these CSS
        // variables are defined — see src/index.css.
        // Resolved through opsColor() (rgb(var(--ops-x-channel) / alpha)) rather than a
        // bare var(--ops-x) so Tailwind 3.4.17 can generate alpha-modified
        // utilities (bg-ops-x/10, border-ops-x/40, etc.) -- a bare hex custom
        // property cannot carry an injected alpha channel, so Tailwind
        // silently drops any such utility. The *-channel variables (space-
        // separated RGB, src/index.css) are the alpha-compatible source of
        // truth; the original hex variables stay for existing direct
        // consumers (e.g. bg-[var(--ops-error-bg)]).
        ops: {
          canvas: opsColor("canvas"),
          panel: opsColor("panel"),
          parchment: opsColor("parchment"),
          cornsilk: opsColor("cornsilk"),
          hover: opsColor("hover"),
          neutral: opsColor("neutral"),
          espresso: opsColor("espresso"),
          "secondary-ink": opsColor("secondary-ink"),
          "muted-ink": opsColor("muted-ink"),
          champagne: opsColor("champagne"),
          "gold-muted": opsColor("gold-muted"),
          "gold-highlight": opsColor("gold-highlight"),
          "olive-leaf": opsColor("olive-leaf"),
          "black-forest": opsColor("black-forest"),
          "sunlit-clay": opsColor("sunlit-clay"),
          copperwood: opsColor("copperwood"),
          border: opsColor("border"),
          "olive-grey": opsColor("olive-grey"),
          focus: opsColor("focus"),
          "ready-ink": opsColor("ready-ink"),
          "ready-bg": opsColor("ready-bg"),
          "warning-ink": opsColor("warning-ink"),
          "warning-bg": opsColor("warning-bg"),
          "error-ink": opsColor("error-ink"),
          "error-bg": opsColor("error-bg"),
          inverse: opsColor("inverse"),
        },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        card: "var(--card-shadow)",
        nav: "var(--nav-shadow)",
        fab: "var(--fab-shadow)",
        soft: "0 8px 30px rgba(0,0,0,0.06)",
        "soft-lg": "0 12px 40px rgba(0,0,0,0.08)",
        glow: "0 0 20px rgba(198,168,125,0.15)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config;
