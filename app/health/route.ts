import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** Health check: proxies to BACKEND_URL if configured, otherwise reports embedded Node.js backend status. */
export async function GET() {
  const configured = (process.env.BACKEND_URL || '').trim().replace(/\/+$/, '');
  if (!configured) {
    return NextResponse.json({ status: 'healthy', mode: 'embedded-nodejs' });
  }
  try {
    const response = await fetch(new URL('/health', configured), { cache: 'no-store' });
    const data = await response.json();
    return NextResponse.json(data, { status: response.status });
  } catch (err: any) {
    return NextResponse.json({ status: 'unhealthy', detail: err?.message || 'Unknown error' }, { status: 502 });
  }
}
