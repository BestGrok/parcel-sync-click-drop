import type { ReactNode } from "react";

const css = "body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.6;color:#1a1a1a}h1{font-size:28px}h2{font-size:20px;margin-top:32px}a{color:#005bd3}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:6px 10px;text-align:left;vertical-align:top}";

export function PublicPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <title>{title + " | Parcel Sync for Click & Drop"}</title>
      <style>{css}</style>
      <main>
        <p>
          <a href="/">Parcel Sync for Click & Drop</a>
        </p>
        <h1>{title}</h1>
        {children}
      </main>
    </>
  );
}
