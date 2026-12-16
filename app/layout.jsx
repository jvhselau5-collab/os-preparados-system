import './globals.css';
export const metadata = { title: 'Os Preparados System', description: 'Gestão interna dos Trilheiros Os Preparados', manifest: '/manifest.webmanifest', appleWebApp: { capable: true, title: 'Os Preparados', statusBarStyle: 'black' } };
export const viewport = { themeColor: '#151515' };
export default function RootLayout({ children }) {
  return <html lang="pt-BR"><body>{children}</body></html>;
}
