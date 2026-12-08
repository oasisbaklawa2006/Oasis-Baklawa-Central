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
        ops: {
          canvas: "var(--ops-canvas)",
          panel: "var(--ops-panel)",
          parchment: "var(--ops-parchment)",
          cornsilk: "var(--ops-cornsilk)",
          hover: "var(--ops-hover)",
          neutral: "var(--ops-neutral)",
          espresso: "var(--ops-espresso)",
          "secondary-ink": "var(--ops-secondary-ink)",
          "muted-ink": "var(--ops-muted-ink)",
          champagne: "var(--ops-champagne)",
          "gold-muted": "var(--ops-gold-muted)",
          "gold-highlight": "var(--ops-gold-highlight)",
          "olive-leaf": "var(--ops-olive-leaf)",
          "black-forest": "var(--ops-black-forest)",
          "sunlit-clay": "var(--ops-sunlit-clay)",
          copperwood: "var(--ops-copperwood)",
          border: "var(--ops-border)",
          "olive-grey": "var(--ops-olive-grey)",
          focus: "var(--ops-focus)",
          "ready-ink": "var(--ops-ready-ink)",
          "ready-bg": "var(--ops-ready-bg)",
          "warning-ink": "var(--ops-warning-ink)",
          "warning-bg": "var(--ops-warning-bg)",
          "error-ink": "var(--ops-error-ink)",
          "error-bg": "var(--ops-error-bg)",
          inverse: "var(--ops-inverse)",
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
