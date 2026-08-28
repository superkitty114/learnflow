import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "LearnFlow — record, understand, remember", template: "%s · LearnFlow" },
  description:
    "Record your lectures, turn them into clean notes with Claude, then study them with quizzes, flashcards and AI video explainers.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f0e6" },
    { media: "(prefers-color-scheme: dark)", color: "#131210" },
  ],
};

/** Applies the saved theme before first paint so there is no flash. */
const THEME_BOOTSTRAP = `(function(){try{var t=localStorage.getItem("lf-theme");if(!t)t=window.matchMedia("(prefers-color-scheme: dark)").matches?"night":"day";document.documentElement.setAttribute("data-theme",t);}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="day" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Karla:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap"
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body>
        <div className="relative z-10">{children}</div>
      </body>
    </html>
  );
}
