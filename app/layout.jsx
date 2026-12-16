import './globals.css';

export const metadata = {
  title: 'Os Preparados System',
  description: 'Gestão interna dos Trilheiros Os Preparados'
};

export default function RootLayout({ children }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
