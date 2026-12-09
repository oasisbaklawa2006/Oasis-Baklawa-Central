import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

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
        // Resolved as rgb(var(--ops-x-channel) / <alpha-value>) rather than a
        // bare var(--ops-x) so Tailwind 3.4.17 can generate alpha-modified
        // utilities (bg-ops-x/10, border-ops-x/40, etc.) -- a bare hex custom
        // property cannot carry an injected alpha channel, so Tailwind
        // silently drops any such utility. The *-channel variables (space-
        // separated RGB, src/index.css) are the alpha-compatible source of
        // truth; the original hex variables stay for existing direct
        // consumers (e.g. bg-[var(--ops-error-bg)]).
        ops: {
          canvas: "rgb(var(--ops-canvas-channel) / <alpha-value>)",
          panel: "rgb(var(--ops-panel-channel) / <alpha-value>)",
          parchment: "rgb(var(--ops-parchment-channel) / <alpha-value>)",
          cornsilk: "rgb(var(--ops-cornsilk-channel) / <alpha-value>)",
          hover: "rgb(var(--ops-hover-channel) / <alpha-value>)",
          neutral: "rgb(var(--ops-neutral-channel) / <alpha-value>)",
          espresso: "rgb(var(--ops-espresso-channel) / <alpha-value>)",
          "secondary-ink": "rgb(var(--ops-secondary-ink-channel) / <alpha-value>)",
          "muted-ink": "rgb(var(--ops-muted-ink-channel) / <alpha-value>)",
          champagne: "rgb(var(--ops-champagne-channel) / <alpha-value>)",
          "gold-muted": "rgb(var(--ops-gold-muted-channel) / <alpha-value>)",
          "gold-highlight": "rgb(var(--ops-gold-highlight-channel) / <alpha-value>)",
          "olive-leaf": "rgb(var(--ops-olive-leaf-channel) / <alpha-value>)",
          "black-forest": "rgb(var(--ops-black-forest-channel) / <alpha-value>)",
          "sunlit-clay": "rgb(var(--ops-sunlit-clay-channel) / <alpha-value>)",
          copperwood: "rgb(var(--ops-copperwood-channel) / <alpha-value>)",
          border: "rgb(var(--ops-border-channel) / <alpha-value>)",
          "olive-grey": "rgb(var(--ops-olive-grey-channel) / <alpha-value>)",
          focus: "rgb(var(--ops-focus-channel) / <alpha-value>)",
          "ready-ink": "rgb(var(--ops-ready-ink-channel) / <alpha-value>)",
          "ready-bg": "rgb(var(--ops-ready-bg-channel) / <alpha-value>)",
          "warning-ink": "rgb(var(--ops-warning-ink-channel) / <alpha-value>)",
          "warning-bg": "rgb(var(--ops-warning-bg-channel) / <alpha-value>)",
          "error-ink": "rgb(var(--ops-error-ink-channel) / <alpha-value>)",
          "error-bg": "rgb(var(--ops-error-bg-channel) / <alpha-value>)",
          inverse: "rgb(var(--ops-inverse-channel) / <alpha-value>)",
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
