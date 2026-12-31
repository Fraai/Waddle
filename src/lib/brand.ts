// The look of one install. The default is Waddle's own duck; BRAND=fraai is the Fraai Agency
// design (dark, src/styles/brand-fraai.css and public/fraai/), used on Fraai's own instance.
const WADDLE = {
  id: 'waddle' as const,
  name: 'Waddle',
  themeColor: '#f6a80a',
  manifest: '/manifest.json',
  favicon: '/favicon-32.png',
  touchIcon: '/apple-touch-icon.png',
  pushIcon: '/icon-192.png',
  mark: null as string | null,
};

const FRAAI = {
  id: 'fraai' as const,
  name: 'Fraai Todo',
  themeColor: '#0d0f01',
  manifest: '/fraai/manifest.json',
  favicon: '/fraai/favicon-32.png',
  touchIcon: '/fraai/apple-touch-icon.png',
  pushIcon: '/fraai/icon-192.png',
  mark: '/fraai/mark.svg' as string | null,
};

export const brandFor = (value: string | undefined) => (value === 'fraai' ? FRAAI : WADDLE);
