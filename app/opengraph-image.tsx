import { ImageResponse } from 'next/server';

export const runtime = 'edge';
export const alt = 'SocioVik';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function OpengraphImage() {
  const svg = await fetch(new URL('../public/brand/sociovik-colour.svg', import.meta.url)).then((r) => r.text());
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column',
          alignItems: 'center', justifyContent: 'center', background: '#ffffff',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`data:image/svg+xml;base64,${btoa(svg)}`} width={683} height={220} alt="" />
        <div style={{ display: 'flex', marginTop: 56, fontSize: 36, color: '#1f1f1f' }}>
          Plan, create and publish your social posts in one place.
        </div>
      </div>
    ),
    size,
  );
}
