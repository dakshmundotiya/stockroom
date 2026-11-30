/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Stitch Brand & Accent Tokens
        primary: {
          DEFAULT: '#064028',
          container: '#24583e',
          hover: '#2e6f4e',
          pressed: '#1e4632',
          light: '#ebf3ee',
          border: '#d8e8de',
          'on-primary': '#ffffff',
          'on-container': '#96ccab',
        },
        // Stitch Surface & Canvas Tokens
        surface: {
          DEFAULT: '#f9faf5',
          canvas: '#fbfbfa',
          recessed: '#f7f7f6',
          'container-lowest': '#ffffff',
          'container-low': '#f3f4ef',
          container: '#edeee9',
          'container-high': '#e8e9e4',
          'container-highest': '#e2e3de',
          dim: '#d9dad5',
          bright: '#f9faf5',
        },
        // Text & Contrast Hierarchy
        'on-surface': '#1a1c19',
        'on-surface-variant': '#414943',
        secondary: '#5d5f5c',
        muted: '#737571',
        outline: '#717972',
        'outline-variant': '#c0c9c1',
        
        // Hairline border tokens
        'border-default': '#e9e9e7',
        'border-active': '#e2e2df',
        
        // Status & Semantic Feedback Tokens
        status: {
          'in-stock': {
            text: '#24583e',
            bg: '#ebf3ee',
            border: '#d8e8de',
          },
          'low-stock': {
            text: '#c27803',
            bg: '#fdf4e7',
            border: '#f9e2b8',
          },
          'out-of-stock': {
            text: '#d33b27',
            bg: '#fdece9',
            border: '#f9cbc3',
          },
        },
        error: {
          DEFAULT: '#d33b27',
          container: '#fdece9',
          'on-container': '#93000a',
        },
        warning: {
          DEFAULT: '#c27803',
          container: '#fdf4e7',
        },
        success: {
          DEFAULT: '#24583e',
          container: '#ebf3ee',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      fontSize: {
        'headline-xl': ['2rem', { lineHeight: '2.5rem', letterSpacing: '-0.02em', fontWeight: '600' }],
        'headline-lg': ['1.5rem', { lineHeight: '2rem', letterSpacing: '-0.015em', fontWeight: '600' }],
        'headline-md': ['1.125rem', { lineHeight: '1.5rem', letterSpacing: '-0.01em', fontWeight: '600' }],
        'headline-sm': ['0.875rem', { lineHeight: '1.25rem', letterSpacing: '-0.005em', fontWeight: '600' }],
        'body-lg': ['1rem', { lineHeight: '1.5rem', fontWeight: '400' }],
        'body-md': ['0.875rem', { lineHeight: '1.25rem', fontWeight: '400' }],
        'body-sm': ['0.75rem', { lineHeight: '1rem', fontWeight: '400' }],
        'label-md': ['0.8125rem', { lineHeight: '1.125rem', fontWeight: '500' }],
        'label-sm': ['0.6875rem', { lineHeight: '0.875rem', letterSpacing: '0.02em', fontWeight: '500' }],
        'tabular-md': ['0.875rem', { lineHeight: '1.25rem', fontWeight: '500' }],
        'tabular-sm': ['0.75rem', { lineHeight: '1rem', fontWeight: '500' }],
      },
      borderRadius: {
        DEFAULT: '0.25rem', // 4px controls
        sm: '0.125rem',
        md: '0.375rem',
        lg: '0.5rem',       // 8px cards / tables
        xl: '0.75rem',      // 12px modals / flyouts
        '2xl': '1rem',
        full: '9999px',     // badges
      },
      boxShadow: {
        xs: '0 1px 2px rgba(28, 29, 27, 0.03)',
        sm: '0 1px 3px rgba(28, 29, 27, 0.04), 0 1px 2px rgba(28, 29, 27, 0.02)',
        card: '0 1px 3px rgba(28, 29, 27, 0.04), 0 1px 2px rgba(28, 29, 27, 0.02)',
        menu: '0 4px 12px rgba(28, 29, 27, 0.06), 0 1px 3px rgba(28, 29, 27, 0.04)',
        drawer: '-4px 0 24px rgba(28, 29, 27, 0.05)',
        modal: '0 12px 32px rgba(28, 29, 27, 0.08), 0 2px 6px rgba(28, 29, 27, 0.04)',
      },
      spacing: {
        'gutter': '1rem',
        'gutter-compact': '0.5rem',
        'margin': '1.5rem',
        'margin-mobile': '1rem',
      },
    },
  },
  plugins: [],
}
