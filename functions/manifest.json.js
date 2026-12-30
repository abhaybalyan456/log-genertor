export async function onRequestGet() {
  const payload = {
    protocol: 'logforge-v1',
    version: '2.0.0',
    generatedAt: new Date().toISOString(),
    endpoints: {
      logsZip: '/logs.zip',
      manifest: '/manifest.json',
    },
    defaults: {
      modA: 'adin',
      modB: 'echo',
      timing: 'end',
    },
    files: ['<YYYY-MM-DD>-1.log.gz', '<YYYY-MM-DD>-2.log.gz', 'latest.log'],
  };
  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
