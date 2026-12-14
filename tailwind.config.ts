import type { Config } from "tailwindcss";

/**
 * Tokens follow the Airtable DESIGN.md system from OpenDesignMD.
 * White canvas, dark ink, restrained display weights, signature full bleed surfaces.
 * Product identity is MandiProof: deep forest replaces Airtable's brand voltage,
 * because this is agricultural infrastructure, not a SaaS marketing site.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#FFFFFF",
        "surface-soft": "#FAF9F6",
        "surface-strong": "#F1EFE9",
        "surface-dark": "#17191B",
        "surface-dark-elevated": "#22262A",
        ink: "#14161A",
        body: "#494F57",
        muted: "#6B7178",
        hairline: "#E4E1D9",
        "hairline-strong": "#CFCBC0",
        primary: "#14161A",
        "primary-active": "#000000",
        "on-primary": "#FFFFFF",
        forest: "#1E4B39",
        "forest-soft": "#E8F0EB",
        coral: "#C4553F",
        "coral-soft": "#FBE9E4",
        cream: "#F4EDDF",
        peach: "#F6DCCB",
        mint: "#DDEBE1",
        yellow: "#F2D98B",
        link: "#1E4B39",
        info: "#1F4B7A",
        success: "#1E4B39",
        warning: "#8A5A12",
      },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Roboto",
          "Helvetica Neue",
          "Arial",
          "sans-serif",
        ],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      fontSize: {
        "display-xl": ["48px", { lineHeight: "1.1", letterSpacing: "0", fontWeight: "500" }],
        "display-lg": ["40px", { lineHeight: "1.15", letterSpacing: "0", fontWeight: "400" }],
        "display-md": ["32px", { lineHeight: "1.2", letterSpacing: "0", fontWeight: "400" }],
        "title-lg": ["24px", { lineHeight: "1.35", letterSpacing: "0.12px", fontWeight: "400" }],
        "title-md": ["20px", { lineHeight: "1.5", letterSpacing: "0", fontWeight: "400" }],
        "title-sm": ["18px", { lineHeight: "1.4", letterSpacing: "0", fontWeight: "500" }],
        "label-md": ["16px", { lineHeight: "1.4", letterSpacing: "0", fontWeight: "500" }],
        "body-md": ["14px", { lineHeight: "1.5", letterSpacing: "0", fontWeight: "400" }],
        caption: ["13px", { lineHeight: "1.35", letterSpacing: "0.16px", fontWeight: "500" }],
        micro: ["12px", { lineHeight: "1.3", letterSpacing: "0.2px", fontWeight: "500" }],
      },
      borderRadius: {
        sm: "4px",
        md: "8px",
        lg: "12px",
        xl: "16px",
        pill: "999px",
      },
      spacing: {
        section: "64px",
        "section-sm": "40px",
      },
      maxWidth: {
        content: "1180px",
        prose: "68ch",
      },
      boxShadow: {
        hairline: "inset 0 0 0 1px #E4E1D9",
      },
    },
  },
  plugins: [],
};

export default config;
